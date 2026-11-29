---
number: 16
slug: resource-limits-performance
title: Resource limits and performance on a laptop
objective: Set CPU, memory and process limits on Compose services, read what the kernel does with them, measure how much CPU one request costs, and size worker counts to the limit instead of to the machine.
status: draft
---

## What you see

You run `docker stats` while a page in your app loads slowly:

```text
NAME          CPU %     MEM USAGE / LIMIT     MEM %     NET I/O         BLOCK I/O   PIDS
shop-api-1    50.12%    48.3MiB / 64MiB       75.47%    1.2MB / 3.4MB   0B / 0B     5
shop-db-1     0.41%     31.9MiB / 1GiB        3.12%     2.1MB / 1.0MB   4MB / 9MB   7
```

The API sits at 50% CPU and doesn't go higher, however many requests you send. Its memory is three quarters of its limit. The database is idle. Requests that take 40 ms on their own take two seconds in a burst, and a proxy in front of the API starts answering `502` or `503` because the API took too long.

Nothing in that output says "you set a limit of half a CPU, and the kernel is pausing this container for most of every tenth of a second". This chapter teaches you to see that, to choose limits deliberately, and to find the one expensive line of code that a limit makes visible.

## Under the hood

### Three budgets, nested

Chapter 1 showed that a cgroup decides how much a container may use, and Chapter 3 showed that on a Mac or Windows laptop every container lives inside one Linux VM. Put together, you are always working inside three nested budgets (Figure 16.1):

1. **The laptop.** Its real CPUs and memory, shared by the operating system, your browser, your editor and the VM.
2. **The VM.** The slice you gave Docker Desktop in Settings → Resources. An unlimited container gets all of it.
3. **The container.** The cgroup limits you set per service. A limit can only narrow what the VM already has.

Inside the container there is often a fourth: the **worker processes** of your web server, which share the container's limit between them.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="Nested budgets: the laptop contains the Docker VM, the VM contains each container's cgroup limit, and the worker processes inside a container share that limit.">
<rect x="20" y="20" width="680" height="260" rx="6" class="box"/>
<text x="40" y="44" class="bold">Laptop · e.g. 8 GB memory · macOS, browser, editor, the VM</text>
<rect x="40" y="60" width="640" height="200" rx="6" class="box"/>
<text x="60" y="84" class="bold">Docker VM · e.g. 4 CPUs, 3.8 GiB (Settings → Resources)</text>
<rect x="60" y="100" width="290" height="140" rx="4" class="box accent"/>
<text x="205" y="124" text-anchor="middle" class="bold">api container (cgroup)</text>
<text x="205" y="144" text-anchor="middle" class="small">cpus: "1" → cpu.max 100000 100000</text>
<text x="205" y="162" text-anchor="middle" class="small">memory: 512m → memory.max</text>
<rect x="80" y="178" width="120" height="44" rx="4" class="box"/>
<text x="140" y="205" text-anchor="middle" class="small">worker 1</text>
<rect x="210" y="178" width="120" height="44" rx="4" class="box"/>
<text x="270" y="205" text-anchor="middle" class="small">worker 2</text>
<rect x="370" y="100" width="140" height="140" rx="4" class="box"/>
<text x="440" y="124" text-anchor="middle" class="bold">db</text>
<text x="440" y="148" text-anchor="middle" class="small">cpus: "2"</text>
<text x="440" y="166" text-anchor="middle" class="small">memory: 1g</text>
<rect x="530" y="100" width="130" height="140" rx="4" class="box dashed"/>
<text x="595" y="124" text-anchor="middle" class="bold">cache</text>
<text x="595" y="148" text-anchor="middle" class="small">no limit set:</text>
<text x="595" y="166" text-anchor="middle" class="small">the whole VM</text>
<text x="205" y="234" text-anchor="middle" class="small muted">workers share one cgroup</text>
</svg>
<figcaption>Figure 16.1 — Three nested budgets: a container's limits narrow the VM's share, the VM's share narrows the laptop, and worker processes inside a container divide its limit between them.</figcaption>
</figure>

### Limits in a compose file

The Compose Specification gives you two ways to write the same limits. The **Deploy Specification** puts them under `deploy.resources`:

