---
number: 1
slug: what-a-container-is
title: What a container really is
objective: Explain a container as an ordinary Linux process with walls around it (namespaces, cgroups and its own root filesystem), and prove each wall exists with commands you run yourself.
status: draft
---

## What you see

You type one line:

```bash
docker run --rm -it alpine:3.20.3 sh
```

A second later you have a prompt. `ls /` shows a complete Linux system: `bin`, `etc`, `usr`, `var`. `ps` lists two processes, and the shell you are typing into is number 1. `hostname` prints a random string of hex. It looks and feels like a small computer that booted in under a second.

It isn't one. Nothing booted. There is no second kernel, no BIOS, no init system. What you are talking to is a single `sh` process running on a Linux kernel that already existed, with some walls put up around it so that it can't see the rest of the machine. Type `exit` and the process ends, the walls come down, and because of `--rm` everything it wrote disappears.

This chapter is about those walls. Every later chapter builds on this one fact: **a container is a process**. When a container "is slow", a process is slow. When one "runs out of memory", the kernel killed a process. When two containers "can talk", two processes share a network. If you hold onto that, the rest of Docker stops being magic.

## Under the hood

### A process, three kinds of walls

A Linux process normally sees everything: every other process, every network interface, the whole filesystem tree. Docker starts your process with three kinds of restriction, all of them ordinary features of the Linux kernel:

<div class="pairs">
<div><span>Namespaces</span><p>Change what the process can <em>see</em>. Inside its own PID namespace it sees only its own processes; inside its own network namespace it sees only its own interfaces.</p></div>
<div><span>cgroups</span><p>Change how much the process can <em>use</em>: memory, CPU time, number of processes. The kernel enforces the limits.</p></div>
<div><span>Root filesystem</span><p>Changes what the process sees as <code>/</code>. Here it is the files from the image, plus a thin writable layer just for this container.</p></div>
</div>

None of these is a Docker invention. Docker's job is to set them up correctly, quickly and the same way every time, from a description you can share.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="One Linux kernel runs ordinary processes and two containers; each container is a process wrapped in namespaces, a cgroup limit and its own root filesystem.">
<defs><marker id="dk01-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="236" width="680" height="44" rx="4" class="box"/>
<text x="360" y="263" text-anchor="middle" class="bold">One Linux kernel (shared by everything above it)</text>
<rect x="20" y="40" width="150" height="176" rx="4" class="box"/>
<text x="95" y="70" text-anchor="middle" class="bold">Ordinary processes</text>
<text x="95" y="100" text-anchor="middle" class="small muted">sshd, dockerd,</text>
<text x="95" y="118" text-anchor="middle" class="small muted">containerd …</text>
<text x="95" y="150" text-anchor="middle" class="small">see the whole host</text>
<rect x="200" y="40" width="240" height="176" rx="4" class="box accent"/>
<text x="320" y="66" text-anchor="middle" class="bold">Container A</text>
<text x="320" y="92" text-anchor="middle" class="small">namespaces: pid, net, mnt, uts, ipc</text>
<text x="320" y="114" text-anchor="middle" class="small">cgroup: memory 256 MB, 1 CPU</text>
<text x="320" y="136" text-anchor="middle" class="small">root fs: image layers + writable</text>
<rect x="250" y="156" width="140" height="40" rx="4" class="box"/>
<text x="320" y="181" text-anchor="middle">python (PID 1)</text>
<rect x="460" y="40" width="240" height="176" rx="4" class="box"/>
<text x="580" y="66" text-anchor="middle" class="bold">Container B</text>
<text x="580" y="92" text-anchor="middle" class="small">its own namespaces</text>
<text x="580" y="114" text-anchor="middle" class="small">its own cgroup</text>
<text x="580" y="136" text-anchor="middle" class="small">its own root fs</text>
<rect x="510" y="156" width="140" height="40" rx="4" class="box"/>
<text x="580" y="181" text-anchor="middle">postgres (PID 1)</text>
<line x1="320" y1="216" x2="320" y2="234" marker-end="url(#dk01-arrow)"/>
<line x1="580" y1="216" x2="580" y2="234" marker-end="url(#dk01-arrow)"/>
<line x1="95" y1="216" x2="95" y2="234" marker-end="url(#dk01-arrow)"/>
<text x="360" y="24" text-anchor="middle" class="small muted">every arrow is an ordinary system call into the same kernel</text>
</svg>
<figcaption>Figure 1.1 — A container is a process with walls: namespaces decide what it sees, a cgroup decides what it may use, and the image provides its root filesystem. All of them share one kernel.</figcaption>
</figure>

