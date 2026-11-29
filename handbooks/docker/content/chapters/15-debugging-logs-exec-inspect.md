---
number: 15
slug: debugging-logs-exec-inspect
title: Debugging: logs, exec, inspect, stats, and "healthy but broken"
objective: Find out what a misbehaving stack is actually doing with logs, exec, run, inspect, events, stats, top, port and a debug sidecar, and tell what a healthcheck really proves from what you hoped it proved.
status: draft
---

## What you see

You open the app and a page hangs, then fails with `504 Gateway Time-out`. You go to the terminal:

```text
$ docker compose ps
NAME        IMAGE                 SERVICE   STATUS
shop-web-1  nginx:1.27.2-alpine   web       Up 4 minutes (healthy)
shop-api-1  ...                   api       Up 4 minutes
```

Docker Desktop shows the same: every container green, every healthcheck passing. The stack is **healthy but broken**, and that phrase is the whole point of this chapter. A green status tells you that a particular command, chosen by whoever wrote the healthcheck, exited 0. It doesn't tell you that a user's request works.

So you need to look underneath. Docker gives you a small set of tools, each answering one question, and the trick is knowing which question each one answers.

## Under the hood

### Where each tool looks

Chapter 1 described a container as a process with walls around it, managed by an engine. Every debugging tool reads one of those parts: the process's output, its namespaces, its cgroup, or the engine's own records about it. Figure 15.1 maps them.

<figure class="diagram">
<svg viewBox="0 0 720 320" role="img" aria-label="Debugging tools mapped to what they read: logs read the container's stdout and stderr, exec and the sidecar enter its namespaces, stats reads its cgroup, top lists its processes, port reads its published ports, and inspect and events read the engine's records.">
<defs><marker id="dk15-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="20" width="680" height="280" rx="6" class="box"/>
<text x="40" y="44" class="bold">Docker engine</text>
<rect x="40" y="60" width="200" height="220" rx="4" class="box"/>
<text x="140" y="84" text-anchor="middle" class="bold">engine records</text>
<text x="140" y="120" text-anchor="middle" class="small">state, exit code, OOM</text>
<text x="140" y="142" text-anchor="middle" class="small">health log</text>
<text x="140" y="164" text-anchor="middle" class="small">config, mounts, networks</text>
<text x="140" y="186" text-anchor="middle" class="small">event stream</text>
<text x="140" y="232" text-anchor="middle" class="small muted">inspect · events</text>
<text x="140" y="252" text-anchor="middle" class="small muted">network inspect</text>
<rect x="300" y="60" width="380" height="220" rx="4" class="box accent"/>
<text x="490" y="84" text-anchor="middle" class="bold">one container</text>
<rect x="320" y="100" width="160" height="50" rx="4" class="box"/>
<text x="400" y="122" text-anchor="middle">stdout / stderr</text>
<text x="400" y="140" text-anchor="middle" class="small muted">logs</text>
<rect x="500" y="100" width="160" height="50" rx="4" class="box"/>
<text x="580" y="122" text-anchor="middle">processes</text>
<text x="580" y="140" text-anchor="middle" class="small muted">top · exec</text>
<rect x="320" y="166" width="160" height="50" rx="4" class="box"/>
<text x="400" y="188" text-anchor="middle">cgroup</text>
<text x="400" y="206" text-anchor="middle" class="small muted">stats</text>
<rect x="500" y="166" width="160" height="50" rx="4" class="box"/>
<text x="580" y="188" text-anchor="middle">network namespace</text>
<text x="580" y="206" text-anchor="middle" class="small muted">sidecar · port</text>
<rect x="320" y="232" width="340" height="36" rx="4" class="box dashed"/>
<text x="490" y="255" text-anchor="middle" class="small">healthcheck: a command run inside, result kept by the engine</text>
<line x1="318" y1="250" x2="242" y2="142" marker-end="url(#dk15-arrow)"/>
<text x="268" y="214" text-anchor="middle" class="small">exit code</text>
</svg>
<figcaption>Figure 15.1 — What each debugging tool reads. Logs, top, stats and the sidecar look at the container itself; inspect and events read what the engine recorded about it, including every healthcheck result.</figcaption>
</figure>

### logs: what the process printed

`docker compose logs` shows what each container wrote to its standard output and standard error, which is why a containerized process should log there and not to files inside the container. The flags you'll use every time:

<div class="pairs">
<div><span>-f, --follow</span><p>Keep streaming new lines.</p></div>
<div><span>-n, --tail N</span><p>Only the last N lines per container (the default is all of them).</p></div>
<div><span>--since, --until</span><p>A timestamp or a relative time such as <code>10m</code>.</p></div>
<div><span>-t, --timestamps</span><p>Prefix each line with the engine's timestamp, so you can line up two services' logs.</p></div>
<div><span>service names</span><p><code>docker compose logs web api</code> shows only those services.</p></div>
</div>

So `docker compose logs --since 5m --tail 50 -t web api` is the usual first command: recent, short, timestamped, two services side by side. Logs of a container that exited stay readable until the container is removed, which is how you read why a one-shot job (Chapter 8) failed.

### exec and run: going inside

`docker compose exec web sh` starts a **new process inside the running container**: same namespaces, same filesystem, same network, same environment. It's how you check what the container itself sees: `exec web cat /etc/resolv.conf`, `exec web env`, `exec api nginx -T`. It allocates a TTY by default; add `-T` when you pipe its output or run it from a script.

`docker compose run web sh` is different: it creates a **new container** from the service's definition, with its image, volumes, networks and environment. Two details matter. It does not publish the service's ports unless you add `--service-ports`, and it starts the service's dependencies unless you add `--no-deps`. Use `run --rm` for one-off tasks (a migration, a config test) and when the service's own container won't stay up long enough to exec into. In the lab, `exec` sees `nginx` as PID 1, because it joins the running container, while `run` sees its own `sh`, because it's a new one.

Both need the tool to exist in the image. Slim production images often lack a shell, `curl` or even `ps`. That's a feature, not something to fix by adding tools to the image; use a sidecar instead.

### inspect: what the engine knows

`docker inspect <container>` prints the engine's whole record as JSON. Use `--format` to pull out the parts you want:

```bash
docker inspect --format '{{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' shop-web-1
docker inspect --format '{{json .State.Health}}' shop-web-1
```

`State` tells you whether the process is running, how it last exited, and whether the kernel killed it for memory (Chapter 1's exit code 137). `State.Health` is the healthcheck's whole story: `Status` (`starting`, `healthy` or `unhealthy`), `FailingStreak`, and a `Log` of the most recent results, each with start and end times, exit code and output. The Dockerfile reference says the engine keeps the first 4096 bytes of a check's output, so a check that prints *why* it failed is a check you can debug.

### events, stats, top, port and network inspect

<div class="pairs">
<div><span>docker events</span><p>The engine's live stream: <code>create</code>, <code>start</code>, <code>die</code>, <code>kill</code>, <code>oom</code>, <code>health_status</code> and more. Filter by <code>label=com.docker.compose.project=...</code> (Chapter 13), <code>container=</code>, <code>event=</code>. With <code>--since</code> and <code>--until</code> it replays recent history and exits; the engine returns only the last 256 events.</p></div>
<div><span>docker stats</span><p>Live CPU, memory against limit, network and block I/O, and PIDs, read from each container's cgroup. <code>--no-stream</code> prints one snapshot.</p></div>
<div><span>docker compose top</span><p>The processes in each container, with their host-side PIDs. Note that on Docker Desktop the "host" is the VM (Chapter 3), so the user column comes from the VM's user names, not the container's.</p></div>
<div><span>docker compose port</span><p>Which host address and port a container port is published on, for example after the engine picked one for you.</p></div>
<div><span>docker network inspect</span><p>The containers on a network with their IP addresses, and the network's subnet. It answers "is that service even on this network?"</p></div>
</div>

### A debug sidecar

When the image has no tools, bring your own container and **share the target's network namespace**:

```bash
docker run --rm --network container:shop-web-1 alpine:3.20.3 wget -qO- http://127.0.0.1/healthz
```

With `--network container:<name>`, the new container gets no network of its own: it joins the target's. `127.0.0.1` is the target's loopback, its DNS resolver is the target's, and anything the target can reach, the sidecar can reach. You can test from exactly where the service stands, with any tool you like, without changing the image. (You can't publish ports from such a container; the network belongs to the target.) Compose has the same thing as `network_mode: "service:web"`.

### What a healthcheck proves

Chapter 8 used healthchecks to order start-up. Here's the other side: a healthcheck proves exactly what its command tests, and nothing more. There's a ladder of depth, shown in Figure 15.2:

1. **The port accepts a connection.** A TCP connect proves the process is listening. It doesn't prove it can answer.
2. **A static route answers.** An HTTP 200 from a route that touches nothing proves the server process is alive and serving. This is a *liveness* check.
3. **Dependencies answer.** A route that runs `SELECT 1` and pings the cache proves the service can reach them. This is a *readiness* check.
4. **The real work works.** Only a real request, through every layer, proves that the thing users do succeeds, at the speed they need.

Each step costs more, and deeper isn't automatically better. A deep check on every service means that one slow database makes every container unhealthy at once, and anything waiting on `depends_on: service_healthy` stalls. A common choice is a cheap liveness check as the container's healthcheck and a separate readiness route you call when you're debugging or from a smoke test.

Two facts change how you read a status. First, the status is only about the check's command. The lab's proxy reports `healthy` while every API request fails, because its check fetches a static route. Second, Docker's restart policies are defined by the process exiting or stopping; an unhealthy container that keeps running stays up, marked `unhealthy`, until something else acts on it. And note that `docker compose up --wait` waits for "running or healthy": a service with no healthcheck counts as ready as soon as it's running.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="Four depths of health check: TCP connect, static HTTP route, dependency check, and a real request; each deeper level proves more; Lumen's container healthchecks sit at the first two levels and Reports has an unused deeper route.">
<defs><marker id="dk15-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="160" height="70" rx="4" class="box"/>
<text x="100" y="66" text-anchor="middle" class="bold">TCP connect</text>
<text x="100" y="88" text-anchor="middle" class="small">it listens</text>
<rect x="195" y="40" width="160" height="70" rx="4" class="box"/>
<text x="275" y="66" text-anchor="middle" class="bold">static route</text>
<text x="275" y="88" text-anchor="middle" class="small">it serves</text>
<rect x="370" y="40" width="160" height="70" rx="4" class="box"/>
<text x="450" y="66" text-anchor="middle" class="bold">dependency check</text>
<text x="450" y="88" text-anchor="middle" class="small">it reaches DB, cache</text>
<rect x="545" y="40" width="155" height="70" rx="4" class="box accent"/>
<text x="622" y="66" text-anchor="middle" class="bold">real request</text>
<text x="622" y="88" text-anchor="middle" class="small">the work works</text>
<line x1="20" y1="130" x2="696" y2="130" marker-end="url(#dk15-arrow2)"/>
<text x="360" y="150" text-anchor="middle" class="small">proves more, costs more</text>
<rect x="20" y="170" width="160" height="110" rx="4" class="box dashed"/>
<text x="100" y="196" text-anchor="middle" class="small">Lumen: hl7</text>
<text x="100" y="216" text-anchor="middle" class="small muted">connect to :6661</text>
<rect x="195" y="170" width="160" height="110" rx="4" class="box dashed"/>
<text x="275" y="196" text-anchor="middle" class="small">Lumen: proxy /healthz</text>
<text x="275" y="216" text-anchor="middle" class="small">reports /healthz</text>
<text x="275" y="236" text-anchor="middle" class="small">media /health</text>
<rect x="370" y="170" width="160" height="110" rx="4" class="box dashed"/>
<text x="450" y="196" text-anchor="middle" class="small">Lumen: reports</text>
<text x="450" y="216" text-anchor="middle" class="small">/healthz?deep=1</text>
<text x="450" y="236" text-anchor="middle" class="small muted">not a healthcheck</text>
<rect x="545" y="170" width="155" height="110" rx="4" class="box dashed"/>
<text x="622" y="196" text-anchor="middle" class="small">a smoke test,</text>
<text x="622" y="216" text-anchor="middle" class="small">a person,</text>
<text x="622" y="236" text-anchor="middle" class="small">or a user</text>
</svg>
<figcaption>Figure 15.2 — How deep a check goes decides what "healthy" means. Lumen's container healthchecks sit at the first two levels; Reports has a deeper readiness route that no healthcheck calls.</figcaption>
</figure>

## Lab

You need Docker with Compose v2. Two pinned images, `nginx:1.27.2-alpine` and `alpine:3.20.3`; no data. Port 8085 on 127.0.0.1 must be free. Healthchecks run every 5 seconds, so some steps take up to half a minute.

**1. Write a proxy with a shallow healthcheck.** In an empty folder, create `web.conf`:

```nginx
server {
    listen 80;
    # Shallow: proves nginx is up. Touches nothing else.
    location = /healthz { return 200 "ok\n"; }
    # Deep: only succeeds if the API behind it answers.
    location = /readyz  { proxy_pass http://api:80/; proxy_connect_timeout 2s; }
    location /api/      { proxy_pass http://api:80/; proxy_connect_timeout 2s; }
}
```

and `compose.yaml`, with a second nginx standing in for the API:

```yaml
services:
  web:
    image: nginx:1.27.2-alpine
    volumes:
      - ./web.conf:/etc/nginx/conf.d/default.conf:ro
    ports:
      - "127.0.0.1:8085:80"
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1/healthz"]
      interval: 5s
      timeout: 3s
      retries: 3
    depends_on: [api]

  api:
    image: nginx:1.27.2-alpine
```

```bash
docker compose -p dbg up -d --wait
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8085/api/      # 200
```

**2. Break it, and watch the status stay green.**

```bash
docker compose -p dbg stop api
curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' http://127.0.0.1:8085/api/   # 504 after ~2-3 s
docker compose -p dbg ps
```

`web` still says `(healthy)`. Healthy but broken.

**3. Read the evidence.**

```bash
docker compose -p dbg logs --since 2m --tail 5 web
docker inspect --format '{{json .State.Health}}' dbg-web-1
docker events --since 5m --until 0s --filter label=com.docker.compose.project=dbg \
  --format '{{.Action}} {{.Actor.Attributes.name}}' | grep -v exec_
```

The log has nginx's own explanation: `upstream timed out ... while connecting to upstream`, with the API's old IP address (nginx resolved `api` when it started). The health log has five passing results. The events show `kill`, `stop` and `die` for `dbg-api-1`; the `exec_*` events you filtered out are the healthchecks themselves, each one a process run inside the container.

**4. Look at resources, processes, ports and the network.**

```bash
docker stats --no-stream dbg-web-1
docker compose -p dbg top web
docker compose -p dbg port web 80
docker network inspect -f '{{range .Containers}}{{.Name}} {{.IPv4Address}}{{"\n"}}{{end}}' dbg_default
```

The proxy is idle, its processes are fine, its port is published, and the network now contains only `dbg-web-1`: the API isn't on it any more.

**5. Ask from where the proxy stands.**

```bash
docker run --rm --network container:dbg-web-1 alpine:3.20.3 \
  sh -c 'wget -qO- http://127.0.0.1/healthz; nslookup api 127.0.0.11'
```

The sidecar reaches the proxy's own loopback (`ok`) and asks Docker's embedded DNS server, which containers on a user-defined network reach at `127.0.0.11`, for `api`: `NXDOMAIN`. The name is gone because the container is stopped.

**6. exec versus run.**

```bash
docker compose -p dbg exec -T web sh -c 'cat /proc/1/comm; hostname'
docker compose -p dbg run --rm --no-deps -T web sh -c 'cat /proc/1/comm; hostname'
docker compose -p dbg run --rm --no-deps -T web nginx -t
```

`exec` prints `nginx` and the running container's hostname; `run` prints `sh` and a new hostname: a fresh container, here used to test the config.

**7. Make the healthcheck deeper.** Create `compose.deep.yaml`:

```yaml
services:
  web:
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1/readyz"]
```