```yaml
services:
  api:
    deploy:
      resources:
        limits:
          cpus: "0.5"      # at most half a CPU's time
          memory: 64m      # hard memory ceiling
          pids: 32         # at most 32 processes and threads
        reservations:
          memory: 32m      # what the platform should guarantee
```

`limits` means the platform must prevent the container from using more; `reservations` means it must guarantee at least that much. The service-level attributes `cpus`, `mem_limit`, `mem_reservation` and `pids_limit` say the same things, and the specification requires that, when both forms are set, they be consistent. Pick one form per project and stick to it.

You may read that `deploy` only matters to Docker Swarm. Don't take that on trust, and don't take the opposite on trust either: check. Lab step 1 does, with Docker Compose v2: after a plain `docker compose up`, `docker inspect` shows the CPU, memory and PID limits on the container, and the cgroup files inside it carry the same numbers.

### What the kernel does with each limit

Each limit becomes a cgroup setting, and each behaves differently when you hit it:

<div class="pairs">
<div><span>cpus</span><p>A quota of CPU time per period. <code>cpus: "1.5"</code> is the same as a period of 100,000 µs (100 ms) and a quota of 150,000 µs. In cgroup v2 it appears as <code>cpu.max</code>, in the form <code>$MAX $PERIOD</code>. Hitting it doesn't kill anything: the container is <em>throttled</em>, paused until the next period begins.</p></div>
<div><span>memory</span><p>A hard ceiling, <code>memory.max</code> in cgroup v2. Hitting it makes the kernel reclaim memory, then swap if allowed, then run the OOM killer inside the container (Chapter 1).</p></div>
<div><span>memory swap</span><p>With a memory limit and no swap setting, Docker lets the container use as much swap as its memory limit, if the host has swap. <code>memswap_limit</code> is memory <em>plus</em> swap: equal to the memory limit means no swap; <code>-1</code> means unlimited.</p></div>
<div><span>pids</span><p>A ceiling on processes and threads, <code>pids.max</code>. Hitting it makes <code>fork</code> fail: the program sees "Cannot fork" or a failed thread start, and nothing is killed.</p></div>
<div><span>cpu_shares</span><p>A relative weight (default 1024), not a limit. It only matters when CPUs are contended, and it reserves nothing.</p></div>
</div>

Memory and swap deserve a second look on a laptop. Swap inside the VM is Docker Desktop's own setting (Chapter 3), and it is separate from the laptop's swap. A container that is allowed to swap gets slow before it gets killed, which can hide a memory problem for weeks. Setting `memswap_limit` equal to the memory limit turns that slow failure into an immediate, visible one.

### Throttling: the limit you can't see in `docker stats`

The CPU quota works per period. With `cpus: "0.5"`, the container may run for 50 ms in every 100 ms. If its threads use up those 50 ms in the first part of the period, the kernel stops them all until the next period starts (Figure 16.2). One request that needs 300 ms of CPU therefore takes at least 600 ms of wall-clock time, whatever else is happening. Eight such requests at once need 2.4 s of CPU between them, and so take about 4.8 s, all of them finishing late together.

