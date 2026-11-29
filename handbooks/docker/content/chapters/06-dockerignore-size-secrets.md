---
number: 6
slug: dockerignore-size-secrets
title: .dockerignore, image size, and keeping secrets out of images
objective: Control exactly which files reach the builder, measure where an image's size comes from, and pass credentials to a build without leaving them in any layer, config or history entry.
status: draft
---

## What you see

You run `docker build .` in a project you've had for a while, and before the first step even starts the output says `transferring context: 412.6MB`, slowly. The image that comes out is larger than it should be. Then a colleague runs `docker history --no-trunc` on an image you pushed last month and reads, in plain text, the access token you passed with `--build-arg` so the build could download a private package. You had deleted the `.npmrc` file in a later step; it's still there too, in an earlier layer, for anyone who pulls the image.

All three problems are about the same boundary: what goes *into* a build, and what the build leaves behind. Chapter 2 showed that layers are immutable and that a deletion only hides a file. Chapter 4 showed that `ENV` and `ARG` end up in the image's config and history. This chapter closes the loop.

## Under the hood

### The build context

When you type `docker build .`, the final `.` is the **build context**: the set of files the build can access. The client doesn't send individual files on demand; the builder receives the context (BuildKit transfers what it needs and reuses what it already has), and only files in the context can be used by `COPY` and `ADD`. That is why `COPY ../shared /shared` fails: the parent directory isn't in the context. If several services need a shared directory, you make the context the common parent and point at each Dockerfile with `-f`, which is what Compose's `build.context` and `build.dockerfile` do.

The context has two costs. Everything in it is read and transferred before the steps run, so a context full of `node_modules`, virtual environments, database dumps or `.git` makes every build slower. And everything in it is *available* to `COPY . .`, so if a `.env` file sits in your project, a broad copy puts it in a layer.

### .dockerignore

A `.dockerignore` file excludes paths from the context, so they never leave your laptop (Figure 6.1). The builder looks for it at the root of the context. A Dockerfile can also have its own ignore file, named after it and placed next to it (`api.Dockerfile` with `api.Dockerfile.dockerignore`); when that exists it takes precedence over the root one, which is useful when one context serves several Dockerfiles that need different exclusions.

The rules, from Docker's documentation:

<div class="pairs">
<div><span>Patterns</span><p>One per line, matched with Go's <code>filepath.Match</code> rules (<code>*</code>, <code>?</code>, character ranges), plus <code>**</code>, which matches any number of directories, including none.</p></div>
<div><span>Anchored at the root</span><p>Paths are relative to the root of the context; leading and trailing slashes are ignored. So <code>media/</code> means the top-level <code>media</code> directory only, and <code>*.md</code> means Markdown files directly in the root. To match at any depth, write <code>**/media/</code>.</p></div>
<div><span>Exceptions</span><p>A line starting with <code>!</code> re-includes what an earlier line excluded.</p></div>
<div><span>Last match wins</span><p>For each file, the last line that matches decides. Order exceptions after the exclusions they make holes in.</p></div>
<div><span>Comments</span><p>A line starting with <code>#</code> in the first column.</p></div>
</div>

You can even list the `Dockerfile` and `.dockerignore` themselves: the builder still receives them to do its job, but `COPY` can't copy them into the image.

The anchoring rule is the one that surprises people. A pattern written to exclude one upload folder at the root, `media/`, does exactly that; writing `**/media/` instead would also silently drop any source directory named `media` deep in your code, and the build would fail later in a confusing way or, worse, succeed without those files.

