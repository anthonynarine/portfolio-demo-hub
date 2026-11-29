---
number: 19
slug: rebuild-and-prove
title: Rebuild the stack from scratch and prove it works
objective: Build a small multi-service stack from an empty directory with every technique in the book, tear it down completely, rebuild it, and prove each property with evidence rather than by looking at it.
status: draft
---

## What you see

At the end of most tutorials, you run `docker compose up`, open a browser, see a page, and call it done. The page proves one thing: that one request worked once. It doesn't prove the database came up before the API, that the init job ran, that your data would survive a restart, that the password isn't sitting in `docker inspect` for anyone who can run it, or that the database isn't listening on the café Wi-Fi.

This capstone builds a stack you can reason about completely, because you write every file in it, starting from an empty directory. Then you delete everything, containers, network, volume, and build it again from nothing. A stack that can be rebuilt from its files, and checked from the command line, is one you can trust on another machine.

## Under the hood

### The stack

Four services, in the shape every earlier chapter used (Figure 19.1):

<div class="pairs">
<div><span>proxy</span><p><code>nginx:1.27.2-alpine</code>, the single front door (Chapter 12). The only service that publishes a port, and only on <code>127.0.0.1</code>. Answers its own <code>/healthz</code> and forwards everything else to the API.</p></div>
<div><span>api</span><p>Your own image, built in two stages from <code>python:3.12.7-slim</code> (Chapter 5): a test stage that runs the unit tests, and a runtime stage that copies only the app and runs as a non-root user. Standard library only, so the build downloads nothing beyond the base image. It speaks the Redis protocol directly over a socket.</p></div>
<div><span>redis</span><p><code>redis:7.4.1-alpine</code>, the stateful service. Its password comes from a secret file (Chapter 10), it keeps its data in a named volume with append-only persistence (Chapter 9), and it has a healthcheck that authenticates (Chapter 8).</p></div>
<div><span>redis-init</span><p>A one-shot job from the same image that seeds a value once Redis is healthy, and then exits 0. The API waits for it to <em>complete</em>, not just to start (Chapter 8).</p></div>
</div>

<figure class="diagram">
<svg viewBox="0 0 720 320" role="img" aria-label="The capstone stack: the laptop reaches only the proxy on 127.0.0.1 port 18519; the proxy forwards HTTP to the api on port 8000; the api and the init job talk to redis on 6379 with a password read from a secret file; redis keeps its data in a named volume.">
<defs><marker id="dk19-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="110" width="110" height="56" rx="4" class="box"/>
<text x="75" y="136" text-anchor="middle" class="bold">laptop</text>
<text x="75" y="154" text-anchor="middle" class="small muted">curl, browser</text>
<rect x="160" y="30" width="540" height="270" rx="6" class="box"/>
<text x="180" y="52" class="bold">project network dk-ch19_default (no other host ports)</text>
<rect x="190" y="110" width="120" height="56" rx="4" class="box accent"/>
<text x="250" y="136" text-anchor="middle" class="bold">proxy</text>
<text x="250" y="154" text-anchor="middle" class="small muted">nginx :80</text>
<rect x="360" y="110" width="120" height="56" rx="4" class="box"/>
<text x="420" y="136" text-anchor="middle" class="bold">api</text>
<text x="420" y="154" text-anchor="middle" class="small muted">uid 10001 :8000</text>
<rect x="540" y="110" width="140" height="56" rx="4" class="box"/>
<text x="610" y="136" text-anchor="middle" class="bold">redis</text>
<text x="610" y="154" text-anchor="middle" class="small muted">:6379, appendonly</text>
<rect x="540" y="220" width="140" height="56" rx="4" class="box dashed"/>
<text x="610" y="246" text-anchor="middle" class="bold">redis-init</text>
<text x="610" y="264" text-anchor="middle" class="small muted">one-shot, exits 0</text>
<rect x="360" y="220" width="140" height="56" rx="4" class="box"/>
<text x="430" y="246" text-anchor="middle">volume redis_data</text>
<text x="430" y="264" text-anchor="middle" class="small muted">/data</text>
<rect x="360" y="60" width="320" height="34" rx="4" class="box"/>
<text x="520" y="82" text-anchor="middle" class="small">secret file → /run/secrets/redis_password</text>
<line x1="130" y1="138" x2="188" y2="138" marker-end="url(#dk19-arrow)"/>
<text x="160" y="102" text-anchor="middle" class="small">127.0.0.1:18519</text>
<line x1="310" y1="138" x2="358" y2="138" marker-end="url(#dk19-arrow)"/>
<text x="334" y="128" text-anchor="middle" class="small">HTTP</text>
<line x1="480" y1="138" x2="538" y2="138" marker-end="url(#dk19-arrow)"/>
<text x="509" y="128" text-anchor="middle" class="small">RESP</text>
<line x1="610" y1="220" x2="610" y2="168" marker-end="url(#dk19-arrow)"/>
<text x="650" y="200" text-anchor="middle" class="small">SET</text>
<line x1="540" y1="160" x2="502" y2="236" marker-end="url(#dk19-arrow)"/>
<text x="540" y="200" text-anchor="end" class="small">writes</text>
</svg>
<figcaption>Figure 19.1 — The capstone stack: one published port on the loopback address, everything else on the project network, a secret file shared by the three services that need it, and one named volume.</figcaption>
</figure>

