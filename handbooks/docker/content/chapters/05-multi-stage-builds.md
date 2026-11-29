---
number: 5
slug: multi-stage-builds
title: Multi-stage builds
objective: Split a Dockerfile into named stages so that compilers and build tools stay out of the image you ship, build any one stage with --target, and copy files between stages and from other images.
status: draft
---

## What you see

You build a small web UI and `docker image ls` reports 1.2 GB. Inside the image are Node.js, `node_modules` with eleven hundred packages, the TypeScript compiler, your source, and, somewhere in there, the 400 KB of HTML, JavaScript and CSS the browser actually needs. The same thing happens with a Python API that needed a C compiler to install one package: the compiler stays in the image forever, along with its headers, even though nothing ever calls it at runtime.

Then you open a well-kept Dockerfile and see several `FROM` lines in one file, each followed by `AS` and a name, and lines like `COPY --from=builder /opt/venv /opt/venv`. That Dockerfile produces a 150 MB image from the same kind of project. The difference is not clever compression. The big tools were in the file, and they ran, but they were never part of the image you ship.

## Under the hood

### One file, several stages

Every `FROM` starts a new **build stage**: a fresh root filesystem from its base image, with its own layers and its own config. A stage doesn't inherit anything from the stage above it in the file, not files, not `ENV`, not `ARG` values declared inside it. The **last stage** in the file is what `docker build` produces by default; every other stage is scaffolding, unless you ask for it.

What connects stages is `COPY --from`. In a stage you can copy files out of a finished earlier stage, the same way you copy from the build context:

```dockerfile
FROM python:3.12.7-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

FROM python:3.12.7-slim AS runtime
COPY --from=builder /opt/venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
WORKDIR /srv/app
COPY app/ ./app/
CMD ["python", "-m", "app"]
```

The `builder` stage has a compiler and pip's work; the `runtime` stage starts again from the clean base and receives only the directory it needs. A virtual environment is the convenient unit for Python because everything installed lives under one path, and as long as both stages use the same base image (same Python, same paths), the copied environment works unchanged. For a compiled language the unit is a single binary; for a front end it's a folder of static files.

<figure class="diagram">
<svg viewBox="0 0 720 280" role="img" aria-label="A builder stage holds the base image, compilers, package caches and the installed virtual environment; COPY --from=builder carries only the virtual environment into a runtime stage that starts again from the clean base; only the runtime stage becomes the image.">
<defs><marker id="dk05-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="160" y="24" text-anchor="middle" class="bold">builder stage (discarded)</text>
<text x="560" y="24" text-anchor="middle" class="bold">runtime stage (the image)</text>
<rect x="40" y="40" width="240" height="36" rx="4" class="box"/>
<text x="160" y="63" text-anchor="middle">/opt/venv · your packages</text>
<rect x="40" y="84" width="240" height="36" rx="4" class="box dashed"/>
<text x="160" y="107" text-anchor="middle" class="muted">pip work files, wheels</text>
<rect x="40" y="128" width="240" height="36" rx="4" class="box dashed"/>
<text x="160" y="151" text-anchor="middle" class="muted">compiler, headers, git</text>
<rect x="40" y="172" width="240" height="36" rx="4" class="box"/>
<text x="160" y="195" text-anchor="middle">base image (python slim)</text>
<rect x="440" y="40" width="240" height="36" rx="4" class="box"/>
<text x="560" y="63" text-anchor="middle">COPY app/ · your code</text>
<rect x="440" y="84" width="240" height="36" rx="4" class="box accent"/>
<text x="560" y="107" text-anchor="middle">/opt/venv · copied</text>
<rect x="440" y="128" width="240" height="36" rx="4" class="box"/>
<text x="560" y="151" text-anchor="middle">non-root user, ENV</text>
<rect x="440" y="172" width="240" height="36" rx="4" class="box"/>
<text x="560" y="195" text-anchor="middle">base image (same digest)</text>
<line x1="280" y1="58" x2="438" y2="102" marker-end="url(#dk05-arrow)"/>
<text x="360" y="68" text-anchor="middle" class="small">COPY --from=builder</text>
<line x1="280" y1="190" x2="438" y2="190" class="dashed"/>
<text x="360" y="182" text-anchor="middle" class="small muted">shared layers</text>
<text x="360" y="250" text-anchor="middle" class="small muted">dashed boxes never reach the shipped image</text>
</svg>
<figcaption>Figure 5.1 — A builder/runtime split. The builder does the heavy work; the runtime stage starts again from the same base and takes only the result.</figcaption>
</figure>

