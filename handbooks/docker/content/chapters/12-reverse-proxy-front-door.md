---
number: 12
slug: reverse-proxy-front-door
title: A reverse proxy as the single front door
objective: Put one nginx reverse proxy in front of a multi-service system so that it serves the built web UI, routes paths to the right backends, terminates TLS, passes forwarding headers the backends can trust, and enforces upload limits and security headers in one place.
status: draft
---

## What you see

You open `http://127.0.0.1:18080` and the whole application is there: the web UI, the API it calls, the login. `docker compose ps` shows half a dozen containers, but only one of them, the proxy, has a published port. The browser's network tab shows every request going to that same address: `/` for the page, `/assets/index-4f2c.js` for the scripts, `/api/exams` for data. There are no CORS errors, because from the browser's point of view there is only one origin.

Then things go wrong, all at that one container: an upload fails with `413` before the API logs anything, a slow report returns `504`, the API logs every user as coming from one private address, and after a backend is recreated the proxy answers `502` until someone restarts it. The proxy is doing exactly what its configuration says; this chapter is about that configuration.

## Under the hood

### Why one entry point

Chapter 7 showed that services on a Compose network reach each other by name, and that publishing a port is what exposes a container to the outside. A reverse proxy turns that into a design rule: **publish one port, on one container, and route everything through it.** In return you get:

- **One origin for the browser**: UI and API share scheme, host and port, so no cross-origin rules apply.
- **One place for cross-cutting rules**: TLS, size limits, timeouts, security headers, access logs, request IDs.
- **A smaller attack surface**: databases and internal services publish nothing.
- **Freedom behind the door**: backends can be split or renamed without the browser noticing.

The client thinks it is talking to the application; the proxy opens its own connection to the right backend for each request. Figure 12.1 shows the shape this chapter builds.

<figure class="diagram">
<svg viewBox="0 0 720 320" role="img" aria-label="The browser connects only to the proxy on port 443. The proxy serves the built UI files itself and forwards /api/ and /files/ over the internal network to two backends that have no published ports.">
<defs><marker id="dk12-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="120" width="130" height="60" rx="4" class="box"/>
<text x="85" y="155" text-anchor="middle">browser</text>
<rect x="230" y="70" width="210" height="160" rx="4" class="box accent"/>
<text x="335" y="100" text-anchor="middle" class="bold">proxy (nginx)</text>
<text x="335" y="124" text-anchor="middle" class="small">TLS, limits, headers,</text>
<text x="335" y="142" text-anchor="middle" class="small">access log, request ID</text>
<rect x="250" y="160" width="170" height="52" rx="4" class="box"/>
<text x="335" y="182" text-anchor="middle" class="small">/ and /assets/</text>
<text x="335" y="200" text-anchor="middle" class="small">built UI files on disk</text>
<line x1="150" y1="150" x2="228" y2="150" marker-end="url(#dk12-arrow)"/>
<text x="189" y="140" text-anchor="middle" class="small">HTTPS :443</text>
<rect x="540" y="50" width="160" height="56" rx="4" class="box"/>
<text x="620" y="74" text-anchor="middle">api</text>
<text x="620" y="94" text-anchor="middle" class="small muted">no published port</text>
<rect x="540" y="194" width="160" height="56" rx="4" class="box"/>
<text x="620" y="218" text-anchor="middle">files</text>
<text x="620" y="238" text-anchor="middle" class="small muted">no published port</text>
<line x1="440" y1="100" x2="538" y2="80" marker-end="url(#dk12-arrow)"/>
<text x="488" y="78" text-anchor="middle" class="small">/api/ → :80</text>
<line x1="440" y1="210" x2="538" y2="220" marker-end="url(#dk12-arrow)"/>
<text x="488" y="204" text-anchor="middle" class="small">/files/ → :80</text>
<rect x="20" y="270" width="680" height="34" rx="4" class="box dashed"/>
<text x="360" y="292" text-anchor="middle" class="small">Compose project network: services found by name through Docker's DNS at 127.0.0.11</text>
</svg>
<figcaption>Figure 12.1 — One front door. Only the proxy publishes a port; it serves the UI's static files itself and forwards API and file paths to backends reachable only over the project network.</figcaption>
</figure>

### Routing by path

nginx picks a `location` block for each request, then the block says what to do. Two patterns cover most of a multi-service application:

```nginx
location /api/ {
    proxy_pass http://api:80;      # no URI: the path is passed as the client sent it
}
location /files/ {
    proxy_pass http://files:80/;   # a URI ("/"): the matched /files/ prefix is replaced by it
}
```

The difference is one character. When `proxy_pass` has no path after the host, nginx sends the request URI unchanged, so the API sees `/api/exams`. When it has one, even just `/`, the part of the URI that matched the location is replaced by it, so the file service sees `/report.pdf` instead of `/files/report.pdf`. Pick the form that matches what the backend expects; regular-expression locations must use the form without a URI.

### Names, addresses and the resolver

Written as above, `proxy_pass http://api:80` makes nginx look up `api` once, when it loads its configuration. That has two consequences. If the name doesn't resolve at that moment (the backend isn't up yet, or you test the config in a container without it), nginx refuses to start with `host not found in upstream`. And if the backend is later recreated with a different address, nginx keeps sending requests to the old one until it is restarted or reloaded.

The fix is to put the name in a variable and give nginx a resolver to use at request time:

```nginx
resolver 127.0.0.11 valid=10s ipv6=off;    # Docker's embedded DNS server
location /api/ {
    set $api_upstream api:80;
    proxy_pass http://$api_upstream;
}
```

When `proxy_pass` contains a variable, nginx resolves the name per request with the configured `resolver`, caching answers for `valid=`. `127.0.0.11` is the DNS server Docker provides inside containers on user-defined networks (Chapter 7). One subtlety: with a variable, any URI you add to `proxy_pass` is sent *as is*, replacing the whole original URI, so the prefix-stripping trick above doesn't combine with it; with no URI, as here, the original path is passed through.

### Serving the built UI

A single-page app builds to static files: an `index.html` and a directory of hashed assets. The proxy can serve them straight from disk, so no separate web server is needed:

```nginx
root /usr/share/nginx/html;
location /assets/ {
    try_files $uri =404;            # a missing asset is an error, not the app
}
location / {
    try_files $uri /index.html;     # any other path is a client-side route
}
```

`try_files` checks its arguments in order and falls back to the last one. For `/` that fallback is `index.html`, so a deep link like `/dashboard/today` loads the app and lets the client-side router take over. For assets the fallback is `=404`: otherwise a missing script would be answered with HTML and status 200, and the browser would fail with a confusing parse error instead of a clear 404.

### TLS termination

The proxy is where HTTPS ends. It holds the certificate and private key, decrypts each request, and talks plain HTTP to the backends over the project network:

```nginx
server {
    listen 443 ssl;
    http2 on;
    ssl_certificate     /etc/nginx/tls/tls.crt;
    ssl_certificate_key /etc/nginx/tls/tls.key;
    ssl_protocols TLSv1.2 TLSv1.3;
}
```

`listen ... ssl` makes the port speak TLS; `http2 on` (which replaces the older `listen ... http2` parameter) enables HTTP/2. Mount the certificate and key read-only at run time instead of copying them into the image (Chapter 6). A plain-HTTP server block usually just redirects to HTTPS.

### Forwarding headers, and whom to trust

Once the proxy sits in the middle, every backend connection comes *from the proxy*. The backend's idea of the client address is the proxy's address, and its idea of the scheme is `http`, even when the browser used HTTPS. The proxy fixes this by adding headers:

```nginx
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

`$proxy_add_x_forwarded_for` is the client's `X-Forwarded-For` header with the address nginx actually saw appended, or just that address if the client sent none. By default nginx sends `Host` as the upstream's name from `proxy_pass`, not the host the browser asked for, and releases before 1.29.7 speak HTTP/1.0 upstream unless `proxy_http_version 1.1` is set. And `proxy_set_header` lines are inherited only by a level that has none of its own, so a location that sets one header must repeat them all.

The header is only as trustworthy as whoever wrote it. A client can send `X-Forwarded-For: 192.0.2.66` and the proxy will keep it and append the real address after it. So the backend must believe forwarding headers **only when the connection comes from the proxy**, and must read the entry the proxy added (the rightmost one), never a value the client supplied. gunicorn and uvicorn both take the trusted proxy addresses through `--forwarded-allow-ips` or `FORWARDED_ALLOW_IPS` (default `127.0.0.1` and `::1`) and honor forwarded headers only from them; `*` trusts everyone. Giving the proxy a fixed address on the Compose network makes the list a single, exact entry. Figure 12.2 traces one request.

<figure class="diagram">
<svg viewBox="0 0 720 280" role="img" aria-label="A client sends a forged X-Forwarded-For header; the proxy appends the address it really saw; the backend accepts the header only because the connection comes from the trusted proxy address and uses the rightmost entry.">
<defs><marker id="dk12-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<rect x="20" y="40" width="180" height="80" rx="4" class="box"/>
<text x="110" y="68" text-anchor="middle">client</text>
<text x="110" y="90" text-anchor="middle" class="small">real address 192.0.2.7</text>
<text x="110" y="108" text-anchor="middle" class="small muted">claims 192.0.2.66</text>
<rect x="270" y="40" width="180" height="80" rx="4" class="box"/>
<text x="360" y="68" text-anchor="middle">proxy</text>
<text x="360" y="90" text-anchor="middle" class="small">fixed address 172.20.0.10</text>
<text x="360" y="108" text-anchor="middle" class="small muted">appends what it saw</text>
<rect x="520" y="40" width="180" height="80" rx="4" class="box accent"/>
<text x="610" y="68" text-anchor="middle">backend</text>
<text x="610" y="90" text-anchor="middle" class="small">trusts only 172.20.0.10</text>
<text x="610" y="108" text-anchor="middle" class="small muted">reads the rightmost entry</text>
<line x1="200" y1="80" x2="268" y2="80" marker-end="url(#dk12-arrow2)"/>
<line x1="450" y1="80" x2="518" y2="80" marker-end="url(#dk12-arrow2)"/>
<rect x="20" y="160" width="330" height="40" rx="4" class="box dashed"/>
<text x="185" y="185" text-anchor="middle" class="small">X-Forwarded-For: 192.0.2.66</text>
<rect x="370" y="160" width="330" height="40" rx="4" class="box"/>
<text x="535" y="185" text-anchor="middle" class="small">X-Forwarded-For: 192.0.2.66, 192.0.2.7</text>
<line x1="110" y1="120" x2="110" y2="158"/>
<line x1="610" y1="120" x2="610" y2="158"/>
<text x="185" y="226" text-anchor="middle" class="small muted">client-supplied: never trusted</text>
<text x="535" y="226" text-anchor="middle" class="small muted">client address = 192.0.2.7</text>
<text x="360" y="262" text-anchor="middle" class="small">accepted only because the TCP peer is the proxy's fixed address</text>
</svg>
<figcaption>Figure 12.2 — Trusting forwarded headers. The backend honors X-Forwarded-For only from the proxy's known address, and takes the entry the proxy appended, so a client's forged value is ignored.</figcaption>
</figure>

### Limits and timeouts

The proxy reads the request first, so its limits apply before any backend sees a byte:

<div class="pairs">
<div><span>client_max_body_size</span><p>The largest request body nginx accepts; larger ones get <code>413</code>. The default is 1 MB, which is why uploads through a fresh proxy fail at that size. Set it per location: generous on the upload route, small elsewhere. <code>0</code> disables the check.</p></div>
<div><span>client_body_timeout</span><p>How long nginx waits between two reads of the request body (default 60 s); a client that stalls longer gets <code>408</code>.</p></div>
<div><span>proxy_read_timeout</span><p>How long nginx waits between two reads from the backend (default 60 s), not for the whole response. When it expires the client gets <code>504</code>. Set it a little above the backend's own request timeout, so the backend reports its own failures.</p></div>
<div><span>proxy_request_buffering</span><p>On by default: nginx reads the whole body before contacting the backend. <code>off</code> streams it as it arrives, useful for very large uploads and for bodies that should never touch the proxy's disk.</p></div>
</div>

### Security headers

Headers that tell the browser how to treat a page (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, a Content Security Policy) belong at the front door, so every response gets them. Two `add_header` rules cause most surprises. Without the `always` parameter, nginx adds the header only to successful and redirect responses (200, 201, 204, 206, 301, 302, 303, 304, 307, 308), so error pages go out without it. And `add_header` lines, like `proxy_set_header`, are inherited only by a level that defines none of its own: the moment a location adds `Cache-Control`, it silently loses every security header set at the server level. Keep the headers in one snippet file and `include` it in the server block and in every location that uses `add_header`. (nginx 1.29.3 added an `add_header_inherit` directive that can merge instead; with older versions the snippet is the fix.) If backends send their own copies of the same headers, `proxy_hide_header` drops them so each header appears once. `server_tokens off` removes the nginx version from the `Server` header and error pages.

### Health and correlation

The proxy's own liveness is a `location = /healthz { return 200; }` that touches no backend, for its health check; the backends' readiness is Chapter 8's `depends_on: condition: service_healthy`. When a backend fails anyway, nginx answers `502` (refused or reset) or `504` (timeout) and its error log names the upstream. The proxy is also where every request gets an ID: `$request_id` is 32 random hex characters; send it upstream in a header and log it, and one request can be followed from the proxy's log into the backend's.

## Lab

You need Docker with Compose; step 8 also needs `openssl`. The lab pulls `nginx:1.27.2-alpine` and `alpine:3.20.3`, and uses host ports 18570 and 18571 on `127.0.0.1`.

**1. Two tiny backends and a proxy configuration.** Each backend is an nginx that answers every request with a line of JSON describing what it received.

```bash
mkdir dk-lab12 && cd dk-lab12
mkdir -p proxy spa/assets
cat > backend.conf <<'EOF'
server {
    listen 80;
    default_type application/json;
    location / {
        return 200 '{"host":"$hostname","uri":"$request_uri","xff":"$http_x_forwarded_for","proto":"$http_x_forwarded_proto","rid":"$http_x_request_id"}\n';
    }
}
EOF
echo '<!doctype html><title>dk-lab12</title><h1>single-page app</h1>' > spa/index.html
echo 'console.log("app")' > spa/assets/app.js
cat > proxy/security-headers.inc <<'EOF'
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
EOF
cat > proxy/default.conf <<'EOF'
log_format front '$remote_addr "$request_method $uri" $status $request_time rid=$request_id';
server {
    listen 80;
    server_tokens off;
    access_log /dev/stdout front;
    root /usr/share/nginx/html;
    client_max_body_size 1k;
    resolver 127.0.0.11 valid=10s ipv6=off;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Request-ID $request_id;
    proxy_read_timeout 30s;
    include /etc/nginx/snippets/security-headers.inc;

    location = /healthz {
        return 200 "ok\n";
    }
    location /api/ {
        set $api_upstream api:80;
        proxy_pass http://$api_upstream;
    }
    location /files/ {
        proxy_pass http://files:80/;
    }
    location /assets/ {
        try_files $uri =404;
    }
    location / {
        add_header Cache-Control "no-cache" always;
        try_files $uri /index.html;
    }
}
EOF
cat > compose.yaml <<'EOF'
name: dk-ch12
services:
  api:
    image: nginx:1.27.2-alpine
    volumes:
      - ./backend.conf:/etc/nginx/conf.d/default.conf:ro
  files:
    image: nginx:1.27.2-alpine
    volumes:
      - ./backend.conf:/etc/nginx/conf.d/default.conf:ro
  proxy:
    image: nginx:1.27.2-alpine
    ports:
      - "127.0.0.1:18570:80"
    volumes:
      - ./proxy/default.conf:/etc/nginx/conf.d/default.conf:ro
      - ./proxy/security-headers.inc:/etc/nginx/snippets/security-headers.inc:ro
      - ./spa:/usr/share/nginx/html:ro
    depends_on:
      - api
      - files
