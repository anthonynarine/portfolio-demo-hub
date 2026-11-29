---
number: 8
slug: startup-order
title: Start-up order: depends_on, healthchecks and one-shot init containers
objective: Make a multi-service stack start in a safe order by combining depends_on conditions, healthchecks and one-shot init jobs, and diagnose a stack that hangs or refuses to start.
status: draft
---

## What you see

You run `docker compose up -d` on a stack with a database, and most days it works. Then one morning the API container starts, logs `connection refused` to the database, and exits, while the database is still printing `database system is ready to accept connections` a second later. Another time `up` sits on a line for a long while:

```text
 Container shop-db-1  Waiting
 Container shop-db-1  Healthy
 Container shop-migrate-1  Started
 Container shop-migrate-1  Waiting
 Container shop-migrate-1  Exited
 Container shop-api-1  Started
```

And on a bad day it stops with `service "migrate" didn't complete successfully: exit 1`, and the API never starts at all. `docker compose ps` doesn't even list the migrate container, because it isn't running; `docker compose ps -a` shows it as `Exited (1)`.

Each of those lines is Compose following an instruction in your file about *when* a container may start. This chapter shows the three tools that make start-up order something you can rely on: `depends_on` with a condition, a **healthcheck** that defines "ready", and **one-shot** containers that do a job and exit.

## Under the hood

### Started is not ready

Compose always starts and stops containers in dependency order. But the plain form of `depends_on` promises very little. Docker's start-up order guide puts it in one line: on startup, Compose "does not wait until a container is 'ready', only until it's running". A database container is *running* from the instant its entrypoint process starts, which is long before it accepts connections, and much longer before on a first start, when it has to create its data directory.

The short form only lists names:

```yaml
api:
  depends_on:
    - db
    - cache
```

It means: create and start `db` and `cache` before `api`, and stop and remove `api` before them. It does not mean "wait until the database answers". For that you need the long form and a condition.

### Three conditions

The long form gives each dependency a `condition`:

```yaml
api:
  depends_on:
    db:
      condition: service_healthy
    migrate:
      condition: service_completed_successfully
    cache:
      condition: service_started
```

<div class="pairs">
<div><span>service_started</span><p>The same as the short form: the dependency's container has been started.</p></div>
<div><span>service_healthy</span><p>The dependency's healthcheck reports <em>healthy</em> before the dependent starts. The dependency must have a healthcheck, from its image or from the compose file.</p></div>
<div><span>service_completed_successfully</span><p>The dependency must run to completion and exit with code 0 before the dependent starts. This is the condition for one-shot jobs.</p></div>
</div>

Two newer keys sit beside `condition`. `restart: true` (Compose 2.17 and later) restarts the dependent when the dependency is restarted or updated by an explicit Compose operation; the specification is clear that this excludes the runtime restarting a crashed container. `required: false` (Compose 2.20 and later) turns a missing or unstarted dependency into a warning instead of an error.

Note what conditions are: gates at start-up. Once `api` has started, Compose does not watch `db` for it. If the database later stops, the API keeps running and sees broken connections, so your application still needs to retry and reconnect. `depends_on` gets the first start right; it doesn't make a service resilient.

### Healthchecks: defining "ready"

A **healthcheck** is a command Docker runs inside the container on a schedule. Exit code 0 means healthy, 1 means unhealthy (2 is reserved). The container's health status starts as `starting`, becomes `healthy` after a passing check, and becomes `unhealthy` after the configured number of consecutive failures. You can set one in two places, with the same meaning and the same defaults:

```dockerfile
# In the Dockerfile: part of the image, so every user of the image gets it
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)"]
```

```yaml
# In the compose file: per service, and it overrides the image's
healthcheck:
  test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d shop"]
  interval: 5s
  timeout: 3s
  retries: 20
  start_period: 10s
```

| Key (compose) | Dockerfile option | Default | Meaning |
|---|---|---|---|
| `test` | `CMD ...` | none | The command. In compose, a list starting `CMD` (exec form), `CMD-SHELL` (run by `/bin/sh`), or `NONE` |
| `interval` | `--interval` | 30s | Time between checks; the first runs one interval after the container starts |
| `timeout` | `--timeout` | 30s | A check that runs longer counts as a failure and is killed |
| `retries` | `--retries` | 3 | Consecutive failures before the status becomes `unhealthy` |
| `start_period` | `--start-period` | 0s | Start-up grace: failures in this window don't count, but a success ends it |
| `start_interval` | `--start-interval` | 5s | How often to check during the start period |

