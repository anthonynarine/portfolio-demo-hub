---
number: 9
slug: volumes-bind-mounts
title: Volumes and bind mounts, and what down -v deletes
objective: Choose between a named volume, an anonymous volume, a bind mount and a tmpfs for each piece of data in a stack, back a volume up and restore it, and know exactly which command deletes what.
status: draft
---

## What you see

You run `docker compose down` and then `docker compose up -d`, and your development database still has yesterday's rows. Then a teammate's setup instructions say "if anything is weird, run `docker compose down -v`", you do, and the database is empty, the uploaded files are gone, and you are re-creating test users by hand. `docker volume ls` shows a list of names, some readable (`shop_db_data`) and some 64-character hashes nobody recognizes. You edit a config file on your laptop and the container sees the change immediately; you try to write to that same path from inside the container and get `Read-only file system`.

Chapter 1 said every container has a thin writable layer of its own, and that it disappears with the container. Everything you want to keep, or share with the laptop, has to live somewhere else. This chapter is about those somewhere-elses, and about the one flag that removes them.

## Under the hood

### Four kinds of mount

A **mount** puts some storage at a path inside the container, on top of whatever the image had there. Docker offers four kinds that matter for a Compose stack (Figure 9.1):

<div class="pairs">
<div><span>Named volume</span><p>Storage that Docker creates and manages, with a name you choose. It exists independently of any container: remove the container and the volume stays. The right home for a database's data directory or uploaded files.</p></div>
<div><span>Anonymous volume</span><p>A volume with a random name, created when a container needs one but you didn't name it. Docker's documentation says the name is "guaranteed to be unique within a given Docker host", which is another way of saying nobody will recognize it later.</p></div>
<div><span>Bind mount</span><p>A file or directory from the host, mounted into the container. Both sides see the same files, live. The right tool for source code you edit and for configuration files you keep in the repository.</p></div>
<div><span>tmpfs</span><p>Storage in memory. Nothing is ever written to disk, and it is empty every time the container starts. For scratch space and files that must not outlive the process.</p></div>
</div>

In a compose file you declare named volumes once under the top-level `volumes` key and mount them per service. A short-syntax entry is `SOURCE:TARGET[:MODE]`: if `SOURCE` is a path (it should start with `.` or `/`), it is a bind mount; if it is a name, it is a named volume. `MODE` is `rw` (the default) or `ro`:

```yaml
services:
  db:
    image: postgres:16.4-alpine
    volumes:
      - db_data:/var/lib/postgresql/data               # named volume
      - ./db/pg_hba.conf:/etc/postgresql/pg_hba.conf:ro # bind mount, read-only
    tmpfs:
      - /tmp                                            # in memory
volumes:
  db_data:
```

Compose prefixes named volumes with the project name, so `db_data` in project `shop` is the Docker volume `shop_db_data`, labelled with `com.docker.compose.project=shop`. That prefix is how Compose knows which volumes belong to the project, and how two projects keep their data apart (Chapter 13).

The long syntax names each part (`type`, `source`, `target`, `read_only`) and carries options the short form can't, such as `bind.create_host_path: false`. That one matters because of a historical quirk the specification keeps for compatibility: with the short syntax, a bind-mount source path that doesn't exist on the host is **created as an empty directory**. A typo in a config file's path therefore doesn't fail; it mounts an empty folder where your file should be.

