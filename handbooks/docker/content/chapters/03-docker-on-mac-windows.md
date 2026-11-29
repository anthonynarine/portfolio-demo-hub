---
number: 3
slug: docker-on-mac-windows
title: Docker on a Mac or Windows: the Linux VM and its limits
objective: Locate the Linux virtual machine that Docker Desktop runs your containers in, read and set its CPU and memory limits, and recognize the slowdowns that come from the VM rather than from your code.
status: draft
---

## What you see

You open Docker Desktop and its dashboard lists your containers, their ports and a small CPU and memory graph. In the terminal, `docker run --rm alpine:3.20.3 uname -a` prints a Linux kernel version, even though you are on macOS or Windows. `docker stats` says your container's memory limit is 3.84 GiB, though your laptop has 8 or 16 GB. And when the stack is busy, the whole laptop gets sluggish: the browser stutters and the fans spin up, and `docker stats` blames no single container.

Chapter 1 said a container is a process on a Linux kernel. macOS and Windows don't have a Linux kernel. So where are your containers running?

## Under the hood

### There is a virtual machine

Docker Desktop on a Mac or a Windows laptop starts a small Linux **virtual machine** and runs the Docker Engine, containerd, runc and every one of your containers inside it. The `docker` command on your laptop is just the client from Chapter 1's Figure 1.2: it sends its API requests into the VM. So everything Chapter 1 said is still true, but it is true *inside the VM*. The kernel your containers share is the VM's kernel, and the "host" whose PIDs `docker top` shows is the VM, not your Mac.

<figure class="diagram">
<svg viewBox="0 0 720 330" role="img" aria-label="On a laptop, the docker CLI talks to Docker Desktop, which runs a Linux VM; the engine and every container run inside the VM, which gets a fixed share of the laptop's CPUs, memory and disk; published ports and file shares cross the VM boundary.">
<defs><marker id="dk03-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="20" width="680" height="290" rx="6" class="box"/>
<text x="40" y="44" class="bold">Your laptop (macOS or Windows): all CPUs, all memory, the disk</text>
<rect x="40" y="70" width="160" height="56" rx="4" class="box"/>
<text x="120" y="96" text-anchor="middle" class="bold">docker CLI</text>
<text x="120" y="114" text-anchor="middle" class="small muted">terminal, IDE</text>
<rect x="40" y="150" width="160" height="56" rx="4" class="box"/>
<text x="120" y="176" text-anchor="middle" class="bold">browser</text>
<text x="120" y="194" text-anchor="middle" class="small muted">localhost:8080</text>
<rect x="40" y="230" width="160" height="56" rx="4" class="box"/>
<text x="120" y="256" text-anchor="middle" class="bold">project files</text>
<text x="120" y="274" text-anchor="middle" class="small muted">your source code</text>
<rect x="290" y="60" width="390" height="236" rx="6" class="box accent"/>
<text x="485" y="84" text-anchor="middle" class="bold">Linux VM · e.g. 4 CPUs, 3.8 GiB memory, 1 GB swap</text>
<rect x="310" y="100" width="350" height="40" rx="4" class="box"/>
<text x="485" y="125" text-anchor="middle">Linux kernel · dockerd · containerd · runc</text>
<rect x="310" y="156" width="105" height="56" rx="4" class="box"/>
<text x="362" y="189" text-anchor="middle">proxy</text>
<rect x="432" y="156" width="105" height="56" rx="4" class="box"/>
<text x="484" y="189" text-anchor="middle">api</text>
<rect x="555" y="156" width="105" height="56" rx="4" class="box"/>
<text x="607" y="189" text-anchor="middle">db</text>
<rect x="310" y="228" width="350" height="50" rx="4" class="box"/>
<text x="485" y="250" text-anchor="middle">virtual disk: images, layers, volumes</text>
<text x="485" y="268" text-anchor="middle" class="small muted">grows inside its own limit</text>
<line x1="200" y1="98" x2="308" y2="118" marker-end="url(#dk03-arrow)"/>
<text x="250" y="94" text-anchor="middle" class="small">API</text>
<line x1="200" y1="178" x2="308" y2="182" marker-end="url(#dk03-arrow)"/>
<text x="250" y="168" text-anchor="middle" class="small">-p port</text>
<line x1="200" y1="258" x2="308" y2="200" marker-end="url(#dk03-arrow)" class="dashed"/>
<text x="236" y="284" text-anchor="middle" class="small">bind mount</text>
</svg>
<figcaption>Figure 3.1 — Docker Desktop runs the engine and every container in one Linux VM. The VM has a fixed share of the laptop; the CLI, published ports and bind-mounted files all cross its boundary.</figcaption>
</figure>