### The start-up chain and the two kinds of down

Compose starts the services in the order the `depends_on` conditions demand (Figure 19.2): Redis must be **healthy** before the init job starts; the init job must have **completed successfully** before the API starts; the API must be **healthy** before the proxy starts. `docker compose up --wait` doesn't return until every service is running and healthy, which makes it a script-friendly "the stack is up" signal.

Tearing down has two strengths, and the evidence depends on knowing which one you used. `docker compose down` removes the containers and the network but keeps named volumes, so the data comes back on the next `up`. `docker compose down -v` also removes the named volumes declared in the file, and with them the data (Chapter 9). Restarting a single container keeps its writable layer and its volume.

<figure class="diagram">
<svg viewBox="0 0 720 280" role="img" aria-label="Start-up order: redis becomes healthy, then redis-init runs and exits 0, then the api becomes healthy, then the proxy starts; down keeps the redis_data volume, down -v deletes it.">
<defs><marker id="dk19-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="140" height="50" rx="4" class="box"/>
<text x="90" y="70" text-anchor="middle">redis</text>
<rect x="200" y="40" width="140" height="50" rx="4" class="box dashed"/>
<text x="270" y="70" text-anchor="middle">redis-init</text>
<rect x="380" y="40" width="140" height="50" rx="4" class="box"/>
<text x="450" y="70" text-anchor="middle">api</text>
<rect x="560" y="40" width="140" height="50" rx="4" class="box accent"/>
<text x="630" y="70" text-anchor="middle">proxy</text>
<line x1="160" y1="65" x2="198" y2="65" marker-end="url(#dk19-arrow2)"/>
<line x1="340" y1="65" x2="378" y2="65" marker-end="url(#dk19-arrow2)"/>
<line x1="520" y1="65" x2="558" y2="65" marker-end="url(#dk19-arrow2)"/>
<text x="180" y="112" text-anchor="middle" class="small">healthy</text>
<text x="360" y="112" text-anchor="middle" class="small">completed (exit 0)</text>
<text x="540" y="112" text-anchor="middle" class="small">healthy</text>
<rect x="20" y="160" width="330" height="90" rx="4" class="box"/>
<text x="185" y="186" text-anchor="middle" class="bold">docker compose down</text>
<text x="185" y="208" text-anchor="middle" class="small">containers and network removed</text>
<text x="185" y="228" text-anchor="middle" class="small">redis_data kept → visits keep counting</text>
<rect x="370" y="160" width="330" height="90" rx="4" class="box"/>
<text x="535" y="186" text-anchor="middle" class="bold">docker compose down -v</text>
<text x="535" y="208" text-anchor="middle" class="small">also removes redis_data</text>
<text x="535" y="228" text-anchor="middle" class="small">next up starts from visit 1</text>
</svg>
<figcaption>Figure 19.2 — The depends_on chain decides start-up order (healthy, completed, healthy), and the two kinds of down decide whether the named volume, and the data in it, survive.</figcaption>
</figure>

### Evidence, not impressions

Each property you claim gets one command whose output proves it, and you record the output. That's the habit Chapter 15 built for debugging, turned into a checklist. The checklist at the end of the lab is the deliverable of this chapter: if a property has no command, you haven't proved it.

