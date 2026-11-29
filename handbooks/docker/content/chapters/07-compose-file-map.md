---
number: 7
slug: compose-file-map
title: The compose file as a map: services, ports, networks and DNS
objective: Read a compose file as a map of containers, networks and published ports, predict which name and port one service uses to reach another, and confirm it with docker compose config, ps and port.
status: draft
---

## What you see

You run `docker compose up -d` in a folder with a `compose.yaml` in it, and the terminal scrolls through a short list:

```text
 Network shop_default  Created
 Container shop-db-1   Started
 Container shop-api-1  Started
 Container shop-web-1  Started
```

Then `docker compose ps` prints a table: one row per container, an image, a status, and a `PORTS` column in which some rows say `127.0.0.1:8080->80/tcp`, others just `5432/tcp`, and some are empty. Your API connects to its database at `db:5432` and it works, though you never wrote an IP address anywhere. Your browser reaches the web UI at `localhost:8080`, but if you put `localhost:8080` into the API's configuration it fails.

None of the names in that output came from you directly. `shop_default`, `shop-api-1` and the host name `db` are all derived from the file and the folder. This chapter shows how. A compose file is a map: a list of services, which networks they sit on, and which of their ports, if any, open a door to your laptop. Once you can read it as a map, you can tell where every connection goes.

## Under the hood

### Services, images and builds

The top-level `services` key lists the parts of your application. Each entry describes one *service*: the containers Compose should run from one image, with one configuration. The service's container gets a generated name, `<project>-<service>-<index>`, such as `shop-api-1`. The index is there because a service can run several identical containers.

A service gets its image in one of two ways. `image: postgres:16.4-alpine` names an image to run, pulling it if it isn't present. `build:` describes how to make one, with a `context` folder and optionally a `dockerfile` and a `target` stage (Chapters 4 and 5). When a service has both, the specification says Compose follows its `pull_policy`, and with none set it first tries to pull the `image:` name and builds from source only if that image isn't found. The image Compose builds carries the `image:` name, which is how another service can reuse it by saying only `image:`.

### The project name

Every Compose resource belongs to a **project**, and the project's name is the prefix on everything it creates. Docker's documentation gives the order in which the name is chosen, highest first:

1. the `-p` command-line flag;
2. the `COMPOSE_PROJECT_NAME` environment variable;
3. the top-level `name:` in the compose file;
4. the base name of the folder that holds the compose file.

A project name may contain only lowercase letters, digits, dashes and underscores, and must start with a letter or digit. Two folders called `app` on the same machine are therefore the *same* project unless something else sets the name, which is a classic way for two checkouts to trample each other. Chapter 13 is about exactly that; for now, set `name:` in the file.

### The default network and the embedded DNS server

Unless you say otherwise, Compose creates one network per project, named `<project>_default`, and attaches every service to it. This is a user-defined bridge network, not the engine's built-in `bridge` network, and the difference matters. Docker's networking documentation says that containers on the default `bridge` network can reach each other by IP address but cannot refer to each other by name, whereas containers on a custom network use **Docker's embedded DNS server**, at the address `127.0.0.11`.

Compose registers each service's name on its network. So inside any container of the project, `api`, `db` and `cache` are host names, and Docker's DNS answers with the current IP address of that service's container. The container's own name (`shop-db-1`) also resolves. You can see the wiring in any container's `/etc/resolv.conf`: its `nameserver` line is `127.0.0.11`.

This is why you never write IP addresses in a compose file. Container addresses are assigned when a container joins the network, and Compose's documentation warns that they are not kept across recreations: a recreated container can come back with a different address, and its service name keeps pointing at it.