<figure class="diagram">
<svg viewBox="0 0 720 340" role="img" aria-label="Four sources at the top: Docker's volume storage for a named and an anonymous volume, a folder on the laptop, and memory; each is mounted at one path in the container, above the container's writable layer and the read-only image layers.">
<defs><marker id="dk09-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="20" width="330" height="64" rx="4" class="box"/>
<text x="185" y="44" text-anchor="middle" class="bold">Docker's volume storage</text>
<text x="185" y="66" text-anchor="middle" class="small muted">/var/lib/docker/volumes · inside the VM on Desktop</text>
<rect x="370" y="20" width="160" height="64" rx="4" class="box"/>
<text x="450" y="44" text-anchor="middle" class="bold">laptop folder</text>
<text x="450" y="66" text-anchor="middle" class="small muted">./config in the repo</text>
<rect x="550" y="20" width="150" height="64" rx="4" class="box dashed"/>
<text x="625" y="44" text-anchor="middle" class="bold">memory</text>
<text x="625" y="66" text-anchor="middle" class="small muted">gone at stop</text>
<rect x="20" y="110" width="680" height="214" rx="6" class="box"/>
<text x="360" y="132" text-anchor="middle" class="bold">the container's view of /</text>
<rect x="40" y="146" width="150" height="56" rx="4" class="box accent"/>
<text x="115" y="170" text-anchor="middle" class="small">/var/lib/postgresql/data</text>
<text x="115" y="190" text-anchor="middle" class="small muted">named volume</text>
<rect x="210" y="146" width="130" height="56" rx="4" class="box"/>
<text x="275" y="170" text-anchor="middle" class="small">/cache</text>
<text x="275" y="190" text-anchor="middle" class="small muted">anonymous volume</text>
<rect x="385" y="146" width="130" height="56" rx="4" class="box"/>
<text x="450" y="170" text-anchor="middle" class="small">/etc/app.conf</text>
<text x="450" y="190" text-anchor="middle" class="small muted">bind mount, ro</text>
<rect x="560" y="146" width="130" height="56" rx="4" class="box dashed"/>
<text x="625" y="170" text-anchor="middle" class="small">/tmp</text>
<text x="625" y="190" text-anchor="middle" class="small muted">tmpfs</text>
<line x1="115" y1="84" x2="115" y2="144" marker-end="url(#dk09-arrow)"/>
<line x1="275" y1="84" x2="275" y2="144" marker-end="url(#dk09-arrow)"/>
<line x1="450" y1="84" x2="450" y2="144" marker-end="url(#dk09-arrow)"/>
<text x="458" y="118" class="small">shared, live</text>
<line x1="625" y1="84" x2="625" y2="144" marker-end="url(#dk09-arrow)" class="dashed"/>
<rect x="40" y="216" width="650" height="40" rx="4" class="box"/>
<text x="365" y="241" text-anchor="middle">writable layer · deleted with the container</text>
<rect x="40" y="266" width="650" height="48" rx="4" class="box"/>
<text x="365" y="287" text-anchor="middle">image layers · read-only</text>
<text x="365" y="304" text-anchor="middle" class="small muted">image files under a mount path are hidden while it is mounted</text>
</svg>
<figcaption>Figure 9.1 — Each mount covers one path of the container's filesystem. Volumes live in Docker's own storage, a bind mount is a folder on the host, and a tmpfs is memory; only the writable layer dies with the container.</figcaption>
</figure>

### Where volumes actually live

Docker's documentation gives a volume's location on the host as `/var/lib/docker/volumes/<name>/_data`, and `docker volume inspect` prints it as `Mountpoint`. On Linux with Docker Engine that is a directory on your own disk. With Docker Desktop, "the host" is the Linux VM from Chapter 3: the path exists inside the VM's virtual disk, not on your Mac or Windows filesystem, which is why you won't find it in Finder, and why volume I/O doesn't pay the file-sharing cost that bind mounts do. It also means volumes count against the VM's disk limit, and that you reach a volume's files through a container, not through your file manager.

### Copy on first mount, and what a mount hides

Two behaviours surprise people.

First, when an **empty** volume is mounted at a path where the image already has files, Docker copies the image's files into the volume. The documentation says "Docker copies the directory's contents into the volume", and the Dockerfile reference says the same of a volume declared with `VOLUME`. Ownership and permissions come along, which is how a fresh volume at a database's data path ends up owned by the database user. A volume that already has data is mounted as it is: nothing is copied, and changes to those files in a newer image don't reach it. The long syntax's `volume.nocopy: true` turns the copy off.

Second, a **bind mount** never copies. Mounting a host directory over a non-empty path in the container hides the image's files there; the bind-mount documentation calls them "obscured by the mount". Bind-mount an empty folder over an application's directory and the application is gone from the container's point of view.

### Anonymous volumes come from images, too

Some images declare `VOLUME` in their Dockerfile. The official PostgreSQL image does, for `/var/lib/postgresql/data` (check with `docker image inspect --format '{{json .Config.Volumes}}' postgres:16.4-alpine`). If you run such an image without mounting anything at that path, Docker creates an anonymous volume there, so the data does survive the container being recreated, but in a volume with a hash for a name. `docker compose up` carries an anonymous volume over to a service's replacement container when it recreates it; `up -V` (`--renew-anon-volumes`) creates fresh ones instead. `docker run --rm` removes a container's anonymous volumes with it. This is where most of the unrecognizable hashes in `docker volume ls` come from. Name the volume and the question goes away.

