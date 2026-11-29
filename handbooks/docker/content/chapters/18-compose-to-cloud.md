---
number: 18
slug: compose-to-cloud
title: From Compose to the cloud, and what regulated data adds
objective: Map each part of a Compose stack to what replaces it on real infrastructure, decide what stays a container and what becomes a managed service, and list the engineering controls that regulated data such as health records adds on top.
status: draft
---

## What you see

Your stack runs. `docker compose ps` lists six services, all healthy: a reverse proxy, an API, a second API, PostgreSQL, object storage and a cache. On the laptop it is complete. Then the question comes: "How do we run this for real?"

You could copy the compose file to a server and type `docker compose up -d`. Docker's own documentation calls a single server the easiest way to deploy a Compose application, and for some projects that is the right answer. But look at what the laptop quietly provided. The database's data sits in a volume on one disk, with no backup. The TLS certificate is a file you made by hand. The secrets are a file in the project folder. The logs scroll past in a terminal and are gone when the container is removed. If the machine dies, everything does.

This chapter is about what changes when the stack leaves one machine, and about what changes again when the data in it is regulated, such as patients' health information.

## Under the hood

### What the laptop did for you, and what replaces it

Every part of a compose file stands for a job that something must still do in production. Figure 18.1 maps the usual ones.

<figure class="diagram">
<svg viewBox="0 0 720 360" role="img" aria-label="Compose concepts on the left map to production equivalents on the right: services to deployments or a managed container service, the database and object storage containers to managed services, volumes to persistent volumes or managed storage, secret files to a secrets manager, certificate files to a certificate service at a load balancer, and container logs to a log pipeline.">
<defs><marker id="dk18-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="160" y="28" text-anchor="middle" class="bold">On one machine (Compose)</text>
<text x="560" y="28" text-anchor="middle" class="bold">Leaving the machine</text>
<rect x="40" y="44" width="240" height="38" rx="4" class="box"/>
<text x="160" y="68" text-anchor="middle">services: api, web, worker</text>
<rect x="440" y="44" width="240" height="38" rx="4" class="box"/>
<text x="560" y="68" text-anchor="middle">deployments / container service</text>
<rect x="40" y="94" width="240" height="38" rx="4" class="box"/>
<text x="160" y="118" text-anchor="middle">postgres, object storage, cache</text>
<rect x="440" y="94" width="240" height="38" rx="4" class="box accent"/>
<text x="560" y="118" text-anchor="middle">managed database, storage, cache</text>
<rect x="40" y="144" width="240" height="38" rx="4" class="box"/>
<text x="160" y="168" text-anchor="middle">named volumes</text>
<rect x="440" y="144" width="240" height="38" rx="4" class="box"/>
<text x="560" y="168" text-anchor="middle">persistent volumes, backups</text>
<rect x="40" y="194" width="240" height="38" rx="4" class="box"/>
<text x="160" y="218" text-anchor="middle">secret files, .env</text>
<rect x="440" y="194" width="240" height="38" rx="4" class="box"/>
<text x="560" y="218" text-anchor="middle">secrets manager</text>
<rect x="40" y="244" width="240" height="38" rx="4" class="box"/>
<text x="160" y="268" text-anchor="middle">proxy + certificate files</text>
<rect x="440" y="244" width="240" height="38" rx="4" class="box"/>
<text x="560" y="268" text-anchor="middle">load balancer + issued certificates</text>
<rect x="40" y="294" width="240" height="38" rx="4" class="box"/>
<text x="160" y="318" text-anchor="middle">docker compose logs, healthcheck</text>
<rect x="440" y="294" width="240" height="38" rx="4" class="box"/>
<text x="560" y="318" text-anchor="middle">log and metric pipeline, probes</text>
<line x1="280" y1="63" x2="438" y2="63" marker-end="url(#dk18-arrow)"/>
<line x1="280" y1="113" x2="438" y2="113" marker-end="url(#dk18-arrow)"/>
<line x1="280" y1="163" x2="438" y2="163" marker-end="url(#dk18-arrow)"/>
<line x1="280" y1="213" x2="438" y2="213" marker-end="url(#dk18-arrow)"/>
<line x1="280" y1="263" x2="438" y2="263" marker-end="url(#dk18-arrow)"/>
<line x1="280" y1="313" x2="438" y2="313" marker-end="url(#dk18-arrow)"/>
<text x="360" y="105" text-anchor="middle" class="small">often not a container</text>
<text x="360" y="205" text-anchor="middle" class="small">injected at run time</text>
<text x="360" y="305" text-anchor="middle" class="small">shipped off the host</text>
</svg>
<figcaption>Figure 18.1 — Each Compose concept stands for a job that still has to be done in production; the stateful pieces usually stop being containers you run yourself.</figcaption>
</figure>