Note the bottom row: both stages start from the same base image, so its layers are shared (Chapter 2), and the runtime image adds only its own few layers on top.

### Naming stages, and building one with --target

`FROM … AS builder` gives a stage a name. Without names you can refer to stages by number, starting from 0 for the first `FROM` (`COPY --from=0 …`), but numbers break silently when someone inserts a stage; names don't.

`docker build --target <stage>` stops the build at that stage and makes *it* the output image. That is how one Dockerfile produces several images: a `test` stage that runs your test suite, a `dev` stage with debugging tools, a `runtime` stage for production. In Compose, the same option is `build.target` in a service's `build:` section (Chapter 7 covers the rest of `build:`).

### A stage can start from another stage

`FROM` doesn't have to name an image. It can name an earlier stage:

```dockerfile
FROM runtime AS test
RUN pip install --no-cache-dir pytest
COPY tests/ ./tests/
RUN pytest -q
```

The `test` stage begins with every layer and every config setting `runtime` ended with (its `USER`, `ENV`, `WORKDIR`, `CMD`, `HEALTHCHECK`), and adds to them. This is the way to make a "runtime plus a bit more" image without repeating the runtime's instructions, and without the extra tools ever reaching the runtime image: the arrow goes one way. Anything you don't want to inherit, you reset: `USER root` for steps that need it, `HEALTHCHECK NONE`, a new `CMD`.

### BuildKit builds only what the target needs

With BuildKit, the default builder in current Docker, a build works backwards from the target stage. It builds that stage and the stages it depends on through `FROM` or `COPY --from`, and **skips** every stage the target doesn't need. The older legacy builder processed every stage up to the target, whether needed or not. In practice this means you can keep a slow `test` stage or a `docs` stage in the same file at no cost to the normal build: it runs only when you ask for it with `--target`, or when the target copies from it. Independent stages can also be built in parallel.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="Stage graph: builder feeds runtime through COPY --from; runtime is the base of init through FROM; an external database image feeds init through COPY --from; a test stage built FROM runtime is skipped unless targeted; --target runtime builds builder and runtime only, --target init builds all three plus the image.">
<defs><marker id="dk05-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="110" width="140" height="56" rx="4" class="box"/>
<text x="90" y="136" text-anchor="middle" class="bold">builder</text>
<text x="90" y="154" text-anchor="middle" class="small muted">FROM python</text>
<rect x="260" y="110" width="160" height="56" rx="4" class="box accent"/>
<text x="340" y="136" text-anchor="middle" class="bold">runtime</text>
<text x="340" y="154" text-anchor="middle" class="small muted">FROM python</text>
<rect x="540" y="110" width="160" height="56" rx="4" class="box"/>
<text x="620" y="136" text-anchor="middle" class="bold">init</text>
<text x="620" y="154" text-anchor="middle" class="small muted">FROM runtime</text>
<rect x="540" y="220" width="160" height="56" rx="4" class="box"/>
<text x="620" y="246" text-anchor="middle" class="bold">pgclient</text>
<text x="620" y="264" text-anchor="middle" class="small muted">FROM postgres image</text>
<rect x="260" y="20" width="160" height="50" rx="4" class="box dashed"/>
<text x="340" y="42" text-anchor="middle" class="bold">test</text>
<text x="340" y="60" text-anchor="middle" class="small muted">FROM runtime · skipped</text>
<line x1="160" y1="138" x2="258" y2="138" marker-end="url(#dk05-arrow2)"/>
<text x="210" y="130" text-anchor="middle" class="small">COPY --from</text>
<line x1="420" y1="138" x2="538" y2="138" marker-end="url(#dk05-arrow2)"/>
<text x="480" y="130" text-anchor="middle" class="small">FROM runtime</text>
<line x1="620" y1="220" x2="620" y2="168" marker-end="url(#dk05-arrow2)"/>
<text x="580" y="200" text-anchor="end" class="small">COPY --from (psql)</text>
<line x1="340" y1="110" x2="340" y2="72" class="dashed" marker-end="url(#dk05-arrow2)"/>
<text x="140" y="210" text-anchor="middle" class="small">--target runtime:</text>
<text x="140" y="228" text-anchor="middle" class="small muted">builder, runtime</text>
<text x="380" y="210" text-anchor="middle" class="small">--target init:</text>
<text x="380" y="228" text-anchor="middle" class="small muted">builder, runtime, pgclient, init</text>
</svg>
<figcaption>Figure 5.2 — Stages form a graph through FROM and COPY --from. BuildKit builds only the stages the chosen target depends on; the dashed test stage runs only when you target it.</figcaption>
</figure>