### What each command deletes

| Command | Containers | Networks | Anonymous volumes | Named volumes | Bind-mounted files |
|---|---|---|---|---|---|
| `docker compose stop` | stopped, kept | kept | kept | kept | never touched |
| `docker compose down` | removed | removed | kept | kept | never touched |
| `docker compose rm -v` | stopped ones removed | kept | removed | kept | never touched |
| `docker compose down -v` | removed | removed | **removed** | **removed** | never touched |
| `docker volume rm <name>` | — | — | that volume | that volume | never touched |

The `down` reference is precise about `-v`: it removes "named volumes declared in the volumes section of the Compose file and anonymous volumes attached to containers". Volumes marked `external: true` are never removed by Compose. A bind mount's source is your own folder, and no Docker command deletes it, though a container with write access can of course change the files in it. If you delete a project's named volume by hand, the specification says Compose simply creates it again, empty, on the next `up`.

So `down -v` is not a "reset Docker" button. It is "delete this project's data". Use it when you mean that.

### Read-only, tmpfs, and ownership

Add `:ro` (or `read_only: true` in the long syntax) to any mount the container should only read: configuration, scripts, policies, certificates produced by another service. A write fails with `Read-only file system`, which turns a bug or an intrusion that tries to rewrite config into a visible error.

A `tmpfs` mount takes options in the form `docker run --tmpfs` documents, for example `/tmp:rw,noexec,nosuid,size=64m`. The Compose Specification lists `mode`, `uid` and `gid` for Compose's `tmpfs` key; the long syntax has `tmpfs.size` and `tmpfs.mode`. Combined with a read-only root filesystem (Chapter 18 returns to hardening), a tmpfs gives a process exactly the writable scratch space it needs and nothing that persists.

Ownership is where non-root containers (Chapter 4) meet volumes. A new, empty volume mounted at a path the image doesn't have is owned by root, mode 755, so a process running as user 10001 can't write to it: `Permission denied`. The fixes, in order of preference: have the image create the directory and `chown` it to its user, so the first-mount copy hands the volume that ownership; or run a one-shot job as root that sets ownership on the volume and exits (Chapter 8); or, for a bind mount, make the host folder writable by that numeric user ID. Inside a volume, users are numbers: a file owned by `10001` belongs to whatever user has ID 10001 in the container that mounts it.

### Backing up a volume with a throwaway container

Since a volume's files are reached through a container, you back one up with a container that exists only for that. Docker's documentation shows the pattern with `--volumes-from` and `tar`; mounting the volume by name works the same way and doesn't need the original container:

```bash
docker run --rm \
  -v shop_db_data:/data:ro \
  -v "$PWD":/backup \
  alpine:3.20.3 tar czf /backup/db_data.tgz -C /data .
```

The volume is mounted read-only at `/data`, your current folder is bind-mounted at `/backup`, and `tar` writes the archive into the folder, so it lands on the laptop. Restoring is the same with the arrows reversed: mount the (new, empty) volume read-write and extract into it.

For a database, a file-level copy is only consistent if the database isn't writing while you take it. Stop the service first, or use the database's own dump tool (`pg_dump` for PostgreSQL), which is the right tool for real data. A tarball of a volume is a fine way to snapshot development data or object-storage files.