How the VM is created depends on the platform:

<div class="pairs">
<div><span>Mac</span><p>Docker Desktop uses a virtual machine manager built on Apple's frameworks. The current choices are Apple's Virtualization framework and, on Apple silicon, Docker's own Docker VMM (in beta). The older HyperKit is deprecated and only for Intel Macs.</p></div>
<div><span>Windows</span><p>The default backend is WSL 2, the Linux environment built into Windows, which runs a utility VM. Docker Desktop can also use Hyper-V directly.</p></div>
<div><span>Linux</span><p>Docker Engine runs natively, with no VM at all: containers are processes on your own kernel, as in Chapter 1. (Docker Desktop for Linux, if you choose it, still runs a VM, using QEMU.)</p></div>
</div>

### The VM's limits are your containers' limits

The VM gets a fixed slice of your laptop, and every container shares that slice. On a Mac, and on Windows with the Hyper-V backend, you set it in **Settings → Resources**:

<div class="pairs">
<div><span>CPU limit</span><p>How many of the laptop's CPUs the VM may use.</p></div>
<div><span>Memory limit</span><p>How much RAM the VM may use. The default is half the host's memory.</p></div>
<div><span>Swap</span><p>Swap space inside the VM, 1 GB by default.</p></div>
<div><span>Disk usage limit</span><p>The most the VM's virtual disk may grow to: images, build cache, containers' writable layers and volumes all live there.</p></div>
</div>

With the WSL 2 backend these settings are not in Docker Desktop. Windows manages the WSL 2 utility VM, and you set its memory, processors and swap in a `.wslconfig` file in your Windows user folder, as described in Microsoft's WSL documentation.

Two consequences follow. First, a container can never use more than the VM has, whatever limit you give it: the `3.84 GiB` in `docker stats` is the VM's memory, which is what an unlimited container's limit becomes. Second, the VM's memory is real memory taken from your laptop. If the laptop itself doesn't have enough left for macOS, your browser, your editor *and* the VM, the operating system starts swapping to disk, and then everything slows down at once, inside and outside Docker. Neither `docker stats` nor any container log will tell you this; you have to look at the laptop.

<figure class="diagram">
<svg viewBox="0 0 720 250" role="img" aria-label="An 8 GB laptop's memory split between macOS and its apps and the Docker VM; the containers share the VM's slice, and when the two together need more than 8 GB the laptop swaps to disk.">
<defs><marker id="dk03-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="20" y="30" class="bold">The laptop's memory: 8 GB</text>
<rect x="20" y="44" width="340" height="56" rx="4" class="box"/>
<text x="190" y="68" text-anchor="middle" class="bold">macOS and its apps</text>
<text x="190" y="88" text-anchor="middle" class="small muted">browser, editor, dev server, tools</text>
<rect x="360" y="44" width="200" height="56" rx="4" class="box accent"/>
<text x="460" y="68" text-anchor="middle" class="bold">Docker VM</text>
<text x="460" y="88" text-anchor="middle" class="small muted">about 3.8 GiB</text>
<rect x="560" y="44" width="140" height="56" rx="4" class="box dashed"/>
<text x="630" y="68" text-anchor="middle">over budget</text>
<text x="630" y="88" text-anchor="middle" class="small muted">spills to disk</text>
<line x1="460" y1="100" x2="460" y2="138" marker-end="url(#dk03-arrow2)"/>
<text x="468" y="124" class="small">shared by every container</text>
<rect x="300" y="140" width="125" height="44" rx="4" class="box"/>
<text x="362" y="167" text-anchor="middle">proxy</text>
<rect x="437" y="140" width="125" height="44" rx="4" class="box"/>
<text x="499" y="167" text-anchor="middle">api</text>
<rect x="575" y="140" width="125" height="44" rx="4" class="box"/>
<text x="637" y="167" text-anchor="middle">db</text>
<text x="360" y="222" text-anchor="middle" class="small">swap: when the two together need more than 8 GB, every process slows, inside the VM too</text>
</svg>
<figcaption>Figure 3.2 — The VM's memory comes out of the same 8 GB as everything else on the laptop. A container can't exceed the VM's slice, and the laptop can't exceed its own memory without swapping.</figcaption>
</figure>

