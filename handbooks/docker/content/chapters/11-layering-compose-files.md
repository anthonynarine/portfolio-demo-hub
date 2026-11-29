---
number: 11
slug: layering-compose-files
title: Layering compose files: development and production
objective: Split one system's definition into a production-safe base plus development and production overlays, predict how Compose merges them key by key, and switch optional services on with profiles.
status: draft
---

## What you see

A project has three compose files. The README says to run `docker compose up -d` on your laptop and `docker compose -f compose.yaml -f compose.prod.yaml up -d` on the server. Locally, `docker compose ps` shows the database published on `127.0.0.1:15432`; on the server the same database has no published port at all, and the web proxy listens on 443 instead of a high local port. Nobody edited a file between the two.

Then someone adds a port to the production file for a quick test, and the service now publishes *two* ports, the old one and the new one. Someone else changes the start command in the same file, and the old command is simply gone. One of those keys was merged, the other replaced, and the difference is not a bug: Compose has a rule for every kind of key, and once you know the rules you can read a stack of files and know what will run.

## Under the hood

### One model, several files

Compose never runs "a file". It reads one or more files, interpolates each one (Chapter 10), merges them in order into a single application model, and runs that model. `docker compose config` prints the merged model, which makes it the most useful command in this chapter: whenever you are unsure what a stack of files produces, render it and read it.

The rules for choosing files:

- With no `-f`, Compose reads `compose.yaml` and, if it exists next to it, `compose.override.yaml`. The override file is loaded automatically, which is what makes it the natural place for development settings.
- With `-f`, Compose reads exactly the files you list, in that order, and **does not** load `compose.override.yaml` unless you list it. That is how a production command leaves the development layer out.
- Later files merge into, override, or add to earlier ones.
- Relative paths in every file are resolved against the base file's directory (the first file), not against the directory of the overlay that contains them.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="compose.yaml is the shared, production-safe base. With no -f flag Compose merges it with compose.override.yaml into the development model; with -f compose.yaml -f compose.prod.yaml it merges it with the production overlay instead.">
<defs><marker id="dk11-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="250" y="20" width="220" height="70" rx="4" class="box accent"/>
<text x="360" y="48" text-anchor="middle" class="bold">compose.yaml</text>
<text x="360" y="70" text-anchor="middle" class="small">services, images, wiring, no ports</text>
<rect x="20" y="130" width="220" height="60" rx="4" class="box"/>
<text x="130" y="155" text-anchor="middle" class="bold">compose.override.yaml</text>
<text x="130" y="175" text-anchor="middle" class="small">127.0.0.1 ports, debug settings</text>
<rect x="480" y="130" width="220" height="60" rx="4" class="box"/>
<text x="590" y="155" text-anchor="middle" class="bold">compose.prod.yaml</text>
<text x="590" y="175" text-anchor="middle" class="small">TLS, hardening, limits</text>
<rect x="20" y="230" width="220" height="50" rx="4" class="box"/>
<text x="130" y="260" text-anchor="middle">development model</text>
<rect x="480" y="230" width="220" height="50" rx="4" class="box"/>
<text x="590" y="260" text-anchor="middle">production model</text>
<line x1="300" y1="90" x2="140" y2="228" marker-end="url(#dk11-arrow)"/>
<line x1="420" y1="90" x2="580" y2="228" marker-end="url(#dk11-arrow)"/>
<line x1="130" y1="190" x2="130" y2="228" marker-end="url(#dk11-arrow)"/>
<line x1="590" y1="190" x2="590" y2="228" marker-end="url(#dk11-arrow)"/>
<text x="290" y="215" text-anchor="middle" class="small">docker compose up</text>
<text x="290" y="231" text-anchor="middle" class="small muted">loads the override itself</text>
<text x="430" y="215" text-anchor="middle" class="small">-f compose.yaml</text>
<text x="430" y="231" text-anchor="middle" class="small">-f compose.prod.yaml</text>
</svg>
<figcaption>Figure 11.1 — One base, two overlays, two models. The plain command picks up the development overlay automatically; naming files with -f replaces that choice with exactly the files listed.</figcaption>
</figure>