<figure class="diagram">
<svg viewBox="0 0 720 220" role="img" aria-label="Backing up: a throwaway alpine container mounts the named volume read-only and the current folder read-write, and tar copies one into the other; then the container is removed.">
<defs><marker id="dk09-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="60" width="180" height="70" rx="4" class="box"/>
<text x="110" y="88" text-anchor="middle" class="bold">volume shop_db_data</text>
<text x="110" y="108" text-anchor="middle" class="small muted">in Docker's storage</text>
<rect x="270" y="40" width="180" height="110" rx="4" class="box accent"/>
<text x="360" y="66" text-anchor="middle" class="bold">alpine, --rm</text>
<text x="360" y="90" text-anchor="middle" class="small">/data (ro)</text>
<text x="360" y="110" text-anchor="middle" class="small">tar czf</text>
<text x="360" y="130" text-anchor="middle" class="small">/backup (rw)</text>
<rect x="520" y="60" width="180" height="70" rx="4" class="box"/>
<text x="610" y="88" text-anchor="middle" class="bold">./db_data.tgz</text>
<text x="610" y="108" text-anchor="middle" class="small muted">on the laptop</text>
<line x1="200" y1="95" x2="268" y2="95" marker-end="url(#dk09-flow)"/>
<text x="234" y="86" text-anchor="middle" class="small">-v :ro</text>
<line x1="450" y1="95" x2="518" y2="95" marker-end="url(#dk09-flow)"/>
<text x="484" y="86" text-anchor="middle" class="small">bind</text>
<text x="360" y="190" text-anchor="middle" class="small muted">restore: same container, volume read-write, tar xzf in the other direction</text>
</svg>
<figcaption>Figure 9.2 — A throwaway container is the bridge between a volume and the laptop: it mounts both, tar copies across, and --rm removes the container.</figcaption>
</figure>

## Lab

You need Docker with Compose v2 and two pinned images, `alpine:3.20.3` and `nginx:1.27.2-alpine`. Synthetic data only: the "data" is a log of timestamps. Work in an empty folder.

**1. Set up.** Create the folders and files:

```bash
mkdir -p site worker
echo '<h1>version 1</h1>' > site/index.html
cat > worker/Dockerfile <<'EOF'
FROM alpine:3.20.3
RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app \
    && mkdir /data && chown app:app /data
USER app
EOF
```

and save this as `compose.yaml`:

```yaml
name: dk-ch09

services:
  writer:
    image: alpine:3.20.3
    command: ["sh", "-c", "date >> /data/log.txt && sleep 3600"]
    volumes:
      - notes:/data

  web:
    image: nginx:1.27.2-alpine
    ports:
      - "127.0.0.1:18590:80"
    volumes:
      - ./site:/usr/share/nginx/html:ro
    tmpfs:
      - /scratch

  worker-broken:
    image: alpine:3.20.3
    user: "10001:10001"
    command: ["sh", "-c", "touch /data/ok && echo wrote /data/ok"]
    volumes:
      - broken:/data
    profiles: ["perm"]

  worker:
    build: ./worker
    image: dk-ch09-worker:lab
    command: ["sh", "-c", "touch /data/ok && echo wrote /data/ok"]
    volumes:
      - fixed:/data
    profiles: ["perm"]

volumes:
  notes:
  broken:
  fixed:
```

The two `worker` services have a profile, so they start only when step 6 asks for them.

**2. A named volume outlives its containers.**

```bash
docker compose up -d
docker compose exec writer cat /data/log.txt
docker volume ls --filter label=com.docker.compose.project=dk-ch09
docker volume inspect --format '{{.Mountpoint}}' dk-ch09_notes
docker compose down
docker compose up -d
docker compose exec writer cat /data/log.txt
```

The first `cat` prints one timestamp. The volume is called `dk-ch09_notes` and its mount point is `/var/lib/docker/volumes/dk-ch09_notes/_data`, inside the VM on Docker Desktop. After `down` and `up`, the containers are new but the log has two lines.

**3. A bind mount is live and, here, read-only.**

```bash
curl -s http://127.0.0.1:18590/
echo '<h1>version 2</h1>' > site/index.html
curl -s http://127.0.0.1:18590/
docker compose exec web sh -c 'echo x > /usr/share/nginx/html/x.html'
```

The page changes from `version 1` to `version 2` without a restart; the write from inside fails with `Read-only file system`.

**4. A tmpfs is memory, and starts empty.**

```bash
docker compose exec web sh -c 'df -h /scratch | tail -1; echo hi > /scratch/a; cat /scratch/a'
docker compose up -d --force-recreate web
docker compose exec web ls /scratch
```

`df` reports a `tmpfs` file system; after the container is recreated, `ls` prints nothing.

**5. Back up, delete, restore.**

```bash
docker run --rm -v dk-ch09_notes:/data:ro -v "$PWD":/backup alpine:3.20.3 tar czf /backup/notes.tgz -C /data .
tar tzf notes.tgz
docker compose down -v
docker volume ls --filter label=com.docker.compose.project=dk-ch09
docker compose run --rm --no-deps -v "$PWD":/backup writer tar xzf /backup/notes.tgz -C /data
docker compose up -d
docker compose exec writer cat /data/log.txt
```