### Two kinds of boundary crossing

Most of the day-to-day surprises of Docker Desktop come from things that must cross the VM boundary.

**Ports.** When you publish a port with `-p 8080:80`, Docker Desktop forwards it out of the VM so that the service is reachable at `localhost:8080` on your laptop. Going the other way, a container that needs to reach a service running directly on your laptop (a database you started outside Docker, say) can use the special name `host.docker.internal`, which Docker Desktop resolves to your host. Note also that `-p 8080:80` listens on all of the host's interfaces by default; write `-p 127.0.0.1:8080:80` if you only want it reachable from the laptop itself.

**Files.** A **bind mount** (Chapter 9) puts a folder from your laptop inside a container, which is how a development setup lets you edit code in your editor and see it change in the container. On a Mac, that folder lives on macOS, outside the VM, so every read and write travels through Docker Desktop's file-sharing layer. VirtioFS is the default implementation, with gRPC FUSE as an alternative. It works well for ordinary projects; for very large trees (Docker cites repositories of 100,000 files and more), Docker offers *synchronized file shares* in its paid subscriptions, which keep a cached copy inside the VM. Files in a **named volume**, by contrast, never leave the VM's disk.

### Two kinds of CPU

The VM runs the same CPU architecture as your laptop: `arm64` (`aarch64`) on an Apple silicon Mac, `amd64` (`x86_64`) on most Windows laptops and Intel Macs. Chapter 2 showed that a multi-platform image has one manifest per architecture and Docker picks yours. But some images are published only for `amd64`, and some servers you deploy to are `amd64` while your laptop is not.

You can ask for another platform with `--platform linux/amd64`. On Apple silicon, Docker Desktop then runs the image under **emulation**: each instruction is translated as it runs. It works, but it is slower than native, and Docker's documentation warns that emulated builds in particular can be much slower. On Macs that use the Apple Virtualization framework, Settings has an option to use Rosetta for `x86_64`/`amd64` emulation instead of the default emulator.

## Lab

You need Docker Desktop on a Mac or Windows (on Linux with Docker Engine, steps 1 to 3 still work and show your own machine instead of a VM). Two pinned images, `alpine:3.20.3` and `nginx:1.27.2-alpine`; no data of any kind.

**1. Meet the VM.**

```bash
docker info --format 'CPUs={{.NCPU}}  Memory={{.MemTotal}} bytes  OS={{.OperatingSystem}}  Arch={{.Architecture}}'
docker run --rm alpine:3.20.3 uname -srm
```

The first line prints how many CPUs and how much memory the *VM* has (memory in bytes: divide by 1,073,741,824 for GiB) and its architecture. The second prints a Linux kernel version and architecture, from inside a container: the VM's kernel, not your laptop's operating system.

**2. Compare it with the laptop.** On a Mac:

```bash
sysctl -n hw.ncpu hw.memsize      # the Mac's own CPUs and memory in bytes
sysctl vm.swapusage               # how much the Mac is swapping right now
```

On Windows, open Task Manager's Performance tab. Write the two sets of numbers down side by side; the VM's should be smaller. That gap is the slice you gave away.

**3. An unlimited container sees the VM.**

```bash
docker run -d --name lab-vm alpine:3.20.3 sleep 600
docker stats --no-stream lab-vm
docker exec lab-vm sh -c 'nproc; free -m | head -2'
```

`MEM USAGE / LIMIT` shows the VM's total memory as the limit, and `nproc` and `free` agree with step 1, not with step 2.

