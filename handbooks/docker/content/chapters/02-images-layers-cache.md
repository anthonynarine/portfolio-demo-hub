---
number: 2
slug: images-layers-cache
title: Images, layers and the build cache
objective: Read an image as a stack of content-addressed layers, predict which build steps the cache will skip, and order a Dockerfile so that everyday code changes rebuild in seconds.
status: draft
---

## What you see

You run `docker build -t myapp .` and the terminal fills with numbered steps. The first build takes a minute, mostly installing dependencies. You change one line of code and build again; this time some steps say `CACHED` and the build is quick. Then you change one line in a different file and the dependency install runs again from the start, for no reason you can see.

Afterwards, `docker image ls` says the image is 160 MB. Your code is 20 KB. A teammate's laptop pulls the same image in a few seconds, because "it already had most of it".

Everything in that paragraph has the same explanation. An image is not one file. It is a stack of layers, each identified by a hash of its contents, and the build cache, the pull and the size all work layer by layer.

## Under the hood

### An image is a stack of layers plus a config

Chapter 1 said a container's root filesystem is the image's files with a writable layer on top. Here is what "the image's files" are.

Each **layer** is a filesystem changeset: a tar archive of the files that were added or changed by one build step, and markers for files that were deleted. Stack the layers in order, from the base upward, and you get the root filesystem. Next to the layers sits the **image config**, a small JSON document holding everything that isn't files: the default command, environment variables, the working directory, the user to run as, exposed ports, and the list of layers in order.

Both are tied together by a **manifest**, and the format of all three is standardized by the OCI Image Format Specification. Docker, Podman, containerd and every registry speak it, which is why an image built on your laptop runs unchanged in a cloud service.

<figure class="diagram">
<svg viewBox="0 0 720 320" role="img" aria-label="A manifest points by digest to one config and to an ordered list of layers; stacked, the layers form the image's filesystem, and a container adds its own writable layer on top.">
<defs><marker id="dk02-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="200" height="70" rx="4" class="box accent"/>
<text x="120" y="68" text-anchor="middle" class="bold">Manifest</text>
<text x="120" y="90" text-anchor="middle" class="small muted">sha256:9f2c… (the image digest)</text>
<rect x="20" y="200" width="200" height="90" rx="4" class="box"/>
<text x="120" y="228" text-anchor="middle" class="bold">Config</text>
<text x="120" y="250" text-anchor="middle" class="small">CMD, ENV, USER, WORKDIR,</text>
<text x="120" y="268" text-anchor="middle" class="small">ordered list of layers</text>
<line x1="120" y1="110" x2="120" y2="198" marker-end="url(#dk02-arrow)"/>
<text x="128" y="160" class="small">config: digest</text>
<rect x="400" y="30" width="300" height="40" rx="4" class="box dashed"/>
<text x="550" y="55" text-anchor="middle">container's writable layer</text>
<rect x="400" y="90" width="300" height="40" rx="4" class="box"/>
<text x="550" y="115" text-anchor="middle">layer 4 · COPY . .  (your code)</text>
<rect x="400" y="140" width="300" height="40" rx="4" class="box"/>
<text x="550" y="165" text-anchor="middle">layer 3 · RUN pip install</text>
<rect x="400" y="190" width="300" height="40" rx="4" class="box"/>
<text x="550" y="215" text-anchor="middle">layer 2 · COPY requirements.txt</text>
<rect x="400" y="240" width="300" height="50" rx="4" class="box"/>
<text x="550" y="262" text-anchor="middle">layer 1 · base image files</text>
<text x="550" y="280" text-anchor="middle" class="small muted">from FROM python:3.12.7-slim</text>
<line x1="220" y1="75" x2="398" y2="150" marker-end="url(#dk02-arrow)"/>
<text x="300" y="98" text-anchor="middle" class="small">layers: digests,</text>
<text x="300" y="114" text-anchor="middle" class="small">in order</text>
<text x="550" y="310" text-anchor="middle" class="small muted">read-only, shared by every container from this image</text>
</svg>
<figcaption>Figure 2.1 — An image is a manifest pointing by digest to a config and an ordered stack of read-only layers. A container adds only its own writable layer (Chapter 1).</figcaption>
</figure>