<figure class="diagram">
<svg viewBox="0 0 720 250" role="img" aria-label="With a quota of 50 milliseconds per 100 millisecond period, a busy container runs for the first half of each period and is throttled for the rest; nr_throttled counts the periods in which that happened.">
<defs><marker id="dk16-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="40" y="34" class="bold">cpu.max = 50000 100000   (cpus: "0.5")</text>
<line x1="40" y1="170" x2="690" y2="170" marker-end="url(#dk16-arrow)"/>
<text x="680" y="192" text-anchor="end" class="small">time</text>
<line x1="40" y1="60" x2="40" y2="176"/>
<line x1="200" y1="60" x2="200" y2="176" class="dashed"/>
<line x1="360" y1="60" x2="360" y2="176" class="dashed"/>
<line x1="520" y1="60" x2="520" y2="176" class="dashed"/>
<line x1="680" y1="60" x2="680" y2="176" class="dashed"/>
<text x="120" y="76" text-anchor="middle" class="small">period 1 (100 ms)</text>
<text x="280" y="76" text-anchor="middle" class="small">period 2</text>
<text x="440" y="76" text-anchor="middle" class="small">period 3</text>
<text x="600" y="76" text-anchor="middle" class="small">period 4</text>
<rect x="40" y="90" width="80" height="40" class="box accent"/>
<text x="80" y="115" text-anchor="middle" class="small">runs 50 ms</text>
<rect x="120" y="90" width="80" height="40" class="box dashed"/>
<text x="160" y="115" text-anchor="middle" class="small muted">throttled</text>
<rect x="200" y="90" width="80" height="40" class="box accent"/>
<text x="240" y="115" text-anchor="middle" class="small">runs</text>
<rect x="280" y="90" width="80" height="40" class="box dashed"/>
<text x="320" y="115" text-anchor="middle" class="small muted">throttled</text>
<rect x="360" y="90" width="80" height="40" class="box accent"/>
<text x="400" y="115" text-anchor="middle" class="small">runs</text>
<rect x="440" y="90" width="80" height="40" class="box dashed"/>
<text x="480" y="115" text-anchor="middle" class="small muted">throttled</text>
<rect x="520" y="90" width="40" height="40" class="box accent"/>
<text x="600" y="115" text-anchor="middle" class="small">done, idle</text>
<text x="40" y="150" class="small">nr_periods +4</text>
<text x="200" y="150" class="small">nr_throttled +3</text>
<text x="360" y="150" class="small">throttled_usec +150000</text>
<text x="360" y="226" text-anchor="middle" class="small muted">a request needing 170 ms of CPU finishes after about 320 ms</text>
</svg>
<figcaption>Figure 16.2 — A CPU quota is spent per period: once a container uses its 50 ms, every thread in it waits for the next 100 ms period, and cpu.stat counts the throttled periods and time.</figcaption>
</figure>

`docker stats` shows only the result: CPU % stuck near the limit. The cause is in the container's `cpu.stat` file. In cgroup v2 it always reports `usage_usec`, `user_usec` and `system_usec` (total CPU time used), and with the CPU controller enabled it adds `nr_periods` (enforcement periods that have elapsed), `nr_throttled` (how many times the group was throttled) and `throttled_usec` (total time spent throttled). If `nr_throttled` climbs while users wait, the container needs more CPU, or each request needs to cost less.

### Measuring CPU per request

`usage_usec` is a counter of CPU time the container has used. Read it, send a known number of requests one at a time, read it again: the difference divided by the number of requests is the CPU cost of one request. It is a crude measure (it includes everything else running in the container, and the process you `exec` to read the file), but it answers the question that matters for sizing: is a request worth 2 ms of CPU, or 400 ms? A wall-clock timer can't tell you that under a limit, because throttling and queueing inflate it.

That number usually leads straight to the fix. A request that costs hundreds of milliseconds of CPU is almost always doing set-up work that belongs at start-up: building a client, loading a model or a schema, compiling templates, opening a connection. Do it once per process, keep the result, and reuse it.

### Choosing worker counts

Python web servers handle concurrency with worker processes: Gunicorn's `--workers`, Uvicorn's `--workers`. Gunicorn's documentation suggests starting from `(2 × CPU cores) + 1` and adjusting under load. The trap is what counts as a "core". Chapter 1 showed that `nproc` inside a container counts every CPU of the VM, not the quota: a container limited to one CPU on a four-CPU VM sees four. A server that sizes itself from `nproc`, or a formula you feed with it, starts nine workers to share one CPU's worth of time, and pays for nine processes' memory against a limit sized for two or three.

So treat the worker count as configuration, set next to the limit it has to fit:

- Pass it in from the environment (`GUNICORN_WORKERS`, `UVICORN_WORKERS` or similar), with a default in the image, and set it in the compose file beside `deploy.resources`.
- Check the memory: workers × the memory one worker uses at steady state, plus headroom, must fit under the memory limit.
- Remember that each worker is a separate process with its own copy of everything it loads, and that a framework's start-up hook runs once *per worker*: a Uvicorn server with two workers logs "Application startup complete" twice. One expensive client per worker is the right unit; one per request is not.

## Lab

You need Docker with Compose v2 and one pinned image, `python:3.12.7-slim`; the app uses only Python's standard library, so nothing is downloaded with pip. Work in an empty directory. Synthetic data only.

**1. A service with a limit, and proof that `up` applies it.** Create `app.py`. Its `expensive_setup()` stands in for any costly start-up work (loading an SDK, a model, a schema); `MODE` decides whether it runs for every request or once:

```python
import hashlib, os
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

MODE = os.environ.get("MODE", "per-request")

def expensive_setup():
    # Stands in for loading a big SDK, a model or a schema: pure CPU work.
    h = b"seed"
    for _ in range(300_000):
        h = hashlib.sha256(h).digest()
    return h

SHARED = expensive_setup() if MODE == "once" else None

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        client = SHARED if MODE == "once" else expensive_setup()
        body = client.hex().encode() + b"\n"
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args):
        pass

print(f"mode={MODE} ready", flush=True)
ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
```

And `compose.yaml`:

```yaml
services:
  api:
    image: python:3.12.7-slim
    command: ["python", "/app/app.py"]
    environment:
      MODE: ${MODE:-per-request}
    volumes:
      - ./app.py:/app/app.py:ro
    ports:
      - "127.0.0.1:18516:8000"
    deploy:
      resources:
        limits:
          cpus: "0.5"
          memory: 64m
          pids: 32
```

Start it and look at the limits from both sides:

```bash
docker compose -p dk-ch16 up -d
docker inspect dk-ch16-api-1 --format 'NanoCpus={{.HostConfig.NanoCpus}} Memory={{.HostConfig.Memory}} MemorySwap={{.HostConfig.MemorySwap}} PidsLimit={{.HostConfig.PidsLimit}}'
docker compose -p dk-ch16 exec api sh -c 'cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.swap.max /sys/fs/cgroup/pids.max; nproc'
```

You should see `NanoCpus=500000000 Memory=67108864 MemorySwap=134217728 PidsLimit=32`, then `50000 100000`, `67108864`, `67108864`, `32`, and finally your VM's CPU count from `nproc`. Plain `docker compose up` applied every limit; no Swarm involved. `MemorySwap` is twice the memory limit because none was set, so the container may also swap 64 MiB. And `nproc` still reports every CPU of the VM.

**2. Measure CPU per request, and throttling under a burst.** Save this as `measure.sh` and make it executable (`chmod +x measure.sh`):

```bash
#!/bin/sh
# usage: ./measure.sh <requests-in-sequence> <parallel>
stat() { docker compose -p dk-ch16 exec -T api cat /sys/fs/cgroup/cpu.stat; }
val() { echo "$1" | awk -v k="$2" '$1==k {print $2}'; }
before=$(stat)
for i in $(seq "$1"); do curl -s -o /dev/null http://127.0.0.1:18516/; done
mid=$(stat)
start=$(date +%s)
for i in $(seq "$2"); do curl -s -o /dev/null -w "%{time_total}\n" http://127.0.0.1:18516/ & done; wait
end=$(date +%s)
after=$(stat)
u1=$(( $(val "$mid" usage_usec) - $(val "$before" usage_usec) ))
echo "CPU per request (sequential): $(( u1 / $1 / 1000 )) ms"
echo "parallel burst wall time: $(( end - start )) s"
echo "throttled periods during burst: $(( $(val "$after" nr_throttled) - $(val "$mid" nr_throttled) ))"
echo "throttled time during burst: $(( ($(val "$after" throttled_usec) - $(val "$mid" throttled_usec)) / 1000 )) ms"
```

```bash
./measure.sh 5 8
```

It prints eight request times, then a summary. On a 4-CPU Apple silicon VM one run printed request times from 2.6 to 3.7 s, then:

```text
CPU per request (sequential): 337 ms
parallel burst wall time: 4 s
throttled periods during burst: 19
throttled time during burst: 489 ms
```

Your numbers will differ, but their shape won't: each request costs a few hundred milliseconds of CPU, eight together take seconds, and `nr_throttled` went up.

**3. Move the set-up to start-up.**

```bash
MODE=once docker compose -p dk-ch16 up -d
docker compose -p dk-ch16 logs api     # wait for: mode=once ready
./measure.sh 5 8
```

The same burst now finishes in about a second or less, the CPU per request drops to tens of milliseconds (most of it the `exec` that reads `cpu.stat`; a lone `curl` takes 15 to 70 ms), and the throttled count stays at 0. The limit didn't change; the cost of a request did.

**4. Watch it live.** In a second terminal, run `docker stats dk-ch16-api-1`, then switch back to `MODE=per-request` and run step 2 again. CPU % rises to about 50% and stops there: that ceiling is the quota from step 1. Press Ctrl-C to leave `docker stats`.

**5. Hit the process limit.**