EOF
```

Only `proxy` publishes a port.

**2. Test the configuration before running it.**

```bash
docker run --rm \
  -v "$PWD/proxy/default.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$PWD/proxy/security-headers.inc:/etc/nginx/snippets/security-headers.inc:ro" \
  nginx:1.27.2-alpine nginx -t
```

It fails with `host not found in upstream "files"`: the literal name is resolved while loading, and this lone container has no `files`. The `/api/` route, with its variable, didn't complain.

**3. Start the stack and follow the routes.**

```bash
docker compose up -d && sleep 2
curl -s 'http://127.0.0.1:18570/api/exams?day=today'
curl -s http://127.0.0.1:18570/files/report.pdf
curl -s http://127.0.0.1:18570/dashboard/today
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18570/assets/app.js
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18570/assets/missing.js
```

The API sees `/api/exams?day=today` unchanged; the file service sees `/report.pdf`, its prefix replaced. `/dashboard/today` returns `index.html`. A real asset is `200`, a missing one `404`.

**4. Find the header that went missing.**

```bash
curl -sI http://127.0.0.1:18570/api/x | grep -iE 'x-frame|nosniff|^server'
curl -sI http://127.0.0.1:18570/dashboard | grep -iE 'x-frame|nosniff|cache-control|^server'
```

The API response carries `X-Frame-Options` and `X-Content-Type-Options`, and `Server: nginx` without a version. The SPA response has `Cache-Control` and *no* security headers: `location /` has its own `add_header`, so it inherits none from the server level. Fix it by including the snippet in that location too, check the result, and recreate the proxy so it loads the new file:

```bash
awk '{print} /add_header Cache-Control/{print "        include /etc/nginx/snippets/security-headers.inc;"}' \
  proxy/default.conf > proxy/fixed.conf && mv proxy/fixed.conf proxy/default.conf