**Stateless services stay containers.** The API, the web UI and the workers are exactly the images Chapter 17 pushed to a registry. What runs them changes: one server running Compose, Docker Swarm (which runs Compose apps on a cluster), a managed container service from a cloud provider, or Kubernetes. In Kubernetes a *Deployment* provides declarative updates for a set of identical *Pods* (one or more containers that run together); it is the closest thing to a Compose service with a replica count.

**Stateful services usually stop being yours.** A PostgreSQL container with a named volume works, but then you own the backups, the restores, the upgrades, the failover and the disk. Managed databases, object storage and caches sell exactly those jobs. The application doesn't notice much: it gets a different hostname, a TLS requirement and credentials, through the same environment variables or secret files Chapter 10 used. This is why it pays to write your app against plain protocols (SQL, the S3 API, the Redis protocol) rather than against the container that happens to provide them on your laptop.

**Volumes become storage with a lifecycle.** Where you do keep state in a container platform, a named volume's counterpart is a request for storage. In Kubernetes, a *PersistentVolumeClaim* is a request for storage by a user, satisfied by a *PersistentVolume*, a piece of storage provisioned by an administrator or created on demand. Either way, the question Chapter 9 asked about `down -v` comes back bigger: what deletes this, and where is the copy?

### Secrets, certificates and configuration

Chapter 10 kept secrets out of images and out of `docker inspect` by mounting them as files. In production the files come from a **secrets manager**: a service that stores secrets encrypted, controls who and what may read each one, records every read, and supports rotation. The platform injects them into the container as files or environment variables at start-up; nothing is copied by hand, and nothing lives in the repository. Check what your platform's built-in mechanism actually guarantees: Kubernetes, for example, documents that its Secrets are stored unencrypted in the cluster's data store by default, and lists enabling encryption at rest and restricting access as the first steps to using them safely.

TLS certificates go the same way. The proxy from Chapter 12 can keep terminating TLS, but the certificate comes from a certificate authority, through an automated issuer, or is attached to a cloud load balancer, and renewal is automatic. A certificate that expires because someone forgot is an outage you scheduled a year in advance.

### Logs, metrics and health

On a laptop, `docker compose logs` is enough. In production, containers come and go, and their logs must be shipped off the host as they are written, to a place you can search after the container is gone. The habit from earlier chapters, writing logs to standard output and standard error, is what makes this easy: the platform collects that stream. Metrics (request rate, error rate, latency, CPU throttling from Chapter 16, memory against limits) go to a monitoring system with alerts, so that a person learns about a problem before a user reports it.

Healthchecks (Chapter 8) grow into the platform's own probes. Kubernetes separates three: startup probes check whether the application has started, liveness probes decide when to restart a container, and readiness probes decide when it is ready to receive traffic. That separation is what makes **rolling restarts** safe: a new version starts beside the old one, receives traffic only once it is ready, and the old one is stopped only then. Chapter 15's "healthy but broken" lesson matters more here, because a probe that says "ready" too early sends real users to a broken instance.

### Backups, and proving a restore works

A backup you have never restored is a hope, not a backup. For a managed database, enable automated backups and point-in-time recovery, and decide how long they are kept. For object storage, decide on versioning or replication. Then, on a schedule, **restore** into a separate environment, run the application against it, and check that the data is complete and consistent: that drill is what proves the backup works, and it tells you how long a real restore takes. Write down the steps while you do it.

### What regulated data adds

Some data comes with legal obligations: health records, payment data, personal data in many jurisdictions. What the law requires is a question for lawyers and compliance specialists, and nothing in this chapter is legal advice. But the engineering work that such obligations lead to is much the same everywhere, and most of it is good practice for any production system (Figure 18.2).