## Lab

You need Docker with Compose v2 and three pinned images, `python:3.12.7-slim`, `redis:7.4.1-alpine` and `nginx:1.27.2-alpine`; nothing is installed with pip or apk. `up --wait` needs a Compose version that has it (any recent v2 does). Synthetic data only. Start in an empty directory:

```bash
mkdir -p dk-ch19/api dk-ch19/proxy dk-ch19/secrets && cd dk-ch19
```

**1. The app.** `api/app.py`:

```python
import os, socket
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

REDIS_HOST = os.environ.get("REDIS_HOST", "redis")
PASSWORD_FILE = os.environ.get("REDIS_PASSWORD_FILE", "/run/secrets/redis_password")

def redis(*args):
    """Send one command to Redis over its plain-text protocol (RESP)."""
    password = open(PASSWORD_FILE).read().strip()
    def encode(*parts):
        out = f"*{len(parts)}\r\n"
        for p in parts:
            out += f"${len(p.encode())}\r\n{p}\r\n"
        return out.encode()
    with socket.create_connection((REDIS_HOST, 6379), timeout=3) as s:
        s.sendall(encode("AUTH", password) + encode(*args))
        f = s.makefile("rb")
        f.readline()                      # +OK from AUTH
        line = f.readline().decode().strip()
        if line.startswith("$"):         # bulk string: length line, then the value
            return f.readline().decode().strip() if line != "$-1" else None
        return line.lstrip(":+")

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/healthz":
            body = b"ok\n" if redis("PING") == "PONG" else b"no redis\n"
        else:
            body = f"{redis('GET', 'greeting')}, visit {redis('INCR', 'visits')}\n".encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, fmt, *args):
        print(f"{self.command} {self.path.split('?')[0]}", flush=True)

ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
```

The log line prints the method and the path *without* its query string, Chapter 18's rule. `api/test_app.py`:

```python
import unittest, app

class Smoke(unittest.TestCase):
    def test_handler_exists(self):
        self.assertTrue(hasattr(app.Handler, "do_GET"))

if __name__ == "__main__":
    unittest.main()
```

**2. A multi-stage image and its `.dockerignore`.** `api/Dockerfile`:

```dockerfile
FROM python:3.12.7-slim AS test
WORKDIR /src
COPY app.py test_app.py ./
RUN python -c "import ast,sys; ast.parse(open('app.py').read())" \
 && python -m unittest -v test_app

FROM python:3.12.7-slim AS runtime
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY --from=test /src/app.py ./
USER 10001:10001
EXPOSE 8000
CMD ["python", "app.py"]
```

Because the runtime stage copies from the test stage, the tests must pass for the image to build, and the test file never reaches the runtime image. `api/.dockerignore`:

```text
__pycache__/
*.pyc
.env
```

**3. The proxy.** `proxy/default.conf`:

```nginx
server {
    listen 80;
    location = /healthz { return 200 "proxy ok\n"; }
    location / {
        proxy_pass http://api:8000;
        proxy_set_header Host $host;
    }
}
```

**4. The secret.**

```bash
openssl rand -hex 24 > secrets/redis_password.txt
chmod 600 secrets/redis_password.txt
```

Compose delivers a file secret by bind-mounting that single file at `/run/secrets/<name>`, so the file's own permissions apply inside the container. On Docker Desktop, mode 600 works for the container users in this lab; on a Linux host, the file must be readable by the container's user (UID 999 for Redis, 10001 for the API), for example with `chmod 644` for this lab only. Never commit this directory.

**5. The compose file.** `compose.yaml`:

```yaml
name: dk-ch19

services:
  redis:
    image: redis:7.4.1-alpine
    user: "999:1000"
    command:
      - sh
      - -c
      - 'printf "requirepass %s\nappendonly yes\ndir /data\n" "$$(cat /run/secrets/redis_password)" > /tmp/redis.conf && exec redis-server /tmp/redis.conf'
    secrets: [redis_password]
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD-SHELL", 'REDISCLI_AUTH="$$(cat /run/secrets/redis_password)" redis-cli ping | grep -q PONG']
      interval: 3s
      timeout: 3s
      retries: 20
    restart: unless-stopped

  redis-init:
    image: redis:7.4.1-alpine
    user: "999:1000"
    command:
      - sh
      - -c
      - 'REDISCLI_AUTH="$$(cat /run/secrets/redis_password)" redis-cli -h redis SET greeting hello'
    secrets: [redis_password]
    depends_on:
      redis:
        condition: service_healthy
    restart: "no"

  api:
    build:
      context: ./api
      target: runtime
    image: dk-ch19/api:1.0.0
    secrets: [redis_password]
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=3).status == 200 else 1)"]
      interval: 5s
      timeout: 4s
      retries: 10
    depends_on:
      redis-init:
        condition: service_completed_successfully
    restart: unless-stopped

  proxy:
    image: nginx:1.27.2-alpine
    volumes:
      - ./proxy/default.conf:/etc/nginx/conf.d/default.conf:ro
    ports:
      - "127.0.0.1:18519:80"
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1/healthz"]
      interval: 5s
      timeout: 3s
      retries: 10
    depends_on:
      api:
        condition: service_healthy
    restart: unless-stopped

secrets:
  redis_password:
    file: ./secrets/redis_password.txt

volumes:
  redis_data:
```

Three details worth a second look. The password goes into Redis's config file inside the container, never onto the command line, where `ps` would show it. `$$` is how you write a literal `$` in a compose file, so the shell in the container, not Compose, expands it (Chapter 10). And the API's healthcheck checks the dependency too: `/healthz` answers `ok` only if Redis answers `PONG`.

**6. A development layer.** `compose.override.yaml`, loaded automatically by `docker compose` (Chapter 11):

```yaml
services:
  api:
    ports:
      - "127.0.0.1:18520:8000"
    volumes:
      - ./api/app.py:/app/app.py:ro
```

It publishes the API directly for debugging and bind-mounts the source over the copy in the image. For the production-shaped checks below, run with `-f compose.yaml` only.

**7. Build, start, and wait.**

```bash
docker compose -f compose.yaml build
docker compose -f compose.yaml up -d --wait
curl -s http://127.0.0.1:18519/
curl -s http://127.0.0.1:18519/
```

The build log shows the test stage running `test_handler_exists ... ok`. `up --wait` returns once Redis, the API and the proxy are healthy, and the two requests print `hello, visit 1` and `hello, visit 2`: `hello` was written by the init job, the count by the API.

**8. Collect the evidence.** Run each command and keep its output; together they are the proof.

```bash
# E1: every long-running container is healthy; the init job exited 0
docker compose -f compose.yaml ps -a
docker inspect --format '{{.State.ExitCode}}' dk-ch19-redis-init-1

# E2: only the proxy publishes a port, and only on 127.0.0.1
docker inspect --format '{{.Name}} {{json .NetworkSettings.Ports}}' $(docker compose -f compose.yaml ps -aq)

# E3: the secret's value is in neither the container config nor the image history
P=$(cat secrets/redis_password.txt)
for c in $(docker compose -f compose.yaml ps -aq); do docker inspect "$c" | grep -c "$P"; done
docker history --no-trunc dk-ch19/api:1.0.0 | grep -c "$P"

# E4: the API runs as a non-root user, and the test file isn't in the runtime image
docker inspect --format 'user={{.Config.User}}' dk-ch19-api-1
docker run --rm dk-ch19/api:1.0.0 ls /app

# E5: data survives a restart and a plain down
docker compose -f compose.yaml restart redis
docker compose -f compose.yaml up -d --wait
curl -s http://127.0.0.1:18519/            # hello, visit 3
docker compose -f compose.yaml down
docker compose -f compose.yaml up -d --wait
curl -s http://127.0.0.1:18519/            # hello, visit 4
```

What you should see: in E1, `redis`, `api` and `proxy` with `(healthy)` and `redis-init` as `Exited (0)`, and exit code `0`. In E2, `{"80/tcp":[{"HostIp":"127.0.0.1","HostPort":"18519"}]}` for the proxy, `{"6379/tcp":null}` for Redis (exposed by its image, not published) and `{}` for the API and the init job. In E3, a `0` for every container and for the history: the secret appears only as a mounted file, which `docker inspect` lists by path, never by content. In E4, `user=10001:10001`, and `ls` prints only `app.py`. In E5 the count carries on.

**9. Delete everything, and rebuild from nothing.**