### How keys merge

The merge rule depends on the shape of the value, with a few named exceptions:

<div class="pairs">
<div><span>Scalars</span><p>A single value such as <code>image</code>, <code>restart</code> or <code>read_only</code>: the later file wins.</p></div>
<div><span>Mappings</span><p>Key-value maps such as <code>environment</code> and <code>labels</code>: merged by key. Keys only in one file are kept; a key in both takes the later file's value.</p></div>
<div><span>Sequences</span><p>Lists such as <code>dns</code>, <code>expose</code> and <code>tmpfs</code>: the later file's items are appended to the earlier list.</p></div>
<div><span>Unique resources</span><p><code>ports</code>, <code>volumes</code>, <code>secrets</code> and <code>configs</code> are lists, but each entry has a key: a volume or secret's target path in the container, a port's host IP, target, published port and protocol. New entries are appended; an entry with the same key is merged into the old one.</p></div>
<div><span>Commands</span><p><code>command</code>, <code>entrypoint</code> and a healthcheck's <code>test</code> are replaced by the latest file, never appended.</p></div>
</div>

Figure 11.2 runs those rules on one service.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="A base web service merged with an overlay: image is replaced, environment is merged by key, ports are appended so the service ends up with both ports, and command is replaced.">
<defs><marker id="dk11-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="120" y="24" text-anchor="middle" class="bold">base</text>
<text x="360" y="24" text-anchor="middle" class="bold">overlay</text>
<text x="600" y="24" text-anchor="middle" class="bold">merged</text>
<rect x="20" y="40" width="200" height="230" rx="4" class="box"/>
<text x="36" y="70" class="small">image: web:1.0</text>
<text x="36" y="110" class="small">environment:</text>
<text x="48" y="128" class="small">MODE: base</text>
<text x="48" y="146" class="small">LOG: info</text>
<text x="36" y="186" class="small">ports:</text>
<text x="48" y="204" class="small">127.0.0.1:18560:80</text>
<text x="36" y="244" class="small">command: [serve]</text>
<rect x="260" y="40" width="200" height="230" rx="4" class="box"/>
<text x="276" y="70" class="small">image: web:1.1</text>
<text x="276" y="110" class="small">environment:</text>
<text x="288" y="128" class="small">MODE: prod</text>
<text x="276" y="186" class="small">ports:</text>
<text x="288" y="204" class="small">127.0.0.1:18561:80</text>
<text x="276" y="244" class="small">command: [serve, --prod]</text>
<rect x="500" y="40" width="200" height="230" rx="4" class="box accent"/>
<text x="516" y="70" class="small">image: web:1.1</text>
<text x="516" y="110" class="small">environment:</text>
<text x="528" y="128" class="small">MODE: prod</text>
<text x="528" y="146" class="small">LOG: info</text>
<text x="516" y="186" class="small">ports: both</text>
<text x="528" y="204" class="small">18560 and 18561</text>
<text x="516" y="244" class="small">command: [serve, --prod]</text>
<line x1="460" y1="66" x2="498" y2="66" marker-end="url(#dk11-arrow2)"/>
<line x1="460" y1="124" x2="498" y2="124" marker-end="url(#dk11-arrow2)"/>
<line x1="460" y1="200" x2="498" y2="200" marker-end="url(#dk11-arrow2)"/>
<line x1="460" y1="240" x2="498" y2="240" marker-end="url(#dk11-arrow2)"/>
<text x="360" y="88" text-anchor="middle" class="small muted">scalar: replaced</text>
<text x="360" y="164" text-anchor="middle" class="small muted">mapping: merged by key</text>
<text x="360" y="222" text-anchor="middle" class="small muted">ports: appended</text>
<text x="360" y="290" text-anchor="middle" class="small muted">command: replaced</text>
</svg>
<figcaption>Figure 11.2 — The merge rules on one service. The overlay replaces the image and the command, merges environment by key, and adds a second published port instead of replacing the first.</figcaption>
</figure>