`start_interval` is recent: the Dockerfile reference says it needs Docker Engine 25.0 or later, and the specification marks it as Compose 2.20.2. On an older engine leave it out.

Only the last `HEALTHCHECK` in a Dockerfile takes effect, and a healthcheck is inherited from the base image, including from an earlier stage you build `FROM` (Chapter 5). `HEALTHCHECK NONE` in the Dockerfile, or `disable: true` (or `test: ["NONE"]`) in the compose file, turns an inherited one off. Docker stores the last few results with their output; `docker inspect --format '{{json .State.Health}}' <container>` shows them, which is the first thing to read when a service is stuck at `Waiting`.

A good healthcheck tests what the dependents need, from inside the container, cheaply. For a web service that is usually a small health endpoint fetched over the loopback address. Remember that the command runs in the container's own filesystem: a `curl` check fails with "not found" in an image that doesn't contain `curl`.

### A trap: the database's private start-up server

The official PostgreSQL image does more than start PostgreSQL. On a first start with an empty data directory it runs `initdb`, then starts a **temporary** server so it can create the database and run any scripts in `/docker-entrypoint-initdb.d`, stops it, and only then starts the real server. The image's documentation says that this temporary server "listens only on the Unix socket", and the entrypoint script itself sets `listen_addresses=''` for it.

So `pg_isready` with no host, which checks over the Unix socket, can report the database ready while the temporary server is up, and a dependent can start, connect over TCP and be refused when that server stops. Checking over TCP, `pg_isready -h 127.0.0.1`, can only succeed once the real server listens on the network, which is what other containers need.

### One-shot containers

Some work must happen once, before the long-running services start: generating a development certificate, applying database migrations, creating storage buckets, seeding a demo tenant. You can put it in the application's entrypoint, but then every replica races to do it on every start, and a failure is mixed into the application's logs. The cleaner pattern is a separate **one-shot** service that does the job and exits:

```yaml
migrate:
  image: shop/api:dev
  command: ["python", "manage.py", "migrate"]
  depends_on:
    db:
      condition: service_healthy
  restart: "no"

api:
  image: shop/api:dev
  depends_on:
    migrate:
      condition: service_completed_successfully
```

`restart: "no"` is the default, but writing it says what the container is. Quote it: in YAML a bare `no` can be read as the boolean false. If the job exits non-zero, `up` stops with `service "migrate" didn't complete successfully: exit 1` and leaves the dependents created but not started. Write one-shot jobs to be **idempotent**, safe to run again on a database that already has the changes: `up` starts a finished job again each time it brings the stack up.

To run one by hand, use `docker compose run --rm <service>`. `run` starts a one-off container from the service's configuration, makes sure the services it depends on are running first (`--no-deps` skips that), does not publish the service's ports unless you add `--service-ports`, and with `--rm` removes the container when it exits, even if the service has a restart policy.