```bash
docker compose -p dk-ch16 exec -T api sh -c 'for i in $(seq 40); do sleep 5 & done; wait'
```

The shell prints `Cannot fork` once the container reaches 32 processes and threads, and the container keeps running: a PID limit refuses new processes, it never kills existing ones. Wait five seconds for the `sleep`s to end before you run anything else in the container, or `exec` itself will fail to start.

**Check.** You've finished if you can show the limits in both `docker inspect` and the cgroup files after a plain `docker compose up`, give the CPU cost of one request in both modes, and show `nr_throttled` rising in one mode and not the other.

**Clean up.**

```bash
docker compose -p dk-ch16 down
docker image rm python:3.12.7-slim    # optional
```

## In Lumen

Lumen's production layer, `compose.prod.yaml`, gives every long-running service a CPU, memory and PID limit, written with `deploy.resources.limits` and `pids_limit`:

| Service | CPUs | Memory | PIDs |
|---|---|---|---|
| Reports API | 2 | 1536m | 256 |
| Media API | 1 | 512m | 128 |
| PostgreSQL | 2 | 1g | 200 |
| object storage (MinIO) | 1 | 1g | 200 |
| Redis | 0.5 | 256m | 64 |
| reverse proxy | 1 | 128m | 64 |
| HL7 listener | 0.5 | 512m | 64 |

The worker counts are set beside them, from the environment, never from the CPU count. The Reports image starts Gunicorn with `--workers ${GUNICORN_WORKERS:-3}`, the Media image starts Uvicorn with `--workers ${UVICORN_WORKERS:-2}`, and the base compose file sets `GUNICORN_WORKERS: "3"` and `UVICORN_WORKERS: "2"`. A separate ingest copy of the Reports service, used only for imaging uploads, runs with two workers and a long timeout so that slow uploads never hold the workers the web UI needs. None of these values is a secret: they are plain sizing settings.

Chapter 3 told the laptop half of a slow day in Lumen's imaging tests: an 8 GB Mac, a Docker VM of 4 CPUs and about 3.8 GiB, and macOS using more than 12 GB of swap. Here is the container half, which is exactly this chapter's lab at full size.

The imaging test copy of the stack ran with the production limits, so its Media API had **one CPU and 512 MB**. To serve an image to the viewer, Media read the image's frames from S3-compatible object storage, and for **every frame** it created a new S3 client. Creating one loads the storage SDK's service models, and that alone cost about **3.7 seconds of CPU**, measured in that one-CPU container, plus a brand-new connection to storage. A viewer opening a study asks for many frames in parallel. With one CPU's quota shared by all of them, Media took from **1.5 to 32 seconds** per frame; the Reports API, which sits in front of Media and calls it server to server, timed out and answered the browser with `503`; and the server restarted workers that had stopped responding.