docker compose up -d --force-recreate proxy && sleep 2
docker compose exec proxy nginx -t
curl -sI http://127.0.0.1:18570/dashboard | grep -iE 'x-frame|nosniff|cache-control'
```

All three headers are there now.

**5. See what the backend learns about the client.**

```bash
curl -s -H 'X-Forwarded-For: 192.0.2.66' http://127.0.0.1:18570/api/whoami
docker compose logs proxy | tail -3
```

`xff` reads `192.0.2.66, ` then a private address: the forged value, then the peer the proxy actually saw (on Docker Desktop, where your request entered the VM). `rid` matches the `rid=` in the proxy's access log line.

**6. Upload limits.**

```bash
head -c 4096 /dev/zero > big.bin
curl -s -o /dev/null -w '%{http_code}\n' --data-binary @big.bin http://127.0.0.1:18570/api/upload
docker compose logs proxy | grep 'too large'
```

`413`, and the error log says `client intended to send too large body: 4096 bytes`. The request never reached the API.

**7. Recreated backends and stale addresses.**

```bash
docker compose stop files
docker run -d --name dk-ch12-squatter --network dk-ch12_default alpine:3.20.3 sleep 300
docker compose start files
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18570/files/a
docker rm -f dk-ch12-squatter
docker compose restart proxy && sleep 2
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18570/files/a
```

The throwaway container took `files`'s old address, so `files` came back on a new one, while the proxy still uses the address it resolved at startup: `502` (if `files` got its old address back you'll see `200`; repeat the step). After a restart the proxy resolves again. The `/api/` route would have followed the move by itself.

**8. Optional: terminate TLS.** This needs `openssl` on your machine.

```bash
mkdir -p tls
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout tls/tls.key -out tls/tls.crt 2>/dev/null
cat > proxy/tls.conf <<'EOF'
server {
    listen 443 ssl;
    http2 on;
    ssl_certificate     /etc/nginx/tls/tls.crt;
    ssl_certificate_key /etc/nginx/tls/tls.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    location / {
        return 200 "scheme=$scheme\n";
    }
}
EOF
docker run -d --name dk-ch12-tls -p 127.0.0.1:18571:443 \
  -v "$PWD/proxy/tls.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$PWD/tls:/etc/nginx/tls:ro" nginx:1.27.2-alpine