### Content addressing: names are hashes

Every layer, every config and every manifest is identified by a **digest**: the name of a hash algorithm and the hash of the exact bytes, such as `sha256:294b683c…` followed by 64 hex characters in all. The manifest refers to the config and layers by their digests, so the image's own digest (the digest of its manifest) pins every byte inside it. Change one file in one layer and that layer's digest changes, so the manifest's list changes, so the image digest changes.

This one idea explains a lot:

- **Sharing.** Two images built on the same base image list the same base-layer digest. Your machine stores that layer once, and a pull skips any layer whose digest it already has. That is the "it already had most of it" in the opening.
- **Integrity.** When you pull by digest, what you get either hashes to that digest or is rejected.
- **Tags are not digests.** A tag such as `python:3.12.7-slim` is a human-friendly pointer that a publisher can move to a newer image at any time. A digest can never point to different bytes. Docker's best-practice guidance is to pin base images by digest when you need a build to be reproducible; you can write both, `FROM python:3.12.7-slim@sha256:…`, and the digest decides which image you get while the tag stays as a readable label.

### Multi-platform images: one name, several images

One more level sits above the manifest. Most official images are published for several CPU architectures (Chapter 3 explains why your laptop cares). An **image index** is a list of manifests, one per platform, each with its `os` and `architecture`. When you pull `alpine:3.20.3`, the client reads the index and picks the manifest for your platform; an Apple silicon Mac gets the `arm64` image, an Intel laptop the `amd64` one, under the same tag.

### Which steps make layers

Each Dockerfile instruction either changes files or only changes the config. Docker's rule is simply that commands which modify the filesystem create a new layer; in practice that means `RUN`, `COPY` and `ADD`. Instructions such as `CMD`, `EXPOSE`, `LABEL` and `USER` only modify the image's metadata. (Docker's own best-practice page describes `ENV` lines as creating intermediate layers too; what matters is that they add no files.)

A layer records the changes its step made, *including deletions*. Deleting a file in a later step doesn't remove it from the earlier layer, which is immutable; it adds a "whiteout" marker in the new layer (a file named `.wh.` plus the deleted file's name) that hides the file from the stacked view. The bytes are still in the image and still get pulled. To keep a file out of the image, create and delete it in the **same** `RUN`, so it never lands in any layer. The lab proves this with a 50 MB file.

### The build cache

Building an image means running each step in order. Before running a step, the builder checks whether it has already run an identical step on an identical starting point, and if so it reuses the stored result: that's `CACHED` in the output. Three rules decide what "identical" means:

<div class="pairs">
<div><span>Order</span><p>A step can only be cached if every step before it was. Once one layer changes, every layer after it is rebuilt, whether or not those later steps changed.</p></div>
<div><span>COPY and ADD</span><p>The builder computes a checksum from the files being copied, and the step is reused only if it matches. A file's modification time is not taken into account, so <code>touch</code> alone doesn't invalidate the cache; changing its contents does.</p></div>
<div><span>RUN</span><p>Only the command string is compared. <code>RUN pip install -r requirements.txt</code> looks identical to the builder even if the packages on the internet have changed. It reruns only when the text changes or an earlier layer did.</p></div>
</div>

Put those together and the classic mistake becomes obvious. If the Dockerfile copies all the source code first and installs dependencies after, then *every* code change alters the `COPY` layer, and the order rule forces the slow install to rerun. Copy only the dependency list first, install, and copy the rest of the code last:

<figure class="diagram">
<svg viewBox="0 0 720 270" role="img" aria-label="Two Dockerfile orders after editing one source file: copying all code before installing forces the install to rerun; copying the dependency list first keeps the install cached and reruns only the final copy.">
<text x="180" y="24" text-anchor="middle" class="bold">Code first</text>
<text x="540" y="24" text-anchor="middle" class="bold">Dependencies first</text>
<rect x="40" y="40" width="280" height="40" rx="4" class="box"/>
<text x="180" y="65" text-anchor="middle">FROM python:3.12.7-slim · cached</text>
<rect x="40" y="90" width="280" height="40" rx="4" class="box"/>
<text x="180" y="115" text-anchor="middle">COPY . .  · changed</text>
<rect x="40" y="140" width="280" height="40" rx="4" class="box accent"/>
<text x="180" y="165" text-anchor="middle">RUN pip install · reruns (slow)</text>
<rect x="40" y="190" width="280" height="40" rx="4" class="box"/>
<text x="180" y="215" text-anchor="middle">CMD · reruns</text>
<rect x="400" y="40" width="280" height="40" rx="4" class="box"/>
<text x="540" y="65" text-anchor="middle">FROM python:3.12.7-slim · cached</text>
<rect x="400" y="90" width="280" height="40" rx="4" class="box"/>
<text x="540" y="115" text-anchor="middle">COPY requirements.txt · cached</text>
<rect x="400" y="140" width="280" height="40" rx="4" class="box"/>
<text x="540" y="165" text-anchor="middle">RUN pip install · cached</text>
<rect x="400" y="190" width="280" height="40" rx="4" class="box accent"/>
<text x="540" y="215" text-anchor="middle">COPY . .  · changed (fast)</text>
<text x="360" y="256" text-anchor="middle" class="small muted">the same one-line edit to app.py, built twice</text>
</svg>
<figcaption>Figure 2.2 — The order rule in action. The slow step should sit above the files that change most often, so that a code edit invalidates only what comes after it.</figcaption>
</figure>

Two flags help you watch and control this. `--progress=plain` prints every step's full output and its `CACHED` status instead of the collapsing display. `--no-cache` ignores the cache entirely, which you want when a `RUN` should fetch something new (for example a security update) even though its command text hasn't changed.

## Lab

You need Docker and an internet connection to pull two pinned images (`python:3.12.7-slim` and `alpine:3.20.3`) and one small Python package. The "app" is two lines of synthetic code. These pinned tags are old on purpose, so the lab reproduces exactly; they are not a recommendation for production, where you want a current, patched base.

**1. Make a tiny project.**

```bash
mkdir dk-lab2 && cd dk-lab2
printf 'flask==3.0.3\n' > requirements.txt
printf 'print("hello from the app")\n' > app.py
cat > Dockerfile <<'EOF'
FROM python:3.12.7-slim
WORKDIR /app
COPY . .
RUN pip install --no-cache-dir -r requirements.txt
CMD ["python", "app.py"]
EOF
```

**2. Build it, then build it again.**

```bash
docker build --progress=plain -t dk-lab2:v1 .
docker build --progress=plain -t dk-lab2:v1 .
docker run --rm dk-lab2:v1
```

The first build runs every step and spends most of its time on `pip install`. The second prints `CACHED` for every step and finishes almost at once. The run prints `hello from the app`.

**3. Touch versus edit.**

```bash
touch app.py
docker build --progress=plain -t dk-lab2:v1 . 2>&1 | grep -E 'CACHED|\[[0-9]/[0-9]\]'
echo '# an edit' >> app.py
docker build --progress=plain -t dk-lab2:v1 . 2>&1 | grep -E 'CACHED|\[[0-9]/[0-9]\]'
```

After `touch`, every step is still `CACHED`: the file's modification time doesn't count. After a real edit, `COPY . .` runs again, and so does `pip install`, even though `requirements.txt` didn't change. That is the order rule.

**4. Fix the order.** Replace the Dockerfile with the dependencies-first version, build once to fill the cache, then edit the code again:

```bash
cat > Dockerfile <<'EOF'
FROM python:3.12.7-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
CMD ["python", "app.py"]
EOF
docker build -t dk-lab2:v2 .
echo '# another edit' >> app.py
docker build --progress=plain -t dk-lab2:v2 . 2>&1 | grep -E 'CACHED|\[[0-9]/[0-9]\]'
```

Now `COPY requirements.txt`, and the install, say `CACHED`; only the final `COPY . .` runs.