Start the API again first (nginx refuses to start if it can't resolve `api`), apply the deep check, then stop the API:

```bash
docker compose -p dbg -f compose.yaml -f compose.deep.yaml up -d --wait
docker compose -p dbg stop api
```

After three failed checks, about 20 seconds:

```bash
docker compose -p dbg ps
docker inspect --format '{{.State.Health.Status}} {{.State.Health.FailingStreak}}' dbg-web-1
docker inspect --format '{{range .State.Health.Log}}{{.ExitCode}} {{.Output}}{{end}}' dbg-web-1
docker events --since 3m --until 0s --filter container=dbg-web-1 --filter event=health_status --format '{{.Action}}'
```

Now `web` is `(unhealthy)`, the newest health-log entries have exit code 1 and the output `wget: server returned error: HTTP/1.1 504 Gateway Time-out`, and the events show `health_status: healthy` then `health_status: unhealthy`. The container is still running: unhealthy doesn't mean stopped.

**Check.** You've finished if you saw a `healthy` proxy return 504, found the reason in its log, saw the API leave the network, reached the proxy's loopback from a sidecar, and turned the same failure into `unhealthy` by deepening the check.

**Clean up.**

```bash
docker compose -p dbg down
```

## In Lumen

Every long-running Lumen service has a healthcheck, and reading them against the ladder in Figure 15.2 shows exactly what Lumen's green statuses mean. All of this is in `compose.yaml`, `compose.prod.yaml` and the three Dockerfiles on the main branch.

- **proxy.** The UI image's `HEALTHCHECK` fetches `http://127.0.0.1:8080/healthz` with `wget`. In nginx that location is `return 200 "ok\n";` (`deploy/nginx/snippets/locations.conf`). It proves nginx is serving, and nothing about the APIs behind it: the lab's situation exactly.
- **reports.** The Reports image's `HEALTHCHECK` fetches `/healthz` and wants a 200. The view, `lumen_reports/lumen_core/health.py`, says what it is: plain `/healthz` is "liveness: the process is up and serving requests. Touches nothing." It's deliberately a plain Django view, so no authentication runs, and it's marked non-atomic, so even Django's per-request database transaction doesn't make the shallow probe depend on the database. A deeper route exists, `/healthz?deep=1`, which runs `SELECT 1` on the database and pings Redis and answers 503 naming the component that failed; but no healthcheck calls it. It's there for you to call when you're debugging.
- **reports in production.** `compose.prod.yaml` replaces the healthcheck with one that sends a `Host` header naming the public host, and its comment explains why: production's allowed hosts are only the public host, and the image's default probe sends `Host: 127.0.0.1`, "which production correctly rejects with 400". A healthcheck can fail because of configuration, not health. `reports-ingest` gets its own probe with `Host: reports-ingest`.
- **media.** The Media image's `HEALTHCHECK` fetches `/health`. That route, in `lumen_media/app/main.py`, returns a fixed JSON body (`status`, service name and version) and a correlation header. It checks neither the database nor object storage.
- **hl7.** A Python one-liner that opens a TCP connection to `127.0.0.1:6661` and closes it: the first rung. Its interval is 60 seconds, not 15, and the comment says why: "the listener logs two INFO lines per TCP connection, probes included." A probe has costs, here log noise.
- **postgres, redis, minio.** `pg_isready` over TCP to `127.0.0.1` (the comment explains that a socket probe would report healthy while the image's temporary init-time server was still running), `redis-cli ping` piped to `grep -q PONG`, and `mc ready local`.

So a fully green Lumen stack means: every process is up, and the data services answer their own pings. It doesn't mean Reports can reach PostgreSQL, or that Media can serve an image fast. Chapter 3 told the story of imaging tests where frames took seconds to appear, because Media was creating a new storage client for every frame on a single CPU. Media's healthcheck had no way to notice: `/health` touches neither storage nor the database, so it kept answering immediately while the real work was slow. A green status was never going to find that; real requests, logs and resource numbers had to. Chapter 16 follows that trail to the fix.

The day-to-day commands are the lab's, with Lumen's names: `docker compose logs --since 10m -t reports media` for the two APIs side by side; `docker compose exec reports python manage.py check` inside the running API; `docker compose run --rm db-init` to re-run the one-shot database job (Chapter 8), which its own comment in `compose.yaml` recommends after any migration; and a sidecar such as `docker run --rm --network container:lumen-compose-media-1 alpine:3.20.3 wget -qO- http://127.0.0.1:8000/health` to probe Media from its own network namespace, since Media publishes no port outside the development layer.

## How it fails

- **"Everything is healthy, and it doesn't work."** The healthchecks are shallow. Make a real request (or call the readiness route) and read the logs of each hop with `-t` to see where it stops.
- **A 502 or 504 from the proxy after a backend restarted.** nginx resolved the backend's name once, at start, and the new container has a new IP. `docker compose logs proxy` shows the old address. Restart the proxy, or configure nginx to re-resolve through Docker's DNS (`resolver 127.0.0.11` with the upstream in a variable).
- **`exec` says `executable file not found`.** The image has no shell or no such tool. Use a sidecar with `--network container:<name>`, or `run` with a different image.
- **`run` started half the stack.** It starts dependencies by default. Add `--no-deps`.
- **`run` can't be reached on its port.** It doesn't publish the service's ports. Add `--service-ports`.
- **A container says `unhealthy` and nothing restarts it.** Restart policies react to the process exiting; the engine just keeps reporting the status. Fix the cause, or make the process exit when it can't work.
- **`starting` forever, then `unhealthy`, but the service works when you try it.** The check itself is wrong: a missing `Host` header, a tool that isn't in the image, or a URL that doesn't exist. `docker inspect --format '{{json .State.Health}}'` shows the command's own output.
- **`docker compose up --wait` returned, and the service wasn't ready.** It has no healthcheck, so "running" was enough.
- **A container restarts in a loop and the logs are empty.** It died before printing. `docker inspect --format '{{.State.ExitCode}} {{.State.OOMKilled}}'` and `docker events --filter event=die` show how it exited each time.

## Evidence

```bash
docker compose logs --since 10m --tail 100 -t <svc> [<svc>...]       # recent output, timestamped
docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' <ctr>
docker inspect --format '{{json .State.Health}}' <ctr>                # the healthcheck's recent results
docker events --since 30m --until 0s --filter label=com.docker.compose.project=<p>
docker stats --no-stream                                              # CPU, memory against limit, PIDs
docker compose top <svc>                                              # processes inside
docker compose port <svc> <port>                                      # where it is published
docker network inspect -f '{{range .Containers}}{{.Name}} {{.IPv4Address}} {{end}}' <net>
docker run --rm --network container:<ctr> alpine:3.20.3 wget -qO- http://127.0.0.1:<port>/
```

## Workbook

1. A proxy's healthcheck fetches a static `/healthz` route, and `docker compose ps` says it's healthy while its pages return 502. Name two commands that would show you why, and what each would show.
2. What's the difference between `docker compose exec api sh` and `docker compose run api sh`? Give one situation where only `run` will do.
3. Your API image has no shell and no HTTP client. How do you fetch `http://127.0.0.1:8000/health` from inside the API's network namespace?
4. Why might you keep a container's healthcheck shallow even when a deeper readiness route exists?
5. A healthcheck works in development and reports `unhealthy` in production, but the service answers real requests. What would you look at first?

## Answers

1. `docker compose logs proxy` shows nginx's own error lines: which upstream address it tried and why it failed. `docker network inspect` (or `docker compose ps`) shows whether the backend is on the network at all, and `docker inspect --format '{{json .State.Health}}'` shows that the passing check never touches the backend (What a healthcheck proves; lab steps 2-4).
2. `exec` runs a new process inside the existing, running container; `run` creates a new container from the service definition, without its ports and with its dependencies unless you say otherwise. Only `run` works when the service's container keeps crashing, or for a one-off job such as a migration (exec and run).
3. Run a sidecar in its network namespace: `docker run --rm --network container:<api-container> alpine:3.20.3 wget -qO- http://127.0.0.1:8000/health`. The sidecar's loopback is the API's, and it brings its own tools (A debug sidecar).
4. A deep check makes every container's health depend on its dependencies, so one slow database turns many containers unhealthy at once and stalls anything waiting on `service_healthy`. A cheap liveness check plus a readiness route you call on demand keeps start-up ordering simple and the diagnosis available (What a healthcheck proves; In Lumen, reports).
5. The check's own output, with `docker inspect --format '{{json .State.Health}}'`. A common cause is configuration that differs between environments, such as allowed hosts rejecting the probe's `Host` header with a 400, exactly what Lumen's production layer had to work around (In Lumen; How it fails).

<p class="sources">Sources: Docker Docs: docker compose logs (-f, --tail default all, --since, --until, -t), docker compose exec (equivalent of docker exec, TTY by default, -T), docker compose run (no service ports unless --service-ports, starts linked services unless --no-deps, --rm), docker compose up (--wait: running or healthy), docker compose top and port, docker system events (filters, health_status, last 256 events), docker container stats, docker container inspect, docker network inspect; Engine networking overview (container: network mode, unsupported flags such as --publish; embedded DNS server at 127.0.0.11); Compose file reference, Container specification (network_mode service: and container:) and Workload specification (healthcheck test forms, NONE, disable); Dockerfile reference, HEALTHCHECK (starting/healthy/unhealthy, defaults, first 4096 bytes of output kept, exit codes); Start containers automatically (restart policies defined by exit and stop); behaviour observed with nginx 1.27 on Docker Engine 24.0.5 and Compose v2.20 (five health log entries, exec_* events per probe, 504 on a cached upstream address).</p>