<figure class="diagram">
<svg viewBox="0 0 720 270" role="img" aria-label="The project directory passes through .dockerignore: .env, .git and node_modules are stopped; the remaining files form the build context sent to the builder; COPY then selects files from the context into layers.">
<defs><marker id="dk06-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="180" height="190" rx="4" class="box"/>
<text x="110" y="64" text-anchor="middle" class="bold">project directory</text>
<text x="110" y="92" text-anchor="middle" class="small">src/  requirements.txt</text>
<text x="110" y="114" text-anchor="middle" class="small">Dockerfile</text>
<text x="110" y="136" text-anchor="middle" class="small muted">.env  .git/</text>
<text x="110" y="158" text-anchor="middle" class="small muted">node_modules/  *.sqlite3</text>
<text x="110" y="180" text-anchor="middle" class="small muted">media/ (uploads)</text>
<rect x="250" y="40" width="130" height="190" rx="4" class="box accent"/>
<text x="315" y="64" text-anchor="middle" class="bold">.dockerignore</text>
<text x="315" y="92" text-anchor="middle" class="small">**/.env</text>
<text x="315" y="114" text-anchor="middle" class="small">.git/</text>
<text x="315" y="136" text-anchor="middle" class="small">**/node_modules/</text>
<text x="315" y="158" text-anchor="middle" class="small">media/</text>
<line x1="200" y1="135" x2="248" y2="135" marker-end="url(#dk06-arrow)"/>
<line x1="315" y1="230" x2="315" y2="256" class="dashed" marker-end="url(#dk06-arrow)"/>
<text x="400" y="258" class="small muted">excluded: never leaves the laptop</text>
<rect x="430" y="40" width="130" height="110" rx="4" class="box"/>
<text x="495" y="64" text-anchor="middle" class="bold">build context</text>
<text x="495" y="92" text-anchor="middle" class="small">src/</text>
<text x="495" y="114" text-anchor="middle" class="small">requirements.txt</text>
<text x="495" y="136" text-anchor="middle" class="small">Dockerfile</text>
<line x1="380" y1="95" x2="428" y2="95" marker-end="url(#dk06-arrow)"/>
<text x="404" y="86" text-anchor="middle" class="small">sent</text>
<rect x="600" y="40" width="100" height="110" rx="4" class="box"/>
<text x="650" y="64" text-anchor="middle" class="bold">layers</text>
<text x="650" y="92" text-anchor="middle" class="small">what COPY</text>
<text x="650" y="110" text-anchor="middle" class="small">selects</text>
<line x1="560" y1="95" x2="598" y2="95" marker-end="url(#dk06-arrow)"/>
<text x="580" y="170" text-anchor="middle" class="small">COPY src/ ./src/</text>
</svg>
<figcaption>Figure 6.1 — Two filters stand between your disk and an image: .dockerignore decides what the builder can see, and COPY decides what lands in a layer. Secrets belong on the excluded side of the first.</figcaption>
</figure>

### Where image size comes from

Measure before you optimise:

- `docker image ls` shows each image's size; `docker history <image>` shows the size each step added (Chapter 2). Read the history from the top and the big rows are your targets.
- The usual culprits, in order: the base image; build tools and compilers left in the final stage (Chapter 5 fixes that); package-manager caches and index files not deleted in the same `RUN` (Chapter 2); and files from a broad `COPY . .` that the app never uses.

**Choosing a base.** The Docker Official Images come in variants. For Python, the default tag carries a broad set of common Debian packages; `-slim` keeps only the minimal packages needed to run Python, which is smaller but means `pip install` can fail for packages that must be compiled from source until you install their build dependencies (in a builder stage). `-alpine` variants are smaller still, but use the musl C library instead of glibc, so software can run into problems depending on how deeply it relies on glibc's behaviour; Python packages that ship prebuilt glibc binaries are the classic case. **Distroless** images (published by Google's distroless project) go further: they contain your application and its runtime dependencies and no shell or package manager at all, with `:debug` variants that add a BusyBox shell when you need to look inside. Each step down removes things an attacker could use and things you might want for debugging; choose deliberately, pin by digest, and compare with `docker image ls` rather than by reputation.

**Keep tests and tooling out.** A runtime image needs the runtime dependencies, not the test runner, coverage tools or linters. The clean solution is separate requirement files for runtime and development. Until a project has them, a filter in the builder stage (a `grep -v` that removes known test packages from the list before installing) does the job.

### How secrets leak into images

There are three common ways, and Figure 6.2 shows where each one ends up.

