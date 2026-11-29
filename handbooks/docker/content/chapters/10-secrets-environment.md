---
number: 10
slug: secrets-environment
title: Secrets and environment variables
objective: Trace where every value in a running container came from, choose between environment variables and file-based secrets, and set up a local stack whose passwords are generated once, never committed and never baked into an image.
status: draft
---

## What you see

You clone a project and run `docker compose up -d`. Instead of containers, you get one line:

```text
error while interpolating services.db.environment.POSTGRES_PASSWORD: required variable DB_PASSWORD is missing a value: run the secrets script first
```

The README says to run a script once. You do, a file called `.env` appears next to `compose.yaml`, and this time the stack starts. Out of curiosity you run `docker inspect` on the database container and there, under `Env`, is the password, in plain text. A colleague asks why `git status` doesn't show the new `.env` file, and why the project has a `.env.example` that is committed when `.env` isn't.

Three mechanisms are at work: Compose filling in `${...}` in the compose file, the environment a container starts with, and files mounted into a container. Confusing them is how passwords end up in logs and in git history.

## Under the hood

### Two different jobs: interpolation and the container's environment

A compose file can use values from outside itself in two separate ways, at two separate times.

**Interpolation** happens when Compose reads the file, before any container exists. Anywhere a value in the YAML contains `${NAME}`, Compose substitutes a value it finds in your shell or in an env file. It is text substitution on the compose file, and its result is what `docker compose config` prints.