`tar tzf` lists `./log.txt`. `down -v` prints `Volume dk-ch09_notes  Removed`, and the volume list is empty. The `run` creates a new, empty `dk-ch09_notes` and extracts the archive into it, so after `up` the log has all the earlier lines plus a new one.

**6. Ownership on a fresh volume.**

```bash
docker compose --profile perm run --rm worker-broken
docker compose --profile perm build worker
docker compose --profile perm run --rm worker
docker run --rm -v dk-ch09_broken:/v alpine:3.20.3 stat -c '%u:%g %a' /v
docker run --rm -v dk-ch09_fixed:/v alpine:3.20.3 stat -c '%u:%g %a' /v
```

`worker-broken` runs as user 10001 on a volume mounted where the image has no directory, and fails with `touch: /data/ok: Permission denied`. `worker`'s image creates `/data` owned by its user, the empty volume copies that ownership on first mount, and it prints `wrote /data/ok`. The two `stat` lines show it: `0:0 755` for the broken volume, `10001:10001 755` for the fixed one.

**Check.** You've finished if the log survived `down` and was restored after `down -v`, the bind-mounted page changed live but refused writes, the tmpfs came back empty, and the fresh volume's owner explained the permission error.

**Clean up.**

```bash
docker compose --profile perm down -v
docker image rm dk-ch09-worker:lab
docker volume ls --filter label=com.docker.compose.project=dk-ch09   # prints only the header line
rm -rf site worker notes.tgz compose.yaml
```

## In Lumen

Lumen's base compose file declares three named volumes, and each maps to one job:

| Volume | Mounted by | Holds |
|---|---|---|
| `pg_data` | `postgres` at `/var/lib/postgresql/data` | the whole PostgreSQL database |
| `pg_certs` | `pg-certs` (read-write) and `postgres` (`:ro`) | the development TLS key and certificate |
| `minio_data` | `minio` at `/data` | every object in the S3-compatible storage: uploaded images and reference files |

`pg_certs` shows the producer/consumer pattern with ownership handled explicitly. The one-shot `pg-certs` job runs as `user: "0:0"`; its script generates the certificate only if none exists ("an existing certificate is kept, so restarts don't churn it; delete the volume to rotate"), then changes the key's owner to the PostgreSQL user's ID, 999 in the official Debian-based image, with mode 600, because the server refuses to start with a key it doesn't own or that others can read. `postgres` then mounts the same volume read-only. The private key lives only in that volume, never in an image or in git.

Everything else a service needs from the repository is a read-only bind mount: `deploy/postgres/pg_hba.conf` (the file that rejects any non-TLS TCP connection to the database), the certificate script for `pg-certs`, and, for `minio-init`, its script and the `deploy/minio/policies` folder with the access policies it applies. The production layer adds one more, the TLS certificate folder for the proxy, also `:ro`. No container can rewrite the rules it is configured by.

The production layer also shows tmpfs in use. Long-running containers there get a read-only root filesystem and a tmpfs for `/tmp` with `noexec,nosuid,nodev` and a size cap; PostgreSQL gets a small tmpfs for its socket directory owned by user 999, and Redis, which the base file runs with `appendonly no`, keeps its `/data` in a tmpfs, since its contents (caches and short-lived keys) are not meant to persist.

That leaves the question in this chapter's title. On Lumen's development stack, `docker compose down -v` deletes `pg_data` and `minio_data`: the database, with every organization, exam and report, and all stored images. The deployment README names exactly one situation that calls for it, rotating the local development credentials (`gen-dev-secrets.sh --force && docker compose down -v`, "This deletes local data"), because the database and storage were initialized with the old ones. For everything else, plain `down` is the command, and `docker compose run --rm db-init` (Chapter 8) is how the database schema is brought up to date, not a wipe.

## How it fails