**5. Look at the layers.**

```bash
docker history dk-lab2:v2
docker image inspect --format '{{json .RootFS.Layers}}' dk-lab2:v2
```

`docker history` lists one row per step, newest first, with the size each step added: the base image's rows at the bottom, a few megabytes for the install, a few hundred bytes for your code, and `0B` for `CMD`. The second command prints the layer digests in order.

**6. A deletion that doesn't shrink anything.**

```bash
cat > Dockerfile.big <<'EOF'
FROM alpine:3.20.3
RUN dd if=/dev/zero of=/big.bin bs=1M count=50
RUN rm /big.bin
EOF
cat > Dockerfile.small <<'EOF'
FROM alpine:3.20.3
RUN dd if=/dev/zero of=/big.bin bs=1M count=50 && rm /big.bin
EOF
docker build -q -f Dockerfile.big   -t dk-big:two-steps .
docker build -q -f Dockerfile.small -t dk-big:one-step .
docker image ls dk-big
docker history dk-big:two-steps
```

`two-steps` is about 50 MB larger than `one-step`, though neither contains `/big.bin` when you run it. Its history shows a 52 MB `dd` layer and a `0B` `rm` layer above it: the deletion only hid the file.

**7. Tags and digests.**

```bash
docker image ls --digests alpine
```

The `DIGEST` column shows the digest the tag `3.20.3` resolved to when you pulled it. You could write that into a `FROM` as `alpine:3.20.3@sha256:…` to pin it for good.

**Check.** You've finished if the touch left the cache intact, the reordered Dockerfile kept `pip install` cached after a code edit, `docker history` showed per-step sizes, and the two `dk-big` images differ by about 50 MB.

**Clean up.**

```bash
docker image rm dk-lab2:v1 dk-lab2:v2 dk-big:two-steps dk-big:one-step
cd .. && rm -r dk-lab2
```

## In Lumen

Lumen's three Dockerfiles (one for the Reports API, one for the Media API, one for the web UI and its proxy) apply this chapter step by step:

- **Base images arrive as pinned digests.** Each Dockerfile starts with a build argument such as `ARG PYTHON_IMAGE=python:3.11-slim-bookworm@sha256:…` and then `FROM ${PYTHON_IMAGE}`. The tag stays readable for humans; the digest makes every build use exactly the same base, and a comment in the file says to bump it deliberately. Because the base is an argument, a build can override it without editing the file.
- **Dependencies before code.** The Reports and Media builds copy only `requirements.txt` (and a small shared policy package it depends on), install, and only later copy the application source. The UI build does the same with `package.json` and `package-lock.json` before `npm ci`, then copies the source. An everyday code change rebuilds only the last layers.
- **Clean up in the same step.** System packages are installed as `apt-get update && apt-get install … && rm -rf /var/lib/apt/lists/*`, all in one `RUN`. The package index lists never land in a layer, for exactly the reason lab step 6 showed.
- **Metadata steps are free.** `ENV`, `EXPOSE`, `USER`, `HEALTHCHECK` and `CMD` sit at the end of the runtime stage; they add no files, so `docker history` shows them as `0B`.
- **Several images share layers.** Reports and Media are built on the same pinned Python base, so a machine that has one image already has that base layer for the other. The Reports API and its one-shot database-initialization job are even built from the same Dockerfile, the job's stage starting from the API's, so they share every layer of the API image too. Chapter 5 explains those stages.

## How it fails

