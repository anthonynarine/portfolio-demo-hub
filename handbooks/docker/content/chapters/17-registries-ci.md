---
number: 17
slug: registries-ci
title: Registries and building images in CI
objective: Name, push and pull images by tag and by digest, describe every image of a multi-service app in one bake file, and know what a CI build adds on top of a laptop build: several platforms, a shared cache, immutable tags and attestations.
status: draft
---

## What you see

So far every image in this book was built on your laptop and run on your laptop. The moment a second machine needs it, a server, a colleague, a test runner, you type something like:

```bash
docker push registry.example.org/shop/api:3f9c2a1b7d40
```

and the output ends with a line you may never have read:

```text
3f9c2a1b7d40: digest: sha256:7d1e…c42a size: 1781
```

On the server, someone runs `docker compose pull` and gets… which image, exactly? The one you pushed, or one somebody pushed later under the same tag? And was it built for the server's CPU, or for your laptop's?

This chapter is about the place images live between machines, the **registry**, and the build that should feed it: not your laptop, but a CI job that builds every image the same way every time.

## Under the hood

### Registries, repositories, tags and digests

A **registry** is an HTTP service that stores images. A **repository** is one named image inside it, holding many versions. A full image reference has this shape:

```text
[HOST[:PORT]/]NAMESPACE/REPOSITORY[:TAG]
registry.example.org/shop/api:3f9c2a1b7d40
```

Leave out the host and Docker assumes Docker Hub, `docker.io`; leave out the namespace and it assumes `library`, the namespace of Docker Official Images; leave out the tag and it assumes `latest`. So `postgres:16.4-alpine` is really `docker.io/library/postgres:16.4-alpine`. Repository names are lowercase letters, digits and a few separators (`.`, `_`, `-`, and `/` between path components); the OCI Distribution Specification gives the exact rule.

A **tag** is a name that points at a manifest, and it can be moved: push a new build under the same tag and the tag now points at it. A **digest** (`sha256:…`) is the hash of the manifest itself, so it can never point at anything else. Chapter 2 showed the manifest and the image index; Figure 17.1 adds the registry's view.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="In a registry, a tag is a movable pointer to an image index identified by a digest; the index points to one manifest per platform, each identified by its own digest, and each manifest points to its config and layers.">
<defs><marker id="dk17-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="20" width="680" height="260" rx="6" class="box"/>
<text x="40" y="44" class="bold">registry.example.org · repository shop/api</text>
<rect x="40" y="70" width="140" height="44" rx="4" class="box"/>
<text x="110" y="97" text-anchor="middle">tag 3f9c2a1b7d40</text>
<rect x="40" y="140" width="140" height="44" rx="4" class="box dashed"/>
<text x="110" y="167" text-anchor="middle">tag latest</text>
<rect x="250" y="90" width="170" height="64" rx="4" class="box accent"/>
<text x="335" y="116" text-anchor="middle" class="bold">image index</text>
<text x="335" y="138" text-anchor="middle" class="small">sha256:7d1e… (fixed)</text>
<rect x="490" y="64" width="190" height="56" rx="4" class="box"/>
<text x="585" y="88" text-anchor="middle">manifest linux/amd64</text>
<text x="585" y="106" text-anchor="middle" class="small muted">sha256:a1… → config, layers</text>
<rect x="490" y="136" width="190" height="56" rx="4" class="box"/>
<text x="585" y="160" text-anchor="middle">manifest linux/arm64</text>
<text x="585" y="178" text-anchor="middle" class="small muted">sha256:b2… → config, layers</text>
<line x1="180" y1="92" x2="248" y2="112" marker-end="url(#dk17-arrow)"/>
<line x1="180" y1="162" x2="248" y2="136" marker-end="url(#dk17-arrow)" class="dashed"/>
<text x="214" y="194" text-anchor="middle" class="small">can be moved</text>
<line x1="420" y1="112" x2="488" y2="92" marker-end="url(#dk17-arrow)"/>
<line x1="420" y1="132" x2="488" y2="164" marker-end="url(#dk17-arrow)"/>
<text x="360" y="232" text-anchor="middle" class="small">pull by tag: whatever the tag points at today</text>
<text x="360" y="254" text-anchor="middle" class="small">pull by digest: shop/api@sha256:7d1e… , the same bytes forever</text>
</svg>
<figcaption>Figure 17.1 — Tags are movable pointers; digests are content hashes. A multi-platform image is an index with its own digest, pointing to one manifest per platform.</figcaption>
</figure>