<figure class="diagram">
<svg viewBox="0 0 720 330" role="img" aria-label="Inside the project network, services reach each other by service name and container port through the embedded DNS server; only the published port on the host's loopback address leads in from the laptop.">
<defs><marker id="dk07-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="20" width="160" height="56" rx="4" class="box"/>
<text x="100" y="45" text-anchor="middle" class="bold">browser</text>
<text x="100" y="63" text-anchor="middle" class="small muted">on the laptop</text>
<rect x="20" y="130" width="160" height="56" rx="4" class="box accent"/>
<text x="100" y="155" text-anchor="middle" class="bold">127.0.0.1:8080</text>
<text x="100" y="173" text-anchor="middle" class="small muted">published port</text>
<line x1="100" y1="76" x2="100" y2="128" marker-end="url(#dk07-arrow)"/>
<text x="140" y="106" text-anchor="middle" class="small">HTTP</text>
<rect x="220" y="20" width="480" height="290" rx="6" class="box"/>
<text x="460" y="44" text-anchor="middle" class="bold">network shop_default · DNS at 127.0.0.11</text>
<rect x="250" y="130" width="130" height="56" rx="4" class="box"/>
<text x="315" y="155" text-anchor="middle" class="bold">web</text>
<text x="315" y="173" text-anchor="middle" class="small muted">listens :80</text>
<rect x="420" y="130" width="130" height="56" rx="4" class="box"/>
<text x="485" y="155" text-anchor="middle" class="bold">api</text>
<text x="485" y="173" text-anchor="middle" class="small muted">listens :8000</text>
<rect x="420" y="236" width="130" height="56" rx="4" class="box"/>
<text x="485" y="261" text-anchor="middle" class="bold">db</text>
<text x="485" y="279" text-anchor="middle" class="small muted">listens :5432</text>
<rect x="580" y="130" width="100" height="56" rx="4" class="box"/>
<text x="630" y="155" text-anchor="middle" class="bold">cache</text>
<text x="630" y="173" text-anchor="middle" class="small muted">:6379</text>
<rect x="420" y="62" width="260" height="40" rx="4" class="box dashed"/>
<text x="550" y="87" text-anchor="middle" class="small">"api" → 172.28.85.3</text>
<line x1="180" y1="158" x2="248" y2="158" marker-end="url(#dk07-arrow)"/>
<text x="214" y="150" text-anchor="middle" class="small">→ :80</text>
<line x1="380" y1="158" x2="418" y2="158" marker-end="url(#dk07-arrow)"/>
<text x="400" y="122" text-anchor="middle" class="small">api:8000</text>
<line x1="485" y1="186" x2="485" y2="234" marker-end="url(#dk07-arrow)"/>
<text x="525" y="214" text-anchor="middle" class="small">db:5432</text>
<line x1="550" y1="158" x2="578" y2="158" marker-end="url(#dk07-arrow)"/>
<line x1="380" y1="140" x2="418" y2="96" marker-end="url(#dk07-arrow)" class="dashed"/>
<text x="345" y="100" text-anchor="middle" class="small muted">name lookup</text>
</svg>
<figcaption>Figure 7.1 — Inside the project network, services find each other by service name through the embedded DNS server and connect to container ports; only a published port leads in from the laptop.</figcaption>
</figure>

### Ports: published, exposed, and neither

A container listens on its own ports in its own network namespace (Chapter 1). Other containers on the same network can connect to any of them directly; nothing needs to be declared for that. The `ports` key is for something else: **publishing** a container port on the host, so that programs *outside* Docker can reach it.

The short syntax is a quoted string, `[HOST:]CONTAINER[/PROTOCOL]`, where `HOST` can carry an IP address:

```yaml
ports:
  - "8080:80"              # host port 8080 on every interface -> container port 80
  - "127.0.0.1:8080:80"    # the same, but only on the host's loopback address
  - "80"                   # container port 80 on a random free host port
  - "6060:6060/udp"
```

The Compose Specification says that when no host IP is set, the port binds to all network interfaces (`0.0.0.0`), the same default Chapter 3 warned about for `docker run -p`. It also says to quote these strings, because YAML can read some unquoted `a:b` values as base-60 numbers.

The long syntax spells out the same parts as keys and is easier to read in a big file:

```yaml
ports:
  - target: 80          # the container port
    published: "8080"   # the host port (a string; may be a range)
    host_ip: 127.0.0.1
    protocol: tcp
```

`expose` is the weakest of the three. It lists container ports "accessible to linked services" that "should not be published to the host machine", and the specification adds that ports an image already declares with `EXPOSE` are visible to other containers anyway. In practice, `expose` is documentation: a port declared either way appears in the `PORTS` column of `docker compose ps` with no arrow (`6379/tcp`), and nothing is opened to the host.

The rule that resolves the puzzle from "What you see" is in Compose's networking guide: service-to-service communication uses the **container port**. The published port exists only on the host. Inside the network, the web container reaches the API at `api:8000`, whatever host port, if any, the API is published on, and `localhost` inside a container means that container itself.

### Custom networks and fixed addresses

The top-level `networks` key lets you define networks yourself, or configure the default one. A service lists the networks it joins; a service with no `networks` key is implicitly on `default`. `network_mode: none` turns off the container's networking entirely, which suits a job that only writes files.