```bash
docker compose -f compose.yaml down -v
docker image rm dk-ch19/api:1.0.0
docker volume ls --filter name=dk-ch19        # nothing
docker image ls dk-ch19/api                   # nothing
docker compose -f compose.yaml up -d --build --wait
curl -s http://127.0.0.1:18519/               # hello, visit 1
```

`down -v` removed the volume and `docker image rm` removed the image the project built (`down --rmi local` would not have: it skips images with a custom tag, and this one has `image: dk-ch19/api:1.0.0`), so this `up` rebuilt the image, recreated the volume, ran the init job again and started counting from 1. The whole stack came back from its files alone. Run step 8's E1 to E4 again: the evidence holds on the rebuilt stack.

**10. The development layer.**

```bash
docker compose up -d --wait
curl -s http://127.0.0.1:18520/
docker inspect --format '{{json .NetworkSettings.Ports}}' dk-ch19-api-1
```

With the override loaded, the API is also published on `127.0.0.1:18520`, which is exactly the difference E2 would now flag: a development convenience, not something the production-shaped file does.

**Check.** You've finished when you have recorded output for each of these:

| # | Property | Proof |
|---|---|---|
| 1 | Every long-running container healthy | `ps -a` shows `(healthy)` |
| 2 | Init completed | `redis-init` `Exited (0)`, exit code 0 |
| 3 | Data survives restart and `down` | the visit count keeps rising |
| 4 | Data does not survive `down -v` | the count restarts at 1 |
| 5 | Secret not in config or history | every `grep -c` prints 0 |
| 6 | Only the proxy publishes, on 127.0.0.1 | E2 output |
| 7 | Non-root, no test files in the runtime image | E4 output |
| 8 | Rebuildable from an empty state | step 9 |

**Clean up.**

```bash
docker compose down -v
docker image rm dk-ch19/api:1.0.0
cd .. && rm -rf dk-ch19
docker image rm python:3.12.7-slim redis:7.4.1-alpine nginx:1.27.2-alpine   # optional
```

## In Lumen

The same checklist applies to Lumen's own stack, described here from its compose files and deploy notes rather than run. Following the deploy notes, you generate the local secrets file once with the repository's script, then run `docker compose up -d`, which builds the images, runs the init jobs, and starts everything; the app is at `http://127.0.0.1:18080`.

- **Every container healthy.** PostgreSQL, Redis and the object store have healthchecks in the compose file, the Reports, Media and proxy images carry their own `HEALTHCHECK`, and the HL7 listener has one when its profile is enabled. The Reports API's healthcheck in the production layer sends the public host name, because a probe with `Host: 127.0.0.1` is correctly rejected there.
- **Init completed.** Three one-shot jobs: one creates PostgreSQL's TLS certificate before the database starts, `db-init` creates roles, migrates, enables row-level security, applies grants and then verifies all of it, exiting non-zero on any mismatch, and a storage job creates the buckets and per-service accounts. The APIs wait for `service_completed_successfully`, so a failed verification stops the stack from starting rather than serving with wrong permissions. `db-init` is also the documented way to re-run migrations at any time.
- **Data survives restart but not `down -v`.** The database, its certificates and the object store live in named volumes. The deploy notes say plainly that rotating the local secrets with `down -v` deletes local data.
- **Secrets.** Here Lumen's evidence would differ from the capstone's, and you should know why. The secrets file is excluded from every build context by the repository's `.dockerignore`, and the deploy notes state that runtime secrets are never build arguments, so the history check (E3, second half) is the right test for its images. At run time Lumen hands its services their settings as interpolated environment variables (Chapter 10), so the capstone's first E3 check, which expects file-mounted secrets, isn't the test that applies to it; Chapter 10 compares the two patterns.
- **Only the proxy publishes.** The base file publishes nothing. The local layer publishes the proxy and, for debugging, the APIs, the database, Redis and the object store, all on `127.0.0.1`; the production layer publishes only the proxy's HTTPS and redirect ports, on all interfaces by default, as a public front door should.
- **Non-root and limits.** The checks of E4, and those of Chapter 16, would pass against the production layer: the application images run as UID 10001, the proxy image is unprivileged, and every long-running service has limits.

Running that checklist against a fresh clone, on a machine that has never seen the stack, is the real test: anything that exists only on the machine where the stack grew up, such as an image pulled long ago or a step nobody wrote down, shows up there as a failure. That is exactly what a rebuild from scratch exists to find.