Two rules follow. **Tag every build with something that is never reused**, such as the commit it came from, so a tag means one build. And where you need certainty (a production deploy, a base image in a Dockerfile), **refer to the digest**: `image@sha256:…` pins the exact image. Docker's documentation names the cost of pinning too: a pinned reference doesn't pick up updated images, including security fixes, so you bump it deliberately.

### Logging in, and where it must never happen

Pushing to a private registry, or pulling from one, needs credentials. `docker login registry.example.org` stores them for the Docker client: Docker Desktop keeps them in the operating system's keychain; without a credential store, they go into `~/.docker/config.json`, only base64-encoded, which Docker's documentation calls less secure than a credential store. In scripts, pass the password on standard input (`--password-stdin`), so it stays out of shell history and logs.

`docker login` belongs to the machine that pushes or pulls, never inside a Dockerfile. A `RUN docker login …` or an `ARG` holding a registry token puts the credential into the build, where Chapter 6 showed it ends up in the image history or the build cache. A build that needs a private resource uses a build secret (`RUN --mount=type=secret`), and the registry credential stays with the CI job.

### One file for every image: bake

A multi-service app has several images, often built from one repository with different Dockerfiles and targets. You can script a `docker build` per image, or describe them all once in a **bake file** and build them with `docker buildx bake`. Bake reads HCL (or JSON, or a compose file) and looks for `docker-bake.hcl` among its default file names. Its building blocks:

<div class="pairs">
<div><span>target</span><p>One image build: <code>context</code>, <code>dockerfile</code>, <code>target</code> (the Dockerfile stage), <code>tags</code>, <code>platforms</code>, <code>args</code>, <code>labels</code>, <code>cache-from</code>/<code>cache-to</code>, <code>attest</code>, <code>output</code>. <code>inherits</code> copies the attributes of other targets, so shared settings live once.</p></div>
<div><span>group</span><p>A named list of targets built together. The group named <code>default</code> is what <code>docker buildx bake</code> builds when you name nothing.</p></div>
<div><span>variable</span><p>A value with a default that an environment variable of the same name overrides, such as the tag or the registry.</p></div>
<div><span>function</span><p>A small expression with <code>params</code> and a <code>result</code>, for example to compute an image name from a registry and a tag.</p></div>
</div>

On the command line, `--print` shows the fully resolved build as JSON without building anything, `--set target.key=value` overrides an attribute (patterns like `*` match every target), `--load` puts the results in the local image store, and `--push` sends them to the registry.

### Several platforms

Chapter 3 showed that your laptop and your server may have different CPU architectures. `--platform linux/amd64,linux/arm64` (or `platforms` in a bake target) builds one image per platform and joins them in an image index, the shape in Figure 17.1. The architecture that isn't native is built under emulation, which Docker's documentation warns is much slower, especially for compiling.

There is a catch on older local setups: the classic image store can't hold an image index. To build several platforms you need either the containerd image store or a builder with the `docker-container` driver (`docker buildx create --use`), whose results don't go into the local store, so you push them. Current Docker Desktop uses the containerd image store by default, and so does Docker Engine 29 and later on a fresh installation (an upgraded engine keeps the classic store until you switch); older engines, such as the 24.0 used to test this book, do not.

### The build cache in CI

On your laptop, the build cache (Chapter 2) survives between builds. A CI job usually starts on a fresh machine with no cache at all, so without help it rebuilds every layer every time. BuildKit can export the cache and import it on the next run:

```bash
docker buildx build --push -t registry.example.org/shop/api:3f9c2a1b7d40 \
  --cache-to type=registry,ref=registry.example.org/shop/api:buildcache,mode=max \
  --cache-from type=registry,ref=registry.example.org/shop/api:buildcache .
```