### Copying from another image

`COPY --from` also accepts an image reference instead of a stage name: `COPY --from=nginx:1.27.2-alpine /etc/nginx/mime.types /etc/mime.types`. Docker pulls the image if needed and copies the path out of it; nothing else of that image ends up in yours. A variant is an empty stage that only names the image, `FROM postgres:16.4-alpine AS pgclient`, followed later by `COPY --from=pgclient …`. Then the image reference, ideally pinned by digest and supplied by a global `ARG`, appears once, and every `COPY` line uses the short name.

Copying a binary out of someone else's image is powerful and easy to get wrong. A program is rarely one file: it may need shared libraries, and those must exist in your image, built for the same C library (an Alpine binary built against musl doesn't run on a Debian image built on glibc) and the same CPU architecture. Copy the libraries it needs as well, or install them, and prove it in the build by running the program (`RUN psql --version`), so a mistake fails the build rather than the first real request.

### What stays behind, and what doesn't

The builder stage's files don't reach the runtime image, and neither does its config: its `ENV`, its `ARG` values and its history are not part of the final image's config or `docker history`. That makes multi-stage builds the natural place for build-only inputs, such as a front-end build's public configuration. It does not make a builder stage a safe place for real secrets: the stage still exists in the build cache on the machine that built it, and if anyone targets it or copies from it, everything in it comes along. Chapter 6 covers the right tool for secrets.

## Lab

You need Docker and an internet connection to pull `alpine:3.20.3` and `nginx:1.27.2-alpine`. The "application" is one line of synthetic text that a builder stage turns into a web page, next to a 20 MB file standing in for a toolchain.

**1. A Dockerfile with four stages.**

```bash
mkdir -p dk-lab5/src && cd dk-lab5
printf 'hello from a multi-stage build\n' > src/message.txt
cat > Dockerfile <<'EOF'
FROM alpine:3.20.3 AS builder
WORKDIR /work
COPY src/ ./src/
RUN mkdir -p dist \
 && tr 'a-z' 'A-Z' < src/message.txt > dist/index.html \
 && dd if=/dev/zero of=/work/toolchain.bin bs=1M count=20 2>/dev/null

FROM builder AS test
RUN grep -q "MULTI-STAGE" dist/index.html && echo "test stage: output looks right"

FROM alpine:3.20.3 AS unused
RUN echo "THIS STAGE RAN" && sleep 5

FROM alpine:3.20.3 AS runtime
COPY --from=builder /work/dist/ /srv/www/
COPY --from=nginx:1.27.2-alpine /etc/nginx/mime.types /srv/reference/mime.types
CMD ["cat", "/srv/www/index.html"]
EOF
```

**2. Build the default (last) stage and watch what runs.**

```bash
docker build --progress=plain -t dk-lab5:runtime . 2>&1 | tee build.log | grep -E '^#[0-9]+ \[(builder|test|unused|runtime)' | sort -u
grep -c "THIS STAGE RAN" build.log
docker run --rm dk-lab5:runtime
```

The step list shows `builder` and `runtime` steps only; `test` and `unused` never appear, and the count of `THIS STAGE RAN` is `0`. BuildKit skipped both, because `runtime` copies from `builder` and from the nginx image, nothing else. The container prints `HELLO FROM A MULTI-STAGE BUILD`.

**3. Build a different target.**

```bash
docker build --progress=plain --target test -t dk-lab5:test . 2>&1 | grep -E 'CACHED|test stage'
docker image ls dk-lab5
```

The builder steps are `CACHED` (step 2 built them), and the test stage runs and prints `test stage: output looks right`. In the image list, `test` is about 20 MB larger than `runtime`: a stage started `FROM builder` inherits everything the builder had, the fake toolchain included, while `runtime` took only `dist/`.