You can also pin a container to a fixed address on a network with `ipv4_address`. The specification requires that the network then has an `ipam` section with a subnet that covers the address:

```yaml
services:
  proxy:
    networks:
      default:
        ipv4_address: 172.28.85.10
networks:
  default:
    ipam:
      config:
        - subnet: 172.28.85.0/24
```

Fixed addresses are the exception, not the rule: names are better for finding a service. But an address is what a *receiving* program sees as the source of a connection, and some settings are written in addresses, not names. The "In Lumen" section below shows the one case where that matters. The cost of choosing a subnet yourself is that two networks on one engine may not overlap: a second project with the same subnet fails to start with `Pool overlaps with other one on this address space`.

### Reading the map back: config, ps, port

Three commands show you what Compose actually understood, which is not always what you meant:

<div class="pairs">
<div><span>docker compose config</span><p>Parses the file (and any others merged with it, Chapter 11), fills in variables and defaults, and prints the result in canonical form: every short-syntax port turned into the long form, every implicit <code>default</code> network written out, the network's full name. <code>--services</code> lists only the service names, <code>-q</code> only validates.</p></div>
<div><span>docker compose ps</span><p>One row per running container of the project, with its service, status and ports. Add <code>-a</code> to include stopped containers, such as one-shot jobs that have finished (Chapter 8).</p></div>
<div><span>docker compose port</span><p><code>docker compose port SERVICE PRIVATE_PORT</code> prints the host address and port a container port is published on, so a script never has to guess a randomly assigned port.</p></div>
</div>

<figure class="diagram">
<svg viewBox="0 0 720 250" role="img" aria-label="docker compose config turns a short port string into its long form, and the same parts appear in docker compose ps and docker compose port.">
<defs><marker id="dk07-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="30" width="200" height="80" rx="4" class="box"/>
<text x="120" y="56" text-anchor="middle" class="bold">compose.yaml</text>
<text x="120" y="82" text-anchor="middle" class="small">"127.0.0.1:18581:80"</text>
<rect x="270" y="20" width="200" height="140" rx="4" class="box accent"/>
<text x="370" y="44" text-anchor="middle" class="bold">compose config</text>
<text x="290" y="70" class="small">host_ip: 127.0.0.1</text>
<text x="290" y="90" class="small">published: "18581"</text>
<text x="290" y="110" class="small">target: 80</text>
<text x="290" y="130" class="small">protocol: tcp</text>
<text x="290" y="150" class="small muted">mode: ingress</text>
<rect x="520" y="30" width="180" height="56" rx="4" class="box"/>
<text x="610" y="54" text-anchor="middle" class="bold">compose ps</text>
<text x="610" y="73" text-anchor="middle" class="small">127.0.0.1:18581->80/tcp</text>
<rect x="520" y="110" width="180" height="56" rx="4" class="box"/>
<text x="610" y="134" text-anchor="middle" class="bold">compose port api 80</text>
<text x="610" y="153" text-anchor="middle" class="small">127.0.0.1:18581</text>
<line x1="220" y1="70" x2="268" y2="70" marker-end="url(#dk07-flow)"/>
<text x="244" y="62" text-anchor="middle" class="small">parse</text>
<line x1="470" y1="58" x2="518" y2="58" marker-end="url(#dk07-flow)"/>
<line x1="470" y1="130" x2="518" y2="138" marker-end="url(#dk07-flow)"/>
<rect x="20" y="190" width="680" height="44" rx="4" class="box dashed"/>
<text x="360" y="217" text-anchor="middle" class="small">inside the network the same service is simply api:80 · the 18581 door exists only on the host</text>
</svg>
<figcaption>Figure 7.2 — docker compose config expands a short port string into its parts; ps and port show the same mapping from the running side.</figcaption>
</figure>

## Lab

You need Docker with Compose v2. Three pinned images: `nginx:1.27.2-alpine` stands in for an API, `redis:7.4.1-alpine` for a cache, and `alpine:3.20.3` is a client you type commands in. No data of any kind. Work in an empty folder.

**1. Write the map.** Save this as `compose.yaml`:

```yaml
name: dk-ch07

services:
  api:
    image: nginx:1.27.2-alpine
    ports:
      - "127.0.0.1:18581:80"
    networks:
      default:
        ipv4_address: 172.28.85.10

  cache:
    image: redis:7.4.1-alpine
    expose:
      - "6379"

  client:
    image: alpine:3.20.3
    command: ["sleep", "3600"]

networks:
  default:
    ipam:
      config:
        - subnet: 172.28.85.0/24
```