The backend types are `inline` (cache embedded in the image itself), `registry` (a separate cache image), `local` (a directory), `gha` (the GitHub Actions cache, beta), and `s3` and `azblob` (experimental). `mode=min`, the default, caches only the layers that end up in the final image; `mode=max` also caches intermediate stages, which matters for multi-stage builds (Chapter 5) at the price of a bigger cache. The default `docker` driver supports only some of these backends; the others need a different builder.

### Provenance, SBOMs and scanning

BuildKit can attach **attestations** to an image: a **provenance** record of how it was built (`--provenance=mode=max` for the full record), and an **SBOM**, a list of the software the image contains (`--sbom=true`). They are stored as extra manifests referenced by the image index, so a registry can serve them without the image itself. They need the same thing multi-platform builds need: the classic image store can't hold them, and the `docker` driver without the containerd store fails with "Attestation is not supported for the docker driver". A `docker-container` builder pushing to a registry is the usual home for them.

Scanning an image means comparing the packages inside it against databases of known vulnerabilities. Many registries and CI tools offer it, and Docker's own tool, Docker Scout, does it from the command line (`docker scout cves <image>`), optional and outside this book's scope. Whatever tool you use, scan the image you will actually run, identified by digest, and treat the result as input to a decision (rebuild on a newer base, accept, or mitigate), not as a pass/fail stamp.

### What a CI build looks like

Put together, a CI pipeline for images is a short, repeatable sequence (Figure 17.2): check out a commit, log in to the registry with a credential held by the CI system, build every target with bake for every platform you deploy to, using the shared cache, tag each image with the commit, attach provenance and an SBOM, push, scan, and record the digests. The deploy step then runs the compose file with those tags or digests. The laptop stays a place for development builds; the images that run elsewhere come from the pipeline.

<figure class="diagram">
<svg viewBox="0 0 720 270" role="img" aria-label="A CI pipeline checks out a commit, logs in with a CI-held credential, runs bake for every target and platform with a registry cache, pushes images tagged with the commit and attestations, and a deploy pulls them by tag or digest.">
<defs><marker id="dk17-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="120" height="56" rx="4" class="box"/>
<text x="80" y="66" text-anchor="middle" class="bold">checkout</text>
<text x="80" y="84" text-anchor="middle" class="small muted">commit 3f9c2a1b</text>
<rect x="170" y="40" width="120" height="56" rx="4" class="box"/>
<text x="230" y="66" text-anchor="middle" class="bold">login</text>
<text x="230" y="84" text-anchor="middle" class="small muted">CI-held secret</text>
<rect x="320" y="30" width="170" height="76" rx="4" class="box accent"/>
<text x="405" y="56" text-anchor="middle" class="bold">buildx bake</text>
<text x="405" y="74" text-anchor="middle" class="small">targets × platforms</text>
<text x="405" y="92" text-anchor="middle" class="small">TAG=commit</text>
<rect x="530" y="40" width="170" height="56" rx="4" class="box"/>
<text x="615" y="66" text-anchor="middle" class="bold">registry</text>
<text x="615" y="84" text-anchor="middle" class="small muted">images + attestations</text>
<rect x="320" y="170" width="170" height="56" rx="4" class="box dashed"/>
<text x="405" y="196" text-anchor="middle">build cache image</text>
<text x="405" y="214" text-anchor="middle" class="small muted">type=registry, mode=max</text>
<rect x="530" y="170" width="170" height="56" rx="4" class="box"/>
<text x="615" y="196" text-anchor="middle" class="bold">deploy host</text>
<text x="615" y="214" text-anchor="middle" class="small muted">compose pull, up</text>
<line x1="140" y1="68" x2="168" y2="68" marker-end="url(#dk17-arrow2)"/>
<line x1="290" y1="68" x2="318" y2="68" marker-end="url(#dk17-arrow2)"/>
<line x1="490" y1="68" x2="528" y2="68" marker-end="url(#dk17-arrow2)"/>
<text x="510" y="58" text-anchor="middle" class="small">--push</text>
<line x1="390" y1="106" x2="390" y2="168" marker-end="url(#dk17-arrow2)"/>
<line x1="420" y1="168" x2="420" y2="108" marker-end="url(#dk17-arrow2)"/>
<text x="330" y="142" text-anchor="middle" class="small">cache-to</text>
<text x="470" y="142" text-anchor="middle" class="small">cache-from</text>
<line x1="615" y1="96" x2="615" y2="168" marker-end="url(#dk17-arrow2)"/>
<text x="660" y="140" text-anchor="middle" class="small">pull @digest</text>
</svg>
<figcaption>Figure 17.2 — A CI image pipeline: one bake file builds every target for every platform, tags it with the commit, reuses a cache kept in the registry, and pushes images the deploy host pulls by tag or digest.</figcaption>
</figure>