<figure class="diagram">
<svg viewBox="0 0 720 320" role="img" aria-label="Regulated data moves from the browser over TLS to the edge, to the application, to a database and object storage encrypted at rest; around the path sit least-privilege access, audit logs, logs without PHI, encrypted backups with restore drills, break-glass access, and a vendor-agreement boundary around managed services.">
<defs><marker id="dk18-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="70" width="110" height="56" rx="4" class="box"/>
<text x="75" y="103" text-anchor="middle">browser</text>
<rect x="170" y="70" width="110" height="56" rx="4" class="box"/>
<text x="225" y="96" text-anchor="middle">edge</text>
<text x="225" y="114" text-anchor="middle" class="small muted">TLS ends here</text>
<rect x="320" y="70" width="120" height="56" rx="4" class="box"/>
<text x="380" y="96" text-anchor="middle">application</text>
<text x="380" y="114" text-anchor="middle" class="small muted">least privilege</text>
<rect x="480" y="40" width="220" height="200" rx="6" class="box dashed"/>
<text x="590" y="60" text-anchor="middle" class="small">vendor agreement boundary</text>
<rect x="500" y="72" width="180" height="50" rx="4" class="box accent"/>
<text x="590" y="94" text-anchor="middle">database, storage</text>
<text x="590" y="112" text-anchor="middle" class="small">encrypted at rest</text>
<rect x="500" y="170" width="180" height="50" rx="4" class="box"/>
<text x="590" y="192" text-anchor="middle">backups</text>
<text x="590" y="210" text-anchor="middle" class="small">encrypted, restore drills</text>
<line x1="130" y1="98" x2="168" y2="98" marker-end="url(#dk18-arrow2)"/>
<text x="149" y="88" text-anchor="middle" class="small">TLS</text>
<line x1="280" y1="98" x2="318" y2="98" marker-end="url(#dk18-arrow2)"/>
<text x="299" y="88" text-anchor="middle" class="small">TLS</text>
<line x1="440" y1="98" x2="498" y2="98" marker-end="url(#dk18-arrow2)"/>
<text x="469" y="88" text-anchor="middle" class="small">TLS</text>
<line x1="590" y1="122" x2="590" y2="168" marker-end="url(#dk18-arrow2)"/>
<rect x="170" y="170" width="270" height="44" rx="4" class="box"/>
<text x="305" y="197" text-anchor="middle">audit log: who saw or changed what</text>
<line x1="380" y1="126" x2="380" y2="168" marker-end="url(#dk18-arrow2)"/>
<rect x="170" y="240" width="270" height="44" rx="4" class="box"/>
<text x="305" y="267" text-anchor="middle">app logs: paths and ids, never PHI</text>
<rect x="20" y="170" width="110" height="114" rx="4" class="box"/>
<text x="75" y="210" text-anchor="middle" class="small">break-glass</text>
<text x="75" y="228" text-anchor="middle" class="small">access, logged</text>
<text x="75" y="246" text-anchor="middle" class="small">and reviewed</text>
</svg>
<figcaption>Figure 18.2 — The controls regulated data adds around an ordinary stack: encryption on every hop and at rest, least-privilege access, an audit trail, logs without patient data, tested backups, logged emergency access, and agreements with every vendor that holds the data.</figcaption>
</figure>

<div class="pairs">
<div><span>Encryption in transit</span><p>TLS on every hop, not only the public one: browser to edge, edge to application, application to database, storage and cache. A private network is not a substitute.</p></div>
<div><span>Encryption at rest</span><p>Databases, object storage, volumes and backups encrypted, with keys managed by a key service, not stored beside the data.</p></div>
<div><span>Access control</span><p>Least privilege at every layer: each service gets its own database role and storage account with only the rights it needs; people get individual accounts, never shared ones, and production access is the exception.</p></div>
<div><span>Audit logging</span><p>A tamper-resistant record of who read or changed which record, and of refused attempts, kept for as long as your obligations say.</p></div>
<div><span>Logs without PHI</span><p>Operational logs must not carry the regulated data itself: no request bodies, no query strings (they often carry identifiers or tokens), no patient names in error messages. Logs travel to more places, and to more people, than the database does.</p></div>
<div><span>Emergency access</span><p>A documented "break-glass" way to reach data when normal access fails, which is itself logged and reviewed afterwards.</p></div>
<div><span>Backups and restore drills</span><p>Encrypted backups, kept for a defined time, and restores rehearsed (as above), because availability is part of protecting data.</p></div>
<div><span>Vendor agreements</span><p>Every outside service that stores or processes the data is part of your system. For health data covered by the US HIPAA rules, a vendor that handles protected health information for you is a "business associate", and HHS guidance says you must obtain satisfactory written assurances, a business associate agreement (BAA), that it will appropriately safeguard that information. Whether you need one, and what it must say, is a legal matter for counsel.</p></div>
</div>

Those controls touch the container layer directly in only a few places, but they are the places this book has taught: non-root users and read-only filesystems (Chapters 4 and 11), secrets out of images and environment (Chapter 10), TLS between services, least-privilege roles created by an init job (Chapter 8), limits that stop one service from starving others (Chapter 16), and images built and recorded by a pipeline with provenance (Chapter 17). The rest is the platform, the vendors and the organization. The companion handbook, *HIPAA for Medical Application Developers*, covers the regulated side in depth: what counts as protected health information, the safeguards, vendor agreements, and what to verify.