If `172.28.85.0/24` is already used on your machine, step 3 fails with `Pool overlaps`; pick another private `/24` and change both lines.

**2. Read it back before running it.**

```bash
docker compose config --services
docker compose config
```

The first prints `api`, `cache`, `client`. In the second, the port string has become `host_ip`, `published`, `target`, `protocol` (Figure 7.2), `cache` and `client` have gained `networks: default`, and the network has its full name, `dk-ch07_default`.

**3. Start it and look at the doors.**

```bash
docker compose up -d
docker compose ps
docker compose port api 80
```

In `ps`, `api` shows `127.0.0.1:18581->80/tcp`, `cache` shows `6379/tcp` with no arrow (exposed, not published), and `client` shows nothing. `port` prints `127.0.0.1:18581`.

**4. Ask the embedded DNS server.**

```bash
docker compose exec client cat /etc/resolv.conf
docker compose exec client getent hosts api cache dk-ch07-cache-1
```

`resolv.conf` says `nameserver 127.0.0.11`. `getent` answers `172.28.85.10` for `api` (the fixed address) and an address from the same subnet for `cache`, the same one for its container name.

**5. Container port inside, published port outside.**

```bash
docker compose exec client wget -qO- http://api:80/ | grep '<title>'
docker compose exec client wget -T 3 -qO- http://api:18581/
curl -s http://127.0.0.1:18581/ | grep '<title>'
docker compose exec client sh -c 'printf "PING\r\n" | nc -w 2 cache 6379'
```

The first and third print `<title>Welcome to nginx!</title>`: from inside the network you use the container port, from the laptop the published one. The second fails with `Connection refused`, because nothing in the `api` container listens on 18581. The last prints `+PONG`: the cache is reachable on its container port by name, though it is published nowhere.

**Check.** You've finished if `getent` resolved all three names through `127.0.0.11`, `api:80` worked from the client while `api:18581` was refused, and the laptop reached the same page only through `127.0.0.1:18581`.

**Clean up.**

```bash
docker compose down
docker network ls --filter name=dk-ch07     # prints only the header line
```

## In Lumen

Lumen's base file, `compose.yaml`, is one project (`name: lumen-compose`) whose services read like Figure 7.1 at a larger scale: `postgres`, `redis` and `minio` for data; `reports` (the Django Reports API) and `media` (the FastAPI Media API); `proxy`, the nginx container that serves the built web UI and is the browser's only entry point; and one-shot jobs, `pg-certs`, `db-init` and `minio-init`, which Chapter 8 covers. Two more services, an HL7 listener and a DICOM ingest instance of the Reports API, sit behind Compose profiles and start only when asked for.

Everything finds everything else by service name and container port. The Reports API's database URL points at `postgres:5432`, its cache at `redis:6379`, its object storage at `http://minio:9000`, and it calls the Media API server to server at `http://media:8000`. nginx forwards API routes to `reports:8000`. Because nginx normally resolves a host name once, when it loads its configuration, Lumen's proxy configuration sets `resolver 127.0.0.11 valid=10s` and puts the upstream in a variable; the nginx documentation says that when `proxy_pass` contains a variable, a domain name is then looked up through the configured resolver. A comment in the file gives the reason: a recreated container must never leave nginx pinned to a stale address.

The base file publishes **no host ports at all**. Its header calls it a "production-safe base". Host ports come only from a layer on top: the development override publishes each service on `127.0.0.1` with ports in the 18000 range (the proxy on `127.0.0.1:18080`, the Reports API on `18000` "for debugging only"), and the production layer publishes only the proxy, on 443 and 80. Chapter 11 shows how those layers merge.

The one fixed address is the proxy's. The base file gives the default network an `ipam` subnet, `10.89.0.0/24` by default (the prefix is a variable), and pins the proxy at `.10`:

```yaml
proxy:
  networks:
    default:
      # Fixed so reports/media can trust X-Forwarded-* from exactly this address.
      ipv4_address: ${LUMEN_NET_PREFIX:-10.89.0}.10
```

The reason is about trust, not finding things. Behind a proxy, every request an API receives comes from the proxy, so the client's real address travels in `X-Forwarded-For` and related headers, and anyone can send those headers. The application servers are told to believe them only from one source address: the Reports API's setting for trusted proxy IPs, gunicorn's `FORWARDED_ALLOW_IPS` and uvicorn's `FORWARDED_ALLOW_IPS` in the Media API are all set to that same `.10`. A name won't do here, because those settings compare the connection's source address. The prefix is a variable for the reason the lab warned about: a second copy of the stack on the same engine needs its own subnet (Chapter 13).