The port rule shapes how you split files. An overlay cannot remove a published port by listing a different one; it can only add. So a port that production must not have should never be in the base. Put the base in its safest form, with no published ports, and let each overlay add what that environment needs. When you genuinely must remove something, the Compose Specification provides two YAML tags: `!reset` clears a value set by an earlier file (`ports: !reset []`), and `!override` replaces a value wholesale instead of merging it. `!override` needs Compose 2.24.4 or later.

Interpolation happens per file *before* the merge, so each file's `${...}` is filled in from the same shell and `.env` (Chapter 10), and an overlay can tighten a value the base made optional: the base writes `${KEY:-}`, the production overlay sets the same environment key to `${KEY:?set KEY}`, and because environment merges by key, the stricter version wins.

### Profiles: services that start only when asked

Some services belong in the model but shouldn't start every time: a debugging toolbox, an integration listener that only some sites run, a one-off data loader. Give them `profiles:`:

```yaml
services:
  toolbox:
    image: alpine:3.20.3
    profiles: ["debug"]
```

A service with no `profiles` is always enabled. A service with profiles starts only when one of them is active: `docker compose --profile debug up -d`, or `COMPOSE_PROFILES=debug`. You can name several (`--profile a --profile b`, or a comma-separated list). Naming a profiled service directly, as in `docker compose run --rm toolbox`, runs it even without its profile. Two traps: a service can't depend on a profiled service that isn't active (Compose rejects the model), and a plain `docker compose down` only stops the services that are currently enabled, so pass the same `--profile` to `down` that you used for `up`.

### Reuse inside one file: x- fields, anchors and extends

Overlays solve "the same service, different environments". Repetition *within* an environment has two tools.

**Extension fields and YAML anchors.** Compose ignores any key starting with `x-`, so you can park a reusable block at the top level, give it a YAML anchor with `&name`, and pull it into services with the merge key `<<: *name`:

```yaml
x-hardened: &hardened
  read_only: true
  cap_drop: [ALL]
  security_opt: [no-new-privileges:true]
services:
  api:
    <<: *hardened
    image: example/api:1.0
```

Anchors are plain YAML, resolved by the parser before Compose does anything else, so variables can't be used to name them. YAML merge works only on mappings, and it is shallow: if a service sets `environment:` itself after `<<: *block`, its map *replaces* the block's map rather than merging into it. To combine maps, anchor the inner map too and merge it explicitly (`environment: { <<: *common-env, EXTRA: "1" }`).

**`extends`.** A service can inherit another service's definition, from the same file or from another file:

```yaml
services:
  web-canary:
    extends:
      service: web
    environment:
      APP_MODE: canary
```

Mappings merge by key (the extending service wins), sequences combine, scalars from the extending service win, much like the overlay rules. Two cautions. Compose doesn't import what the base service refers to, such as its networks or the services it depends on; when extending from another file, you declare those yourself. And `extends` copies the service as defined, so don't assume that an overlay's later changes to `web` reach `web-canary`; render the model with `docker compose config web-canary` and read what you actually got.

**`include`** (Compose 2.20.0 and later) is the third option, for splitting a large system into separately owned files. Each included file is loaded as its own application with its own project directory, so its relative paths resolve correctly, and its resources are added to yours; a name that clashes with one you already define is reported rather than merged.

## Lab

You need Docker with Compose and will pull `nginx:1.27.2-alpine` and `alpine:3.20.3`. The lab uses host ports 18560 and 18561 on `127.0.0.1`. Step 6 uses `!reset`, which needs a recent Compose v2; the rest works on any Compose v2.

**1. A base with no published ports, and a development overlay.**