## Lab

You need Docker with Buildx, and three pinned images: `registry:2.8.3` (the open-source registry server), `alpine:3.20.3` and `nginx:1.27.2-alpine`. Synthetic content only. Work in an empty directory.

**1. Run a registry on your laptop.**

```bash
docker run -d --name dk-ch17-registry -p 127.0.0.1:18500:5000 registry:2.8.3
```

The registry listens on port 5000 in its container, published on your laptop's loopback address only. Docker treats registries on `127.0.0.0/8` as insecure by default, so plain HTTP is accepted here; Docker's documentation advises against relying on that default, and a real registry must use TLS.

**2. Push by tag, and read the digest.**

```bash
docker tag alpine:3.20.3 127.0.0.1:18500/dk/base:3.20.3
docker push 127.0.0.1:18500/dk/base:3.20.3
curl -s http://127.0.0.1:18500/v2/dk/base/tags/list
```

The push ends with a line containing `digest: sha256:…`; `curl` prints `{"name":"dk/base","tags":["3.20.3"]}`. Notice that the host part of the tag decided where the image went: there is no separate "registry" option.

**3. Pull by digest.**

```bash
DIGEST=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' 127.0.0.1:18500/dk/base:3.20.3 | grep '^127.0.0.1:18500/')
echo "$DIGEST"
docker image rm 127.0.0.1:18500/dk/base:3.20.3
docker pull "$DIGEST"
docker run --rm "$DIGEST" cat /etc/alpine-release
```

The pull names the image by its digest alone, and the container prints `3.20.3`.

**4. Move a tag and watch the digest stay put.** Build a second, slightly different image and push it under a tag you then reuse:

```bash
printf 'FROM alpine:3.20.3\nRUN echo one > /version\n' > Dockerfile.one
printf 'FROM alpine:3.20.3\nRUN echo two > /version\n' > Dockerfile.two
docker build -q -f Dockerfile.one -t 127.0.0.1:18500/dk/app:latest . && docker push -q 127.0.0.1:18500/dk/app:latest
FIRST=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' 127.0.0.1:18500/dk/app:latest | grep '^127.0.0.1:18500/')
docker build -q -f Dockerfile.two -t 127.0.0.1:18500/dk/app:latest . && docker push -q 127.0.0.1:18500/dk/app:latest
docker image rm 127.0.0.1:18500/dk/app:latest "$FIRST"
docker run --rm 127.0.0.1:18500/dk/app:latest cat /version
docker run --rm "$FIRST" cat /version
```

The tag now gives `two`; the first digest still gives `one`. The registry kept both; only the pointer moved.

**5. Describe two images in a bake file.** Create `api/Dockerfile` with `FROM alpine:3.20.3` and `CMD ["echo","api"]`, `web/Dockerfile` with `FROM nginx:1.27.2-alpine`, and `docker-bake.hcl`:

```hcl
variable "TAG" {
  default = "dev"
}

variable "REGISTRY" {
  default = "127.0.0.1:18500/dk"
}

function "image" {
  params = [name]
  result = "${REGISTRY}/${name}:${TAG}"
}

group "default" {
  targets = ["api", "web"]
}

target "_common" {
  platforms = ["linux/amd64", "linux/arm64"]
  labels = {
    "org.opencontainers.image.revision" = TAG
  }
}

target "api" {
  inherits = ["_common"]
  context  = "api"
  tags     = [image("api")]
}

target "web" {
  inherits = ["_common"]
  context  = "web"
  tags     = [image("web")]
}
```

```bash
TAG=abc123 docker buildx bake --print
docker buildx bake --print web --set '*.platform=linux/arm64'
```