### Namespaces: what the process can see

Linux has eight kinds of namespace. A process belongs to exactly one namespace of each kind, and a new namespace starts out empty or as a copy, depending on the kind:

| Namespace | Isolates | What you notice in a container |
|---|---|---|
| PID | Process IDs | Your first process is PID 1; you can't see the host's processes |
| Network | Interfaces, routes, ports | Its own `eth0` and its own port 80, separate from the host's |
| Mount | The mount table | Its own `/`, built from the image |
| UTS | Hostname and domain name | `hostname` returns the container's name |
| IPC | System V IPC, POSIX message queues | Shared memory isn't shared with the host |
| User | User and group IDs | Off by default; the daemon can be configured to remap root to an unprivileged ID |
| Cgroup | The cgroup root directory | The container sees its own cgroup as the root |
| Time | Boot and monotonic clocks | Usually nothing |

The PID row is the one you saw first. Inside a new PID namespace, the first process gets PID 1, and it can only see its own descendants. On the host, that same process has an ordinary PID such as 85280. Both numbers are true at once, seen from different sides of the wall.

PID 1 is special in Linux, and that matters for containers. When PID 1 exits, the kernel kills every other process in the namespace, which is why a container stops when its main process stops. PID 1 also doesn't get default signal handling: a signal it hasn't installed a handler for is ignored, so a program that doesn't handle `SIGTERM` may not stop when Docker asks it to. `docker stop` sends `SIGTERM`, waits a grace period (ten seconds by default for Linux containers) and then sends `SIGKILL`, which can't be ignored. You'll meet this again in Chapter 4, where the form of `CMD` decides which process becomes PID 1.

### cgroups: what the process can use

A **control group** (cgroup) is a set of processes the kernel accounts for together and can limit together. Docker puts each container's processes in their own cgroup. With no flags, that cgroup has no limits: the container can use all the memory and CPU the kernel has. Flags on `docker run` write limits into it:

<div class="pairs">
<div><span>--memory</span><p>A hard memory limit, such as <code>--memory 256m</code>. If the processes in the cgroup try to use more and the kernel can't reclaim enough, the kernel's out-of-memory killer kills one of them.</p></div>
<div><span>--cpus</span><p>How much CPU time the container may use, as a number of CPUs: <code>--cpus 0.5</code> is half of one CPU's time in each scheduling period. It is a quota, not a set of cores: the container still sees every CPU.</p></div>
<div><span>--pids-limit</span><p>The most processes the container may have at once; a defence against fork bombs.</p></div>
</div>

Notice the last sentence about `--cpus`. A cgroup limit doesn't change what the process *sees*. A container with `--memory 64m` still sees all of the machine's memory in `free`, and a container with `--cpus 0.5` still counts every CPU in `nproc`. Programs that size themselves from what they see (a worker count from the number of CPUs, a cache from total memory) will size themselves for the whole machine and then hit the limit. This is one of the most common ways a containerized program misbehaves, and the lab shows it.

When the kernel kills a process for running out of memory, Docker records it: `docker inspect` shows `State.OOMKilled: true`, meaning a process in the container was killed for that reason since the container last started. If the killed process was PID 1, the container ends, and its exit code follows the shell's convention for a process ended by a signal: 128 plus the signal number. `SIGKILL` is signal 9, so you see **137**. The lab produces exactly that.

### The root filesystem: what the process sees as `/`

The third wall is the filesystem. The image (Chapter 2) is a stack of read-only layers. When Docker creates a container, it stacks one more, empty, writable layer on top and presents the combined result to the process as `/`. Anything the process writes goes into that top layer; the image underneath is never changed, which is why a hundred containers can share one image.

The writable layer belongs to the container, not the image. It survives `docker stop` and `docker start`, and it is deleted by `docker rm` (which `--rm` does for you on exit). Data you need to keep must therefore live somewhere else: in a volume, which Chapter 9 covers. "I restarted it and my data was gone" almost always means the data was in the writable layer and the container was removed, not merely restarted.

### Who does what when you type `docker run`