- **The database is empty after `down -v`.** That is what `-v` does. Restore from a backup taken as in Figure 9.2, or a `pg_dump`. Leave `-v` out of every routine command and every script.
- **A config file is mounted as an empty directory.** The short syntax created the missing source path. Check the path, and use the long syntax with `bind.create_host_path: false` so a typo is an error.
- **`Permission denied` writing to a volume.** The volume's root is owned by root and the process isn't. Create and `chown` the directory in the image, or fix ownership once with a root one-shot job.
- **The image's files at a path have vanished.** A bind mount is hiding them. Mount somewhere else, or mount a single file instead of the directory.
- **A new image's default files don't show up.** The volume already had data, so nothing was copied on mount. Remove that volume (deliberately) or copy the files in.
- **`docker volume ls` is full of hashes.** Anonymous volumes from images that declare `VOLUME`. Name the volume in the compose file; find the owners with `docker ps -a --filter volume=<name>`.
- **"Disk full" while the Mac has space.** Volumes live on the VM's disk (Chapter 3). `docker system df -v` shows which ones are big.
- **A tarred database won't start after restore.** The copy was taken while the server was writing. Stop it first, or use the database's dump tool.

## Evidence

```bash
docker volume ls --filter label=com.docker.compose.project=<project>   # this project's volumes
docker volume inspect <volume>                     # mount point, labels, creation time
docker compose config --volumes                    # volumes the compose file declares
docker inspect --format '{{json .Mounts}}' <container>   # every mount, its type, source and rw flag
docker image inspect --format '{{json .Config.Volumes}}' <image>   # VOLUME paths that make anonymous volumes
docker ps -a --filter volume=<volume>              # which containers use a volume
docker system df -v                                # how much space each volume takes
```

## Workbook

1. You run `docker compose down` and then `up`. Which of these survive: the database in a named volume, a file written to `/tmp` in the container's writable layer, a file in a tmpfs, a file in a bind-mounted folder?
2. A colleague's compose file mounts `./confg/app.yaml:/etc/app/app.yaml:ro` (note the typo). What happens, and how would the long syntax have caught it?
3. A container running as user 10001 gets `Permission denied` on a brand-new named volume at `/srv/uploads`. Give two fixes.
4. Why do you back up a named volume with a throwaway container rather than copying `/var/lib/docker/volumes/...` on a Mac?
5. What exactly does `docker compose down -v` remove that `docker compose down` doesn't, and what does neither touch?

## Answers

1. The named volume and the bind-mounted folder survive; the writable layer and the tmpfs do not. `down` removes containers, and with them their writable layers and in-memory tmpfs mounts, but keeps volumes, and no Docker command deletes your host folder (Four kinds of mount; What each command deletes; lab steps 2 and 4).
2. With the short syntax, the missing source path is created on the host as an empty directory and mounted, so the application sees a directory where its file should be and fails in a confusing way. With the long syntax and `bind.create_host_path: false`, the missing path is an error at start-up (Four kinds of mount; How it fails).
3. Make the image create `/srv/uploads` and `chown` it to user 10001, so the empty volume copies that ownership on first mount; or run a one-shot job as root that changes the volume's ownership and exits before the service starts (Read-only, tmpfs, and ownership; lab step 6).
4. On Docker Desktop that path is inside the Linux VM, not on the Mac's filesystem, so there is nothing to copy from the Mac side. A container can mount both the volume and a laptop folder and copy between them (Where volumes actually live; Figure 9.2).
5. It also removes the project's named volumes declared in the file and the anonymous volumes attached to its containers, which is the project's data. Neither touches external volumes or bind-mounted host files (What each command deletes; In Lumen).

<p class="sources">Sources: Docker Docs: Volumes (anonymous volumes, copy into an empty volume, volume-nocopy, /var/lib/docker/volumes location, backup and restore with a throwaway container, docker volume ls/inspect, readonly), Bind mounts (host files mounted into the container, pre-existing files obscured, -v creates a missing host path, readonly), tmpfs mounts, Dockerfile reference VOLUME (a new volume is initialized with the image's data), docker compose down (what -v removes, external resources never removed, anonymous volumes kept by default), docker compose rm (-v removes anonymous volumes), docker compose up (-V renews anonymous volumes, mounted volumes kept on recreate); Compose Specification (github.com/compose-spec/compose-spec): services volumes short and long syntax (ro, create_host_path default true and the short syntax creating missing paths, nocopy, tmpfs size and mode), tmpfs options, top-level volumes (created if missing, external, recreated if deleted outside Compose).</p>