1. **`ENV`.** An `ENV` value is stored in the image config. `docker image inspect` prints it, and every container started from the image has it in its environment.
2. **`ARG`.** Build arguments are not stored as environment variables, but Docker's documentation is explicit: they are visible in `docker history`. A `RUN` step that uses an argument is recorded with the argument's value in front of the command (the lab shows it: `RUN |1 DEMO_TOKEN=… /bin/sh -c …`). Docker's build checks flag both `ENV` and `ARG` that look like secrets for this reason.
3. **Files.** `COPY .npmrc .` followed by `RUN rm .npmrc` leaves the file in the `COPY` layer (Chapter 2's whiteout). `docker image save` writes an image as a tar archive containing every layer as its own tar, and anyone with the image can extract the file from it.

A related trap: values written *inline* in a `RUN` command (`RUN TOKEN=abc ./fetch.sh`) are part of the command string, and the command string is what `docker history` shows. Inline variables are fine for harmless settings, never for a credential.

Multi-stage builds don't fix this on their own. The final image may not contain the builder's history, but the builder stage still exists in the build cache, and anyone who builds that target or reads the cache recovers it (Chapter 5, What stays behind).

### Build secrets and SSH mounts

BuildKit provides the right tool: a **secret mount**. You hand the secret to the build from a file or an environment variable on your machine:

```bash
docker build --secret id=pip_token,src=$HOME/.config/pip-token .
docker build --secret id=pip_token,env=PIP_TOKEN .
```

and only the `RUN` step that needs it mounts it:

```dockerfile
RUN --mount=type=secret,id=pip_token \
    PIP_INDEX_URL="https://user:$(cat /run/secrets/pip_token)@pypi.example.org/simple" \
    pip install -r requirements.txt
```

The secret appears as a file at `/run/secrets/<id>` (a `target=` option changes the path) only for the duration of that instruction. It isn't written to a layer, it isn't in the config, and the history records the command with the `--mount` flag removed and no value. Note that the `$(cat …)` happens inside the shell at run time, so the value never appears in the command string either. Docker also predefines two secret names, `GIT_AUTH_TOKEN` and `GIT_AUTH_HEADER`, that BuildKit uses when a build fetches from a private Git repository over HTTPS.

For Git over SSH, use an **SSH mount** instead: `docker buildx build --ssh default .` forwards your SSH agent to the build, and `RUN --mount=type=ssh git clone git@git.example.org:team/lib.git` uses it. The private key itself never enters the build.

And the rule that keeps most of this out of your life: **runtime secrets are not build inputs.** The database password, the application's signing key and API credentials are supplied when the container starts (Chapter 10), never at build time. Then the image you build is the same, and safe to push, for every environment.

<figure class="diagram">
<svg viewBox="0 0 720 280" role="img" aria-label="Where a secret ends up: ENV is stored in the image config; ARG and inline RUN values are shown by docker history; a copied-then-deleted file stays in its layer tar; a secret mount exists only during one RUN and leaves nothing in the image.">
<defs><marker id="dk06-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="30" width="220" height="44" rx="4" class="box"/>
<text x="130" y="57" text-anchor="middle">ENV TOKEN=…</text>
<rect x="20" y="88" width="220" height="44" rx="4" class="box"/>
<text x="130" y="115" text-anchor="middle">ARG TOKEN / inline in RUN</text>
<rect x="20" y="146" width="220" height="44" rx="4" class="box"/>
<text x="130" y="173" text-anchor="middle">COPY .npmrc, then RUN rm</text>
<rect x="20" y="214" width="220" height="44" rx="4" class="box accent"/>
<text x="130" y="241" text-anchor="middle">RUN --mount=type=secret</text>
<line x1="240" y1="52" x2="438" y2="52" marker-end="url(#dk06-arrow2)"/>
<text x="340" y="44" text-anchor="middle" class="small">stored in</text>
<line x1="240" y1="110" x2="438" y2="110" marker-end="url(#dk06-arrow2)"/>
<text x="340" y="102" text-anchor="middle" class="small">recorded in</text>
<line x1="240" y1="168" x2="438" y2="168" marker-end="url(#dk06-arrow2)"/>
<text x="340" y="160" text-anchor="middle" class="small">kept in</text>
<line x1="240" y1="236" x2="438" y2="236" class="dashed" marker-end="url(#dk06-arrow2)"/>
<text x="340" y="228" text-anchor="middle" class="small">mounted for one step</text>
<rect x="440" y="30" width="260" height="44" rx="4" class="box"/>
<text x="570" y="50" text-anchor="middle">image config</text>
<text x="570" y="66" text-anchor="middle" class="small muted">docker image inspect, every container</text>
<rect x="440" y="88" width="260" height="44" rx="4" class="box"/>
<text x="570" y="108" text-anchor="middle">build history</text>
<text x="570" y="124" text-anchor="middle" class="small muted">docker history --no-trunc</text>
<rect x="440" y="146" width="260" height="44" rx="4" class="box"/>
<text x="570" y="166" text-anchor="middle">a layer tar</text>
<text x="570" y="182" text-anchor="middle" class="small muted">docker image save, then tar</text>
<rect x="440" y="214" width="260" height="44" rx="4" class="box dashed"/>
<text x="570" y="234" text-anchor="middle">nothing in the image</text>
<text x="570" y="250" text-anchor="middle" class="small muted">/run/secrets/id, then gone</text>
</svg>
<figcaption>Figure 6.2 — Three ways a secret outlives the build, and the one that doesn't. Everything on the first three rows can be read by anyone who can pull the image.</figcaption>
</figure>

## Lab

You need Docker and an internet connection to pull `alpine:3.20.3`. Every "secret" in this lab is a made-up string; never try this with a real credential.

**1. A project with things that shouldn't be sent.**

```bash
mkdir -p dk-lab6 && cd dk-lab6
mkdir -p media src/components/media docs/sql docs/notes node_modules/big
echo upload > media/upload.bin
echo ui > src/components/media/Player.js
echo sql > docs/sql/schema.sql
echo notes > docs/notes/plan.md
dd if=/dev/zero of=node_modules/big/blob bs=1M count=30 2>/dev/null
printf 'DEMO_TOKEN=demo-not-a-real-secret\n' > .env
printf 'demo-not-a-real-secret\n' > token.txt
printf 'FROM alpine:3.20.3\nCOPY . /ctx\nRUN cd /ctx && find . -type f | sort\n' > Dockerfile.context
docker build --no-cache --progress=plain -f Dockerfile.context -t dk-lab6:ctx . 2>&1 | grep -E 'transferring context|\./'
```

The context transfer is over 30 MB, and the file list includes `.env`, `token.txt` and the fake `node_modules` blob: all of them are now in a layer of `dk-lab6:ctx`.

**2. Add a .dockerignore and build again.**

```bash
cat > .dockerignore <<'EOF'
# secrets and junk never leave your laptop
.env
**/.env.*
token.txt
**/node_modules/
# root-anchored: only ./media, not src/components/media
media/
# exclude docs, but keep docs/sql
/docs/
!/docs/sql/
EOF
docker build --no-cache --progress=plain -f Dockerfile.context -t dk-lab6:ctx . 2>&1 | grep -E 'transferring context|\./'
```

The transfer is now a few kilobytes. `.env`, `token.txt`, `node_modules`, the top-level `media/` and `docs/notes/` are gone, while `src/components/media/Player.js` survived (the pattern was anchored at the root) and `docs/sql/schema.sql` came back through the exception.

**3. Leak a secret three ways.** A Dockerfile-specific ignore file takes precedence over the root one, so this build is allowed to see `token.txt`:

```bash
printf '.env\n**/node_modules/\n' > Dockerfile.leaky.dockerignore
cat > Dockerfile.leaky <<'EOF'
FROM alpine:3.20.3
ARG DEMO_TOKEN
RUN echo "pretending to log in with ${DEMO_TOKEN}" > /dev/null
COPY token.txt /tmp/token.txt
RUN wc -c < /tmp/token.txt && rm /tmp/token.txt
EOF
docker build -q -f Dockerfile.leaky --build-arg DEMO_TOKEN=demo-not-a-real-secret -t dk-lab6:leaky .
docker history --no-trunc --format '{{.CreatedBy}}' dk-lab6:leaky | grep -o 'DEMO_TOKEN=[^ ]*'
docker run --rm dk-lab6:leaky ls /tmp/token.txt || true
```

`docker history` prints `DEMO_TOKEN=demo-not-a-real-secret`, and the running container says the file doesn't exist. Now look in the layers:

```bash
docker image save -o leaky.tar dk-lab6:leaky
mkdir leaky && tar -xf leaky.tar -C leaky
for f in $(find leaky -type f); do
  if tar -tf "$f" 2>/dev/null | grep -q 'tmp/token.txt'; then echo "found in $f"; tar -xOf "$f" tmp/token.txt; fi
done
```

The loop finds one layer containing `tmp/token.txt` and prints the "secret". (The archive's internal layout differs between Docker versions; the loop simply tries every file in it as a tar.)

**4. The same job with a secret mount.**

```bash
cat > Dockerfile.safe <<'EOF'
FROM alpine:3.20.3
RUN --mount=type=secret,id=demo_token \
    echo "token is $(wc -c < /run/secrets/demo_token) bytes"
EOF
docker build --no-cache --progress=plain -f Dockerfile.safe --secret id=demo_token,src=token.txt -t dk-lab6:safe . 2>&1 | grep 'token is'
docker history --no-trunc --format '{{.CreatedBy}}' dk-lab6:safe | head -1
```

The step could read the secret (`token is 23 bytes`), and the history line is the command without the mount flag and without any value. The root `.dockerignore` excludes `token.txt` from the *context*, yet the secret still arrived: `--secret` reads the file from your disk directly, not through the context.

**5. Measure.**

```bash
docker image ls dk-lab6
docker history dk-lab6:ctx
```

`dk-lab6:ctx` was rebuilt in step 2, so it's back to the size of the base plus a few files; if you had run `docker image ls` after step 1, it would have shown 30 MB more.

**Check.** You've finished if the context shrank from tens of megabytes to kilobytes, `Player.js` and `schema.sql` survived the ignore file, the leaky image gave up the token through both `docker history` and a layer tar, and the safe image's history contains no token.

**Clean up.**

```bash
docker image rm dk-lab6:ctx dk-lab6:leaky dk-lab6:safe
cd .. && rm -r dk-lab6
```

## In Lumen

**One context, one ignore file.** Every Lumen image is built with the repository root as its context, because the Reports and Media services install a shared package that lives beside them. So there is one `.dockerignore`, at the root, and its header says what it's for: keep secrets, local databases, virtual environments and anything an image doesn't need out of that context. It excludes, among other things:

- `.git/`, editor and OS clutter;
- under a "Secrets - never sent to the daemon, never baked into a layer" comment: every `.env` and `.env.*` file at any depth, with an exception that keeps `.env.example` files, and every `*.pem`, `*.key` and `*.crt` file;
- local SQLite databases, backups and logs;
- Python caches, coverage output and every virtual-environment directory; `node_modules` everywhere, and the UI's local `dist/` build;
- the repository-level `docs/` directory, with one exception, `!/docs/Architecture/sql/`, because the database-initialization image copies those SQL files in (Chapter 5).

Two lines show the anchoring rule doing real work. The uploads folder is excluded as `lumen_reports/media/`, and the comment above it explains why not `**/media/`: that would also drop a UI source folder that happens to be named `media` deep under `lumen_ui/src/`. And only the *root* `docs/` is excluded (`/docs/`), with a comment noting that per-application `docs/` folders and Markdown files must stay, because the Reports API reads Markdown documents at runtime.

**Test tooling filtered out.** Both Python Dockerfiles carry a comment that `requirements.txt` still mixes test and tooling packages into the runtime set, and a `RUN` in the builder stage that pipes it through `grep -vE '^(pytest|…)=='` into a temporary runtime list before `pip install`. The Media build also filters out its migration tool, which only the separate database-initialization image installs. The comments call the split into separate requirement files "planned".

**No secrets at build time, said out loud.** The Reports Dockerfile's header states that no secrets are used at build time: every dependency installs anonymously, including one pinned from a public Git repository by commit, and if that repository ever goes private, the fix is to add a `RUN --mount=type=secret` to the pip step and nothing else. The Media Dockerfile's header says the same about its pinned logging library. The CI bake file's header adds that runtime secrets are never build arguments. The UI Dockerfile's comments note that its build arguments are relative URLs, not secrets, and that no `.env` file reaches its build stage because of `.dockerignore`.

**Placeholders that exist only for one step.** The Reports API's runtime stage runs Django's `collectstatic` during the build, and Django won't import its settings without a signing key and the external identity service's URL. The Dockerfile supplies obviously fake placeholder values for both, written inline in that one `RUN` rather than as `ENV`, so they don't become part of the image's environment; a comment says they exist solely for this build step and that Compose or the orchestrator injects the real values at runtime. Because they are inline, they do appear in that step's history, which is exactly why they are placeholders and never real values.

**Base choices.** The Python services use a Debian `slim` base (glibc, so prebuilt Python packages work, with compilers confined to the builder stage); the proxy uses an unprivileged nginx image on Alpine, which only has to run nginx and serve static files. All of them are pinned by digest (Chapter 2).

## How it fails

- **"`transferring context` takes ages."** Something big is in the context: `node_modules`, a venv, `.git`, a database dump. Add it to `.dockerignore`; check the transfer size in `--progress=plain` output.
- **"`COPY failed: … not found`, but the file is right there."** It's excluded by `.dockerignore`, maybe by a `**/` pattern you didn't mean to match at every depth, or by a Dockerfile-specific ignore file you forgot exists. Or it's outside the context entirely.
- **"I added `!` and the file is still excluded."** A later line excludes it again (last match wins), or the exception's path doesn't match the excluded path exactly.
- **"I deleted the secret and the scanner still finds it."** It's in the layer where you copied it, or in history through an `ARG` or inline value. Rotate the credential first: it has been published to everyone who could pull the image. Then rebuild with a secret mount.
- **"`/run/secrets/<id>`: no such file."** You didn't pass `--secret id=<id>,…` to the build, or the IDs differ.
- **"The slim image can't install a package."** It needs compiling and the slim base lacks build tools. Install them in a builder stage, not the runtime one (Chapter 5).

## Evidence

```bash
docker build --progress=plain . 2>&1 | grep 'transferring context'   # how much the context weighs
docker image ls <repository>                                         # image sizes
docker history --no-trunc <image>                                    # per-step size, and every recorded command and ARG
docker image inspect --format '{{json .Config.Env}}' <image>         # every ENV baked into the image
docker image save -o img.tar <image> && tar -tf img.tar              # the layers, ready to be searched
```

## Workbook

1. Your `.dockerignore` contains `tests`. Does it exclude `services/api/tests/`? What would?
2. A build passes a registry token with `--build-arg` and only uses it in a builder stage; the final image's history doesn't show it. Name two places it can still be found.
3. Why can a secret given with `--secret id=x,src=token.txt` reach the build even though `.dockerignore` excludes `token.txt`?
4. Lumen's `.dockerignore` has `/docs/` and then `!/docs/Architecture/sql/`. What breaks if the two lines are swapped?
5. Lumen's `collectstatic` step contains placeholder credential-like values inline. Why is that acceptable there, and what would make it a leak?

## Answers

1. No. Patterns are anchored at the root of the context, so `tests` matches only a top-level `tests`. Write `**/tests` (or `services/api/tests`) to exclude it deeper (Under the hood, .dockerignore).
2. In the build cache of the machine that built it, where the builder stage's history records the value in front of each `RUN` that used it, and anywhere that stage is built as a target (for example a CI job that runs `--target builder` and pushes it). Also in CI logs if the build command was echoed. Use a secret mount instead (How secrets leak; Chapter 5).
3. `.dockerignore` filters the build context, and `--secret` doesn't go through the context: the client reads the file from your disk and hands it to the builder as a secret, which is mounted only during the `RUN` that asks for it (lab step 4).
4. The last matching line wins. With `!/docs/Architecture/sql/` first and `/docs/` after it, the exclusion would be the last match for the SQL files too, so they'd be dropped from the context, and the init image's `COPY docs/Architecture/sql …` would fail (Under the hood, Last match wins).
5. Because they are deliberately fake values that only let settings import during the build; the real ones are supplied when containers start. Inline values are recorded in `docker history`, so it would become a leak the moment someone replaced a placeholder with a real key, or moved the values into `ENV`, which would also put them in every container's environment (In Lumen; Figure 6.2).

<p class="sources">Sources: Docker Docs: Build context (the context, <code>.dockerignore</code> location and Dockerfile-specific ignore files, pattern syntax, <code>**</code>, exceptions, last match wins, transferring context); Build secrets (secret mounts, <code>--secret</code> with <code>src</code> and <code>env</code>, <code>/run/secrets/&lt;id&gt;</code>, <code>target</code>, SSH mounts and <code>--ssh default</code>, <code>GIT_AUTH_TOKEN</code>/<code>GIT_AUTH_HEADER</code>); Dockerfile reference (ARG visible in <code>docker history</code>, ENV persistence, <code>RUN --mount</code>); Build checks: SecretsUsedInArgOrEnv; Building best practices (base images, .dockerignore, unnecessary packages); docker image save, docker image history, docker image ls CLI references; Docker Official Images docs for python (slim variant, Alpine and musl libc), github.com/docker-library/docs; GoogleContainerTools distroless README (contents, debug variants).</p>