The `docker` command doesn't create containers itself. It is a client that sends an API request to the Docker daemon, `dockerd`. The daemon pulls the image if it needs to, prepares the root filesystem and the network, and hands the actual start to **containerd**, which manages container lifecycles. containerd in turn runs an OCI runtime, normally **runc**, which makes the system calls that create the namespaces, join the cgroup, switch the root filesystem and finally execute your program. Then runc steps away; your program is left running as a child of a small containerd shim process.

<figure class="diagram">
<svg viewBox="0 0 720 210" role="img" aria-label="docker run: the CLI sends an API request to dockerd, which asks containerd to start the container; containerd runs runc, which creates the namespaces and cgroup and executes the program.">
<defs><marker id="dk01-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="120" height="56" rx="4" class="box"/>
<text x="80" y="66" text-anchor="middle" class="bold">docker</text>
<text x="80" y="84" text-anchor="middle" class="small muted">the CLI</text>
<rect x="190" y="40" width="120" height="56" rx="4" class="box"/>
<text x="250" y="66" text-anchor="middle" class="bold">dockerd</text>
<text x="250" y="84" text-anchor="middle" class="small muted">image, network</text>
<rect x="360" y="40" width="120" height="56" rx="4" class="box"/>
<text x="420" y="66" text-anchor="middle" class="bold">containerd</text>
<text x="420" y="84" text-anchor="middle" class="small muted">lifecycle</text>
<rect x="530" y="40" width="170" height="56" rx="4" class="box accent"/>
<text x="615" y="66" text-anchor="middle" class="bold">runc</text>
<text x="615" y="84" text-anchor="middle" class="small muted">OCI runtime</text>
<line x1="140" y1="68" x2="188" y2="68" marker-end="url(#dk01-arrow2)"/>
<text x="164" y="30" text-anchor="middle" class="small">API call</text>
<line x1="310" y1="68" x2="358" y2="68" marker-end="url(#dk01-arrow2)"/>
<text x="334" y="30" text-anchor="middle" class="small">start</text>
<line x1="480" y1="68" x2="528" y2="68" marker-end="url(#dk01-arrow2)"/>
<text x="504" y="30" text-anchor="middle" class="small">bundle</text>
<line x1="615" y1="96" x2="615" y2="136" marker-end="url(#dk01-arrow2)"/>
<rect x="420" y="138" width="280" height="56" rx="4" class="box"/>
<text x="560" y="162" text-anchor="middle">your program, PID 1 inside</text>
<text x="560" y="180" text-anchor="middle" class="small muted">namespaces + cgroup + root fs</text>
</svg>
<figcaption>Figure 1.2 — What `docker run` sets in motion: a client, a daemon, a lifecycle manager and a runtime. Only the last one touches the kernel's isolation features.</figcaption>
</figure>

The hand-off format between containerd and runc is standardized by the **Open Container Initiative (OCI) runtime specification**: a *bundle*, which is a directory holding a `config.json` (what to run, with which namespaces, limits and mounts) and the root filesystem. Because that interface is a standard, runc can be replaced by another OCI runtime without changing Docker, and other tools (Podman, Kubernetes through containerd) run the same images. Chapter 2 covers the matching standard for images.

## Lab

You need Docker Desktop, or Docker Engine on Linux, and nothing else. Every command uses the pinned image `alpine:3.20.3`, a small Linux distribution, and no real data. Run the commands in a terminal on your own machine.

**1. See PID 1 and the hostname wall.**

```bash
docker run --rm --hostname lab1 alpine:3.20.3 sh -c 'echo "my pid is $$"; hostname; ps'
```

Expect `my pid is 1`, then `lab1`, then a process list with only two entries: your `sh` as PID 1 and `ps` itself.

**2. Find the same process from the outside.** Start a container that just sleeps, in the background:

```bash
docker run -d --name lab-sleeper alpine:3.20.3 sleep 600
docker top lab-sleeper
docker inspect --format '{{.State.Pid}}' lab-sleeper
```

`docker top` shows `sleep 600` with a PID in the thousands, not 1. `docker inspect` prints that same number: the process's PID as the host's kernel sees it. One process, two PIDs.

**3. Prove the namespaces are separate.** Start a second sleeper and compare the namespace identifiers of the two:

```bash
docker run -d --name lab-sleeper2 alpine:3.20.3 sleep 600
docker exec lab-sleeper  ls -l /proc/1/ns/pid /proc/1/ns/net
docker exec lab-sleeper2 ls -l /proc/1/ns/pid /proc/1/ns/net
```

