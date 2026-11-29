---
number: 4
slug: reading-a-dockerfile
title: Reading a Dockerfile line by line
objective: Read any Dockerfile and say, for each line, whether it runs at build time or at start time, what it changes in the image, and which process will end up as PID 1.
status: draft
---

## What you see

You open a project's `Dockerfile` and it is thirty lines of capitalised words: `FROM`, `ARG`, `WORKDIR`, `COPY`, `RUN`, `ENV`, `USER`, `EXPOSE`, `HEALTHCHECK`, `CMD`. Some lines take JSON arrays, some take plain shell. The first line is a comment that seems to matter (`# syntax=docker/dockerfile:1`). You can guess most lines, and the image builds. Then something odd happens: `docker stop` takes ten seconds on this image and a fraction of a second on another one, `EXPOSE 8000` didn't make the port reachable, or a variable you set with `ARG` is empty when the container runs.

Every one of those surprises comes from not knowing *when* a line takes effect. Some instructions run commands while the image is built. Some only write a field into the image config (Chapter 2's Figure 2.1) that Docker reads later, when it starts a container. This chapter reads a Dockerfile with that question in mind, one instruction at a time.

## Under the hood

### Three kinds of line

Sort every instruction into one of three groups, and most of the confusion goes away.

<div class="pairs">
<div><span>Build-time steps</span><p><code>RUN</code>, <code>COPY</code>, <code>ADD</code>, <code>WORKDIR</code>. They run during <code>docker build</code> and change files, so they make layers (Chapter 2).</p></div>
<div><span>Build-time variables</span><p><code>ARG</code> and the parser directives at the very top. They steer the build and are gone afterwards (but see Chapter 6 on what still leaks).</p></div>
<div><span>Start-time settings</span><p><code>ENV</code>, <code>USER</code>, <code>WORKDIR</code> (again), <code>EXPOSE</code>, <code>HEALTHCHECK</code>, <code>STOPSIGNAL</code>, <code>ENTRYPOINT</code>, <code>CMD</code>. They are written into the image config, and Docker applies them each time it creates a container.</p></div>
</div>

`WORKDIR` appears twice because it does both: it creates the directory in a layer and records it as the container's working directory. `ENV` also does both: later `RUN` steps see the variable, and so does every container.

### The top of the file: directives, ARG and FROM

**Parser directives** are special comments of the form `# key=value`, and they only count at the very top: once the builder has processed a comment, a blank line or an instruction, it stops looking for them. The one you'll meet is `syntax`. `# syntax=docker/dockerfile:1` tells BuildKit which Dockerfile frontend (the program that parses the file) to use; it fetches that frontend image first. The `1` tag follows the latest 1.x release, so you get current Dockerfile features even on an older Docker installation. BuildKit also ships a built-in frontend, used when the line is absent.

**`FROM`** starts a build stage from a base image. Everything after it builds on that image's layers and config, including its `CMD`, `ENV` and `USER`, until you override them.

**`ARG`** declares a build-time variable with an optional default, which `docker build --build-arg NAME=value` can override. Its scope trips people up. An `ARG` written *before* the first `FROM` is outside every stage: you can use it in `FROM` lines (`FROM ${BASE_IMAGE}`), but not in any instruction after a `FROM`. To use its value inside a stage, repeat the name there without a value (`ARG BASE_IMAGE`). An `ARG` declared inside a stage lasts until that stage ends. An `ARG` is not stored as an environment variable in the image, so a running container never sees it, unless you copy it into an `ENV`. When both exist with the same name, `ENV` wins.

### Files: WORKDIR, COPY and ADD

**`WORKDIR /srv/app`** sets the directory that later `RUN`, `COPY`, `CMD` and `ENTRYPOINT` work relative to, and creates it if it doesn't exist. Use absolute paths; a relative `WORKDIR` is resolved against the previous one, which gets hard to follow.

**`COPY <src> <dest>`** copies files from the build context (Chapter 6) into the image. Without `--chown`, the copied files belong to UID and GID 0, root, whatever `USER` says. `--chmod=755` sets their permissions in the same step, and `--from=<stage or image>` copies from somewhere other than the context, which is the subject of Chapter 5.

**`ADD`** looks like `COPY` but does more: given a URL it downloads the file, given a local tar archive it unpacks it, and given a Git repository address it clones it. That extra behaviour is exactly why Docker's best-practice guide says to use `COPY` for ordinary files and keep `ADD` for when you really mean "fetch this remote artifact".

### RUN, and shell form versus exec form

**`RUN`** executes a command in a temporary container on top of the current layers and saves the changed files as a new layer. You can write it two ways, and the same two forms apply to `CMD` and `ENTRYPOINT`:

- **Shell form**: `RUN apt-get update && apt-get install -y curl`. The builder runs it as `/bin/sh -c "<your string>"` (the default Linux shell; the `SHELL` instruction can change it). You get everything a shell gives you: `&&`, pipes, `$VARIABLES`, globbing.
- **Exec form**: `RUN ["python", "-m", "venv", "/opt/venv"]`. A JSON array, with double quotes, run directly with no shell. Nothing is expanded: `["echo", "$HOME"]` prints the literal text `$HOME`.

For `RUN` the choice rarely matters; shell form is the usual. A newer convenience is the **heredoc**: `RUN <<EOF` followed by several lines and a closing `EOF` runs a small script without a wall of `&& \`. Heredocs need a reasonably current Dockerfile frontend; if your builder rejects one, the `# syntax=docker/dockerfile:1` line fixes it.

### ENV, USER, EXPOSE and HEALTHCHECK

**`ENV NAME=value`** sets an environment variable for the rest of the build *and* for every container started from the image. That persistence is its point, and also why it is the wrong place for anything secret (Chapter 6).

**`USER app`** (or `USER 10001:10001`) sets which user later `RUN` steps and the container's main process run as. The user must exist in the image, so a non-root image usually creates one in a `RUN` first (`groupadd`/`useradd` on Debian, `addgroup`/`adduser` on Alpine). Because `COPY` still writes root-owned files unless told otherwise, a common pattern is to leave application files owned by root, readable by everyone, and switch to the unprivileged user only at the end: the process can read its code but can't rewrite it.

**`EXPOSE 8000`** publishes nothing. It records "this image listens on 8000/tcp" in the config, as documentation between whoever builds the image and whoever runs it. Reaching the port from your laptop still takes `docker run -p` (or `ports:` in Compose, Chapter 7). `docker run -P` is the one place it acts: it publishes every exposed port to a random high host port.

**`HEALTHCHECK [options] CMD <command>`** tells Docker how to test whether the container is working. Docker runs the command inside the container on a schedule; exit status 0 means healthy, 1 means unhealthy (2 is reserved). The options and their defaults are `--interval=30s`, `--timeout=30s`, `--start-period=0s` (failures during this warm-up don't count), `--start-interval=5s` (how often to check during the start period, on newer engines) and `--retries=3` (consecutive failures before "unhealthy"). Only the last `HEALTHCHECK` in a Dockerfile counts, and `HEALTHCHECK NONE` switches off one inherited from the base image. `docker ps` then shows `(healthy)` or `(unhealthy)` next to the status; Chapter 8 shows how Compose waits on it.

### ENTRYPOINT and CMD: how the start command is assembled

When Docker starts a container it builds one argument list, the command that will run as PID 1, from up to three parts: the image's `ENTRYPOINT`, the image's `CMD`, and whatever you typed after the image name in `docker run`. The rules, from the Dockerfile reference:

- `CMD` alone is the default command. Arguments after the image name in `docker run` **replace** it entirely.
- `ENTRYPOINT` in exec form is the fixed front of the command, and the `CMD` (or your `docker run` arguments, if any) is **appended** to it as arguments.
- `ENTRYPOINT` in shell form ignores `CMD` and your arguments altogether.
- `docker run --entrypoint` replaces the entrypoint. And if your image sets an `ENTRYPOINT` while its base image had a `CMD`, that inherited `CMD` is reset to empty.
- There is only one `CMD` that counts: the last one.

<figure class="diagram">
<svg viewBox="0 0 720 250" role="img" aria-label="Docker joins the exec-form ENTRYPOINT with either the image's CMD or the docker run arguments, which replace CMD, to form the single argument list that runs as PID 1.">
<defs><marker id="dk04-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="30" width="200" height="56" rx="4" class="box"/>
<text x="120" y="54" text-anchor="middle" class="bold">ENTRYPOINT</text>
<text x="120" y="74" text-anchor="middle" class="small">["echo", "entry:"]</text>
<rect x="20" y="110" width="200" height="56" rx="4" class="box"/>
<text x="120" y="134" text-anchor="middle" class="bold">CMD (default args)</text>
<text x="120" y="154" text-anchor="middle" class="small">["default", "args"]</text>
<rect x="20" y="190" width="200" height="48" rx="4" class="box dashed"/>
<text x="120" y="212" text-anchor="middle" class="bold">docker run … my args</text>
<text x="120" y="230" text-anchor="middle" class="small muted">optional</text>
<line x1="220" y1="58" x2="408" y2="100" marker-end="url(#dk04-arrow)"/>
<text x="300" y="68" text-anchor="middle" class="small">always first</text>
<line x1="220" y1="138" x2="408" y2="124" marker-end="url(#dk04-arrow)"/>
<text x="300" y="124" text-anchor="middle" class="small">appended</text>
<line x1="220" y1="214" x2="408" y2="148" class="dashed" marker-end="url(#dk04-arrow)"/>
<text x="318" y="206" text-anchor="middle" class="small">replaces CMD if given</text>
<rect x="410" y="80" width="290" height="90" rx="4" class="box accent"/>
<text x="555" y="106" text-anchor="middle" class="bold">argv of PID 1</text>
<text x="555" y="130" text-anchor="middle" class="small">echo entry: default args</text>
<text x="555" y="152" text-anchor="middle" class="small muted">or: echo entry: my args</text>
</svg>
<figcaption>Figure 4.1 — With an exec-form ENTRYPOINT, CMD supplies default arguments and docker run arguments replace them. The result is one argument list, and its first word becomes PID 1.</figcaption>
</figure>

So `ENTRYPOINT` names the program (often a start-up script) and `CMD` its default arguments; for a plain server, `CMD` alone is simpler.

### Which process becomes PID 1

Chapter 1 showed that PID 1 is special: when it exits the container ends, and it ignores any signal it hasn't installed a handler for. `docker stop` sends `SIGTERM` (or the image's `STOPSIGNAL`, if it sets one; the default is `SIGTERM`, and `docker run --stop-signal` overrides it), waits ten seconds, then sends `SIGKILL`. So the question that matters is: does the `SIGTERM` reach your program?

That depends on the form of the start command:

- **Exec form**, `CMD ["gunicorn", "app:wsgi"]`: Docker starts `gunicorn` directly. It is PID 1 and receives `SIGTERM` itself.
- **Shell form**, `CMD gunicorn app:wsgi`: Docker stores this as `["/bin/sh", "-c", "gunicorn app:wsgi"]`. The shell is PID 1 and the server is its child. The shell doesn't pass the signal on, and as PID 1 without a handler it ignores it too, so nothing happens until the `SIGKILL` arrives ten seconds later. The server never gets a chance to finish its requests and close its connections.
- **Shell with `exec`**, `CMD ["sh", "-c", "exec gunicorn app:wsgi --workers ${WORKERS:-3}"]`: the shell starts, expands the variables, and then `exec` *replaces* the shell with the server, in the same process. The server is PID 1 again.

That third form is the trick to remember: you get the shell's variable expansion at start time (here a worker count with a default) and still end up with the real program as PID 1. Some shells quietly do the replacement for you when the command string is one simple command (Alpine's BusyBox `sh` does; Debian's `dash` does not), and none of them can once something follows the command, so write `exec` explicitly. If your program has to run under a shell or spawns children it doesn't clean up, `docker run --init` adds a tiny init process (backed by `tini`) as PID 1 that forwards signals and reaps exited children.

<figure class="diagram">
<svg viewBox="0 0 720 270" role="img" aria-label="Three start commands: exec form makes the app PID 1 and SIGTERM reaches it; shell form makes sh PID 1, SIGTERM stops there and the app is killed after ten seconds; sh -c with exec replaces the shell so the app is PID 1 again.">
<defs><marker id="dk04-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="120" y="24" text-anchor="middle" class="bold">CMD ["./app"]</text>
<text x="360" y="24" text-anchor="middle" class="bold">CMD ./app; echo done</text>
<text x="600" y="24" text-anchor="middle" class="bold">sh -c "exec ./app"</text>
<text x="120" y="56" text-anchor="middle" class="small">docker stop: SIGTERM</text>
<text x="360" y="56" text-anchor="middle" class="small">docker stop: SIGTERM</text>
<text x="600" y="56" text-anchor="middle" class="small">docker stop: SIGTERM</text>
<line x1="120" y1="64" x2="120" y2="98" marker-end="url(#dk04-arrow2)"/>
<line x1="360" y1="64" x2="360" y2="98" marker-end="url(#dk04-arrow2)"/>
<line x1="600" y1="64" x2="600" y2="98" marker-end="url(#dk04-arrow2)"/>
<rect x="40" y="100" width="160" height="50" rx="4" class="box accent"/>
<text x="120" y="130" text-anchor="middle">app · PID 1</text>
<rect x="280" y="100" width="160" height="50" rx="4" class="box"/>
<text x="360" y="130" text-anchor="middle">sh · PID 1</text>
<rect x="520" y="100" width="160" height="50" rx="4" class="box accent"/>
<text x="600" y="130" text-anchor="middle">app · PID 1</text>
<line x1="360" y1="150" x2="360" y2="178" class="dashed" marker-end="url(#dk04-arrow2)"/>
<text x="452" y="170" text-anchor="middle" class="small muted">not forwarded</text>
<rect x="280" y="180" width="160" height="40" rx="4" class="box dashed"/>
<text x="360" y="205" text-anchor="middle">app · PID 7</text>
<text x="120" y="182" text-anchor="middle" class="small">handles it, exits 0</text>
<text x="360" y="246" text-anchor="middle" class="small">SIGKILL after 10 s, exit 137</text>
<text x="600" y="182" text-anchor="middle" class="small">sh was replaced by app,</text>
<text x="600" y="200" text-anchor="middle" class="small">handles it, exits 0</text>
</svg>
<figcaption>Figure 4.2 — The form of the start command decides which process is PID 1. Only when the app itself is PID 1 does docker stop's SIGTERM reach it.</figcaption>
</figure>

## Lab

You need Docker and an internet connection to pull `alpine:3.20.3`. The lab builds one small image that uses most of this chapter's instructions, then starts it three ways to watch PID 1 and `docker stop`. The "app" is a ten-line shell script that handles `SIGTERM` politely.

**1. Write the Dockerfile.**

```bash
mkdir dk-lab4 && cd dk-lab4
cat > Dockerfile <<'EOF'
# syntax=docker/dockerfile:1
FROM alpine:3.20.3
ARG APP_VERSION=1.0
ENV APP_VERSION=${APP_VERSION} GREETING=hello
WORKDIR /srv/app
RUN <<SCRIPT
cat > app.sh <<'APP'
#!/bin/sh
trap 'echo "app: got SIGTERM, exiting cleanly"; exit 0' TERM
echo "app $APP_VERSION running as PID $$"
while true; do sleep 1 & wait $!; done
APP
chmod 755 app.sh
SCRIPT
RUN addgroup -S app && adduser -S -G app app
USER app
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=2s --retries=2 CMD ["test", "-x", "/srv/app/app.sh"]
CMD ["./app.sh"]
EOF
docker build -t dk-lab4:v1 .
```

The `RUN <<SCRIPT` heredoc writes the script; `sleep 1 & wait $!` lets the trap fire immediately instead of after the current `sleep`.

**2. Read what the build recorded.**

```bash
docker image inspect --format '{{json .Config.Cmd}} {{.Config.User}} {{.Config.WorkingDir}} {{json .Config.ExposedPorts}}' dk-lab4:v1
docker image inspect --format '{{json .Config.Env}}' dk-lab4:v1
docker history --format '{{.Size}}\t{{.CreatedBy}}' dk-lab4:v1 | head -8
```

You see `["./app.sh"] app /srv/app {"8080/tcp":{}}`, an environment list containing `APP_VERSION=1.0` (because the `ENV` copied it; the `ARG` alone wouldn't be there), and `0B` rows for `USER`, `EXPOSE`, `HEALTHCHECK` and `CMD`: config only.

**3. Exec form: the app is PID 1.**

```bash
docker run -d --name dk-lab4-exec dk-lab4:v1
docker exec dk-lab4-exec ps -o pid,user,args
docker stop dk-lab4-exec
docker logs dk-lab4-exec
docker inspect --format '{{.State.ExitCode}}' dk-lab4-exec
```

`ps` shows `app.sh` as PID 1, running as user `app`. `docker stop` returns well inside the grace period, the log ends with `app: got SIGTERM, exiting cleanly`, and the exit code is `0`.

**4. A shell in front: the signal never arrives.** Arguments after the image name replace `CMD` (Figure 4.1), so you can try other start commands without rebuilding:

```bash
docker run -d --name dk-lab4-shell dk-lab4:v1 sh -c './app.sh; echo "shell: app ended"'
docker exec dk-lab4-shell ps -o pid,args
time docker stop dk-lab4-shell
docker logs dk-lab4-shell
docker inspect --format '{{.State.ExitCode}}' dk-lab4-shell
```

Now `sh -c …` is PID 1 and `app.sh` has some other PID. `docker stop` takes at least ten seconds, the log has no `got SIGTERM` line, and the exit code is `137`: `SIGKILL`, as in Chapter 1.

**5. The `exec` trick.**

```bash
docker run -d --name dk-lab4-execsh -e APP_VERSION=2.0 dk-lab4:v1 sh -c 'exec ./app.sh'
docker exec dk-lab4-execsh ps -o pid,args
docker stop dk-lab4-execsh && docker logs dk-lab4-execsh
```

The shell started, then replaced itself: `app.sh` is PID 1, the log says `app 2.0 … PID 1` (`-e` overrode the `ENV` default at start time) and ends with the clean-exit line.

**6. ENTRYPOINT plus CMD, and the healthcheck.**

```bash
printf 'FROM alpine:3.20.3\nENTRYPOINT ["echo", "entry:"]\nCMD ["default", "args"]\n' > Dockerfile.entry
docker build -q -f Dockerfile.entry -t dk-lab4:entry .
docker run --rm dk-lab4:entry
docker run --rm dk-lab4:entry my args
docker run -d --name dk-lab4-health dk-lab4:v1
docker ps --filter name=dk-lab4-health --format '{{.Status}}  {{.Ports}}'
```

The two runs print `entry: default args` and `entry: my args`. The `docker ps` line shows `(health: starting)`, then `(healthy)` a few seconds later if you run it again, and `8080/tcp` with no host address: exposed, not published.

**Check.** You've finished if the exec-form container stopped with code 0 and logged its clean exit, the shell-wrapped one took ten seconds and ended with 137, the `exec` version behaved like the first, and the health status reached `healthy`.

**Clean up.**

```bash
docker rm -f dk-lab4-exec dk-lab4-shell dk-lab4-execsh dk-lab4-health
docker image rm dk-lab4:v1 dk-lab4:entry
cd .. && rm -r dk-lab4
```

## In Lumen

Lumen's Media API Dockerfile is about fifty lines, and almost every line is one this chapter has covered. Read it top to bottom (the builder stage at its start is Chapter 5's subject; here, follow the instructions):

- **`# syntax=docker/dockerfile:1.7`** pins the Dockerfile frontend to the 1.7 line, so every machine parses the file the same way.
- **A comment block** says what the build context is (the repository root, because the service installs a sibling shared package), that the image runs as a least-privileged database role, that schema migrations are *not* run from this image, and that no secrets are used at build time.
- **`ARG PYTHON_IMAGE=python:3.11-slim-bookworm@sha256:…`**, before any `FROM`: a global build argument used only in `FROM ${PYTHON_IMAGE} AS …` lines, exactly the scope rule above. Chapter 2 covered why it carries a digest.
- **Builder stage.** `ENV` quiets pip, one `RUN` installs `git` and deletes the apt lists, `RUN python -m venv /opt/venv` plus `ENV PATH=/opt/venv/bin:$PATH` makes later steps use that environment, then `WORKDIR`, two `COPY` lines and a filtered `pip install` (Chapter 6).
- **Runtime stage, `ENV`.** One instruction sets several variables: no `.pyc` files, unbuffered output so logs appear immediately, the venv on `PATH`, `HOME=/tmp` for a user with no home directory, and logging settings that keep the logging library from writing files inside the container. A comment explains each.
- **`RUN groupadd … && useradd …`** creates a system user `lumen` with UID and GID `10001`, no home directory and no login shell.
- **`COPY --from=builder /opt/venv /opt/venv`**, **`WORKDIR`**, **`COPY lumen_media/app ./app`**: the installed packages, then the code. No `--chown`, on purpose: the comment says nothing is written at runtime, so root keeps ownership and the service can't modify its own code.
- **`USER lumen:lumen`** comes only now, after every step that needed root.
- **`EXPOSE 8000`**: documentation. Compose decides what is actually reachable (Chapter 7).
- **`HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 CMD ["python", "-c", "…"]`**: exec form, and the check is a one-line Python request to the service's own `/health` on 127.0.0.1, because a slim image has no `curl`. Python is already there.
- **`CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers ${UVICORN_WORKERS:-2} --no-server-header --no-access-log"]`**: the `exec` trick. The shell is there only to expand the worker count with a default of 2; `exec` makes `uvicorn` PID 1. The comment above it explains `--no-access-log`: the server's own access line would include full query strings, which can carry patient data or tokens, and the application's middleware already logs each request without them.

The Reports API's Dockerfile ends the same way: `CMD ["sh", "-c", "exec gunicorn lumen_core.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-3} --timeout ${GUNICORN_TIMEOUT:-90} … \"$GUNICORN_ACCESS_LOG_FORMAT\" …"]`. Here the shell expands three things at start time: worker count, timeout, and an access-log format that the line above it sets with `ENV`. The format logs the path *without* the query string, for the same reason. Because both images are built on Debian slim, whose `/bin/sh` is `dash`, the explicit `exec` is what makes the server PID 1. That file's last stage shows the other pattern: `ENTRYPOINT ["/bin/sh", "/srv/lumen/deploy/init/db-init.sh"]` with `CMD []`, and `HEALTHCHECK NONE` to switch off the healthcheck it inherits from the API stage, since a one-shot job has no server to check. Chapter 8 covers that job.

## How it fails

- **"`docker stop` takes ten seconds and the exit code is 137."** A shell is PID 1. Look at `docker image inspect --format '{{json .Config.Cmd}}'`: if it starts with `"/bin/sh","-c"` and the string doesn't begin with `exec`, that's your cause. Switch to exec form or add `exec` (Figure 4.2).
- **"My ARG is empty."** Either it was declared before `FROM` and not redeclared inside the stage, or you expect a running container to see it. `ARG` is build time only; copy it into `ENV` if the container needs it.
- **"EXPOSE didn't open the port."** It never does. Publish with `-p 127.0.0.1:8080:8080` or Compose `ports:`.
- **"`$PORT` was passed to my program literally."** Exec form doesn't expand variables. Use `["sh", "-c", "exec myprog --port $PORT"]`.
- **"Permission denied" as a non-root user.** The files were copied as root (no `--chown`) and the process tries to write to them, or a directory it writes to was created by a root `RUN`. Decide which paths must be writable and give only those to the user.
- **"The container is unhealthy but works fine."** The check command doesn't exist in the image (`curl` in a slim image is the usual one), or it targets a port or path the app doesn't serve. Run the check by hand with `docker exec`.

## Evidence

```bash
docker image inspect --format '{{json .Config.Entrypoint}} {{json .Config.Cmd}}' <image>  # the start command, shell form shows /bin/sh -c
docker image inspect --format '{{.Config.User}} {{.Config.WorkingDir}} {{json .Config.Env}}' <image>
docker image inspect --format '{{json .Config.Healthcheck}} {{json .Config.ExposedPorts}}' <image>
docker exec <container> ps -o pid,user,args                     # who is PID 1 (if the image has ps)
docker inspect --format '{{json .State.Health}}' <container>   # healthcheck results and their output
docker history --no-trunc <image>                              # every instruction as Docker recorded it
```

## Workbook

1. A Dockerfile has `ARG NODE_VERSION=22` at the top, then `FROM node:${NODE_VERSION}-slim`, then `RUN echo "building with $NODE_VERSION"`. The `RUN` prints an empty version. Why, and what is the one-line fix?
2. An image has `ENTRYPOINT ["python", "manage.py"]` and `CMD ["runserver"]`. What runs for `docker run img` and for `docker run img migrate`?
3. Why does `CMD ["sh", "-c", "exec gunicorn --workers ${WORKERS:-3} app:wsgi"]` stop cleanly, while `CMD gunicorn --workers $WORKERS app:wsgi` on a Debian base waits ten seconds?
4. You add `EXPOSE 5432` to a database image and expect other containers to be blocked from every other port. Are they?
5. Lumen's application files are copied without `--chown` and the image then switches to a non-root user. What does that give you, and what would break it?

## Answers

1. An `ARG` before the first `FROM` lives outside every stage: it can be used in `FROM` but not after it. Add `ARG NODE_VERSION` (no value) inside the stage, after `FROM`, and it takes the global default (Under the hood, The top of the file).
2. `docker run img` runs `python manage.py runserver`: the exec-form entrypoint plus the default `CMD`. `docker run img migrate` replaces the `CMD`, so it runs `python manage.py migrate` (Figure 4.1).
3. In the first, the shell expands the variable and then `exec` replaces itself with `gunicorn`, which becomes PID 1 and receives `SIGTERM`. The second is shell form, stored as `/bin/sh -c "…"`; Debian's `dash` keeps running as PID 1 with `gunicorn` as its child, doesn't forward the signal and ignores it itself, so Docker sends `SIGKILL` after the grace period (Figure 4.2; lab steps 4 and 5).
4. No. `EXPOSE` only writes documentation into the image config; it neither publishes nor restricts anything. Which containers can reach which ports is decided by the networks they share (Chapter 7) (Under the hood, EXPOSE).
5. Root owns the code and the process runs as `lumen`, so a compromised or buggy process can read its code but can't rewrite it. It would break if the application needed to write into those directories at runtime (uploads, caches, generated files); such paths need their own writable location, such as a volume (Chapter 9) or `/tmp` (In Lumen).

<p class="sources">Sources: Docker Docs: Dockerfile reference (parser directives and <code>syntax</code>, shell and exec form, heredocs, FROM, ARG scope and the ENV/ARG precedence, WORKDIR, COPY <code>--chown</code>/<code>--chmod</code>/<code>--from</code>, ADD, ENV, USER, EXPOSE, HEALTHCHECK options and defaults, STOPSIGNAL, SHELL, the "Understand how CMD and ENTRYPOINT interact" table, shell-form ENTRYPOINT and signals); Custom Dockerfile syntax (BuildKit frontends, the <code>docker/dockerfile:1</code> channel); Building best practices (ADD or COPY, USER, WORKDIR absolute paths, ENTRYPOINT and PID 1); docker container run reference (<code>--init</code> and docker-init backed by tini, <code>--entrypoint</code>, <code>--stop-signal</code>, <code>-P</code>); docker container stop reference; Linux manual page pid_namespaces(7). Shell behaviour of BusyBox <code>sh</code> and Debian <code>dash</code> observed in alpine and Debian bookworm containers.</p>