The certificate job, `pg-certs`, uses `network_mode: none`: it only writes a key and certificate into a volume, so it gets no network at all.

## How it fails

- **`Connection refused` to `localhost:5432` from the API.** Inside a container, `localhost` is the container itself. Use the service name, `db:5432`.
- **The API connects to `db:15432` and is refused.** `15432` is the published host port; inside the network use the container port. Check with `docker compose config` which number is `target`.
- **`Could not resolve host: db`.** The two containers aren't on a common network: one was started with plain `docker run` (the default `bridge` has no name resolution), or the service is on a different custom network, or uses `network_mode`. `docker network inspect <project>_default` lists who is attached.
- **A database reachable from the café Wi-Fi.** `"5432:5432"` binds to every interface. Publish on `127.0.0.1`, or don't publish a port that only other containers need.
- **`Pool overlaps with other one on this address space`.** Another network already uses the subnet you pinned. Choose a different one, or make the subnet a variable.
- **Two checkouts fight over the same containers.** Both folders have the same base name, so they are one project. Set `name:` or `-p` (Chapter 13).
- **A hard-coded IP address worked yesterday.** Container addresses can change on recreation. Use names, and fix an address only where a receiving program needs to trust a source address.

## Evidence

```bash
docker compose config --services                 # what services Compose sees
docker compose config                            # the canonical, fully expanded model
docker compose ps -a                             # containers, status and published ports
docker compose port <service> <container-port>   # where a container port is published
docker network inspect <project>_default         # subnet and attached containers
docker compose exec <service> cat /etc/resolv.conf   # nameserver 127.0.0.11
```

`docker compose config` fills in variables, so its output can contain values from your environment files. Don't paste it anywhere public; `--no-interpolate` prints the file without substituting them.

## Workbook

1. Your folder is called `shop` and the file has no `name:`. What are the names of the default network and of the second container of the `worker` service?
2. A service has `ports: ["127.0.0.1:18432:5432"]`. Which host and port does a program on your laptop use, and which does another service in the project use?
3. A teammate adds `expose: ["8000"]` to the API so the browser can reach it. Why doesn't that work, and what would?
4. Why do containers on the project network resolve each other's names, while two containers started with plain `docker run` and no network option do not?
5. Name one situation where a fixed `ipv4_address` is the right tool, and what the compose file must contain for it to be accepted.

## Answers

1. The project name falls back to the folder's base name, so the network is `shop_default` and the container is `shop-worker-2`, following `<project>-<service>-<index>` (Under the hood, The project name; Services, images and builds).
2. The laptop uses `127.0.0.1:18432`, the published port on the loopback address. Another service uses the service name and the container port, `<service>:5432`, because service-to-service traffic never goes through the host's published port (Ports; Figure 7.1).
3. `expose` only documents a port for other containers, and the specification says such ports should not be published to the host. To reach it from the browser, publish it with `ports`, preferably on `127.0.0.1`, or send the browser through a proxy that is published (Ports: published, exposed, and neither; Chapter 12).
4. Compose attaches its services to a user-defined network, `<project>_default`, where Docker's embedded DNS server at `127.0.0.11` resolves service and container names. Plain `docker run` without `--network` uses the default `bridge` network, on which containers can use IP addresses but cannot refer to each other by name (The default network and the embedded DNS server; lab step 4).
5. When a receiving program must trust connections from one known source, such as an application that accepts `X-Forwarded-*` headers only from its proxy's address. The network must have an `ipam` subnet that covers the address; otherwise Compose rejects the file (Custom networks and fixed addresses; In Lumen).

<p class="sources">Sources: Compose Specification (github.com/compose-spec/compose-spec): name top-level element; services ports (short syntax, all interfaces by default, quoting, long syntax target/published/host_ip/protocol/mode), expose, networks (implicit default network, ipv4_address requires an ipam subnet), network_mode none; Docker Docs: Networking in Compose (project_default network, service-name discovery, CONTAINER_PORT for service-to-service traffic, addresses not kept across recreation), Specify a project name (precedence and allowed characters), Engine networking overview (embedded DNS server at 127.0.0.11, no name resolution on the default bridge), docker compose config, ps and port CLI references; nginx.org: ngx_http_proxy_module proxy_pass (variables resolved through resolver).</p>