**4. Change the VM, and watch the numbers follow.** In Docker Desktop, open Settings → Resources (on WSL 2, edit `.wslconfig` instead and restart WSL with `wsl --shutdown`), lower the memory limit by 1 GB, apply, and wait for Docker to restart. Run step 1 again: `MemTotal` drops by about 1 GB. Put the setting back afterwards.

**5. Cross the port boundary.**

```bash
docker run -d --name lab-web -p 127.0.0.1:8099:80 nginx:1.27.2-alpine
curl -s http://127.0.0.1:8099/ | grep '<title>'
```

`curl` on your laptop prints `<title>Welcome to nginx!</title>`: nginx listens on port 80 inside its container, in the VM, and the request reached it through the published port on your laptop's loopback address.

**6. (Apple silicon only) Run the other architecture.**

```bash
docker run --rm alpine:3.20.3 uname -m
docker run --rm --platform linux/amd64 alpine:3.20.3 uname -m
```

The first prints `aarch64`, the second `x86_64`: the same tag, a different image from its index, running under emulation. Docker may warn that the platform doesn't match your host; that warning is the point.

**Check.** You've finished if you can state your VM's CPUs and memory, show that they are smaller than your laptop's, show that an unlimited container's limit equals the VM's memory, and fetch a page from a container through a published port.

**Clean up.**

```bash
docker rm -f lab-vm lab-web
docker image rm nginx:1.27.2-alpine     # optional
docker image rm --force alpine:3.20.3   # optional: also removes the amd64 copy pulled in step 6
```

## In Lumen

Lumen's development machine is an Apple silicon Mac with 8 GB of memory, and its Docker VM has 4 CPUs and about 3.8 GiB (`docker info` reports `MemTotal` as 4,123,373,568 bytes). That VM has to hold a lot. The main Lumen stack (proxy, Reports API, Media API, PostgreSQL, MinIO and Redis) runs as one Compose project, and Chapter 13's case study adds a second, complete copy of the stack for imaging tests, with a simulated scanner and a gateway beside it, in the same VM at the same time. On top of that, the web UI's development server often runs outside Docker on the Mac itself.

That is where this chapter's two warnings met. On one day of imaging tests, viewing a study was slow, frames took seconds to appear, and some requests failed with `503`. Two separate things were going on:

- **The laptop was out of memory.** macOS reported more than 12 GB of swap in use on an 8 GB machine. With the VM holding its 3.8 GiB and macOS, the browser and the tooling needing the rest, the Mac was paging constantly, which slows every process on it, including the VM's (Figure 3.2).
- **One container had a one-CPU limit and a costly code path.** The Media API in the test copy ran with the production layer's limit of one CPU and 512 MB, and it was creating a new S3 storage client for every image frame it served. Creating that client cost about 3.7 seconds of CPU each time, measured in that one-CPU container. Under a viewer's burst of parallel frame requests the single CPU was saturated, responses took from 1.5 to 32 seconds, and the Reports API in front of it gave up and answered `503`.

The fix for the second was in the code, not in Docker: Media now opens one S3 client per worker process when it starts and reuses it for every request. Chapter 16 tells that half of the story in full, with the commands that found it. The lesson for this chapter is the first half: before you blame a container, check the laptop. `docker stats` showed no single container at its memory limit, because the shortage was outside the VM entirely.

Lumen's development override also follows the port advice above: it publishes its ports on `127.0.0.1` only, so the development stack is reachable from the Mac but not from the rest of the network.

## How it fails