```bash
mkdir dk-lab11 && cd dk-lab11
mkdir site && echo '<h1>dk-lab11</h1>' > site/index.html
cat > compose.yaml <<'EOF'
name: dk-ch11
x-common: &common
  restart: unless-stopped
  labels:
    lab.chapter: "11"
services:
  web:
    <<: *common
    image: nginx:1.27.2-alpine
    volumes:
      - ./site:/usr/share/nginx/html:ro
    environment:
      APP_MODE: base
  web-canary:
    extends:
      service: web
    profiles: ["canary"]
    environment:
      APP_MODE: canary
  toolbox:
    image: alpine:3.20.3
    profiles: ["debug"]
    command: ["sleep", "3600"]
EOF
cat > compose.override.yaml <<'EOF'
services:
  web:
    ports:
      - "127.0.0.1:18560:80"
    environment:
      APP_MODE: dev
EOF
docker compose config --services
docker compose --profile debug --profile canary config --services
docker compose config web
```

The first list is only `web`: both other services are behind profiles. In the rendered `web`, `APP_MODE` is `dev` (the override's value), the port from the override is there, and the `restart` and `labels` came in from the `x-common` anchor.

**2. A production overlay.**

```bash
cat > compose.prod.yaml <<'EOF'
services:
  web:
    read_only: true
    tmpfs:
      - /var/cache/nginx
      - /var/run
    ports:
      - "127.0.0.1:18561:80"
    environment:
      APP_MODE: prod
EOF
docker compose -f compose.yaml -f compose.prod.yaml config web | grep -E 'APP_MODE|published|read_only'
```

`APP_MODE` is `prod`, the only published port is 18561, and the service is read-only. Naming files with `-f` left the development overlay out.

**3. Run the production model.**

```bash
docker compose -f compose.yaml -f compose.prod.yaml up -d
curl -s http://127.0.0.1:18561/
docker compose -f compose.yaml -f compose.prod.yaml exec web touch /etc/test
docker compose -f compose.yaml -f compose.prod.yaml down
```

The page loads, and `touch` fails with `Read-only file system`: nginx still runs because the two paths it writes to are `tmpfs` mounts.

**4. Stack all three and see the ports append.**

```bash
docker compose -f compose.yaml -f compose.override.yaml -f compose.prod.yaml config web | grep -E 'published'
```

Two ports, 18560 and 18561. Nothing removed the development port: `ports` entries are appended, which is why the production command must not include the override.

**5. Profiles and extends.**

```bash
docker compose up -d
docker compose run --rm toolbox wget -qO- http://web/
docker compose config web-canary | grep -E 'APP_MODE|lab.chapter|published'
docker compose ps
```

`toolbox` ran because you named it, although `debug` isn't active, and fetched the page over the project network (Chapter 7). The rendered `web-canary` has `APP_MODE: canary` and the anchor's label, inherited from `web`. Whether it also shows the development port tells you what your Compose version does with overlays and `extends`; either way, `config` is how you find out. `ps` lists only `web`.

**6. Remove a value with `!reset`.**

```bash
cat > compose.noports.yaml <<'EOF'
services:
  web:
    ports: !reset []
EOF
docker compose -f compose.yaml -f compose.override.yaml -f compose.noports.yaml config web | grep -c published
```

The count is `0`: `!reset` cleared the list an earlier file had built.

**Check.** You've finished if step 1 listed only `web` by default, step 2 showed `prod` and one port, step 3 served the page from a read-only container, step 4 showed two ports, and step 6 showed none.

**Clean up.**

```bash
docker compose --profile debug --profile canary down
cd .. && rm -r dk-lab11
```

## In Lumen

Lumen's three main files follow Figure 11.1 exactly, and the header comment of `compose.yaml` states the two commands.

- **`compose.yaml` is the production-safe base.** It defines every service (data stores, one-shot jobs, both APIs, the proxy), with base images pinned by digest and no host ports published at all. Its application settings are production-shaped everywhere: debug mode off, the tenant header required, least-privilege database roles.
- **`compose.override.yaml` is the development layer**, loaded automatically by a plain `docker compose up -d`. It publishes ports bound to `127.0.0.1` only, all in the 18000-18999 range, so the stack never collides with the regular development servers and is never reachable from the network: the proxy on 18080, the database, cache and object store on their own high ports, and the two APIs on ports commented "debugging only; the proxy is the normal entry point". It also turns off the framework's HTTPS redirect and HSTS for plain HTTP on localhost, sets the allowed origins to the local proxy address, and points presigned storage URLs at the object store's host port, because a browser can't resolve the in-network service name.
- **`compose.prod.yaml` is used instead of the override**, with `docker compose -f compose.yaml -f compose.prod.yaml up -d`, and its header lists the deployment values it expects (an image tag, the public host name, the directory holding the TLS certificate and key, the storage endpoint browsers use, the environment name). All but the image tag, which the base file defaults to `dev`, are written with `:?` and a message naming what to set. It starts with an `x-hardened` anchor (read-only root filesystem, `no-new-privileges`, all capabilities dropped, a small `noexec` `tmpfs` for `/tmp`, a restart policy) and merges it into every long-running service with `<<: *hardened`. Each service then adds only what it needs: the database gets back the handful of capabilities its entrypoint uses to fix data-directory ownership and drop to its own user, the cache runs as its image's non-root user with its data on `tmpfs`, and every service gets a `pids_limit` and `deploy.resources.limits` for CPU and memory (Chapter 16). For the proxy it replaces the `command` to start nginx with the TLS configuration, mounts the certificate directory read-only, and publishes 443 and 80 to the container's 8443 and 8080, with the bind address and ports themselves interpolated with defaults (Chapter 12). It also replaces the Reports API's health check `test`, so that the probe sends the public host name the production settings require; `test` is one of the keys that is replaced, not appended.
- **Anchors on services, and the shallow-merge rule.** In the production file the Reports API's whole definition carries an anchor (`reports: &reports-prod`), and so does its environment map. The DICOM ingest instance reuses both: `<<: *reports-prod` for the service, and an `environment:` that starts with `<<:` the anchored environment before overriding the allowed host and worker settings. Because YAML merge is shallow, that nested merge is what keeps the shared production settings; without it the ingest service's own `environment:` would replace them.
- **`x-minio-image` in the base.** The object store's image is pinned once, in an `x-minio-image` extension field with an anchor, and both the object store and its init job pull it in with `<<: *minio-image`, so the two can never drift to different builds.
- **`reports-ingest` uses `extends`.** In `compose.yaml` the ingest instance is `extends: service: reports` plus two worker settings and a `depends_on` on the healthy Reports service, so it shares the API's image and settings without repeating them. It carries `profiles: ["dicom"]`, and the production file gives it its hardening explicitly through the anchor above rather than relying on `extends` to carry production changes across.
- **Profiles for optional integrations.** Two services are off unless asked for: the HL7 listener with `--profile hl7`, and the DICOM ingest instance with `--profile dicom`. DICOM ingest also has its own fourth file, `compose.dicom.yaml`, layered on top of the production overlay: `-f compose.yaml -f compose.prod.yaml -f compose.dicom.yaml --profile dicom up -d`. It adds a third published port for the proxy's mutual-TLS listener and a read-only mount for the gateways' certificate authority, and it re-declares the ingest signing values with `:?`. In the base those are `${...:-}` (empty means off, Chapter 10); in this overlay the same environment keys become required, and because environment merges by key, the stricter version wins.

## How it fails

- **"Production published my debug port."** The production command included the override, either because it ran without `-f` or listed `compose.override.yaml`. Ports append; check with `config` before `up`.
- **"My overlay's port didn't replace the base port, I got both."** Same rule. Keep ports out of the base, or clear them with `!reset []`.
- **"A path in the overlay points at the wrong directory."** Relative paths resolve against the first file's directory. Write them as if the overlay sat next to the base, or use `include`, whose files keep their own project directories.
- **"The overlay's environment wiped out my shared settings."** A YAML merge (`<<:`) is shallow: a service's own `environment:` replaces the anchored map. Merge the inner map too.
- **"service X depends on undefined service Y" or a missing dependency after adding a profile.** A dependency is behind a profile that isn't active. Put both in the same profile, or keep the dependency unprofiled.
- **"`docker compose down` left containers running."** They belong to a profile you didn't pass to `down`. Use the same `--profile` flags as `up`.
- **"`!override` is rejected."** It needs Compose 2.24.4 or later; check `docker compose version`.

## Evidence

```bash
docker compose config                                      # the merged model for the default files
docker compose -f compose.yaml -f compose.prod.yaml config <service>   # one service, production model
docker compose config --services                           # services enabled now
docker compose --profile "*" config --services             # every service, all profiles enabled
docker compose config --profiles                           # profile names defined in the model
docker compose ls                                          # running projects and the config files each used
docker compose version                                     # whether !override, include and friends are available
```

## Workbook

1. You run `docker compose up -d` in a directory containing `compose.yaml`, `compose.override.yaml` and `compose.prod.yaml`. Which files are used, and how would you check?
2. The base sets `environment: { MODE: base, LOG: info }` and the overlay sets `environment: { MODE: prod }`. What does the container get? What if the overlay instead changed `command`?
3. Why is "no published ports in the base" a better rule than "the production overlay replaces the ports"?
4. A service uses `<<: *defaults` (which contains an `environment` map) and then sets its own `environment: { EXTRA: "1" }`. Which variables does it end up with, and how do you keep both?
5. A debug service has `profiles: ["debug"]`. Give two ways to start it, and say what plain `docker compose down` does to it afterwards.

## Answers

1. `compose.yaml` and `compose.override.yaml`: with no `-f`, Compose loads the override automatically and ignores any other file. `docker compose config` shows the merged result, and `docker compose ls` lists the config files a running project used (One model, several files; Figure 11.1).
2. `MODE: prod` and `LOG: info`, because environment is a mapping merged by key and the later file wins for `MODE`. A changed `command` replaces the old one entirely; commands, entrypoints and health check tests are never appended (Figure 11.2).
3. Ports are unique resources that are appended, so an overlay can add a port but not take one away by listing another. A base without ports means no environment can inherit one it shouldn't have; each overlay adds exactly its own, and nothing depends on remembering `!reset` (How keys merge).
4. Only `EXTRA`: YAML merge is shallow, so the service's own `environment:` replaces the anchored map. Anchor the inner map and merge it explicitly, `environment: { <<: *default-env, EXTRA: "1" }` (Reuse inside one file; In Lumen).
5. `docker compose --profile debug up -d`, or name it: `docker compose run --rm <service>` (or `COMPOSE_PROFILES=debug`). Plain `down` only handles enabled services, so the debug container keeps running; pass `--profile debug` to `down` as well (Profiles).

<p class="sources">Sources: Docker Docs: Merge Compose files (compose.override.yaml loaded by default, -f order, paths relative to the base file, concatenated and merged options, docker compose config), Use service profiles (--profile, COMPOSE_PROFILES, "*", targeting a service, down with profiles), Extend your Compose files (extends, relative paths, docker compose config), Include (separate project directories, conflicts), Compose file reference: Merge and override (scalars, mappings, sequences, commands, unique resources and their keys, !reset, !override with Compose 2.24.4), Fragments (anchors, aliases, merge on mappings only, anchors resolved before interpolation), Extensions (x- fields), Profiles, Include (Compose 2.20.0); Compose Specification: 05-services.md (extends restrictions and merge rules), 12-interpolation.md (interpolation per file before merge), 14-include.md, 15-profiles.md; docker compose config CLI reference.</p>