**4. Prove the toolchain stayed behind.**

```bash
docker run --rm dk-lab5:test ls -l /work/toolchain.bin
docker run --rm --entrypoint ls dk-lab5:runtime /work 2>&1 || true
docker run --rm --entrypoint head dk-lab5:runtime -n 3 /srv/reference/mime.types
```

The `test` image has the 20 MB file; the runtime image has no `/work` at all. The last command shows the start of nginx's `mime.types`: one file copied out of another image, without nginx itself.

**Check.** You've finished if the default build never ran the `unused` or `test` stage, the runtime image printed the upper-case message, and `test` is about 20 MB bigger than `runtime`.

**Clean up.**

```bash
docker image rm dk-lab5:runtime dk-lab5:test
cd .. && rm -r dk-lab5
```

(If you had not already pulled `nginx:1.27.2-alpine` for another reason, `docker image rm nginx:1.27.2-alpine` removes it too.)

## In Lumen

All three of Lumen's Dockerfiles are multi-stage, and between them they use every pattern in this chapter.

**Media API: builder and runtime.** The builder stage installs `git` (needed to install one dependency from a Git repository), creates a virtual environment at `/opt/venv`, and installs the requirements into it. The runtime stage starts again from the same digest-pinned Python base, creates the non-root user, and runs `COPY --from=builder /opt/venv /opt/venv`. `git` and pip's work never reach the shipped image. Both stages set `PATH=/opt/venv/bin:$PATH` themselves, because a stage inherits no `ENV` from another (Figure 5.1).

**Reports API: four stages from one file.** The Reports Dockerfile is the shape of Figure 5.2:

- `builder` (`FROM ${PYTHON_IMAGE}`) installs `git` and `build-essential`, the compiler toolchain some packages need, and builds `/opt/venv`.
- `runtime` (`FROM ${PYTHON_IMAGE}` again) installs only the system libraries the service uses at runtime, copies the venv from `builder`, copies the code, collects static files, and ends with the user, healthcheck and `exec gunicorn` command from Chapter 4. A `RUN` step checks for a required tool and font so that a missing one fails the build rather than a request.
- `pgclient` is an empty stage: `FROM ${POSTGRES_IMAGE} AS pgclient`, where a second global `ARG` holds a digest-pinned PostgreSQL 16 image.
- `init` is `FROM runtime AS init`: the database-initialization job's image is the API image plus what the job needs. It switches to `USER root`, copies `psql` and `pg_isready` and the matching `libpq.so.5*` libraries out of `pgclient` into `/opt/pg16`, installs the few system libraries they link against, writes tiny wrapper scripts that point those two tools at that `libpq` and nothing else, and checks in the same `RUN` that `psql --version` reports 16. A comment says why: the Debian release's own client package is version 15, and the client should match the server exactly. It then installs the migration tool, copies the migration and SQL files, switches back to `USER lumen:lumen`, turns off the inherited healthcheck with `HEALTHCHECK NONE`, and sets `ENTRYPOINT` to the init script with an empty `CMD`.

The library `COPY` uses a wildcard, `/usr/lib/*-linux-gnu/libpq.so.5*`, so the same line works whether the build is for `amd64` or `arm64`, whose library directories have different names.

The file's header documents two targets, built with `--target runtime` and `--target init`. Compose uses the same split: the `reports` service builds with `target: runtime`, the one-shot `db-init` service with `target: init`, both from `lumen_reports/Dockerfile`. The bake file used for CI builds defines a `reports` target and a `reports-init` target the same way. Because `init` starts from `runtime`, the two images share every layer of the API image; the init image adds only its client tools, migration tool and scripts.

**Web UI: Node to nginx.** The UI Dockerfile has a `build` stage on a pinned Node image that runs `npm ci`, the type-check and the Vite build, producing `dist/`. The `runtime` stage is a pinned unprivileged nginx image (it runs as a non-root user and listens on 8080); it copies nginx configuration from the build context and then `COPY --from=build /src/dist /usr/share/nginx/html`. Node, `node_modules` and the source never reach the image the proxy runs. The front-end build arguments, all relative URLs plus an optional public licence key for a UI component that ends up in the browser bundle by design, are declared only in the `build` stage, so they are not part of the runtime image's config. The runtime stage also ends with `RUN nginx -t`, so an invalid nginx config fails the build.

