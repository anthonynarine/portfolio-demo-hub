---
number: 13
slug: compose-projects-names-ports
title: Compose projects, names and port clashes
objective: Run two complete copies of one Compose stack on the same machine by giving each its own project name, host ports and subnet, and find out which project owns any container, network or volume.
status: draft
---

## What you see

You have a stack running, and you want a second copy of it beside the first: a clean one for a test, an older version to compare with, or a branch you're reviewing. You copy the folder, or point at the same files, and type `docker compose up -d`. One of three things happens.

If you ran it from a folder with a different name, a second stack starts, mostly. Then it stops with something like this:

```text
Error response from daemon: driver failed programming external connectivity on endpoint
shop-b-web-1 (...): Bind for 127.0.0.1:8081 failed: port is already allocated
```

If the files pin a subnet, it fails even earlier:

```text
failed to create network shop-b_default: Error response from daemon:
Pool overlaps with other one on this address space
```

And if you ran it from the same folder, nothing new starts at all. Compose says each container is `Running`, because as far as it can tell you asked it to bring up the stack that is already up.

`docker compose ls` explains all three. It lists every Compose **project** the engine knows about, with its status and the files it came from. A copy of a stack isn't defined by its files; it's defined by its project name. This chapter is about that name, everything Compose hangs off it, and the two things it doesn't scope at all: host ports and fixed subnets.

## Under the hood

### A project is a name

When you run any `docker compose` command, Compose first works out a **project name**. Everything it creates for you, it creates under that name, and everything it later finds, stops or removes, it finds by that name. Chapter 7 showed the default network, `<project>_default`, and service-name DNS on it. Here is where the `<project>` part comes from.

Compose takes the first of these that is set, highest priority first:

<div class="pairs">
<div><span>1. -p</span><p>The <code>-p</code> (or <code>--project-name</code>) flag on the command line.</p></div>
<div><span>2. COMPOSE_PROJECT_NAME</span><p>The environment variable, from your shell or from the <code>.env</code> file Compose reads.</p></div>
<div><span>3. name:</span><p>The top-level <code>name:</code> key in the Compose file. With several <code>-f</code> files, the last one that sets it wins.</p></div>
<div><span>4. The directory</span><p>The base name of the directory holding the Compose file (with several <code>-f</code> files, the first file's directory).</p></div>
</div>

A project name may contain only lowercase letters, digits, dashes and underscores, and must start with a letter or digit. A directory called `My_Shop` becomes the project `my_shop`.

You can see which name Compose will use without starting anything: `docker compose config` prints the fully resolved file, and its first line is `name: ...`. The lab uses that to watch the order above in action.

### What the name prefixes

Compose turns the project name into the names of real engine objects:

| Object | Name Compose gives it | Example, project `shop-a` |
|---|---|---|
| Container | `<project>-<service>-<index>` | `shop-a-web-1` |
| Default network | `<project>_default` | `shop-a_default` |
| Other networks | `<project>_<network>` | `shop-a_backend` |
| Named volume | `<project>_<volume>` | `shop-a_data` |

Two copies of the same file under two project names therefore get two sets of containers, two networks and two volumes, with no shared state. The DNS name `cache` in copy A resolves to copy A's cache, because each copy's containers sit on their own network (Chapter 7), and copy B's cache isn't on it. Volumes are separate too, so copy B starts with an empty database, which is usually what you want from a second copy.

Three settings opt out of this scoping, and each one breaks side-by-side copies:

- `container_name:` gives a container a fixed name. A second project can't create a container with the same name, and Compose won't scale that service past one container.
- `name:` on a volume or network uses that name as is, not prefixed. Two projects would then share one volume.
- `external: true` tells Compose the volume or network already exists and isn't Compose's to create or delete. Two projects pointing at the same external volume share it on purpose.

### Labels: how Compose finds its own things

Names are for you. Compose itself finds its objects by **labels**. Every container, network and volume it creates carries labels with the `com.docker.compose` prefix, which the Compose Specification reserves for this. The ones you'll use most:

<div class="pairs">
<div><span>com.docker.compose.project</span><p>The project name.</p></div>
<div><span>com.docker.compose.service</span><p>The service the container belongs to.</p></div>
<div><span>com.docker.compose.project.config_files</span><p>The Compose files it was created from.</p></div>
</div>

That is why `docker compose ls` can list projects when you're in no particular folder, and why `docker compose -p shop-a down` works from anywhere: Compose asks the engine for objects labelled `com.docker.compose.project=shop-a`. The same label works with plain `docker` commands, so you can ask questions across every project:

```bash
docker ps --filter label=com.docker.compose.project=shop-a --format '{{.Names}} {{.Ports}}'
docker network ls --filter label=com.docker.compose.project=shop-a
docker volume ls --filter label=com.docker.compose.project=shop-a
```

It is also why the same-folder `up` in "What you see" did nothing: same directory, same project name, so Compose found the existing containers by their labels and saw nothing to change.

<figure class="diagram">
<svg viewBox="0 0 720 350" role="img" aria-label="One Docker engine holds two projects built from the same compose file; each project has its own prefixed containers, network, subnet and volume; only the host ports must differ, because they belong to the host.">
<defs><marker id="dk13-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="14" width="160" height="48" rx="4" class="box accent"/>
<text x="100" y="35" text-anchor="middle">127.0.0.1:8081</text>
<text x="100" y="53" text-anchor="middle" class="small muted">-p 8081:80</text>
<rect x="350" y="14" width="160" height="48" rx="4" class="box accent"/>
<text x="430" y="35" text-anchor="middle">127.0.0.1:8082</text>
<text x="430" y="53" text-anchor="middle" class="small muted">-p 8082:80</text>
<text x="265" y="42" text-anchor="middle" class="small muted">host ports</text>
<rect x="20" y="80" width="680" height="256" rx="6" class="box"/>
<text x="40" y="326" class="bold">One Docker engine, one compose file, two projects</text>
<rect x="40" y="116" width="310" height="190" rx="4" class="box"/>
<text x="195" y="138" text-anchor="middle" class="bold">project shop-a</text>
<text x="195" y="156" text-anchor="middle" class="small muted">network shop-a_default · 10.201.0.0/24</text>
<rect x="60" y="172" width="125" height="50" rx="4" class="box"/>
<text x="122" y="194" text-anchor="middle">shop-a-web-1</text>
<text x="122" y="212" text-anchor="middle" class="small muted">10.201.0.10</text>
<rect x="205" y="172" width="125" height="50" rx="4" class="box"/>
<text x="267" y="202" text-anchor="middle">shop-a-cache-1</text>
<rect x="60" y="244" width="270" height="44" rx="4" class="box dashed"/>
<text x="195" y="271" text-anchor="middle">volume shop-a_data</text>
<rect x="370" y="116" width="310" height="190" rx="4" class="box"/>
<text x="525" y="138" text-anchor="middle" class="bold">project shop-b</text>
<text x="525" y="156" text-anchor="middle" class="small muted">network shop-b_default · 10.201.1.0/24</text>
<rect x="390" y="172" width="125" height="50" rx="4" class="box"/>
<text x="452" y="194" text-anchor="middle">shop-b-web-1</text>
<text x="452" y="212" text-anchor="middle" class="small muted">10.201.1.10</text>
<rect x="535" y="172" width="125" height="50" rx="4" class="box"/>
<text x="597" y="202" text-anchor="middle">shop-b-cache-1</text>
<rect x="390" y="244" width="270" height="44" rx="4" class="box dashed"/>
<text x="525" y="271" text-anchor="middle">volume shop-b_data</text>
<line x1="72" y1="62" x2="72" y2="170" marker-end="url(#dk13-arrow)"/>
<line x1="402" y1="62" x2="402" y2="170" marker-end="url(#dk13-arrow)"/>
<line x1="185" y1="197" x2="203" y2="197" marker-end="url(#dk13-arrow)"/>
<line x1="515" y1="197" x2="533" y2="197" marker-end="url(#dk13-arrow)"/>
</svg>
<figcaption>Figure 13.1 — Two projects from one compose file. The project name prefixes every container, network and volume, so the copies share nothing inside the engine. Host ports and fixed subnets are not prefixed, so each copy needs its own.</figcaption>
</figure>

### What the name does not scope: host ports

A published port (Chapter 7) is a socket on the **host**, not inside the project. The host has one port 8081 on 127.0.0.1, whatever project asks for it. When the second project tries to publish the same host address and port, the engine refuses with `port is already allocated`.

Note what state that leaves you in: Compose had already created the network and started the services that don't publish that port. The second copy is half up. Fix the port and run `up -d` again; Compose recreates only what failed.

There are three ways to design this away, and good stacks use all three:

1. **Publish no ports in the base file.** Chapter 11 split a stack into a base file and environment layers. If the base publishes nothing, a copy that only needs internal traffic (a test runner on the same network, say) can't clash at all. Ports belong in the layer that needs them.
2. **Make the host port a variable with a default.** `"127.0.0.1:${WEB_PORT:-8081}:80"` gives the usual copy its usual port, and lets a second copy choose another one with one environment variable, without editing the file.
3. **Bind to 127.0.0.1.** A port written without a host address binds to all interfaces (`0.0.0.0`), which also makes it reachable from your network (Chapter 3). Binding to loopback doesn't prevent clashes, but it keeps a forgotten second copy from being exposed.

If you leave out the host port altogether (`- "80"`), the engine picks a free one each time. That avoids clashes, but the port can differ every time the container is recreated; `docker compose port web 80` tells you which one you got.

### Fixed subnets: the second thing that isn't scoped

Normally you never choose a subnet: the engine picks a free one from its address pools for each new network, and two projects get two different ones. You only pin a subnet when something needs a fixed address. The common case is a reverse proxy (Chapter 12) whose backends trust forwarded headers only from the proxy's exact IP, which means the proxy needs `ipv4_address:`, which means the network needs a subnet you set in `ipam`.

The engine doesn't allow two networks with overlapping address ranges, which is the `Pool overlaps` error. The project name doesn't help, because the subnet is written in the file. The fix is the same pattern as for ports: make the prefix a variable with a default, and use it everywhere an address appears.

```yaml
services:
  proxy:
    networks:
      default:
        ipv4_address: ${NET_PREFIX:-10.201.0}.10
networks:
  default:
    ipam:
      config:
        - subnet: ${NET_PREFIX:-10.201.0}.0/24
```

The second copy sets `NET_PREFIX=10.201.1`, and every address that depends on it, including the backends' trusted-proxy setting, moves with it. A prefix is plain configuration, not a secret, so it can live in an ordinary environment file.

### Images are shared unless their tags differ

One more thing the project name doesn't separate: images. A service with `image: shop/web:dev` and a `build:` section builds and tags `shop/web:dev`, and the tag belongs to the engine, not to the project. If copy B rebuilds from a different branch, it retags `shop/web:dev`, and the next time copy A recreates a container it gets B's code. Make the tag a variable too (`image: shop/web:${IMAGE_TAG:-dev}`) and give each copy its own.

## Lab

You need Docker with Compose v2. Two pinned images, `nginx:1.27.2-alpine` and `redis:7.4.1-alpine`, and no data. Ports 8081 and 8082 on 127.0.0.1 must be free, and the subnets `10.201.0.0/24` and `10.201.1.0/24` must not be in use on your machine (pick other prefixes if they are).

**1. Write the stack.** In an empty folder called `shop`, create `compose.yaml`:

```yaml
name: shop

services:
  web:
    image: nginx:1.27.2-alpine
    networks:
      default:
        ipv4_address: ${NET_PREFIX:-10.201.0}.10
  cache:
    image: redis:7.4.1-alpine
    volumes:
      - data:/data

networks:
  default:
    ipam:
      config:
        - subnet: ${NET_PREFIX:-10.201.0}.0/24

volumes:
  data:
```

and a ports layer, `compose.ports.yaml`:

```yaml
services:
  web:
    ports:
      - "127.0.0.1:${WEB_PORT:-8081}:80"
```

**2. Watch the name resolve.** Nothing starts in this step:

```bash
docker compose config | head -1                                        # name: shop
COMPOSE_PROJECT_NAME=shop-env docker compose config | head -1           # name: shop-env
COMPOSE_PROJECT_NAME=shop-env docker compose -p shop-flag config | head -1   # name: shop-flag
```

The file's `name:` loses to the variable, and the variable loses to `-p`.

**3. Start copy A.**

```bash
docker compose -p shop-a -f compose.yaml -f compose.ports.yaml up -d
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8081/       # 200
```

**4. Start copy B the naive way.**

```bash
docker compose -p shop-b -f compose.yaml -f compose.ports.yaml up -d
```

It fails with `Pool overlaps with other one on this address space`: copy B asked for the same fixed subnet.

**5. Move the subnet, then hit the port.**

```bash
NET_PREFIX=10.201.1 docker compose -p shop-b -f compose.yaml -f compose.ports.yaml up -d
```

The network is created this time, the cache starts, and then `web` fails with `Bind for 127.0.0.1:8081 failed: port is already allocated`. Run `docker ps -a --filter label=com.docker.compose.project=shop-b` to see the half-started state.

**6. Move the port too.**

```bash
NET_PREFIX=10.201.1 WEB_PORT=8082 docker compose -p shop-b -f compose.yaml -f compose.ports.yaml up -d
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8082/       # 200
```

**7. Look at what the names made.**

```bash
docker compose ls --filter name=shop
docker ps --filter label=com.docker.compose.project=shop-b --format '{{.Names}} {{.Ports}}'
docker volume ls --filter label=com.docker.compose.project=shop-b
docker exec shop-a-web-1 getent hosts cache
docker exec shop-b-web-1 getent hosts cache
docker exec shop-a-web-1 getent hosts shop-b-cache-1 || echo "not visible from shop-a"
```

`ls` lists two projects with two containers each. The containers, network and volume of B all carry B's prefix. `cache` resolves to `10.201.0.x` from A and `10.201.1.x` from B, and A can't resolve B's cache at all: two networks, two DNS views.

**Check.** You've finished if `docker compose ls` shows `shop-a` and `shop-b` running at the same time, both answer `200` on their own port, and `cache` resolves to a different subnet in each.

**Clean up.** `down` without `-v` keeps the volumes (Chapter 9), so remove them explicitly:

```bash
docker compose -p shop-a down -v
docker compose -p shop-b down -v
docker compose ls --filter name=shop          # nothing left
```

## In Lumen

On Lumen's development Mac, three Lumens can exist at once, and they are kept apart exactly as above (Figure 13.2).

**The plain development servers.** The web UI's Vite dev server runs directly on macOS on port 5173, often with the APIs' own development servers beside it on their usual ports (8000 and so on). None of this is Docker; but it occupies host ports, so the Docker copies must avoid them.

**The main stack, project `lumen-compose`.** `compose.yaml` sets `name: lumen-compose` at the top, so it's the same project from whatever folder you run it. The base publishes no host ports at all; its own header calls it the "production-safe base: no host ports published". The development layer, `compose.override.yaml`, adds them, and its comment states the rule: every host port in the 18000–18999 range and bound to 127.0.0.1, "so this stack never collides with the regular dev servers (8000, 8003/8004, 5173, 6379, ...) and is never reachable from the network". The proxy is `127.0.0.1:18080`, PostgreSQL `127.0.0.1:18432`, and so on.

**The imaging test lab, project `lumen-dicom-lab`.** This is a whole second copy of Lumen, built from the same three files production uses, `compose.yaml` plus `compose.prod.yaml` plus `compose.dicom.yaml`, with `--profile dicom`. The scripts that drive it live in a separate lab repository. Because `name: lumen-compose` is in the file, the lab must override it from outside, by `-p` or the environment variable, both of which win over `name:`. `docker compose ls` shows it, and the label filter shows its shape:

```text
$ docker ps --filter label=com.docker.compose.project=lumen-dicom-lab --format '{{.Names}} {{.Ports}}'
lumen-dicom-lab-media-1           8000/tcp
lumen-dicom-lab-proxy-1           127.0.0.1:9443->9443/tcp, 127.0.0.1:19080->8080/tcp, 127.0.0.1:19443->8443/tcp
lumen-dicom-lab-reports-ingest-1  8000/tcp
lumen-dicom-lab-reports-1         8000/tcp
lumen-dicom-lab-postgres-1        5432/tcp
lumen-dicom-lab-minio-1           9000/tcp
lumen-dicom-lab-redis-1           6379/tcp
```

Only the proxy publishes anything. That follows from the production layer: `compose.prod.yaml` publishes the proxy's HTTPS and HTTP ports and nothing else, and it makes all three of them variables with defaults (bind address `0.0.0.0`, HTTPS 443, HTTP 80), and `compose.dicom.yaml` does the same for the ingest port (default 9443). The lab sets the bind address to 127.0.0.1 and moves HTTP and HTTPS to 19080 and 19443, clear of the main stack's 18xxx range. It runs the production layering for real, ports included, without colliding with anything and without being reachable from the network.

**The subnet.** Lumen pins its network because the proxy needs a fixed address. Reports and Media trust forwarded headers only from the proxy's IP. So `compose.yaml` writes every address with one variable: the subnet `${LUMEN_NET_PREFIX:-10.89.0}.0/24`, the proxy's `ipv4_address` `${LUMEN_NET_PREFIX:-10.89.0}.10`, and the trusted-proxy settings of Reports and Media from the same expression. The main stack uses the default; the lab sets another prefix, and every trusted address follows it. The variable is ordinary configuration, not a secret.

**The images.** Every Lumen image is tagged `${LUMEN_IMAGE_TAG:-dev}`. The main stack builds `lumen/reports:dev`, and the lab builds its own `:dicom-lab` tags, so rebuilding the lab from another branch never swaps the code under the main stack.

<figure class="diagram">
<svg viewBox="0 0 720 360" role="img" aria-label="Three copies of Lumen on one Mac: the Vite dev server on macOS, and inside the Docker VM the lumen-compose project and the lumen-dicom-lab project, each with its own host ports, subnet prefix and image tag.">
<defs><marker id="dk13-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="20" width="680" height="320" rx="6" class="box"/>
<text x="40" y="44" class="bold">The development Mac</text>
<rect x="40" y="60" width="200" height="74" rx="4" class="box"/>
<text x="140" y="86" text-anchor="middle" class="bold">Vite dev server</text>
<text x="140" y="106" text-anchor="middle" class="small">on macOS · :5173</text>
<text x="140" y="122" text-anchor="middle" class="small muted">not Docker</text>
<rect x="40" y="160" width="200" height="74" rx="4" class="box"/>
<text x="140" y="186" text-anchor="middle" class="bold">browser</text>
<text x="140" y="206" text-anchor="middle" class="small">127.0.0.1 only</text>
<rect x="270" y="60" width="410" height="264" rx="6" class="box"/>
<text x="475" y="82" text-anchor="middle" class="bold">Docker VM: one engine</text>
<rect x="290" y="96" width="180" height="212" rx="4" class="box"/>
<text x="380" y="118" text-anchor="middle" class="bold">lumen-compose</text>
<text x="380" y="138" text-anchor="middle" class="small">name: in compose.yaml</text>
<text x="380" y="166" text-anchor="middle" class="small">ports 18000-18999</text>
<text x="380" y="184" text-anchor="middle" class="small">proxy 127.0.0.1:18080</text>
<text x="380" y="212" text-anchor="middle" class="small">prefix 10.89.0 (default)</text>
<text x="380" y="240" text-anchor="middle" class="small">images :dev</text>
<text x="380" y="270" text-anchor="middle" class="small muted">base + override</text>
<rect x="490" y="96" width="170" height="212" rx="4" class="box accent"/>
<text x="575" y="118" text-anchor="middle" class="bold">lumen-dicom-lab</text>
<text x="575" y="138" text-anchor="middle" class="small">name set from outside</text>
<text x="575" y="166" text-anchor="middle" class="small">proxy :19080, :19443</text>
<text x="575" y="184" text-anchor="middle" class="small">ingest :9443</text>
<text x="575" y="212" text-anchor="middle" class="small">another prefix</text>
<text x="575" y="240" text-anchor="middle" class="small">images :dicom-lab</text>
<text x="575" y="270" text-anchor="middle" class="small muted">base + prod + dicom</text>
<line x1="240" y1="190" x2="288" y2="184" marker-end="url(#dk13-arrow2)"/>
<polyline points="240,222 256,222 256,318 575,318 575,310" marker-end="url(#dk13-arrow2)" class="dashed"/>
<text x="250" y="256" text-anchor="end" class="small">HTTP</text>
</svg>
<figcaption>Figure 13.2 — Lumen's three copies on one Mac. The two Compose projects differ in project name, host-port range, subnet prefix and image tag, and the Docker copies stay clear of the dev servers' ports.</figcaption>
</figure>

## How it fails

- **`up` in a second folder "takes over" the first stack.** Both folders have the same name (two checkouts both called `app`, say), so both are project `app`. Compose sees the existing containers by their labels and recreates them from the new files. Use `-p` or a top-level `name:`, and run `docker compose ls` before you start a copy.
- **`port is already allocated`.** Another project, a non-Docker process or a leftover container holds the host port. `docker ps --format '{{.Names}} {{.Ports}}'` shows Docker's holders; on a Mac, `lsof -nP -iTCP:<port> -sTCP:LISTEN` shows any process. Change the copy's port variable.
- **`Pool overlaps with other one on this address space`.** A fixed subnet matches another network's. `docker network inspect -f '{{.Name}} {{range .IPAM.Config}}{{.Subnet}}{{end}}' $(docker network ls -q)` lists them all. Move the prefix.
- **The second copy has the first copy's data.** A volume with a fixed `name:` or `external: true` is shared across projects. Remove the fixed name unless sharing is the point.
- **`container_name` conflicts.** The engine reports that the container name is already in use. Remove `container_name:` from anything you want to run twice.
- **`down` removed the wrong copy, or didn't remove anything.** `down` acts on the project name, not on the files: `docker compose down` in a folder whose name differs from the `-p` you used at `up` finds nothing. Always pass the same `-p` to `down` that you passed to `up`.
- **A copy runs old or foreign code.** Two copies share one image tag, and the other copy rebuilt it. Give each copy its own tag.

## Evidence

```bash
docker compose ls --all                                          # every project, running or stopped, and its files
docker compose config | head -1                                  # which project name this folder resolves to
docker ps --filter label=com.docker.compose.project=<p> --format '{{.Names}} {{.Ports}}'
docker network ls --filter label=com.docker.compose.project=<p>  # a project's networks
docker volume ls --filter label=com.docker.compose.project=<p>   # a project's volumes
docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' <container>   # who owns this container
docker compose -p <p> port <service> <container-port>            # which host port a copy got
```

## Workbook

1. You have two checkouts of a repository, `~/work/app` and `~/review/app`, and the Compose file has no `name:`. You run `docker compose up -d` in each. What happens, and why?
2. The file sets `name: shop`, and your `.env` file sets `COMPOSE_PROJECT_NAME=shop-test`. Which project does `docker compose up -d` start, and which does `docker compose -p shop up -d` start?
3. A second copy fails with `port is already allocated`. Which parts of it are already running, and what is the smallest command to finish starting it once you've chosen a new port?
4. Why does a stack whose base file publishes no ports and uses no fixed subnet let you run any number of copies with nothing but `-p`?
5. Two copies of a stack pin their subnets with a prefix variable, but the API's trusted-proxy setting is written as a literal `10.201.0.10`. What goes wrong in the second copy, and how would you notice?

## Answers

1. Both directories are named `app`, so both runs resolve to the project `app`. The second `up` finds the first checkout's containers by their `com.docker.compose.project=app` label and recreates them from the second checkout's files, so you end up with one stack, not two. Give each copy its own name with `-p` or `COMPOSE_PROJECT_NAME` (A project is a name; Labels).
2. The first starts `shop-test`, because the environment variable outranks the file's `name:`. The second starts `shop`, because `-p` outranks everything (A project is a name; lab step 2).
3. The network and the services that don't publish the clashing port are up; the service that publishes it was created but not started. Run the same `up -d` again with the new port value, under the same `-p`: Compose leaves what's running alone and recreates only the failed service (What the name does not scope; lab step 5).
4. The project name already separates containers, networks and volumes (Figure 13.1). The only engine-wide resources a stack can claim are host ports and fixed subnets, and that base claims neither, so copies have nothing to clash over.
5. In the second copy the proxy has the address `<new prefix>.10`, so the API sees requests from an address it doesn't trust and ignores the forwarded headers: client IPs in its logs become the proxy's, and anything that depends on the original scheme or host may misbehave. Nothing fails at start-up, so you'd notice in the logs. Write every dependent address with the same variable (Fixed subnets; In Lumen).

<p class="sources">Sources: Docker Docs: Specify a project name (precedence of -p, COMPOSE_PROJECT_NAME, top-level name, directory; allowed characters), Networking in Compose (the project_default network, project name from the directory), docker compose ls, docker compose config, docker compose port, docker compose down and docker compose up CLI references; Compose file reference: Services (container_name and scaling), Container specification (labels, the reserved com.docker.compose prefix, networks ipv4_address), Workload specification (ports: host IP defaults to all interfaces, unassigned host port allocated by the runtime), Networks (ipam, name, external), Volumes (name used as is, external, the project_volume naming); Engine networking overview (published ports, address pools); behaviour of the overlap and port-allocated errors observed on Docker Engine 24.0.5 with Compose v2.20.</p>