The fix is the lab's step 3. Media now opens **one S3 client per worker process at start-up**, in the application's lifespan hook (FastAPI's start-up/shutdown function, which runs once in each worker before it accepts requests), keeps it in the application's state, reuses it for every frame read, and closes it at shutdown. The client's cost is paid once per worker, before the first viewer request arrives, and a frame read costs only the read. A test against a real object-storage server now also checks that every read, including parallel ones, shares one client.

Two lessons carry over to any stack. A tight limit didn't cause the problem; it made an expensive line of code visible, as a production server would have under load. And it was the CPU per request, not any Docker setting, that explained the numbers.

## How it fails

- **"CPU is stuck at exactly 50% (or 100%, or 200%) and requests are slow."** That figure is the quota. Read `cpu.stat`: if `nr_throttled` rises during the slowness, measure CPU per request before raising the limit. Raising it hides the cost until the next burst.
- **"It was OOM-killed, but `docker stats` showed plenty of room a moment ago."** `docker stats` samples; a spike between samples won't show. Check `memory.events` (`oom` and `oom_kill` count limit hits and kills) and `docker inspect` for `OOMKilled`. Count workers × per-worker memory against the limit.
- **"It got very slow, then fine again, with no errors."** The container hit its memory limit and was swapping. Set `memswap_limit` equal to the memory limit (or check `memory.swap.max`) so that a shortage fails visibly instead.
- **"Cannot fork" or "can't start new thread".** The PID limit. Threads count. Raise `pids` to fit the real number of processes and threads, or find the leak.
- **"Twelve workers in a one-CPU container."** The server sized itself from `nproc`, which counts the VM's CPUs. Set the worker count explicitly from the environment.
- **"Each worker is slow for the first request."** Set-up that runs lazily on the first request runs once per worker, under load. Do it in the start-up hook so it's paid before the worker serves.
- **"My limits are ignored."** Check `docker compose config` to see the merged values, make sure a later `-f` file didn't override them (Chapter 11), and confirm on the running container with `docker inspect`, as in lab step 1, rather than trusting the file.
- **"The limits look right but everything is slow."** Look at the outer budgets: the VM's share and the laptop's swap (Chapter 3).

## Evidence

```bash
docker compose config                                               # merged limits per service
docker inspect --format 'NanoCpus={{.HostConfig.NanoCpus}} Memory={{.HostConfig.Memory}} MemorySwap={{.HostConfig.MemorySwap}} PidsLimit={{.HostConfig.PidsLimit}}' <container>
docker exec <container> cat /sys/fs/cgroup/cpu.max                  # quota and period
docker exec <container> cat /sys/fs/cgroup/cpu.stat                 # usage_usec, nr_throttled, throttled_usec
docker exec <container> cat /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.swap.max
docker exec <container> cat /sys/fs/cgroup/memory.events            # oom, oom_kill
docker exec <container> cat /sys/fs/cgroup/pids.max
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}'
```

## Workbook

1. A service has `cpus: "1"` and four Gunicorn workers. Each request costs 200 ms of CPU. Roughly how long does a burst of 20 simultaneous requests take, and does adding workers help?
2. `docker stats` shows a container at 49.9% CPU for minutes. What two files would you read to prove it is being throttled, and what would you compare?
3. You set `mem_limit: 512m` and nothing else. How much swap may the container use, and how would you forbid swap?
4. Why can the same Python code be fast on your laptop without limits and time out in a one-CPU container, even though "nothing changed"?
5. In Lumen's Media fix, why open the S3 client in the lifespan hook rather than on the first request, and why is the result one client per worker rather than one per container?

## Answers

1. Twenty requests need 4 s of CPU between them, and the quota allows one CPU's worth per second, so the burst takes about four seconds of wall-clock time no matter how many workers share it. More workers add memory and queueing, not CPU; only a cheaper request or a bigger quota helps (Throttling; Figure 16.2).
2. `cpu.max` shows the quota (here `50000 100000`), and `cpu.stat` shows `nr_throttled` and `throttled_usec`. Read `cpu.stat` twice, a few seconds apart, while the load runs: if both counters rise, the kernel is pausing the container at its quota (Under the hood, Throttling; lab step 2).
3. With only a memory limit, Docker allows as much swap again as the limit, 512 MB, if the VM has swap, so memory plus swap is 1 GB. Set `memswap_limit` equal to the memory limit, `512m`, to give it none (What the kernel does with each limit; lab step 1).
4. Without a limit, the code can use all of the VM's CPUs, so an expensive step finishes quickly and in parallel. Under a one-CPU quota every request shares one CPU's time, so a step that costs seconds of CPU takes seconds per request and queues the rest. The cost was always there; the limit made it visible (In Lumen; lab steps 2 and 3).
5. The lifespan hook runs before the worker accepts any request, so the client's cost (seconds of CPU) is paid at start-up instead of by the first viewers under load. Each worker is a separate process with its own memory, so a client can't be shared across workers; one per worker is the smallest unit that can be reused (Choosing worker counts; In Lumen).

<p class="sources">Sources: Compose Specification, Deploy Specification (resources: limits, reservations, cpus, memory, pids) and container specification (cpus, cpu_shares, mem_limit, mem_reservation, memswap_limit, pids_limit, and their consistency with deploy), docs.docker.com/reference/compose-file; Docker Docs: Resource constraints (--cpus as CFS quota and period, --memory-swap, --cpu-shares, OOM), docker container stats CLI reference; Linux kernel documentation: Control Group v2 (cpu.max, cpu.stat, memory.max, memory.swap.max, memory.events, memory.current, pids.max) and CFS Bandwidth Control (nr_periods, nr_throttled, throttled time), docs.kernel.org; Gunicorn documentation, Design: How many workers; Uvicorn documentation, Deployment (--workers); FastAPI documentation, Lifespan events and Server workers.</p>