- **"Everything is slow, but no container looks busy."** The laptop is short of memory and swapping, or the VM's CPUs are saturated by the sum of all containers. Look outside Docker first: `sysctl vm.swapusage` or Activity Monitor on a Mac, Task Manager on Windows. Then reduce what runs at once, or give the VM less memory so macOS has enough (counter-intuitive, but a VM that forces the host to swap is slower than a smaller one that doesn't).
- **"My container was OOM-killed at 3.8 GB, but I set no limit."** With no container limit, the effective limit is the VM's memory. Raise the VM's memory limit, or find out why the container needs that much.
- **"Docker says the disk is full, but my Mac has 200 GB free."** The VM's virtual disk hit its own limit. `docker system df` shows what is using it: images, build cache, containers and volumes. Remove what you don't need (`docker image prune`, `docker builder prune`), or raise the disk limit in Settings.
- **"It works on my Mac and crashes on the server" (or the reverse).** A platform mismatch: an `arm64`-only image on an `amd64` server, or an `amd64`-only image running emulated, and slowly, on your Mac. Check the architecture with `docker image inspect --format '{{.Architecture}}' <image>` and build for the platform you deploy to (Chapter 17).
- **"My container can't reach the database I run on my laptop."** Inside the container, `localhost` is the container itself (its own network namespace, Chapter 1), not your laptop. Use `host.docker.internal`.
- **"My dev server doesn't notice file changes," or a big project builds slowly inside a container.** File events and file reads cross the file-sharing layer. Keep generated, heavy directories (dependencies, build output) in a named volume rather than the bind mount, and only bind-mount the source you edit.
- **Changing Resources settings and expecting running containers to notice.** Docker Desktop restarts the VM to apply them; every container stops and starts again.

## Evidence

```bash
docker info --format '{{.NCPU}} CPUs, {{.MemTotal}} bytes, {{.Architecture}}'   # the VM's share
docker run --rm alpine:3.20.3 uname -srm                                       # the VM's kernel and architecture
docker stats --no-stream                                                       # per-container use against limits
docker system df                                                               # the VM disk: images, cache, volumes
docker image inspect --format '{{.Os}}/{{.Architecture}}' <image>              # which platform an image is
sysctl -n hw.memsize && sysctl vm.swapusage                                    # (Mac) the laptop's memory and swap
```

## Workbook

1. On a Mac, `docker top` lists a container's process with PID 4321, but Activity Monitor has no process with that PID. Why?
2. Your laptop has 16 GB of memory and the Docker VM is set to 12 GB. The stack runs, but the browser and editor are painfully slow. What would you change first, and why might that make Docker faster too?
3. A container started with `-p 5432:5432` makes a development database reachable from other machines on the café Wi-Fi. What one change keeps it reachable from your laptop only?
4. An image runs fine on an Apple silicon Mac and fails on an `amd64` cloud server with an "exec format error". What happened?
5. Why does `free -m` inside a container on a Mac show neither your Mac's memory nor the container's limit?

## Answers

1. The process runs inside Docker Desktop's Linux VM, and `docker top` reports its PID in the VM's kernel. Activity Monitor lists macOS processes, and the VM appears there only as Docker Desktop's own virtualization processes, never as the individual programs inside it (Figure 3.1).
2. Lower the VM's memory limit so macOS keeps enough for itself. When the laptop has to swap, every process slows down, including the VM, so a VM that leaves the host room can perform better than a bigger one that pushes it into swap (Under the hood, The VM's limits; In Lumen).
3. Publish on the loopback address: `-p 127.0.0.1:5432:5432`. A published port listens on all interfaces by default, and the loopback address restricts it to connections from the laptop itself (Two kinds of boundary crossing).
4. The image was built only for `arm64`, the Mac's architecture, so the server has no manifest for its own platform and its kernel can't execute the binaries. Build for `linux/amd64`, or for both platforms in one image index (Two kinds of CPU; Chapter 17).
5. `free` reads the memory figures of the kernel it runs on, which is the VM's kernel. A cgroup limit doesn't change what the process sees (Chapter 1), and the Mac's memory is outside the VM altogether (lab step 3).

<p class="sources">Sources: Docker Docs: Docker Desktop settings (Resources: CPU limit, memory limit with its 50% default, swap with its 1 GB default, disk usage limit; WSL 2 limits set on the utility VM; Rosetta for x86_64/amd64 emulation), Virtual Machine Managers for Docker Desktop (Apple Virtualization framework, Docker VMM, HyperKit, WSL 2, QEMU on Linux), File sharing (VirtioFS, gRPC FUSE), Synchronized file shares, Networking how-tos (host.docker.internal, published ports on localhost), Engine networking overview (published ports bind to all interfaces by default), Multi-platform builds (emulation is slower), docker system info, docker container run (--platform) and docker system df CLI references; Docker Engine API, SystemInfo (NCPU, MemTotal); Microsoft Learn: Advanced settings configuration in WSL (.wslconfig).</p>