## How it fails

- **The build fails at `COPY` with "not found".** `.dockerignore` excludes a file a stage needs. Excluding `test_*.py` to keep tests out of the image breaks the test stage; the multi-stage `COPY --from` is what keeps them out instead.
- **`up --wait` fails, or the API never becomes healthy.** Read the chain in Figure 19.2 from the left: `docker compose logs redis` (often a secret the container user can't read), then `redis-init`, then the API's healthcheck output in `docker inspect`.
- **The count didn't reset after `down -v`.** The volume belongs to another project name, or was declared `external`. Check `docker volume ls` and the project name (Chapter 13).
- **E3 prints a 1.** The secret reached the container as an environment variable or a build argument. Move it to a secret file.
- **A tests stage that always passes.** `RUN python -m unittest … | tail -1` returns the exit status of `tail`, not of the tests. Don't pipe a test command's output in a `RUN` step.
- **It works on your laptop only.** Something outside the files: an image you built by hand and never wrote down, a volume left from last week, a port you opened in another terminal. Step 9 exists to catch exactly this.

## Evidence

```bash
docker compose ps -a                                                    # health, and how one-shot jobs exited
docker inspect --format '{{.State.ExitCode}}' <init-container>          # 0 = completed
docker inspect --format '{{.Name}} {{json .NetworkSettings.Ports}}' $(docker compose ps -aq)
docker inspect <container> | grep -c "<secret value>"                   # 0 = not in config
docker history --no-trunc <image> | grep -c "<secret value>"            # 0 = not in history
docker inspect --format 'user={{.Config.User}}' <container>
docker volume ls --filter name=<project>
docker compose down -v && docker image rm <built image> && docker compose up -d --build --wait   # rebuild from nothing
```

## Workbook

1. Why does the capstone make the API wait for the init job to *complete* rather than just for Redis to be healthy?
2. After `docker compose down`, the visit count continues; after `docker compose down -v`, it restarts at 1. Exactly what did `-v` remove, and what did neither command remove?
3. E3 checks both `docker inspect` and `docker history`. What different mistakes does each one catch?
4. Why does step 9 also remove the project's image, and what kind of problem does a rebuild from nothing find that a restart doesn't?
5. The API's healthcheck calls `/healthz`, which pings Redis. What does that buy you, and what is the risk if Redis is slow?

## Answers

1. Redis being healthy means it accepts connections, not that the seed value exists. The API needs `greeting` to be set, so it depends on `service_completed_successfully`, which also stops the stack from starting if the init job fails (Figure 19.2; Chapter 8).
2. `-v` removed the named volume `redis_data`, which held Redis's append-only files, so the data was gone. Neither command removed the images, the source files or the secret file on your laptop; step 9 removed the built image with `docker image rm` (The start-up chain and the two kinds of down; Chapter 9).
3. `docker inspect` shows a container's run-time configuration, so it catches a secret passed as an environment variable or in the command. `docker history` shows how the image was built, so it catches a secret passed as a build argument or written in a `RUN` step (Chapters 6 and 10; lab step 8).
4. A restart reuses everything already present: the image, the volume, anything you did by hand. Removing the image and the volume forces Compose to rebuild from the files, so anything that existed only on your machine (a hand-built image, leftover data, a forgotten step) shows up as a failure (lab step 9; In Lumen).
5. It makes "healthy" mean "can do its job", so the proxy doesn't start, and `up --wait` doesn't return, until the API can actually reach its database. The risk is that a slow or briefly unavailable dependency marks every API instance unhealthy at once; keep dependency checks cheap, with sensible timeouts, and remember Chapter 15's distinction between healthy and working.

<p class="sources">Sources: Docker Docs: Compose file reference (services, depends_on conditions service_healthy and service_completed_successfully, healthcheck, secrets, volumes, ports, interpolation with $$), docker compose up (--wait, --build), down (-v, --rmi), ps, restart and config CLI references, Use secrets in Compose (single-file bind mount at /run/secrets), Dockerfile reference (multi-stage builds, COPY --from, USER), .dockerignore files, docker container inspect and docker image history CLI references; Redis documentation, Redis serialization protocol specification (arrays of bulk strings, simple strings, integers, null bulk strings), redis.io.</p>