sleep 2
curl -s --cacert tls/tls.crt https://localhost:18571/
docker rm -f dk-ch12-tls
```

`scheme=https`: the certificate and key were mounted at run time, not built into the image, and the client verified the certificate it was given.

**Check.** You've finished if step 2 failed on the static upstream name, step 3 showed one route keeping its prefix and one stripping it, step 4's fix brought the security headers back to the SPA route, step 5 showed a two-entry `X-Forwarded-For`, step 6 returned `413`, and step 7 returned `502` before the proxy restart and `200` after.

**Clean up.**

```bash
docker compose down
cd .. && rm -r dk-lab12
```

## In Lumen

Lumen's browser entry point is one container, `proxy`, and it is also the web UI: the UI's Dockerfile is a multi-stage build (Chapter 5) whose build stage compiles the single-page app and whose runtime stage is the unprivileged nginx image, pinned by digest, listening on 8080 as a non-root user. The built files are copied into nginx's document root, and the nginx configuration from `deploy/nginx/` is copied in beside them.

- **Two configurations in one image.** `deploy/nginx/lumen.conf` (plain HTTP on 8080) is the image's default, used locally; `deploy/nginx/lumen-tls.conf` is loaded through `nginx-tls-main.conf`, which the production overlay selects with `nginx -c` (Chapter 11). Both include the same snippets, `http-common.conf` (log format, correlation ID, upgrade map, HSTS switch) and `locations.conf` (everything else), so local and production routing can't drift apart.
- **`nginx -t` at build time.** The runtime stage's last `RUN` is `nginx -t`, so an image whose default configuration doesn't parse is never built. It passes with no backend running because every upstream is resolved per request: `locations.conf` sets `resolver 127.0.0.11 valid=10s ipv6=off` and routes through variables (`set $reports_upstream reports:8000; proxy_pass http://$reports_upstream;`), which its comment says also keeps a recreated container from leaving nginx on a stale address.
- **The routes.** `/api/`, `/admin/`, `/static/`, `/schema/` and `/docs/` go to the Reports API unchanged, through one regular-expression location. `/auth/` is forwarded to the external identity service over verified HTTPS, with internal forwarding headers blanked and request buffering off, so credentials never touch the proxy's disk. `/healthz` is the proxy's own liveness answer, used by the image's `HEALTHCHECK`. The Media API has no public route at all (the Reports API calls it server to server), and the DICOM upload path answers `404` here because gateways use a separate mutual-TLS listener (Chapter 14).
- **Serving the UI.** `/assets/` gets a one-year `Cache-Control: public, immutable` (the names are content hashes) and `try_files $uri =404`; `/` sends `no-cache` and falls back to `index.html`.
- **Headers set once, at the edge.** `security-headers.conf` sets `nosniff`, `X-Frame-Options: DENY`, referrer and permissions policies, HSTS and a report-only Content Security Policy, all with `always`, and is included at the server level and again in every location that adds a header of its own (lab step 4). HSTS goes out only over TLS: a `map` on `$scheme` gives it an empty value otherwise, and nginx omits a header whose value is empty. `proxy_hide_header` drops the backends' copies so each header appears once.
- **Limits and timeouts.** `client_max_body_size 10m`, and `proxy_read_timeout 120s`, commented as longer than the Reports API server's 90-second timeout so that the application reports its own timeouts. The DICOM listener raises both for whole studies.
- **One trusted address.** `locations.conf` appends to `X-Forwarded-For`, overwrites `X-Forwarded-Proto` and `X-Forwarded-Host`, and blanks a few internal-only headers on every public route so a client can't smuggle them through. In `compose.yaml` the proxy has a fixed `ipv4_address` on the project network, and the backends trust exactly that address: the Reports API through `LUMEN_TRUSTED_PROXY_IPS` (its audit logging, which must read the rightmost entry) and `FORWARDED_ALLOW_IPS` (gunicorn), the Media API through `FORWARDED_ALLOW_IPS` (uvicorn). These are addresses, not secrets.
- **A correlation ID.** A `map` keeps the caller's `X-Correlation-ID` or falls back to `$request_id`; the proxy sends it upstream and ends its access-log line with `cid=` and the ID, as the Reports API's gunicorn log format does, so one request can be followed across both. The log records the path without its query string, which can carry tokens or identifiers.
- **TLS in production.** `lumen-tls.conf` serves HTTPS on 8443 with `http2 on` and TLS 1.2 and 1.3 only, from a certificate and key the production overlay mounts read-only; its 8080 server answers `/healthz` and redirects everything else. `nginx-tls-main.conf` keeps the PID file and temporary paths under `/tmp`, so the proxy runs with a read-only root filesystem.
- **Starting order.** The proxy `depends_on` the Reports API with `condition: service_healthy` (Chapter 8), so it doesn't open the door before the main backend is ready.

## How it fails