Each line ends with something like `pid:[4026533105]`. The number identifies the namespace. The two containers show different numbers: different walls.

**4. A limit you can't see.** Give a container half a CPU and 64 MB, then ask it what it has:

```bash
docker run --rm --cpus 0.5 --memory 64m alpine:3.20.3 \
  sh -c 'nproc; free -m | head -2; cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/cpu.max'
```

`nproc` prints every CPU your Docker engine has, and `free` shows its full memory, even though the container is limited. The last two lines are the real limits, read straight from the cgroup: `67108864` (64 MiB in bytes) and `50000 100000` (50,000 microseconds of CPU time in every 100,000: half a CPU).

**5. Hit the memory limit.** `tail /dev/zero` reads an endless stream with no newline in it, so it keeps buffering until it runs out of memory. Make it PID 1 in a container limited to 32 MB:

```bash
docker run --name lab-oom --memory 32m --memory-swap 32m alpine:3.20.3 tail /dev/zero
echo "exit code: $?"
docker inspect --format 'OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}' lab-oom
```

(`--memory-swap` equal to `--memory` means no swap on top of the limit, so the kill comes quickly.) Expect `exit code: 137` and `OOMKilled=true ExitCode=137`.

**6. The writable layer is the container's.**

```bash
docker run --name lab-write alpine:3.20.3 sh -c 'echo hello > /note.txt'
docker start -a lab-write                       # runs the same command again in the same container
docker diff lab-write                           # A /note.txt: added in this container's layer
docker rm lab-write
docker run --rm alpine:3.20.3 ls /note.txt      # a fresh container from the same image: no such file
```

`docker diff` lists what the container changed compared with its image; the `A` means added. After `docker rm`, a new container from the same image has never heard of the file.

**Check.** You've finished the lab if you saw PID 1 inside and a host PID outside, different namespace numbers, the real limits in the cgroup files, exit code 137, and a file that existed in one container and not the next.

**Clean up.**

```bash
docker rm -f lab-sleeper lab-sleeper2 lab-oom
```

## In Lumen

Lumen, the vascular ultrasound reporting platform this book uses as its example, runs as one Compose project. When it is up, `docker compose ps` lists its long-running services, each one a container, and so each one a process with walls:

| Service | The process that is PID 1 | What it does |
|---|---|---|
| `proxy` | nginx | The single front door; also serves the built web UI |
| `reports` | gunicorn (Django) | The Reports API: exams, measurements, signed reports |
| `media` | uvicorn (FastAPI) | The Media API: images in object storage |
| `postgres` | postgres | The database |
| `minio` | minio | S3-compatible object storage |
| `redis` | redis-server | Cache and messaging |

A few details from Lumen's own configuration show this chapter's ideas at work:

- **PID 1 is the real server.** The Reports and Media images start their servers with `exec` (`exec gunicorn ...`, `exec uvicorn ...`). Without `exec`, the shell would stay as PID 1 and the server would be its child; with it, the server replaces the shell, becomes PID 1, and receives Docker's stop signal directly.
- **Not root inside.** Both API images create an unprivileged `lumen` user and switch to it with `USER` before the server starts, and the proxy is built on an nginx image made to run without root. A process that escapes its walls should land as a nobody.
- **A container with no network at all.** A one-shot job that creates the database's TLS certificate runs with `network_mode: none`: its network namespace has nothing in it but a loopback interface, because it never needs to talk to anything.
- **Limits are a production setting.** The base compose file sets no memory or CPU limits; the production layer adds them. Chapter 16 tells the story of a one-CPU limit that exposed a slow code path in Media.

## How it fails

