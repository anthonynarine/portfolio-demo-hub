---
number: 14
slug: outside-systems-gateway-mtls
title: Adding outside systems: a fake device, a gateway, and mutual TLS
objective: Simulate an external system in a container, put a gateway between it and your application, and require mutual TLS on a separate machine-only listener, with test certificates you generate in a throwaway container and never bake into an image.
status: draft
---

## What you see

Your application doesn't only serve browsers. Something outside it sends data in: a device on a hospital or factory network, a partner's system, a payment processor's webhook. In production that sender is a real machine you don't control. On your laptop it doesn't exist, so the part of your code that receives its data is the part you test least.

You can fix that with Compose. You add three things to the stack: a container that **plays the outside system**, a **gateway** container that stands between it and your app, and a second listener on your reverse proxy that accepts only machines holding a certificate you issued. Then this works from your terminal:

```text
$ curl -s --cacert certs/ca.crt https://localhost:8443/ | grep title
<head><title>400 No required SSL certificate was sent</title></head>

$ curl -s --cacert certs/ca.crt --cert certs/gateway.crt --key certs/gateway.key https://localhost:8443/
machine listener: verify=SUCCESS subject=CN=gateway-01
```

The same port refuses you without a certificate and lets you in with one, and the proxy knows *which* machine you are. This chapter builds that from the parts.

## Under the hood

### Simulating the outside system

A simulated sender is just another service in the Compose file. What makes it a good simulation is that it speaks the real protocol, not a shortcut: if the real device sends files over a protocol your gateway has to understand, run a real implementation of that protocol in the container, configured with synthetic data. Many protocols have open-source servers or reference tools packaged as images, and they make far better fakes than a script that pretends.

Put it on its own network. In production the device and your app are on different networks, often in different buildings, and only the gateway is on both. If the fake device can resolve your app's service names, your test can accidentally pass through a path that doesn't exist in production. Chapter 7 showed that containers only see services on networks they share; here you use that to model the real topology.

### Why a gateway

A **gateway** is a small service that runs near the sender and forwards to your app. It exists because the two sides want different things:

<div class="pairs">
<div><span>Protocol</span><p>The device speaks its own protocol; your app speaks HTTPS. The gateway translates.</p></div>
<div><span>Reliability</span><p>The device sends once and expects success. The gateway keeps a local copy, retries with backoff while your app is down, and forwards later.</p></div>
<div><span>Identity</span><p>Devices usually can't hold certificates or tokens. The gateway holds one identity for the site and presents it on every request.</p></div>
<div><span>Exposure</span><p>The device never connects to the internet; only the gateway makes one outbound connection.</p></div>
</div>

In a Compose lab, the gateway is a container attached to both networks: the device's and the app's.

### Mutual TLS

In ordinary TLS, only the server proves who it is: it presents a certificate, and the client checks that a certificate authority (CA) it trusts signed it and that it names the host being dialled. In **mutual TLS** (mTLS), the server also asks the client for a certificate during the handshake and checks it against a CA *it* trusts. A client with no certificate, or one signed by any other CA, never gets as far as sending a request.

You need four files, and in a test lab you make them all yourself:

| File | Who holds it | What it's for |
|---|---|---|
| CA certificate (`ca.crt`) | both sides | the trust anchor: "certificates signed by this are ours" |
| CA private key (`ca.key`) | only whoever issues certificates | signs new certificates; never mounted into any service |
| Server certificate and key | the edge proxy | proves the edge's name to the gateway |
| Client certificate and key | the gateway | proves the gateway's identity to the edge |

In nginx, the edge side is three directives in the TLS `server` block, from `ngx_http_ssl_module`:

```nginx
ssl_client_certificate /etc/nginx/certs/ca.crt;   # CAs whose client certificates are accepted
ssl_verify_client      on;                         # require one (default: off)
ssl_verify_depth       1;                          # chain depth (1 is the default)
```