- **"Every build reinstalls everything."** A step above the install changes on every build. Usually it's `COPY . .` before the install (Figure 2.2), sometimes a `COPY` of a file that changes constantly (a log, a lockfile written by your editor), or a build argument whose value changes each time. Read the `--progress=plain` output and find the first step that isn't `CACHED`; everything below it reran because of it.
- **"I deleted it, but the image is still huge."** The file was deleted in a later step. Find the big layer in `docker history` and create-and-delete in a single `RUN`, or keep the file out of the build context entirely (Chapter 6).
- **"It built fine yesterday and fails today, but nothing changed."** Something outside your repository changed: a base image tag moved to a new image, or a package index updated. Pin the base by digest and pin dependency versions, so "nothing changed" is true.
- **"The cache gave me an old version."** A `RUN` that downloads "the latest" is cached by its command text, so it keeps returning whatever it fetched the first time. Pin the version in the command, or build with `--no-cache` when you mean to refresh.
- **"It works on my laptop, not on the server."** A different platform. An image built only for `arm64` on an Apple silicon Mac doesn't run natively on an `amd64` server. Chapter 3 covers platforms; Chapter 17 covers building images for several.
- **A secret in a layer.** A file copied in and deleted later, or a token passed into a `RUN`, stays readable in the layer it was written to by anyone who can pull the image. Chapter 6 shows how to keep secrets out of every layer.

## Evidence

```bash
docker history --no-trunc <image>                              # every step, its full command, the size it added
docker image inspect --format '{{json .RootFS.Layers}}' <image> # the layer digests, base first
docker image inspect --format '{{json .Config}}' <image>        # CMD, ENV, USER, WORKDIR, ports
docker image ls --digests <repository>                          # which digest each local tag points to
docker build --progress=plain .                                 # which steps were CACHED, and the first that wasn't
```

## Workbook

1. Two images both start `FROM python:3.12.7-slim`. You pull the first, then the second. Roughly how much does the second pull download, and why?
2. You add `RUN apt-get update` as one step and `RUN apt-get install -y curl` as the next. Months later you add a second package to the install line. Why might the install fail or fetch stale versions?
3. A Dockerfile copies `requirements.txt` first, installs, then copies the code. A teammate adds a new package to `requirements.txt`. Which steps rerun?
4. Your Dockerfile has a base image, `WORKDIR /app`, one `COPY`, one `RUN` and a `CMD`. `docker history` shows `0B` for both `WORKDIR` and `CMD`, yet `RootFS.Layers` lists four digests, one more than the base plus your `COPY` and `RUN`. Where does the extra layer come from, and why doesn't `CMD` have one?
5. Why is pinning `FROM python:3.12.7-slim` not enough to make a build reproducible, and what does adding `@sha256:…` change?

## Answers

1. Only the layers that differ. Both images list the same base layers by digest; your machine already stores them from the first pull, so the second downloads just its own layers on top (Under the hood, Content addressing).
2. The `apt-get update` step's command text never changed, so it stays cached with months-old package lists, while the changed install line reruns against them. The old lists can name versions the mirrors no longer serve, or give you stale ones. Keep `update` and `install` in one `RUN`, so changing the install line also refreshes the lists (The build cache, the RUN rule).
3. The `COPY requirements.txt` step sees different file contents, so it reruns, and by the order rule so does every step after it: the install and the final `COPY . .`. The `FROM` step stays cached. This is the one change that *should* reinstall dependencies (Figure 2.2).
4. From `WORKDIR`. It creates `/app` if the directory doesn't exist, which is a filesystem change, so it produces a layer holding one empty directory: so small that `docker history` rounds it to `0B`. `CMD` only changes the config, adds no files, and gets no layer (Which steps make layers; lab step 5).
5. A tag is a pointer that the publisher can move, for example to rebuild the same version on patched system packages. Your next build may then start from different bytes. A digest names exact bytes, so `@sha256:…` makes the base identical every time; the tag beside it is just a readable label (Under the hood, Tags are not digests).

<p class="sources">Sources: Docker Docs: Storage drivers (images and layers, the container layer, <code>docker image inspect --format "{{json .RootFS.Layers}}"</code>); Docker build cache and Build cache invalidation (order, file checksums without mtime, RUN by command string); Building best practices (pinning base images by digest; ENV layers; apt-get update and install in one RUN); Dockerfile reference (FROM with tag or digest); docker buildx build, docker image history, docker image ls and docker image inspect CLI references; OCI Image Format Specification: manifest.md, descriptor.md (digests), image-index.md (platforms), layer.md (filesystem changesets and <code>.wh.</code> whiteouts), github.com/opencontainers/image-spec.</p>