## How it fails

- **"The copied venv says `python: not found` or `bad interpreter`."** The two stages use different base images. A venv's scripts point at the interpreter path of the stage that created it. Use the same base, ideally the same pinned digest, in both.
- **"`COPY --from=builder` says the path doesn't exist."** You copied from a path you didn't create, or a relative path that depended on the builder's `WORKDIR`. Use absolute paths in `COPY --from`.
- **"My test stage never runs."** It isn't the target and nothing copies from it, so BuildKit skipped it. Run it with `--target test`, or make your CI build that target.
- **"The legacy builder takes much longer than my teammate's build."** With BuildKit disabled, every stage up to the target is processed. Use BuildKit, the default in current Docker.
- **"A binary copied from another image fails with `not found` though the file is there."** The kernel couldn't load its dynamic loader or libraries: a musl binary on a glibc image, or a missing shared library. Run `ldd` on it in the target image, copy or install what's missing, and add a `RUN <tool> --version` check.
- **"Settings vanished in the next stage."** `ENV`, `ARG` and `USER` don't carry from one stage to another unless the stage starts `FROM` it. Set them again, or start `FROM` the earlier stage.

## Evidence

```bash
docker build --progress=plain --target <stage> .   # which stages ran, which were CACHED
docker image ls <repository>                       # size per target
docker history <image>                             # only the final stage's steps appear
docker run --rm --entrypoint ls <image> <path>     # is a builder file really absent?
docker run --rm --entrypoint ldd <image> <binary>  # libraries a copied binary needs (glibc images)
```

## Workbook

1. A Dockerfile has stages `deps`, `test` (`FROM deps`), `build` (`FROM deps`) and `runtime`, which copies from `build`. Which stages run for a plain `docker build .`, and which for `docker build --target test .`?
2. Why does Figure 5.1's runtime stage start `FROM python:3.12.7-slim` again instead of `FROM builder`?
3. You copy `/usr/local/bin/redis-cli` out of `redis:7.4.1-alpine` into a Debian-based image and it fails to start. What is the likely cause, and how would you make the build catch it?
4. Lumen's `init` stage starts `FROM runtime`. Name two things it inherits that it must undo or replace, and how it does so.
5. A builder stage sets `ARG API_TOKEN` and uses it to download a private package. The token isn't in the runtime image's history. Is the token now safe?

## Answers

1. A plain build targets the last stage, `runtime`, which needs `build`, which needs `deps`: those three run and `test` is skipped. `--target test` builds `deps` and `test` only (BuildKit builds only what the target needs; lab step 2).
2. `FROM builder` would inherit everything the builder installed, compilers and work files included, which is what the split exists to avoid. Starting from the same clean base and copying only `/opt/venv` keeps the runtime small while sharing the base layers (Figure 5.1; lab step 3 shows the size difference).
3. The binary was built against Alpine's musl C library and needs its loader and libraries, which a glibc-based Debian image doesn't have. Install the client from Debian's packages instead, or copy from an image built on the same C library along with its libraries, and add `RUN redis-cli --version` so the build fails if it can't run (Copying from another image).
4. Its `USER` (the non-root user), which it replaces with `USER root` for the install steps and then restores; its `HEALTHCHECK`, which it switches off with `HEALTHCHECK NONE` because a one-shot job has no server; and its `CMD`, which it replaces with an `ENTRYPOINT` for the init script and `CMD []` (In Lumen).
5. No. The builder stage, its config and its layers stay in the build cache of the machine that built it, and a build-argument value is recorded in that stage's history. Anyone who targets that stage or reads the cache can recover it. Use a build secret mount instead (What stays behind; Chapter 6).

<p class="sources">Sources: Docker Docs: Multi-stage builds (naming stages, <code>COPY --from</code> by number and name, <code>--target</code>, using a previous stage as a new stage, an external image as a stage, legacy builder versus BuildKit stage skipping); Dockerfile reference (FROM, COPY <code>--from</code>, ARG scope); Building best practices (multi-stage builds, COPY between stages); Compose file reference, Compose Build Specification (<code>build.target</code>); BuildKit overview; Docker Official Images documentation for python (slim variant) and the Alpine variant's musl libc caveat, github.com/docker-library/docs.</p>