The first command prints both targets with tags `127.0.0.1:18500/dk/api:abc123` and `…/web:abc123`, both platforms, and the revision label, all computed from one variable, without building anything. The second shows `--set` narrowing one target to a single platform.

**6. (Optional) Build and push.** For a single platform with the default builder, `docker buildx bake --set '*.platform=linux/arm64' --load` (or `linux/amd64` on an Intel machine) builds both images into your local store; push them with `docker push`. Building both platforms in one go needs a `docker-container` builder or the containerd image store (Under the hood, Several platforms). A `docker-container` builder runs in its own container, where `127.0.0.1` is the builder itself, not your laptop, so pushing from it to this lab's loopback registry needs extra network setup that is outside this lab; in CI you push to a real registry instead.

**Check.** You've finished if you pulled an image by digest alone, showed that a moved tag and an old digest give different content, and printed a bake plan whose tags came from a variable.

**Clean up.**

```bash
docker rm -fv dk-ch17-registry      # -v also removes its anonymous data volume
docker image rm $(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep '^127.0.0.1:18500/') 2>/dev/null
docker image rm "$DIGEST" "$FIRST" 2>/dev/null
docker image rm registry:2.8.3     # optional
```

## In Lumen

Lumen describes all of its images in one bake file, `docker-bake.hcl`, at the repository root:

- **Variables.** `TAG` (default `dev`), `REGISTRY` (default empty), `PLATFORMS` (default `linux/amd64,linux/arm64`), `ATTEST` (default true), and an optional build argument for the UI that comes from the CI environment and is never committed.
- **A function.** `image(name)` returns `lumen/<name>:<TAG>` when no registry is set and `<REGISTRY>/<name>:<TAG>` when one is, so the same file builds local names and registry names.
- **A shared target.** `_common` sets the build context to the repository root (two of the Python services install a shared policy package that sits beside them), the platforms from the variable, the standard OCI labels for source and revision (the revision is the tag), and, when `ATTEST` is true, a provenance attestation with `mode=max` and an SBOM.
- **Four targets** that inherit it, in the `default` group: the Reports API (`target = "runtime"` of its Dockerfile), the database init job (`target = "init"` of the same Dockerfile, Chapter 5's two targets from one file), the Media API, and the UI with its reverse proxy, built with its TypeScript type-check switched on.

The file's comments document the intended use. A release build sets the tag to the short commit hash and pushes: `TAG=$(git rev-parse --short=12 HEAD) REGISTRY=registry.example.org/lumen docker buildx bake --push`. The production compose layer's header lists that tag as a setting to supply. The image references themselves come from the base file as `lumen/<name>:${LUMEN_IMAGE_TAG:-dev}`, so an unset tag means `dev`; if you would rather an unset tag stop the deploy, Compose's `${VAR:?message}` form, which the same files use for other required settings, does exactly that (Chapter 10). On a laptop with Docker Desktop's default builder, which can't store attestations, the documented local command is `TAG=local ATTEST=false PLATFORMS=linux/arm64 docker buildx bake --load`. The comment also records a real tool limit: clearing attestations with `--set '*.attest='` crashes Buildx 0.11, so the file uses its own `ATTEST` variable instead. Runtime secrets are never build arguments; base images in the Dockerfiles and compose file are pinned by digest.

What Lumen does not have yet is CI. The bake file's header calls it the CI build definition, but there is no pipeline in the repository that runs it: Lumen's images are built locally today, with `docker compose build` (tagged `dev`) or the local bake command above, and no registry is set up. A pipeline that checks out a commit, runs the bake file with attestations for both platforms, pushes to a registry, and records the digests is planned, and it is the piece that turns this file from documentation into the source of every deployed image.

## How it fails

- **The push is refused with an access-denied error.** Not logged in to that registry, wrong credentials, or the repository name doesn't belong to you. The host part of the tag decides the registry, so a missing host means Docker Hub.
- **The client complains that the registry answered over plain HTTP.** You pushed to a registry without TLS that isn't on `127.0.0.0/8`, and Docker expects HTTPS everywhere else. Give it TLS; don't add it to the insecure list for anything but a throwaway test.
- **"It deployed the wrong version."** A reused tag (`latest`, `main`) moved between build and deploy. Tag with the commit, and deploy by digest where it matters.
- **"exec format error" on the server.** The image was built only for your laptop's architecture (Chapter 3). Build the server's platform, or both, into one index.
- **A multi-platform build is refused, or "Attestation is not supported for the docker driver."** The default builder on the classic image store. Use a `docker-container` builder and `--push`, or enable the containerd image store.
- **"CI takes twenty minutes every time."** No cache survives between jobs. Export and import it (`--cache-to`/`--cache-from`), and check that a step near the top, such as copying the whole source tree before installing dependencies, isn't busting it (Chapter 2).
- **A registry token in the image.** `ARG` or `RUN docker login` in a Dockerfile. Log in in the CI job; use build secrets for private resources during the build (Chapter 6).

## Evidence

```bash
docker image inspect --format '{{json .RepoDigests}}' <image>    # which digests this image has in which registries
docker buildx bake --print                                       # the resolved build plan: tags, platforms, attestations
docker buildx ls                                                 # builders and the drivers they use
docker image inspect --format '{{.Os}}/{{.Architecture}}' <image>
curl -s http://<registry>/v2/<repository>/tags/list              # what tags a registry holds (OCI distribution API)
docker compose config --images                                   # which image references a compose project will run
```

## Workbook

1. Your compose file uses `image: registry.example.org/shop/api:main`. Two deploys a day apart run different code with no change to the file. Why, and what two changes make deploys repeatable?
2. Why does `docker login` belong in the CI job and never in a Dockerfile, even in a multi-stage build where the stage is thrown away?
3. A bake file defines targets `api`, `worker` and `web` and a group `default` with `api` and `web`. What does `docker buildx bake` build, and how do you build only `worker`?
4. A CI build of a multi-stage image always rebuilds the dependency stage, even though dependencies rarely change. The pipeline uses `--cache-to type=registry,…` with no mode. What is missing?
5. Why does Lumen's bake file need an `ATTEST` variable, and why can't you see its provenance attestations after a local `--load` build on Docker Desktop's default builder?

## Answers

1. The tag `main` is a movable pointer, and each push moved it to a newer build (Figure 17.1). Tag each build with something never reused, such as the commit, and pin deploys by that tag or by digest (`@sha256:…`), so the file names exactly one image (Under the hood, Registries, repositories, tags and digests; lab step 4).
2. Anything a build step receives can end up in the image history or the build cache, and a discarded stage still lives in the builder's cache and can be exported with it (Chapter 6). The registry credential is needed only by whoever pushes, so it stays with the CI job, passed with `--password-stdin`; private resources needed during the build use build secrets (Logging in).
3. It builds the `default` group, `api` and `web`, because that group is what bake builds when you name nothing. Name the target to build just that one: `docker buildx bake worker` (Under the hood, One file for every image).
4. The default cache mode is `min`, which caches only the layers that end up in the final image. The dependency stage is an intermediate stage, so its layers are never exported; set `mode=max` on `--cache-to` (The build cache in CI).
5. Attestations need a builder and image store that can hold an image index; Docker Desktop's default `docker` driver on the classic store can't, and fails when asked. The `ATTEST` variable lets a local build turn them off cleanly (the comment notes that clearing them with `--set` crashes Buildx 0.11), while CI keeps them on and pushes them to a registry with the images (Provenance, SBOMs and scanning; In Lumen).

<p class="sources">Sources: Docker Docs: docker image tag (reference format, docker.io and library defaults, latest), docker image pull (pull by digest, pinning), docker login (credential stores, config.json, --password-stdin), dockerd reference (insecure registries, 127.0.0.0/8), Bake file reference (target, group, variable, function, inherits, attest, cache-from/cache-to, default file names) and docker buildx bake CLI reference (--print, --set, --load, --push), Multi-platform builds (image index, containerd image store, docker-container driver, emulation), Cache storage backends (inline, registry, local, gha, s3, azblob; mode=min and max), Build attestations (provenance, SBOM, driver and image store requirements), docker scout cves CLI reference; CNCF Distribution documentation, Deploy a registry server; OCI Distribution Specification (tags list, manifests by tag or digest, Docker-Content-Digest, repository name grammar), github.com/opencontainers/distribution-spec.</p>