**The container's environment** is the list of `NAME=value` pairs a container's first process receives when it starts (Chapter 1's process, with an environment like any other Linux process). In the compose file you set it with the `environment:` attribute (a map or a list) or the `env_file:` attribute (files of `NAME=value` lines, read from paths relative to the compose file).

The two meet in a line like `DB_PASSWORD: ${DB_PASSWORD}`: interpolation fills in the value when the file is read, and `environment:` hands the result to the container. A variable defined only in the project's `.env` file is *not* passed into any container automatically. It is used for interpolation, and reaches a container only if the compose file puts it there. The converse also catches people: a value that a container gets from `env_file:` is not available for interpolating the compose file.

### Interpolation syntax

Compose supports a small, Bash-like set of forms. The colon makes the difference between "unset" and "unset or empty":

| Form | Result |
|---|---|
| `${VAR}` or `$VAR` | the value; if unset, an empty string and a warning |
| `${VAR:-default}` | `default` if `VAR` is unset **or empty** |
| `${VAR-default}` | `default` only if `VAR` is unset |
| `${VAR:?message}` | stop with an error containing `message` if `VAR` is unset **or empty** |
| `${VAR?message}` | stop with an error only if `VAR` is unset |
| `${VAR:+other}` | `other` if `VAR` is set and non-empty, otherwise empty |
| `$$` | a literal `$`; Compose leaves what follows alone |

Defaults can nest (`${A:-${B:-fallback}}`). Interpolation applies to values, not keys, and it happens per file before files are merged (Chapter 11). `$$` matters whenever a command should be expanded by the shell *inside* the container rather than by Compose on your laptop: `command: sh -c 'echo $$HOME'` reaches the container as `echo $HOME`.

The `:?` form is the useful one for secrets: a missing password stops the stack before anything starts, with a message that says how to fix it, instead of a database with a blank password or an app that fails later with an authentication error.

### Where interpolated values come from

Compose looks in three places, highest priority first:

1. variables set in your shell (`DB_PASSWORD=x docker compose up`);
2. a file named with `--env-file` (several are allowed; later files win);
3. the `.env` file in the project directory, which is the directory of the first compose file unless you pass `--project-directory`.

`--env-file` replaces the default `.env` rather than adding to it. The `.env` format is simple: `NAME=value` lines, `#` comments, blank lines ignored. Unquoted and double-quoted values are themselves interpolated; single-quoted values are taken literally, so `'pa$$word'` stays as typed.

### Who wins inside the container

Once a container is created, its environment is assembled from several sources. Docker documents the order, highest first:

1. `docker compose run -e NAME=value`, for that one run;
2. an `environment:` or `env_file:` entry whose value was interpolated from your shell or an env file;
3. a value written literally under `environment:`;
4. a value from an `env_file:` file;
5. an `ENV` in the image's Dockerfile (Chapter 4), used only when nothing above sets it.

So `environment:` beats `env_file:`, both beat the image's defaults, and `run -e` beats everything. Figure 10.1 puts the two stages side by side.

<figure class="diagram">
<svg viewBox="0 0 720 330" role="img" aria-label="Values flow from the shell, an --env-file file and the project .env file into compose-file interpolation; the interpolated environment and env_file entries, together with run -e and the image's ENV, make up the container's environment.">
<defs><marker id="dk10-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="110" y="24" text-anchor="middle" class="bold">Interpolation sources</text>
<rect x="20" y="40" width="180" height="44" rx="4" class="box"/>
<text x="110" y="67" text-anchor="middle">1 · shell variables</text>
<rect x="20" y="96" width="180" height="44" rx="4" class="box"/>
<text x="110" y="123" text-anchor="middle">2 · --env-file file</text>
<rect x="20" y="152" width="180" height="44" rx="4" class="box"/>
<text x="110" y="179" text-anchor="middle">3 · project .env</text>
<rect x="270" y="80" width="180" height="76" rx="4" class="box accent"/>
<text x="360" y="110" text-anchor="middle" class="bold">compose.yaml</text>
<text x="360" y="132" text-anchor="middle" class="small">${VAR:?msg} filled in</text>
<line x1="200" y1="62" x2="268" y2="100" marker-end="url(#dk10-arrow)"/>
<line x1="200" y1="118" x2="268" y2="118" marker-end="url(#dk10-arrow)"/>
<line x1="200" y1="174" x2="268" y2="136" marker-end="url(#dk10-arrow)"/>
<text x="360" y="176" text-anchor="middle" class="small muted">when the file is read</text>
<text x="610" y="24" text-anchor="middle" class="bold">Container environment</text>
<rect x="520" y="40" width="180" height="40" rx="4" class="box"/>
<text x="610" y="65" text-anchor="middle">1 · run -e</text>
<rect x="520" y="88" width="180" height="40" rx="4" class="box"/>
<text x="610" y="113" text-anchor="middle">2 · interpolated entry</text>
<rect x="520" y="136" width="180" height="40" rx="4" class="box"/>
<text x="610" y="161" text-anchor="middle">3 · literal environment:</text>
<rect x="520" y="184" width="180" height="40" rx="4" class="box"/>
<text x="610" y="209" text-anchor="middle">4 · env_file: file</text>
<rect x="520" y="232" width="180" height="40" rx="4" class="box"/>
<text x="610" y="257" text-anchor="middle">5 · image ENV</text>
<line x1="450" y1="118" x2="518" y2="108" marker-end="url(#dk10-arrow)"/>
<text x="484" y="100" text-anchor="middle" class="small">values</text>
<line x1="110" y1="196" x2="110" y2="300"/>
<line x1="110" y1="300" x2="400" y2="300" class="dashed"/>
<text x="255" y="292" text-anchor="middle" class="small muted">.env never reaches a container by itself</text>
<text x="610" y="296" text-anchor="middle" class="small muted">higher number loses</text>
</svg>
<figcaption>Figure 10.1 — Two stages. Interpolation fills in the compose file from the shell, an --env-file, or the project's .env; the container's environment is then assembled from run -e, the compose file's entries, env_file files and the image's ENV, in that order of priority.</figcaption>
</figure>

### Why environment variables leak

An environment variable is convenient and visible, and visible is the problem. A password in a container's environment can be read in at least these places:

- **`docker inspect`** prints the container's `Config.Env` in full, to anyone who can talk to the Docker daemon. So does `docker compose config`, which prints the interpolated file, values included.
- **`/proc/<pid>/environ`** inside the container holds the environment each process was started with. Linux guards it with the same check as attaching a debugger, so the process's own user (and root) can read it.
- **Child processes** inherit the environment. Every shell, script, health check and helper program the app starts gets a copy, whether it needs the password or not.
- **Logs and error pages.** A debug page that dumps the environment, a crash report, or a startup line that prints the configuration puts the value somewhere it will be kept and shipped.

Command-line arguments are worse still: a password passed as `--password x` appears in the container's command in `docker inspect`, and in the output of `ps` for anyone who can list the container's processes. Docker's own guidance is not to pass passwords and keys through environment variables when you can avoid it, and to use secrets instead.

### Compose secrets: a file, not a variable

A Compose **secret** is a value delivered to a container as a file. You declare it once at the top level, from a file on your machine (`file:`) or from a variable in Compose's own environment (`environment:`), and then grant it to each service that needs it:

```yaml
services:
  db:
    image: postgres:16.4-alpine
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password
secrets:
  db_password:
    file: ./secrets/db_password.txt
```

Declaring a secret grants nothing by itself: only services that list it see it. Inside those containers it appears as a read-only file at `/run/secrets/<name>`. With a `file:` source, Compose implements this as a bind mount (Chapter 9), which is also why the long syntax's `uid`, `gid` and `mode` options are not applied to file-based secrets in Docker Compose; the file keeps the permissions it has on your machine.

The application has to read the file, which is where the `_FILE` convention comes in. Some official images accept `NAME_FILE` as an alternative to `NAME` and read the value from the given path at startup. The postgres image supports it for the password, user, database name and initdb arguments, so `POSTGRES_PASSWORD_FILE` above sets the superuser password without the password ever being in the container's environment: `docker inspect` shows only the path. For your own code, the equivalent is a few lines that read `/run/secrets/<name>` (or a path given in a variable) at startup.

Figure 10.2 shows the difference in exposure.

<figure class="diagram">
<svg viewBox="0 0 720 300" role="img" aria-label="A password passed as an environment variable is visible through docker inspect, /proc environ, child processes and logs; a secret file mounted at /run/secrets is read by the app, and docker inspect shows only its path.">
<defs><marker id="dk10-arrow2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>
<text x="180" y="24" text-anchor="middle" class="bold">Environment variable</text>
<text x="540" y="24" text-anchor="middle" class="bold">Secret file</text>
<rect x="40" y="40" width="280" height="56" rx="4" class="box accent"/>
<text x="180" y="64" text-anchor="middle">container environment</text>
<text x="180" y="84" text-anchor="middle" class="small">DB_PASSWORD=9c27…</text>
<rect x="20" y="140" width="150" height="40" rx="4" class="box"/>
<text x="95" y="165" text-anchor="middle">docker inspect</text>
<rect x="190" y="140" width="150" height="40" rx="4" class="box"/>
<text x="265" y="165" text-anchor="middle">/proc/PID/environ</text>
<rect x="20" y="200" width="150" height="40" rx="4" class="box"/>
<text x="95" y="225" text-anchor="middle">child processes</text>
<rect x="190" y="200" width="150" height="40" rx="4" class="box"/>
<text x="265" y="225" text-anchor="middle">logs, error pages</text>
<line x1="140" y1="96" x2="100" y2="138" marker-end="url(#dk10-arrow2)"/>
<line x1="220" y1="96" x2="260" y2="138" marker-end="url(#dk10-arrow2)"/>
<text x="180" y="270" text-anchor="middle" class="small muted">copied to everything that can look</text>
<rect x="400" y="40" width="280" height="56" rx="4" class="box"/>
<text x="540" y="64" text-anchor="middle">/run/secrets/db_password</text>
<text x="540" y="84" text-anchor="middle" class="small">read-only bind mount</text>
<rect x="400" y="140" width="280" height="40" rx="4" class="box"/>
<text x="540" y="165" text-anchor="middle">app reads the file at startup</text>
<line x1="540" y1="96" x2="540" y2="138" marker-end="url(#dk10-arrow2)"/>
<text x="548" y="122" class="small">open()</text>
<rect x="400" y="200" width="280" height="40" rx="4" class="box dashed"/>
<text x="540" y="225" text-anchor="middle">inspect shows NAME_FILE=path only</text>
<text x="540" y="270" text-anchor="middle" class="small muted">granted per service, never in Env</text>
</svg>
<figcaption>Figure 10.2 — The same password two ways. As a variable it is copied into every view of the container's environment; as a secret file, only processes that open the file get it, and inspect shows a path.</figcaption>
</figure>

A secret file is not encryption: anyone who can read the file on your machine, or exec into the container as a user who can read it, still gets the value. What it removes is the accidental spread.

### Generating local secrets, and keeping them out of git

For local development, the safest password is one nobody chose and nobody shares. A short script that writes random values into a gitignored file does that:

- it generates each value with a cryptographic random source, such as `openssl rand -hex 24` (hex needs no escaping inside a URL such as a database connection string);
- it writes the file with `umask 077`, so only you can read it;
- it refuses to overwrite an existing file unless asked, because the database volume already holds the old password.

That last point is a real trap: the postgres image applies its password variables only when it initializes an empty data directory. Regenerating the password later doesn't change it in an existing database; you either change it inside the database or delete the volume (Chapter 9) and start over.

Keep the real file out of git with `.gitignore`, and out of every image with `.dockerignore` (Chapter 6). Commit a `.env.example` instead: the same names with placeholder values, so a new developer can see what the stack expects without seeing anyone's values.

## Lab

You need Docker with Compose and the `openssl` command (built into macOS and most Linux distributions; Git for Windows includes it). The lab pulls `alpine:3.20.3` and `postgres:16.4-alpine`. All values are synthetic.

**1. Interpolation and a required variable.**

```bash
mkdir dk-lab10 && cd dk-lab10
cat > compose.yaml <<'EOF'
name: dk-ch10
services:
  app:
    image: alpine:3.20.3
    command: ["sh", "-c", "env | grep -E '^(GREETING|LOG_LEVEL|API_TOKEN|FROM_FILE)=' | sort; sleep 3600"]
    env_file: app.env
    environment:
      GREETING: ${GREETING:-hello}
      LOG_LEVEL: ${LOG_LEVEL:?set LOG_LEVEL in .env first}
      API_TOKEN: ${API_TOKEN}
EOF
printf 'FROM_FILE=from-env-file\nLOG_LEVEL=from-env-file\n' > app.env
docker compose config
```

Compose stops with `required variable LOG_LEVEL is missing a value: set LOG_LEVEL in .env first`. `app.env` does define `LOG_LEVEL`, but it is an `env_file:` for the container, not a source for interpolation.

**2. Add a project `.env` and read the result.**

```bash
printf 'LOG_LEVEL=info\nAPI_TOKEN=%s\n' "$(openssl rand -hex 16)" > .env
docker compose config
GREETING=hi LOG_LEVEL=debug docker compose config | grep -E 'GREETING|LOG_LEVEL'
GREETING= docker compose config | grep GREETING
```

The first `config` succeeds and prints `API_TOKEN` with its random value: the rendered file contains secrets, so treat its output like the `.env` itself. The shell values win over `.env`, and an empty `GREETING` still gets `hello`, because `:-` treats empty like unset. Notice that `LOG_LEVEL` is `info`, not `from-env-file`: `environment:` beats `env_file:`.

**3. See how far an environment variable travels.**

```bash
docker compose up -d
docker compose logs app
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' dk-ch10-app-1 | grep API_TOKEN
docker compose exec app sh -c "tr '\0' '\n' < /proc/1/environ | grep API_TOKEN"
docker compose exec app sh -c 'sleep 30 & tr "\0" "\n" < /proc/$!/environ | grep API_TOKEN'
docker compose down
```

The token is in the logs (the app printed its environment, as plenty of real apps do on a bad day), in `docker inspect`, in the main process's `/proc` entry, and in a child process that never needed it.

**4. A secret file and the `_FILE` convention.**

```bash
mkdir -p secrets
(umask 077; openssl rand -hex 24 > secrets/db_password.txt)
cat > compose.yaml <<'EOF'
name: dk-ch10
services:
  db:
    image: postgres:16.4-alpine
    environment:
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres"]
      interval: 2s
      retries: 30
  client:
    image: postgres:16.4-alpine
    command: ["sleep", "3600"]
    secrets:
      - db_password
secrets:
  db_password:
    file: ./secrets/db_password.txt
EOF
docker compose up -d --wait
docker compose exec db ls -l /run/secrets/
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' dk-ch10-db-1 | grep -i pass
```

`/run/secrets/db_password` exists in the container, and `docker inspect` shows only `POSTGRES_PASSWORD_FILE=/run/secrets/db_password`, never the password. The first start takes a little longer while postgres initializes its data directory.

**5. Use the secret from another service.**

```bash
docker compose exec client sh -c 'PGPASSWORD=$(cat /run/secrets/db_password) psql -h db -U postgres -tAc "select 1"'
docker compose exec client sh -c 'PGPASSWORD=wrong psql -h db -U postgres -tAc "select 1"'
```

The first prints `1`; the second fails with `password authentication failed`. (Setting `PGPASSWORD` puts the value in that one short-lived shell's environment, which is the price of using a tool that reads only variables.)

**6. A generator that refuses to overwrite.**

```bash
cat > gen-secrets.sh <<'EOF'
#!/bin/sh
set -eu
OUT=secrets/db_password.txt
if [ -e "$OUT" ] && [ "${1:-}" != "--force" ]; then
  echo "gen-secrets: $OUT exists; pass --force (then delete the database volume)" >&2
  exit 1
fi
mkdir -p secrets
umask 077
openssl rand -hex 24 > "$OUT"
echo "gen-secrets: wrote $OUT"
EOF
chmod +x gen-secrets.sh
./gen-secrets.sh; echo "exit code $?"
printf '.env\nsecrets/\n' > .gitignore
```

The script refuses, because the file exists and the database was initialized with it. In a real project, `.gitignore` like this one keeps both files out of commits.

**Check.** You've finished if step 1 failed on the `:?` message, step 2 showed shell values beating `.env` and `environment:` beating `env_file:`, step 3 found the token in four places, step 4's `inspect` showed a path instead of a password, and step 5 connected with the secret and failed without it.

**Clean up.**

```bash
docker compose down -v
cd .. && rm -r dk-lab10
```

## In Lumen

Lumen's local stack follows the pattern of this chapter, with one deliberate choice: it passes secrets as interpolated environment variables, not Compose `secrets:` (none of its compose files declare any), and works to limit where those variables go.

- **One generated, gitignored file.** A script, `deploy/scripts/gen-dev-secrets.sh`, writes the repository-root `.env` that `compose.yaml` interpolates from. Every value is random hex from `openssl rand`, so it never needs escaping inside a connection URL: one password per database role (the superuser, a migration role, and a runtime role for each API), the cache password, a root account plus one account per application for the object store, and the web framework's signing key. It writes with `umask 077`, so the file is mode 600, and it refuses to overwrite an existing file without `--force`.
- **Rotation is explicit.** The deploy README spells out that regenerating means `--force` followed by `docker compose down -v`, because PostgreSQL and the object store keep the old credentials in their volumes. It also warns that this deletes local data.
- **Never committed, never in an image.** The root `.gitignore` ignores `.env` and `.env.*` at any depth while keeping `.env.example`, which lists the same keys with placeholders. The root `.dockerignore` excludes `**/.env` and `**/.env.*`, so no build context ever contains the real file (Chapter 6).
- **The `:?` guard.** The first use of each required secret in `compose.yaml` is written `${...:?run deploy/scripts/gen-dev-secrets.sh first}`, so a fresh clone fails at `docker compose up` with the fix in the error message, the line in this chapter's opening. Later uses repeat `:?` without a message.
- **Least privilege by construction.** Each service's `environment:` interpolates only what that service needs. The superuser password goes to the database and to the one-shot database-initialization job, never to an API; each API gets its own runtime database role and its own object-store account, and the object store's root account goes only to the object store itself and its one-shot init job.
- **Keeping the cache password out of the command line.** The cache service doesn't start with the password as an argument. Its `command` is a short shell line that sets `umask 077`, writes the password from the container's environment into a config file under `/tmp`, and `exec`s the server with that file. A comment in the compose file gives the reason: the password then doesn't show up in `ps`. The health check, likewise, hands it to the client tool through an environment variable rather than an argument. Note the `$$` in that command: it makes the container's shell, not Compose, expand the variable (Interpolation syntax above).
- **Optional features stay off when a value is empty.** Values for optional integrations are written `${...:-}`, so they default to empty, and the code treats empty as "off": the AI criteria assistant has no key unless one is provided, and the signed DICOM-ingest route answers 503 until its shared signing values are set. The production overlay (Chapter 11) flips this for deployment settings that must exist, using `:?` with messages that name what to set.

## How it fails

- **"required variable X is missing a value."** The `:?` guard did its job. Generate or fill in the env file, or check that you're running Compose from the project directory: the default `.env` is read from the directory of the first compose file, so running from elsewhere with `-f path/to/compose.yaml` still finds it, but `--env-file` paths are relative to where you are.
- **"I changed the password in .env and now nothing can log in."** The database was initialized with the old password and ignores the new variable. Change it inside the database, or delete the data volume if the data is disposable.
- **"I set it in .env, but the app doesn't see it."** `.env` feeds interpolation only. Add the variable to the service's `environment:` (or an `env_file:`).
- **"The value has a `$` and arrives mangled."** Compose interpolated it. In the compose file write `$$`; in an env file, single-quote the value.
- **"The password is in the CI log."** Someone ran `docker compose config`, or the app printed its environment at startup. Both print values in full.
- **A secret committed to git.** A later commit that deletes it leaves it in history. Treat it as exposed, rotate it, and fix `.gitignore`.
- **"Permission denied" reading `/run/secrets/...`.** A file-based secret is a bind mount with the host file's permissions, and `mode`/`uid`/`gid` aren't applied to it. Check which user the process runs as and what it can read. (The postgres image reads its `_FILE` values in its entrypoint before it drops from root to the postgres user, which is why a mode-600 file works there.)

## Evidence

```bash
docker compose config                                       # the interpolated file (prints secret values!)
docker compose config --no-interpolate                      # the file as written, ${...} intact
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' <container>   # the container's environment
docker inspect --format '{{json .Config.Cmd}}' <container>  # the command line, arguments included
docker compose exec <service> ls -l /run/secrets/           # which secrets a service was granted
git check-ignore -v .env                                    # which ignore rule covers the file
```

## Workbook

1. Your `.env` contains `DEBUG=true`, and the compose file never mentions `DEBUG`. Does the container see it? What one line would change that?
2. A service has `env_file: app.env` containing `PORT=8000` and `environment: { PORT: "9000" }`. You start it with `docker compose run -e PORT=7000 app`. Which value does the process get, and which would it get with plain `docker compose up`?
3. Why is `${DB_PASSWORD:?}` safer than `${DB_PASSWORD}` for a password, and when would you want `${FEATURE_KEY:-}` instead?
4. You switch a database from `POSTGRES_PASSWORD` to `POSTGRES_PASSWORD_FILE`. Name two places the password no longer appears, and one place it still exists.
5. A teammate regenerates the local secrets file and the API can no longer reach the database. Explain why, and give the two ways out.

## Answers

1. No. `.env` is read for interpolating the compose file, not passed into containers (Figure 10.1). Adding `DEBUG: ${DEBUG}` under the service's `environment:` would put it there.
2. `7000` with `run -e`, which has the highest priority; `9000` with `up`, because `environment:` outranks `env_file:` (Who wins inside the container). `8000` would win only if `environment:` didn't set `PORT` at all.
3. With `:?`, a missing or empty password stops Compose before anything starts, with your message; plain `${...}` substitutes an empty string with only a warning, and a database or app may start with no password. `:-` with an empty default suits optional features that should simply be off when no value is provided (Interpolation syntax; In Lumen).
4. It is no longer in `docker inspect`'s `Env` (only the path is), and no longer in `/proc/<pid>/environ` or inherited by child processes (Figure 10.2). It still exists in the secret file on your machine and in the mounted file inside the container, and inside the database once initialized.
5. The postgres image set the password only when it initialized the empty data directory, so the database still expects the old one while the API now sends the new one. Either set the new password inside the database, or delete the data volume and let it initialize again, losing the data (Generating local secrets).

<p class="sources">Sources: Docker Docs: Set environment variables within your container's environment (environment, env_file, run -e; advice to use secrets for sensitive values), Environment variables precedence, Set, use, and manage variables with interpolation (syntax, .env location, --env-file, shell precedence, .env quoting), Manage secrets securely in Docker Compose (top-level and per-service secrets, /run/secrets, risks of environment variables, _FILE convention), docker compose config CLI reference; Compose Specification: 12-interpolation.md ($$, nesting, per-file before merge), 09-secrets.md (file and environment sources), container_spec.md (env_file format and precedence, secrets short and long syntax, uid/gid/mode not implemented for file secrets); Docker Hub postgres official image documentation (POSTGRES_PASSWORD, Docker Secrets and the _FILE suffix, initialization only on an empty data directory); Linux man page proc_pid_environ(5).</p>