## Lab

This lab runs on your laptop and costs nothing: you won't deploy anything. You audit a compose project for the jobs in Figure 18.1 and the controls in Figure 18.2, using only commands from earlier chapters. Use any Compose project you have; the capstone in Chapter 19 is a good one. Synthetic data only.

**1. List what would have to move.** In the project directory:

```bash
docker compose config --services
docker compose config --images
docker compose config --volumes
```

Write a table with one row per service and per volume: *stays a container* or *becomes a managed service*, and for every volume, where its backup would come from.

**2. Find every published port.**

```bash
docker compose config | grep -A3 'ports:'
```

Only the front door (the proxy) should publish a port in a production layer, and every other service should be reachable only on the project network (Chapters 7 and 12).

**3. Find secrets that would leak.** For each running container:

```bash
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' <container> | cut -d= -f1
```

This prints the names of the environment variables only, never their values. Any name that looks like a password, key or token is a secret delivered by environment, which shows up in `docker inspect`; note it as something to move to secret files or a secrets manager.

**4. Check users and filesystems.**

```bash
docker inspect --format '{{.Name}} user={{.Config.User}} readonly={{.HostConfig.ReadonlyRootfs}} capdrop={{.HostConfig.CapDrop}}' $(docker compose ps -q)
```

An empty `user=` means the container runs as its image's default, often root. Note each one.

**5. Check the logs for data.** Send a request with a fake identifier in the query string, then search the logs for it:

```bash
curl -s -o /dev/null 'http://127.0.0.1:<port>/anything?patient=TEST-0000'
docker compose logs --since 1m | grep -c 'TEST-0000'
```

A count above 0 means some layer logs query strings. Find which one with `docker compose logs --since 1m | grep 'TEST-0000'`.

**Check.** You've finished when you have a written table of what moves to managed services, every published port, every secret delivered by environment, every container running as root, and whether any log line contains the fake identifier.

**Clean up.** Nothing to remove: the lab only read configuration and logs. If you started a project just for it, `docker compose -p <project> down -v`.

## In Lumen

Lumen's compose files are written to be production-shaped already, so that the laptop exercises most of what a deployment will. Each of these is in the files on the main branch:

- **Debug off everywhere.** The base `compose.yaml` runs the Reports API, the HL7 listener and the init job with Django's debug mode off and the organization (tenant) header required, and the Media API with its own debug mode off, even locally.
- **Least-privilege database roles.** The init job creates separate roles and runs each step as the narrowest one: migrations as a migrator role, the Media schema as its owner role, runtime grants as the superuser. The APIs connect as their own runtime roles, with row-level security enabled by the same job, and the init job's final step verifies the roles, ownership and grants and exits non-zero on any mismatch. The apps never receive the database superuser password or the object storage root credentials; each gets its own bucket-scoped storage account.
- **TLS to PostgreSQL.** PostgreSQL starts with `ssl=on` and TLS 1.2 as the minimum, its `pg_hba.conf` rejects every non-TLS TCP connection (`hostnossl … reject`) and requires SCRAM passwords over TLS, and the init job connects with `PGSSLMODE: require`. A one-shot job creates the server certificate before PostgreSQL starts.
- **Non-root users.** The Reports and Media images run as a dedicated user with UID 10001, the proxy is built on an unprivileged nginx image, and in the production layer Redis runs directly as its own user.
- **Hardening and limits.** The production layer gives every long-running container a read-only root filesystem with small writable tmpfs mounts, drops all Linux capabilities (PostgreSQL gets back only the five its entrypoint needs), sets `no-new-privileges`, and sets the CPU, memory and PID limits from Chapter 16.
- **No host ports in the base.** `compose.yaml` publishes no ports at all. The local layer publishes them on `127.0.0.1` only; the production layer publishes only the proxy's HTTPS and HTTP-redirect ports.
- **Access logs without query strings.** The proxy logs the request path without its query string, the Reports API's Gunicorn access log uses the path-only field, and Uvicorn's access log is turned off in the Media image (its own middleware logs the path, never the query). The deploy notes give the reason: query parameters can carry patient data or tokens.
- **TLS at the edge, from outside the image.** The production layer mounts the certificate and key read-only from a host directory, never baking them into the image, and the proxy redirects plain HTTP to HTTPS.