- **`413 Request Entity Too Large`.** The body exceeded `client_max_body_size` (1 MB if you never set it). Raise it on the upload route, and check the backend's own limit too.
- **`504 Gateway Time-out` on slow requests.** `proxy_read_timeout` expired, 60 s by default, between two reads from the backend. Make it a little longer than the backend's own timeout, or make the slow work asynchronous.
- **`502` after a backend was recreated, or `host not found in upstream` at startup.** nginx resolves a literal upstream name once, when it loads the configuration (lab steps 2 and 7). Resolve per request with a variable and `resolver 127.0.0.11`, or reload the proxy.
- **Every user comes from one private address, or client IPs can be faked.** The backend either ignores forwarding headers or trusts them from anyone (or reads the leftmost entry). Trust only the proxy's address and read what the proxy appended.
- **The app thinks it is on HTTP and redirects in a loop or builds `http://` links.** `X-Forwarded-Proto` isn't set, or isn't trusted from the proxy.
- **Security headers missing on some pages.** A location with its own `add_header` stopped inheriting the server-level ones, or an error response went out without `always`. Include the snippet everywhere and add `always`.
- **A missing script loads as HTML.** The SPA fallback answered an asset request with `index.html`. Give the asset directory `try_files $uri =404`.

## Evidence

```bash
docker compose exec proxy nginx -t                      # is the configuration valid, as the container sees it?
docker compose exec proxy nginx -T                      # the full configuration nginx has loaded, includes expanded
curl -sI https://app.example.org/                       # status, security headers, Server
curl -s -o /dev/null -w '%{http_code} %{time_total}\n' <url>   # status and timing of one route
docker compose logs proxy | grep -E ' (413|502|504) '   # front-door failures in the access log
docker compose logs proxy | grep -E 'upstream|too large' # the error log's explanation
```

## Workbook

1. A location is `location /media/ { proxy_pass http://media:8000/v1/; }`. A browser requests `/media/images/7.png`. What path does the media service see?
2. The proxy has `add_header X-Frame-Options DENY always;` in the `server` block and `add_header Cache-Control no-cache;` in `location /`. Which responses lack `X-Frame-Options`, and why?
3. Why can a proxy configuration that uses `proxy_pass http://api:80;` fail `nginx -t` during an image build, while one using `set $u api:80; proxy_pass http://$u;` passes?
4. A backend is configured with `FORWARDED_ALLOW_IPS=*`. What can a user do, and what makes that setting safe or unsafe in a Compose project?
5. Uploads of 5 MB fail with 413 and uploads that take three minutes fail with 504. Which two directives are involved, and what are their defaults?

## Answers

1. `/v1/images/7.png`. Because `proxy_pass` has a URI, the part of the request URI that matched the location, `/media/`, is replaced by `/v1/` (Routing by path).
2. Every response served by `location /`, which is the whole UI. That location has its own `add_header`, so it inherits none from the server level. Include the security headers in the location too, as in lab step 4 (Security headers).
3. With a literal name, nginx resolves it while loading the configuration, and in a build or a lone container there is no `api` to resolve, so the test fails. With a variable, the name is resolved per request through the `resolver`, so loading the configuration doesn't need it (Names, addresses and the resolver; In Lumen).
4. Any peer that can reach the backend can set `X-Forwarded-For` and `X-Forwarded-Proto` and have them believed, faking client addresses in logs and audit records. It is only tolerable if nothing but the proxy can reach the backend; trusting the proxy's fixed address is exact and doesn't depend on that (Figure 12.2).
5. `client_max_body_size`, default 1 MB, rejects the 5 MB body with 413; `proxy_read_timeout`, default 60 s between reads from the backend, produces the 504 (Limits and timeouts).

<p class="sources">Sources: nginx documentation: ngx_http_proxy_module (proxy_pass with and without a URI and with variables, proxy_set_header defaults and inheritance, $proxy_add_x_forwarded_for, proxy_read_timeout, proxy_send_timeout, proxy_connect_timeout, proxy_request_buffering, proxy_hide_header, proxy_http_version default change in 1.29.7), ngx_http_core_module (client_max_body_size, client_body_timeout, resolver, try_files, $request_id, server_tokens, listen ssl), ngx_http_headers_module (add_header status codes, always, inheritance, add_header_inherit in 1.29.3), ngx_http_v2_module (http2); nginx docker-nginx-unprivileged README (port 8080, PID and temp paths under /tmp); Gunicorn settings reference (forwarded_allow_ips, FORWARDED_ALLOW_IPS); Uvicorn settings (--proxy-headers, --forwarded-allow-ips, FORWARDED_ALLOW_IPS); Docker Docs: Networking overview (embedded DNS server at 127.0.0.11).</p>