<figure class="diagram">
<svg viewBox="0 0 720 290" role="img" aria-label="A timeline: the database container starts, runs a socket-only temporary server, then the real server; the healthcheck over TCP turns healthy; the migrate job starts, exits 0; only then does the API start.">
<defs><marker id="dk08-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<line x1="120" y1="262" x2="700" y2="262" marker-end="url(#dk08-arrow)"/>
<text x="690" y="282" text-anchor="end" class="small muted">time</text>
<text x="20" y="62" class="bold">db</text>
<rect x="120" y="40" width="130" height="36" rx="4" class="box"/>
<text x="185" y="63" text-anchor="middle" class="small">initdb</text>
<rect x="250" y="40" width="150" height="36" rx="4" class="box dashed"/>
<text x="325" y="63" text-anchor="middle" class="small">temp server: socket only</text>
<rect x="400" y="40" width="300" height="36" rx="4" class="box"/>
<text x="550" y="63" text-anchor="middle" class="small">real server: listens on TCP :5432</text>
<text x="20" y="122" class="bold">health</text>
<rect x="120" y="100" width="300" height="36" rx="4" class="box"/>
<text x="270" y="123" text-anchor="middle" class="small">starting · TCP probe fails</text>
<rect x="420" y="100" width="280" height="36" rx="4" class="box accent"/>
<text x="560" y="123" text-anchor="middle" class="small">healthy</text>
<text x="20" y="182" class="bold">migrate</text>
<rect x="430" y="160" width="130" height="36" rx="4" class="box"/>
<text x="495" y="183" text-anchor="middle" class="small">runs · exit 0</text>
<text x="20" y="242" class="bold">api</text>
<rect x="570" y="220" width="130" height="30" rx="4" class="box"/>
<text x="635" y="240" text-anchor="middle" class="small">started</text>
<line x1="430" y1="136" x2="440" y2="158" marker-end="url(#dk08-arrow)"/>
<text x="370" y="154" text-anchor="middle" class="small">service_healthy</text>
<line x1="560" y1="196" x2="580" y2="218" marker-end="url(#dk08-arrow)"/>
<text x="470" y="216" text-anchor="middle" class="small">completed_successfully</text>
</svg>
<figcaption>Figure 8.1 — A healthcheck over TCP stays failing through the database's socket-only start-up server; the migrate job starts only once the database is healthy, and the API only after the job exits 0.</figcaption>
</figure>

### Restart policies

The `restart` key tells the engine what to do when a container stops on its own. The values are the engine's restart policies:

<div class="pairs">
<div><span>"no"</span><p>The default: never restart. Right for one-shot jobs.</p></div>
<div><span>on-failure[:N]</span><p>Restart only if it exits with a non-zero code, at most N times if N is given.</p></div>
<div><span>always</span><p>Always restart it when it stops. If you stop it by hand, it comes back when the daemon restarts.</p></div>
<div><span>unless-stopped</span><p>Like <code>always</code>, but a container you stopped stays stopped when the daemon restarts. The usual choice for long-running services.</p></div>
</div>

Two details from the engine documentation are worth knowing. A policy takes effect only after the container has started successfully, which means staying up for at least ten seconds, so a container that crashes instantly isn't restarted in a tight loop. And restart policies react to the container *stopping*, not to its health status: an `unhealthy` container that is still running is not restarted by them. Health gates start-up (through `depends_on`) and tells you something is wrong; it doesn't heal anything by itself.

## Lab

You need Docker with Compose v2 and two pinned images, `postgres:16.4-alpine` and `alpine:3.20.3`. The database password below is a throwaway for this lab only. Work in an empty folder.

**1. Write a stack with a gate at each step.** Save as `compose.yaml`:

```yaml
name: dk-ch08

services:
  db:
    image: postgres:16.4-alpine
    environment:
      POSTGRES_PASSWORD: lab-only-password
      POSTGRES_DB: shop
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d shop"]
      interval: 2s
      timeout: 3s
      retries: 30
      start_period: 5s
    restart: unless-stopped

  db-init:
    image: postgres:16.4-alpine
    environment:
      PGHOST: db
      PGUSER: postgres
      PGPASSWORD: lab-only-password
      PGDATABASE: shop
    command:
      - psql
      - -v
      - ON_ERROR_STOP=1
      - -c
      - CREATE TABLE IF NOT EXISTS items (id int PRIMARY KEY, name text);
    depends_on:
      db:
        condition: service_healthy
    restart: "no"

  app:
    image: alpine:3.20.3
    command: ["sleep", "3600"]
    depends_on:
      db-init:
        condition: service_completed_successfully
    restart: unless-stopped
```

The init job reuses the database image only because it contains `psql`; it connects to `db` over the network like any client.

**2. Watch the order.**

```bash
docker compose up -d
```

The output shows `dk-ch08-db-1  Waiting`, then `Healthy`, then `dk-ch08-db-init-1  Started`, `Waiting`, `Exited`, and only then `dk-ch08-app-1  Started`.

**3. Read the evidence.**

```bash
docker compose ps
docker compose ps -a
docker compose logs db-init
docker inspect --format '{{.State.Health.Status}}' dk-ch08-db-1
docker inspect --format '{{json .State.Health.Log}}' dk-ch08-db-1
```

`ps` lists `db` as `(healthy)` and `app` as `Up`, but not `db-init`; `ps -a` adds it as `Exited (0)`. Its log says `CREATE TABLE`. The health log holds the last probes with their output, `127.0.0.1:5432 - accepting connections`.

**4. Re-run the job by hand.**

```bash
docker compose run --rm db-init
```

It prints that `db` is already running, then `NOTICE:  relation "items" already exists, skipping` and `CREATE TABLE`, and the container disappears afterwards. That is idempotence: running the job twice did no harm.

**5. Break the job and watch the gate hold.** Remove the app, then change the SQL in `db-init` to something invalid, such as `CREATE TABLE broken (;`, and start again:

```bash
docker compose rm -sf app
docker compose up -d; echo "exit code $?"
docker compose ps -a
```

`up` ends with `service "db-init" didn't complete successfully: exit 1` and an exit code of 1. `ps -a` shows `db-init` as `Exited (1)` and `app` as `Created`: Compose made the container but refused to start it. `docker compose logs db-init` shows the `syntax error`. Put the correct SQL back.

**Check.** You've finished if you saw `app` start only after `db-init` exited 0, `run --rm` re-ran the job harmlessly, and a failing job left `app` in `Created`.

**Clean up.**

```bash
docker compose down -v
docker ps -a --filter name=dk-ch08     # prints only the header line
```

`-v` here also removes the database's data, which is what you want for a lab and almost never what you want otherwise: Chapter 9 explains why.

## In Lumen

Lumen's base compose file chains every one of these tools (Figure 8.2).

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="Lumen's start-up graph in three columns: pg-certs completes before postgres, which must be healthy before db-init; minio must be healthy before minio-init; reports waits for db-init and minio-init to complete and redis to be healthy; media waits for db-init and minio-init; the proxy waits for reports to be healthy.">
<defs><marker id="dk08-dep" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="80" y="22" text-anchor="middle" class="small muted">first</text>
<text x="330" y="22" text-anchor="middle" class="small muted">then</text>
<text x="570" y="22" text-anchor="middle" class="small muted">last</text>
<rect x="20" y="40" width="120" height="44" rx="4" class="box dashed"/>
<text x="80" y="67" text-anchor="middle">pg-certs</text>
<rect x="20" y="130" width="120" height="44" rx="4" class="box"/>
<text x="80" y="157" text-anchor="middle">postgres</text>
<rect x="20" y="220" width="120" height="44" rx="4" class="box"/>
<text x="80" y="247" text-anchor="middle">minio</text>
<rect x="270" y="130" width="120" height="44" rx="4" class="box dashed"/>
<text x="330" y="157" text-anchor="middle">db-init</text>
<rect x="270" y="220" width="120" height="44" rx="4" class="box dashed"/>
<text x="330" y="247" text-anchor="middle">minio-init</text>
<rect x="270" y="40" width="120" height="44" rx="4" class="box"/>
<text x="330" y="67" text-anchor="middle">redis</text>
<rect x="500" y="40" width="140" height="44" rx="4" class="box accent"/>
<text x="570" y="67" text-anchor="middle">reports</text>
<rect x="500" y="130" width="140" height="44" rx="4" class="box"/>
<text x="570" y="157" text-anchor="middle">media</text>
<rect x="500" y="220" width="140" height="44" rx="4" class="box"/>
<text x="570" y="247" text-anchor="middle">proxy</text>
<line x1="80" y1="84" x2="80" y2="128" marker-end="url(#dk08-dep)"/>
<text x="88" y="110" class="small">completed</text>
<line x1="140" y1="152" x2="268" y2="152" marker-end="url(#dk08-dep)"/>
<text x="204" y="144" text-anchor="middle" class="small">healthy</text>
<line x1="140" y1="242" x2="268" y2="242" marker-end="url(#dk08-dep)"/>
<text x="204" y="234" text-anchor="middle" class="small">healthy</text>
<line x1="390" y1="62" x2="498" y2="62" marker-end="url(#dk08-dep)"/>
<text x="444" y="54" text-anchor="middle" class="small">healthy</text>
<line x1="390" y1="144" x2="498" y2="74" marker-end="url(#dk08-dep)"/>
<line x1="390" y1="152" x2="498" y2="152" marker-end="url(#dk08-dep)"/>
<text x="444" y="168" text-anchor="middle" class="small">completed</text>
<line x1="390" y1="232" x2="498" y2="80" marker-end="url(#dk08-dep)" class="dashed"/>
<line x1="390" y1="236" x2="498" y2="162" marker-end="url(#dk08-dep)" class="dashed"/>
<line x1="640" y1="62" x2="665" y2="62"/>
<line x1="665" y1="62" x2="665" y2="242"/>
<line x1="665" y1="242" x2="642" y2="242" marker-end="url(#dk08-dep)"/>
<text x="670" y="156" class="small">healthy</text>
<text x="330" y="290" text-anchor="middle" class="small muted">dashed boxes: one-shot jobs · dashed arrows: minio-init completed</text>
</svg>
<figcaption>Figure 8.2 — Lumen's start-up graph. Dashed boxes are one-shot jobs gated by service_completed_successfully; the proxy starts only once the Reports API's own image healthcheck reports healthy.</figcaption>
</figure>

- **`pg-certs` → `postgres`.** A one-shot job (`restart: "no"`, `network_mode: none`) generates PostgreSQL's development TLS certificate into a volume, keeping an existing one. `postgres` depends on it with `service_completed_successfully`, because the server is started with `ssl=on` and would fail without the files.
- **`postgres` healthy over TCP.** Its healthcheck is `pg_isready -h 127.0.0.1 -U postgres -d lumen` every 5 seconds, 20 retries, with the comment: "Over TCP, not the socket: the image's temporary init-time server listens on the socket only, so a socket probe would report healthy before init has finished." That is the trap from Under the hood, caught in the file.
- **`db-init` → the APIs.** `db-init` waits for `postgres` to be healthy, then creates the database roles, runs the Reports API's migrations as a migrator role, applies the Media API's schema, enables row-level security and applies runtime grants, and verifies the result, exiting non-zero on any mismatch. Its script calls itself "the ONLY supported way to migrate" and idempotent. `reports` and `media` both depend on it with `service_completed_successfully`, so neither API ever starts against a half-migrated database.
- **`minio` → `minio-init`.** Object storage has a healthcheck (`mc ready local`); `minio-init` waits for it, creates the buckets and one least-privilege service account per bucket, and exits. Both APIs wait for it to complete.
- **`redis`** has its own healthcheck (a `ping` that must answer `PONG`), and `reports` waits for it to be healthy.
- **`proxy` waits for `reports` to be healthy**, and the compose file gives `reports` no healthcheck. The health comes from its image: the runtime stage of the Reports Dockerfile ends with `HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3`, fetching `/healthz` on `127.0.0.1:8000` with Python's standard library, since the image has no `curl`. The Media and UI images have their own `HEALTHCHECK`s in the same style.
- **An inherited healthcheck switched off.** The `db-init` image is built from a stage that starts `FROM runtime`, so it would inherit that HTTP healthcheck for a server it never runs. Its stage sets `HEALTHCHECK NONE`.
- **An interval chosen for the logs.** The optional HL7 listener's compose healthcheck opens a TCP connection every 60 seconds, not 15, with `start_period: 15s`; the comment explains that the listener logs two lines per connection, probes included.

Every long-running service has `restart: unless-stopped`; every job has `restart: "no"`. And the comment above `db-init` is the operational rule: re-run it after any migration, with

```bash
docker compose run --rm db-init
```

A plain `up` does start the job again, but only as one step of bringing the whole stack up. `run --rm` runs exactly that job against the database that is already running, leaves every other container alone, and removes itself afterwards, which is what you want right after adding a migration, before the new API code serves requests.

## How it fails

- **The API starts and can't connect, intermittently.** It depends on the database with the short form or `service_started`. Add a healthcheck to the database and use `service_healthy`, and still make the API retry its connection.
- **`up` hangs at `Waiting`, then reports the dependency unhealthy.** The healthcheck never passes. Read `docker inspect --format '{{json .State.Health}}'`: a missing tool in the image (`curl: not found`), a check against the wrong port or host, or a too-short `start_period` on a slow first start.
- **`dependency failed to start: container shop-db-1 has no healthcheck configured`.** `service_healthy` points at a service whose image and compose file define no healthcheck. Add one.
- **`service "migrate" didn't complete successfully: exit 1`.** The one-shot job failed; its logs (`docker compose logs migrate`) say why. The dependents stay `Created` until it succeeds.
- **A job runs twice and breaks things.** It wasn't idempotent. Use `IF NOT EXISTS`, check-before-create, or the migration tool's own bookkeeping.
- **Healthy, yet the dependents see errors.** Health was checked at start-up and the dependency failed later, or the check tests too little (a process is up but can't serve). Chapter 15 covers "healthy but broken".
- **A crashed container comes back by itself and an unhealthy one doesn't.** Restart policies react to exits, not to health.

## Evidence

```bash
docker compose up -d                                   # Waiting / Healthy / Exited lines show the gates
docker compose ps -a                                   # includes finished jobs and their exit codes
docker compose logs <job>                              # why a one-shot job failed
docker inspect --format '{{.State.Health.Status}}' <container>
docker inspect --format '{{json .State.Health}}' <container>   # last probes, exit codes, output
docker image inspect --format '{{json .Config.Healthcheck}}' <image>   # a healthcheck baked into the image
docker compose run --rm <job>                          # re-run a one-shot job on demand
```

## Workbook

1. Your API has `depends_on: [db]` and still fails to connect on a fresh start. What does the short form guarantee, and what do you change?
2. A database healthcheck runs `pg_isready -U postgres` with no `-h`. Why can it report ready too early on the very first start?
3. A service's compose file has no `healthcheck`, yet another service depends on it with `service_healthy` and starts fine. Where does its health come from?
4. After you add a migration, the new API code starts and fails because a column is missing. Your migrate job is a one-shot service that already ran once. What command do you run, and what property must the job have for that to be safe?
5. A container is `unhealthy` but its restart policy is `unless-stopped`. Will Docker restart it?

## Answers

1. The short form only guarantees that `db` is started before the API, not that it accepts connections; Compose waits for "running", not "ready". Give the database a healthcheck and depend on it with `condition: service_healthy`, and keep a retry in the API for later failures (Started is not ready; Three conditions).
2. Without `-h`, `pg_isready` checks over the Unix socket. On a first start the image runs a temporary server that listens only on the socket while it initializes, so the probe can pass before the real server listens on TCP, which is what other containers use. Probe `127.0.0.1` instead (A trap; Figure 8.1).
3. From the image: a `HEALTHCHECK` instruction in its Dockerfile (possibly inherited from a base image or an earlier stage) applies to every container started from it. `docker image inspect --format '{{json .Config.Healthcheck}}'` shows it (Healthchecks: defining "ready"; In Lumen).
4. `docker compose run --rm migrate` (with the new image), before the new API code serves requests. The job must be idempotent, so that running it on a database that already has earlier migrations applies only what is new (One-shot containers; lab step 4).
5. No. Restart policies react to a container stopping; an unhealthy container that is still running isn't restarted by them. The health status is information and a start-up gate, not a repair mechanism (Restart policies).

<p class="sources">Sources: Docker Docs: Control startup and shutdown order in Compose (does not wait for ready, service_healthy, service_completed_successfully, restart: true), Dockerfile reference HEALTHCHECK (options and defaults, start-interval needs Engine 25.0, exit codes, statuses, last instruction wins, NONE disables an inherited check), Start containers automatically (restart policies, the 10-second rule, manual stops), docker compose run and docker compose ps CLI references (--rm, --no-deps, --service-ports, -a); Compose Specification (github.com/compose-spec/compose-spec): depends_on short and long syntax, condition values, restart (Compose 2.17) and required (Compose 2.20), healthcheck (test forms, disable, overriding the image, start_interval in Compose 2.20.2), restart values; Docker Hub official postgres image documentation (initialization scripts, temporary server listens only on the Unix socket) and its docker-entrypoint.sh (listen_addresses='' for the temporary server).</p>