What is not production yet is just as explicit. The compose files and deploy notes say that real production is expected to use managed PostgreSQL, Redis and object storage under a vendor agreement, with the data containers kept only for staging-like use; that move is **planned**, not done. Secrets today come from a generated, git-ignored file on the developer's machine; nothing on the main branch uses a secrets manager yet. There is no CI pipeline yet (Chapter 17), and backup automation, restore drills and the rest of a real deployment are planned work, not done. Lumen is not deployed anywhere, and nothing here is a claim about its compliance status.

## How it fails

- **"We moved the database to a managed service and the app can't connect."** The managed service requires TLS, a different hostname, or a different port, or its network doesn't allow your containers. Check the connection settings and the network rules before the code.
- **"The certificate expired on a Saturday."** It was installed by hand. Automate issuance and renewal, and alert well before expiry.
- **"The backup was there, but the restore failed."** It was never tested: wrong credentials, missing extensions, a format nobody could read. Run restore drills on a schedule.
- **"The secret is in the pipeline logs."** A script echoed it, or a build argument printed it. Secrets come from the secrets manager at run time; build logs are not a safe place.
- **"Patient names in the error tracker."** An exception message or a logged request body carried data to a third-party service. Scrub at the source: log identifiers and paths, never payloads.
- **"Compose worked, the cluster doesn't."** Assumptions from one machine: a bind-mounted config file that isn't on the other nodes, a fixed container IP, a service that expected to share a volume with another. Make every dependency explicit: config in the image or a config object, discovery by service name, state in managed storage.

## Evidence

```bash
docker compose config --services                 # what you run
docker compose config --images                   # what you deploy (by tag or digest)
docker compose config --volumes                  # what state you own
docker compose config | grep -A3 'ports:'        # every published port
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' <container> | cut -d= -f1   # env names only
docker inspect --format 'user={{.Config.User}} readonly={{.HostConfig.ReadonlyRootfs}} capdrop={{.HostConfig.CapDrop}}' <container>
docker compose logs --since 1m | grep -c '<fake identifier>'                                      # data in logs?
```

## Workbook

1. Your compose stack has an API, a worker, PostgreSQL with a named volume, and Redis used only as a cache. Which would you keep as containers on a managed platform, and which would you replace, and why?
2. Why is an untested backup not a backup, and what does a restore drill tell you that a backup job's "success" status does not?
3. A team stores secrets as Kubernetes Secrets and considers them encrypted. What does the Kubernetes documentation say, and what should they check?
4. Why do access logs need special care with regulated data, even when the database is encrypted and access-controlled?
5. A cloud vendor will store files that contain patients' health information for a US healthcare customer. What engineering checks would you make, and which question is not yours to answer?

## Answers

1. Keep the API and worker as containers: they are stateless images from your pipeline. Replace PostgreSQL with a managed database, because its value is in the backups, upgrades and failover you would otherwise have to run, and consider a managed cache for Redis, although a cache with no data you must keep can also stay a container (Figure 18.1; Under the hood, What the laptop did for you).
2. A backup job can succeed and still produce something that can't be restored: missing objects, wrong credentials, a version nobody can read. Only restoring into a separate environment and checking the data proves it, and the drill also measures how long a real recovery would take (Backups, and proving a restore works).
3. Kubernetes documents that Secrets are stored unencrypted in the cluster's data store by default, and that anyone with access to the API or that store can read them. They should check that encryption at rest is enabled for Secrets, that access is restricted to least privilege, and whether an external secret store fits better (Secrets, certificates and configuration).
4. Logs are copied to more places than the database (log pipelines, search tools, support tickets) and read by more people, often with weaker controls. Query strings and request bodies often carry identifiers or tokens, so logs should carry paths and record identifiers only (Figure 18.2, Logs without PHI; In Lumen).
5. Check encryption in transit and at rest, that each service gets its own least-privilege credentials, that access is audited, that backups exist and can be restored, and that logs and error reports carry no patient data. Whether the vendor is a business associate, and what the agreement must contain, is a legal question for counsel and the compliance team; the companion HIPAA handbook covers what to verify (Under the hood, What regulated data adds).

<p class="sources">Sources: Docker Docs: Use Compose in production (single-server deploys, Swarm, production changes), docker compose config CLI reference; Kubernetes documentation: Deployments, Persistent Volumes, Secrets (unencrypted by default; encryption at rest and least-privilege access), Liveness, Readiness and Startup Probes, kubernetes.io; U.S. Department of Health and Human Services, Business Associates guidance (satisfactory assurances in writing), hhs.gov. Regulated-data details: see the companion handbook, HIPAA for Medical Application Developers.</p>