With `ssl_verify_client on`, a request with no certificate or a failed check gets an nginx error page with status 400 and a reason: "No required SSL certificate was sent", or "The SSL certificate error". The values `optional` (verify a certificate if one is sent) and `optional_no_ca` (ask for one but don't require a trusted CA, for when something behind nginx verifies it) exist for other designs. Note that `ssl_client_certificate` also sends the list of accepted CA names to clients; `ssl_trusted_certificate` verifies without advertising.

After a successful handshake, nginx exposes what it verified as variables you can log or pass on: `$ssl_client_verify` (`SUCCESS`, `FAILED:reason`, or `NONE`), `$ssl_client_s_dn` (the certificate's subject), `$ssl_client_fingerprint` (its SHA-1 fingerprint) and `$ssl_client_escaped_cert` (the whole certificate, URL-encoded, for a backend that wants to look it up itself).

The gateway side, if the gateway is also nginx, is the `ngx_http_proxy_module` mirror image: `proxy_ssl_certificate` and `proxy_ssl_certificate_key` present the client certificate, and `proxy_ssl_trusted_certificate` plus `proxy_ssl_verify on` check the edge's certificate. `proxy_ssl_verify` is **off** by default, so a gateway that forgets it will happily send its data to anyone who answers. `proxy_ssl_name` sets the name it expects in the edge's certificate.

### Two listeners: browsers on one port, machines on another

Don't add client-certificate checks to the port your browsers use. Browsers and machines want different rules, and a separate listener on a separate port lets each have its own:

<div class="pairs">
<div><span>Who may connect</span><p>Browser port: anyone, then the app authenticates the user. Machine port: only holders of your CA's certificates, enforced in the handshake.</p></div>
<div><span>What routes exist</span><p>The machine port serves only the one route machines need, and returns 404 for everything else.</p></div>
<div><span>Limits</span><p>Machines upload big bodies slowly; browsers make many small requests. Body sizes, timeouts and rate limits differ.</p></div>
<div><span>Trusted headers</span><p>The machine listener passes verified identity to the backend in headers. The browser listener must strip those headers, or a browser could forge them.</p></div>
</div>

In nginx, that's two `server` blocks with different `listen` ports, and two `ports:` entries on the proxy service. The edge network diagram is Figure 14.1.

<figure class="diagram">
<svg viewBox="0 0 720 330" role="img" aria-label="A fake device on a clinic network sends plain requests to a gateway; the gateway forwards over mutual TLS to the edge proxy's machine listener on 8443; browsers reach a separate listener on 8080; both listeners forward to the app on the app network.">
<defs><marker id="dk14-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="200" height="270" rx="6" class="box dashed"/>
<text x="120" y="62" text-anchor="middle" class="bold">network: clinic</text>
<rect x="40" y="80" width="160" height="56" rx="4" class="box"/>
<text x="120" y="104" text-anchor="middle" class="bold">fake device</text>
<text x="120" y="122" text-anchor="middle" class="small muted">real protocol, fake data</text>
<rect x="250" y="40" width="450" height="270" rx="6" class="box dashed"/>
<text x="270" y="62" class="bold">network: app</text>
<rect x="140" y="200" width="170" height="64" rx="4" class="box"/>
<text x="225" y="226" text-anchor="middle" class="bold">gateway</text>
<text x="225" y="246" text-anchor="middle" class="small muted">holds the client cert</text>
<rect x="400" y="90" width="130" height="180" rx="4" class="box accent"/>
<text x="465" y="114" text-anchor="middle" class="bold">edge proxy</text>
<text x="465" y="160" text-anchor="middle" class="small">:8080 browsers</text>
<text x="465" y="230" text-anchor="middle" class="small">:8443 mTLS only</text>
<rect x="570" y="150" width="110" height="56" rx="4" class="box"/>
<text x="625" y="183" text-anchor="middle">app</text>
<rect x="400" y="0" width="130" height="32" rx="4" class="box"/>
<text x="465" y="21" text-anchor="middle">browser</text>
<line x1="120" y1="136" x2="190" y2="198" marker-end="url(#dk14-arrow)"/>
<text x="118" y="176" text-anchor="middle" class="small">device protocol</text>
<line x1="310" y1="230" x2="398" y2="230" marker-end="url(#dk14-arrow)"/>
<text x="354" y="220" text-anchor="middle" class="small">mTLS :8443</text>
<line x1="465" y1="32" x2="465" y2="88" marker-end="url(#dk14-arrow)"/>
<text x="505" y="66" text-anchor="middle" class="small">HTTP :8080</text>
<line x1="530" y1="160" x2="568" y2="172" marker-end="url(#dk14-arrow)"/>
<line x1="530" y1="228" x2="568" y2="192" marker-end="url(#dk14-arrow)"/>
<text x="560" y="250" text-anchor="middle" class="small">+ verified identity</text>
</svg>
<figcaption>Figure 14.1 — The device only shares a network with the gateway. The gateway presents its client certificate to the edge's machine-only listener; browsers use a separate listener with different rules. Both reach the app over the internal network.</figcaption>
</figure>

### A separate backend for long uploads

A machine upload can take minutes. If it goes to the same backend processes that serve your UI, each upload holds one of a small pool of workers for its whole duration, and a few at once leave the UI with none. The Compose answer is cheap: run a **second service from the same image**, with its own worker count and a timeout long enough for the biggest upload, and point the machine listener at it. Compose's `extends:` lets the second service inherit the first one's whole definition and change only what differs. The two scale and fail independently, and `docker stats` (Chapter 15) shows them separately.

### Making test certificates in a throwaway container

You don't need OpenSSL installed on your laptop; run it in a container that exits when it's done, with a folder bind-mounted for the output. Four details trip people up:

- **The CA must say it's a CA.** Give it `basicConstraints=critical,CA:TRUE` and `keyUsage=keyCertSign`. Strict TLS clients reject a CA certificate without them.
- **Names go in subjectAltName.** Clients match the hostname they dial against the server certificate's subject alternative names, so the edge's certificate must list every name the gateway might use (`DNS:edge`, `DNS:localhost`).
- **`openssl x509 -req` drops a request's extensions.** The OpenSSL manual is explicit: extensions in the request "are not copied by default". Put the ones you want in an `-extfile`.
- **`-nodes` is deprecated.** Since OpenSSL 3.0 the option for an unencrypted private key is `-noenc`. Unencrypted is fine for throwaway lab keys, never for real ones.

### Keeping private keys out of images

Chapter 6 showed that anything copied into a layer stays in the image forever, even if a later step deletes it. A key in an image is a key anyone who can pull the image owns. So:

- Certificates and keys are **mounted at runtime**, read-only, from a host folder (or, in an orchestrator, from its secret store). The image contains only the configuration that says *where* to find them.
- The build context excludes them: `*.key`, `*.crt` and `*.pem` in `.dockerignore`, so no `COPY . .` can pick one up by accident, and in `.gitignore` too.
- The CA's private key is mounted into nothing. It signs certificates once, in the throwaway container, and stays on the issuing machine.

## Lab

You need Docker with Compose v2, plus `curl` on your laptop. Two pinned images, `alpine:3.20.3` and `nginx:1.27.2-alpine`. All certificates are throwaway test certificates for names that exist only inside the lab. Step 1 runs `apk add`, which needs network access once.

**1. Make a CA, a server certificate and a client certificate.** In an empty folder, create `certs/make-certs.sh`:

```bash
#!/bin/sh
set -eu
cd /certs
# The lab CA: self-signed, allowed to sign other certificates.
openssl req -x509 -newkey rsa:2048 -noenc -days 7 \
  -keyout ca.key -out ca.crt -subj "/CN=Lab Test CA" \
  -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,keyCertSign,cRLSign"
# The edge's server certificate, for the names "edge" and "localhost".
openssl req -newkey rsa:2048 -noenc -keyout edge.key -out edge.csr -subj "/CN=edge"
printf 'subjectAltName=DNS:edge,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n' > edge.ext
openssl x509 -req -in edge.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 7 -extfile edge.ext -out edge.crt
# The gateway's client certificate.
openssl req -newkey rsa:2048 -noenc -keyout gateway.key -out gateway.csr -subj "/CN=gateway-01"
printf 'extendedKeyUsage=clientAuth\n' > gateway.ext
openssl x509 -req -in gateway.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 7 -extfile gateway.ext -out gateway.crt
rm -f *.csr *.ext
openssl verify -CAfile ca.crt edge.crt gateway.crt
```

Run it in a throwaway container. The `alpine` base image doesn't include the `openssl` command, so the container installs it first and is deleted afterwards:

```bash
docker run --rm -v "$PWD/certs:/certs" alpine:3.20.3 \
  sh -c 'apk add --no-cache openssl >/dev/null && sh /certs/make-certs.sh'
```

The last lines print `edge.crt: OK` and `gateway.crt: OK`.

**2. Configure the edge and the gateway.** Create `conf/edge.conf`:

```nginx
# Browser listener: plain HTTP for the lab.
server {
    listen 8080;
    location / { return 200 "browser listener\n"; }
}
# Machine listener: TLS, and a client certificate from the lab CA is required.
server {
    listen 8443 ssl;
    ssl_certificate        /etc/nginx/certs/edge.crt;
    ssl_certificate_key    /etc/nginx/certs/edge.key;
    ssl_client_certificate /etc/nginx/certs/ca.crt;
    ssl_verify_client      on;
    location / {
        return 200 "machine listener: verify=$ssl_client_verify subject=$ssl_client_s_dn\n";
    }
}
```

and `conf/gateway.conf`, which accepts plain HTTP from the device and forwards over mTLS:

```nginx
server {
    listen 8080;
    location / {
        proxy_pass https://edge:8443;
        proxy_ssl_certificate         /etc/nginx/certs/gateway.crt;
        proxy_ssl_certificate_key     /etc/nginx/certs/gateway.key;
        proxy_ssl_trusted_certificate /etc/nginx/certs/ca.crt;
        proxy_ssl_verify              on;
        proxy_ssl_name                edge;
    }
}
```

**3. Write the stack.** `compose.yaml`; note that each service mounts only the files it needs, and nothing mounts `ca.key`:

```yaml
services:
  edge:
    image: nginx:1.27.2-alpine
    volumes:
      - ./conf/edge.conf:/etc/nginx/conf.d/default.conf:ro
      - ./certs/ca.crt:/etc/nginx/certs/ca.crt:ro
      - ./certs/edge.crt:/etc/nginx/certs/edge.crt:ro
      - ./certs/edge.key:/etc/nginx/certs/edge.key:ro
    networks: [app]
    ports:
      - "127.0.0.1:8080:8080"   # browser traffic
      - "127.0.0.1:8443:8443"   # machine traffic (mTLS)

  gateway:
    image: nginx:1.27.2-alpine
    volumes:
      - ./conf/gateway.conf:/etc/nginx/conf.d/default.conf:ro
      - ./certs/ca.crt:/etc/nginx/certs/ca.crt:ro
      - ./certs/gateway.crt:/etc/nginx/certs/gateway.crt:ro
      - ./certs/gateway.key:/etc/nginx/certs/gateway.key:ro
    networks: [clinic, app]
    depends_on: [edge]

  device:
    image: alpine:3.20.3
    command: ["sleep", "3600"]
    networks: [clinic]

networks:
  clinic:
  app:
```

```bash
docker compose -p mtls-lab up -d
```

**4. Knock on both doors from the laptop.**

```bash
curl -s http://127.0.0.1:8080/
curl -s --cacert certs/ca.crt https://localhost:8443/ | grep title
curl -s --cacert certs/ca.crt --cert certs/gateway.crt --key certs/gateway.key https://localhost:8443/
```

The browser listener answers anyone. The machine listener answers `400 No required SSL certificate was sent` without a certificate, and `verify=SUCCESS subject=CN=gateway-01` with the gateway's.

**5. Try a certificate from another CA.**

```bash
mkdir -p rogue
docker run --rm -v "$PWD/rogue:/r" alpine:3.20.3 sh -c 'apk add --no-cache openssl >/dev/null && \
  openssl req -x509 -newkey rsa:2048 -noenc -days 1 -keyout /r/r.key -out /r/r.crt -subj "/CN=rogue"'
curl -s --cacert certs/ca.crt --cert rogue/r.crt --key rogue/r.key https://localhost:8443/ | grep title
```

A valid certificate signed by the wrong CA gets `400 The SSL certificate error`.

**6. Send from the device, through the gateway.**

```bash
docker compose -p mtls-lab exec -T device wget -qO- http://gateway:8080/
docker compose -p mtls-lab exec -T device wget -qO- -T 3 http://edge:8080/
```

The first prints `verify=SUCCESS subject=CN=gateway-01`: the device sent plain HTTP and the gateway added the identity. The second fails with `bad address 'edge:8080'`: the device isn't on the app network, so it can't even resolve the edge.

**Check.** You've finished if the machine port refused no certificate and a foreign certificate, accepted the gateway's, and the device reached it only through the gateway. `docker compose -p mtls-lab logs edge` shows the 400s and 200s.

**Clean up.**

```bash
docker compose -p mtls-lab down
rm -rf certs/*.crt certs/*.key certs/*.srl rogue
```

## In Lumen

Lumen receives ultrasound images from scanners through exactly this shape (Figure 14.2). It is opt-in: `compose.dicom.yaml` is an overlay that goes on top of the production layer, started with

```bash
docker compose -f compose.yaml -f compose.prod.yaml -f compose.dicom.yaml --profile dicom up -d
```

**The gateway** lives in `deploy/gateway/`, and it's not part of the Compose project: it runs on the clinic's network, started with `docker run`. Its image is Orthanc, an open-source DICOM server pinned by digest, plus one Python plugin. The `Dockerfile` copies only three things onto the base: the Orthanc configuration `gateway.json` (DICOM port 4242, HTTP port 8042, a 60-second "stable" age before a study counts as complete, storage on a volume), `entry.py` (Orthanc's Python entry point, which just registers the plugin) and the `lumen_gateway/` package. That package is split along the line this chapter drew: `core.py` holds every rule (configuration, batching, receipts, backoff, retention) with no Orthanc import, so it's testable alone, and `plugin.py` is the Orthanc glue that queues studies and sends them. Scanners send over DICOM to port 4242; the plugin forwards each stable study over mTLS to Lumen and keeps the local copy until Lumen confirms every image. The README tells you to publish 4242 and 8042 on the clinic network only, never to the internet; the only outbound connection is to Lumen.

Its client identity comes from Python's own `ssl` module: the plugin builds a context that trusts the CA of Lumen's server certificate and loads the gateway's certificate and key with `load_cert_chain`. The README warns about the strictness in "Making test certificates" above: the gateway's Python verifies strictly, so a hand-made lab CA without key-identifier extensions fails with `Missing Authority Key Identifier`, and the gateway logs that reason and keeps the study queued.

**Keys stay out of the image.** The `Dockerfile` comment says it "contains no secrets"; certificates, keys, the CA and the admin password are supplied at runtime. `deploy/gateway/.dockerignore` excludes `*.key`, `*.crt` and `*.env` (and the tests), and `.gitignore` excludes those plus `*.csr` and `*.pem`. The README's run command mounts the TLS folder read-only.

**The edge's machine listener.** The proxy image carries `deploy/nginx/lumen-ingest-tls.conf.template` and a start-up script, `40-lumen-dicom-ingest.sh`, in the nginx image's `/docker-entrypoint.d/`, which the official image runs before nginx starts. The script renders the template into `/tmp` (a tmpfs in production, mode 600) only when both the gateway CA and a shared value the backend checks are present; with neither, the listener stays off, and with only one, the proxy refuses to start, because a half-configured edge is a mistake worth stopping on. `compose.dicom.yaml` supplies both, mounts the gateway CA folder read-only, and publishes the port `${LUMEN_INGEST_PORT:-9443}`. The listener itself is the pattern from this chapter, with production details:

- `ssl_client_certificate` on the gateway CA, `ssl_verify_client on`, `ssl_verify_depth 2`.
- One route only, `/api/dicom-web/studies` (DICOMweb's STOW-RS upload); everything else returns 404.
- It passes `$ssl_client_verify` and `$ssl_client_escaped_cert` to the backend, which looks the certificate up in its own registry of gateways. The CA only decides who may open a connection; a certificate must also be registered to a facility in Lumen, and revoking it there blocks it. The public listener strips these headers, so they can only come from here.
- Up to 4 GiB per request, streamed without buffering (`proxy_request_buffering off`), 900-second read and send timeouts, a `Content-Length` required (chunked uploads get 411).
- Per-certificate connection and request-rate limits keyed on `$ssl_client_fingerprint`, answered with 429 at the edge.
- It always sends `Host: reports-ingest`, so the hostname a gateway dials never matters: the certificate is the gateway's identity.

**A separate backend.** `reports-ingest` in `compose.yaml` is the Reports service again, via `extends: service: reports`, in the `dicom` profile, with two workers and a 960-second timeout, longer than the proxy's 900-second upload timeout. Its comment says why: "Separate so long uploads never hold the UI's workers." `compose.prod.yaml` gives it the same hardening as `reports` and its own healthcheck.

**The fake scanner.** In the imaging test lab (Chapter 13's second Lumen copy), a second Orthanc instance plays the ultrasound machine, sending synthetic studies over DICOM to a gateway, which forwards them to the lab copy's ingest listener on `127.0.0.1:9443`. Those scripts live in a separate lab repository, not in Lumen.

<figure class="diagram">
<svg viewBox="0 0 720 330" role="img" aria-label="Lumen's ingest path: a fake scanner sends DICOM C-STORE to the gateway, which forwards STOW-RS over mutual TLS to the proxy's 9443 listener; that listener forwards to reports-ingest with Host reports-ingest; browsers use the proxy's HTTPS listener to reach reports.">
<defs><marker id="dk14-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="150" height="64" rx="4" class="box dashed"/>
<text x="95" y="66" text-anchor="middle" class="bold">fake scanner</text>
<text x="95" y="86" text-anchor="middle" class="small muted">Orthanc, lab repo</text>
<rect x="20" y="190" width="150" height="80" rx="4" class="box"/>
<text x="95" y="216" text-anchor="middle" class="bold">gateway</text>
<text x="95" y="236" text-anchor="middle" class="small">Orthanc + plugin</text>
<text x="95" y="254" text-anchor="middle" class="small muted">client cert mounted</text>
<rect x="260" y="20" width="440" height="290" rx="6" class="box"/>
<text x="480" y="42" text-anchor="middle" class="bold">Compose project (prod + dicom layers)</text>
<rect x="280" y="60" width="150" height="230" rx="4" class="box accent"/>
<text x="355" y="84" text-anchor="middle" class="bold">proxy (nginx)</text>
<text x="355" y="124" text-anchor="middle" class="small">:8443 browsers</text>
<text x="355" y="234" text-anchor="middle" class="small">:9443 mTLS ingest</text>
<text x="355" y="252" text-anchor="middle" class="small muted">one route, 4 GiB</text>
<rect x="520" y="90" width="160" height="56" rx="4" class="box"/>
<text x="600" y="114" text-anchor="middle">reports</text>
<text x="600" y="132" text-anchor="middle" class="small muted">3 workers</text>
<rect x="520" y="200" width="160" height="56" rx="4" class="box"/>
<text x="600" y="224" text-anchor="middle">reports-ingest</text>
<text x="600" y="242" text-anchor="middle" class="small muted">2 workers, 960 s</text>
<line x1="95" y1="104" x2="95" y2="188" marker-end="url(#dk14-arrow2)"/>
<text x="140" y="150" text-anchor="middle" class="small">C-STORE 4242</text>
<line x1="170" y1="230" x2="278" y2="230" marker-end="url(#dk14-arrow2)"/>
<text x="214" y="220" text-anchor="middle" class="small">mTLS STOW-RS</text>
<line x1="430" y1="118" x2="518" y2="118" marker-end="url(#dk14-arrow2)"/>
<text x="474" y="108" text-anchor="middle" class="small">HTTP</text>
<line x1="430" y1="228" x2="518" y2="228" marker-end="url(#dk14-arrow2)"/>
<text x="474" y="218" text-anchor="middle" class="small">Host header</text>
<line x1="600" y1="200" x2="600" y2="148" marker-end="url(#dk14-arrow2)" class="dashed"/>
<text x="650" y="178" text-anchor="middle" class="small">healthy first</text>
</svg>
<figcaption>Figure 14.2 — Lumen's image ingest. The gateway is outside the Compose project; the proxy's second listener accepts only gateway certificates and forwards to reports-ingest, a copy of the Reports service that starts after Reports is healthy.</figcaption>
</figure>

## How it fails

- **`400 No required SSL certificate was sent`** when you expected success. The client didn't present a certificate: missing `--cert`/`--key`, or a gateway without `proxy_ssl_certificate`. Check the edge's access log for the 400.
- **`400 The SSL certificate error`.** The client's certificate wasn't signed by a CA in `ssl_client_certificate`, has expired, or needs a longer chain than `ssl_verify_depth` allows. `openssl verify -CAfile ca.crt client.crt` on the same files tells you which.
- **The gateway refuses the edge** (`certificate verify failed`, `Hostname mismatch`). The name the gateway dials isn't in the edge certificate's subjectAltName, or the CA lacks `CA:TRUE`/`keyCertSign`, or (with strict clients) the key-identifier extensions. Regenerate with the extensions in an `-extfile`.
- **The certificate looks right but has no SAN.** You put the extensions in the request and signed it with `openssl x509 -req`, which doesn't copy them by default. Use `-extfile` (or `-copy_extensions copy`).
- **nginx won't start: `cannot load certificate`.** A mounted path is wrong, or the bind mount points at a file that doesn't exist on the host, which Docker creates as an empty directory instead. `docker compose logs edge` shows the path.
- **The device "works" in the lab but can't in production.** In the lab it shared a network with the app and took a shortcut. Put the fake device on its own network so the only route is through the gateway.
- **UI requests stall while uploads run.** Uploads and UI share one pool of backend workers. Give uploads their own service.
- **A key turned up in a pushed image.** It was in the build context and a `COPY` picked it up. Rotate it (deleting it from the next build doesn't remove it from the old image), and add `*.key` to `.dockerignore`.

## Evidence

```bash
openssl x509 -in edge.crt -noout -subject -issuer -ext subjectAltName   # what a certificate claims
openssl verify -CAfile ca.crt edge.crt gateway.crt                     # does the CA vouch for them
curl -sv --cacert ca.crt --cert client.crt --key client.key https://localhost:8443/ 2>&1 | grep -i -E 'SSL|subject|HTTP/'
docker compose logs --tail 20 edge                                     # 400s from the handshake check, 200s after
docker compose exec -T device wget -qO- -T 3 http://edge:8080/         # proves the device can't skip the gateway
docker image history --no-trunc <image> | grep -i -E 'key|crt|pem'     # nothing secret should appear in a layer
```

## Workbook

1. Why does the lab put the fake device on a different network from the edge, when it would work on one network too?
2. The edge has `ssl_verify_client on` and the gateway presents a valid certificate from your CA, but the gateway itself never checks the edge's certificate. What could go wrong, and which directive fixes it?
3. You sign a server certificate with `openssl x509 -req` from a request that contains a subjectAltName. The client rejects it for a hostname mismatch. Why?
4. Give two reasons to run machine traffic on its own listener port instead of adding `ssl_verify_client optional` to the browser listener.
5. Your gateway image needs a client certificate. Where should the certificate and key live, and what keeps them out of the image even if someone adds `COPY . .`?

## Answers

1. In production the device and the app share no network, and only the gateway is on both. If the lab device can resolve the app directly, a test can pass by a route that won't exist; separate networks make the gateway the only path (Simulating the outside system; lab step 6).
2. The gateway would send its data, and its client certificate's handshake, to any server that answers at that address, including an impostor. `proxy_ssl_verify` is off by default; set `proxy_ssl_verify on` with `proxy_ssl_trusted_certificate` pointing at the CA, and `proxy_ssl_name` to the expected name (Mutual TLS).
3. `openssl x509 -req` doesn't copy extensions from the request by default, so the issued certificate has no subjectAltName and the client has no name to match. Pass the extensions with `-extfile` (Making test certificates).
4. Any two of: the machine port can require a certificate in the handshake, so unverified clients never reach a route; it can serve only the one route machines need; it can have its own body size, timeouts and rate limits; and the browser listener can strip the identity headers so a browser can't forge them (Two listeners).
5. On the host (or in the platform's secret store), mounted read-only at runtime. A `.dockerignore` entry for `*.key`, `*.crt` and `*.pem` keeps them out of the build context, so no `COPY` can reach them (Keeping private keys out of images; In Lumen).

<p class="sources">Sources: nginx.org: ngx_http_ssl_module (ssl_verify_client and its values and default, ssl_client_certificate, ssl_trusted_certificate, ssl_verify_depth default, $ssl_client_verify, $ssl_client_s_dn, $ssl_client_fingerprint, $ssl_client_escaped_cert, error codes 495/496), ngx_http_proxy_module (proxy_ssl_certificate, proxy_ssl_certificate_key, proxy_ssl_trusted_certificate, proxy_ssl_verify default off, proxy_ssl_name, proxy_ssl_verify_depth); OpenSSL 3.0 manual: openssl-req (-x509, -newkey, -noenc, -nodes deprecated, -days, -subj, -addext), openssl-x509 (-req, -CA, -CAkey, -CAcreateserial, -extfile, extensions not copied by default), openssl-verify; Docker Docs: Compose file reference (extends, profiles, networks), Build context and .dockerignore; the official nginx image's /docker-entrypoint.sh, read inside nginx:1.27-alpine (runs /docker-entrypoint.d scripts before nginx starts); error pages and resolution failures observed with nginx 1.27 on Docker Engine 24.0.5.</p>