- **"My container exits immediately."** The main process finished. A container lives exactly as long as its PID 1, so a command that runs and returns (`echo`, a script without a server in it) produces a container that exits with code 0 straight away. Run a long-lived process as the main command, not as a background job of a shell that then exits.
- **"It takes ten seconds to stop."** PID 1 ignored `SIGTERM`, so Docker waited out the grace period and then sent `SIGKILL`. Usually the main process is a shell wrapping the real program, or the program doesn't handle `SIGTERM`. Chapter 4 shows the fix in the Dockerfile.
- **"It keeps getting killed, but the logs show nothing."** The kernel's OOM killer doesn't write to the program's log. Check `docker inspect` for `OOMKilled` and exit code 137. Note that `OOMKilled` can be `true` while the container keeps running: if the kernel killed a child process rather than PID 1, the container survives. (Try it: `sh -c 'head -c 200m /dev/zero | tail > /dev/null; echo survived'` under the lab's 32 MB limit prints `Killed`, then `survived`, and exits 0 with `OOMKilled=true`.)
- **"It sized itself for the whole machine."** A program that picks its worker count from `nproc` or its cache from total memory sees the host, not the cgroup limit (lab step 4). Set the size explicitly, through an environment variable or a flag, to match the limit.
- **"My data vanished."** It was in the writable layer, and the container was removed (often by `docker compose down`, or `--rm`). Put data in a volume (Chapter 9).
- **Treating the walls as a security boundary on their own.** Every container shares the host's kernel. A kernel bug, or a container started with extra privileges, can break through. Run as a non-root user, drop privileges you don't need, and keep real isolation between tenants or customers at a stronger boundary than "different containers".

## Evidence

These commands prove what a container is and what limits it has. Run them against any container:

```bash
docker top <container>                                  # its processes, with host PIDs
docker inspect --format '{{.State.Pid}}' <container>    # PID 1's PID on the host
docker exec <container> ls -l /proc/1/ns                # its namespace identifiers
docker exec <container> cat /sys/fs/cgroup/memory.max   # its memory limit ("max" = none)
docker exec <container> cat /sys/fs/cgroup/cpu.max      # its CPU quota and period
docker inspect --format 'OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}' <container>
docker stats --no-stream                                # live CPU, memory against limit, process count
docker diff <container>                                 # what it wrote to its writable layer
```

The two cgroup files exist under cgroup version 2, which Docker Desktop uses; if they are missing on a Linux host, that host is on the older cgroup version 1, where the same limits live in differently named files.

## Workbook

1. Inside a container, `ps` shows your program as PID 1. On the host, `docker inspect` shows it as PID 85280. Which one is "really" its PID?
2. You run a container with `--cpus 2` on a machine with 16 CPUs. Your program starts one worker per CPU it can see. How many workers does it start, and what happens to them?
3. A container stops with exit code 137 but `OOMKilled` is `false`. What else can cause 137?
4. Why is a hundred containers from one 500 MB image not 50 GB of disk?
5. A colleague says, "Containers are lightweight virtual machines." What would you correct?

## Answers

1. Both. A PID is a number within a PID namespace, and the process is a member of two: the container's own (where it is 1) and the host's (where it is 85280). The kernel keeps both numbers. Tools inside the container see the first, tools on the host see the second (Under the hood, Namespaces; lab step 2).
2. It starts 16 workers, because `nproc` counts every CPU even under a quota. The cgroup then gives all 16 together only two CPUs' worth of time, so each gets an eighth of a CPU, and you pay for 16 processes' memory as well. Size the worker count from configuration, not from what the container can see (lab step 4; How it fails).
3. Exit code 137 means PID 1 was ended by `SIGKILL`, signal 9 (128 + 9). Besides the OOM killer, the usual cause is `docker stop` or `docker compose down` reaching the end of its grace period because the program ignored `SIGTERM`, or someone running `docker kill`. `OOMKilled=false` tells you it was one of those.
4. The image's layers are read-only and shared. Each container adds only its own thin writable layer on top, which holds just what that container changes (Under the hood, The root filesystem; lab step 6).
5. A virtual machine runs its own kernel on virtual hardware. A container runs no kernel at all: it is a process on the host's kernel, isolated by namespaces, limited by cgroups and given its own root filesystem. That is why it starts in milliseconds, and also why every container on a host shares that host's kernel, and its weaknesses (Figure 1.1). Chapter 3 shows where a real virtual machine does appear: on a Mac or Windows laptop.

<p class="sources">Sources: Linux manual pages namespaces(7), pid_namespaces(7) (PID 1 and its signals) and cgroups(7), man7.org; Docker Docs: docker container run, stop, top, inspect, stats and diff CLI references; Resource constraints; Storage drivers (the container's writable layer); Isolate containers with a user namespace; Docker Engine API, ContainerState (State.Pid, State.OOMKilled); OCI Runtime Specification, bundle.md and implementations.md (runc, the reference implementation), github.com/opencontainers/runtime-spec.</p>
