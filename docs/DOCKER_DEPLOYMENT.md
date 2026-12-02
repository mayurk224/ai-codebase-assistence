# Docker deployment and operations

This repository ships a production-oriented **single-host, single-API-instance**
Docker Compose deployment. Caddy terminates TLS and routes API/OAuth requests
directly to Spring Boot; other traffic goes to the standalone Next.js server.
PostgreSQL 16 with pgvector stores application data and JDBC sessions. Prometheus
is optional. Production HTTPS requires your own DNS and real provider credentials.

Compose replacement uses a maintenance window. It is not a high-availability or
zero-downtime cluster. Do not scale the API above one instance: startup recovery
marks interrupted indexing jobs failed, and the provider limiter is process-local.
Use a durable job queue, distributed ownership, and distributed rate limiting
before moving to multiple API replicas.

## Files and prerequisites

| File | Purpose |
| --- | --- |
| `client/Dockerfile` | Node 24 dependency/build stages and non-root standalone runtime |
| `server/Dockerfile` | Java 25 cached Maven build, tests, and smaller JRE runtime |
| `docker-compose.yml` | Production services, secrets, networks, volumes, health and resource limits |
| `docker-compose.dev.yml` | Previous local PostgreSQL workflow, explicitly selected |
| `.env.example` | Non-secret production configuration template |
| `docker/postgres/production-init.sh` | Extensions, migration/runtime roles, default grants |
| `server/src/main/resources/db/migration/` | Versioned application/vector/session schemas |
| `docker/caddy/` | Non-root TLS ingress and immediate SSE flushing |
| `docker/monitoring/` | Prometheus scrape configuration and alert rules |
| `scripts/docker/` | Secret setup, digest locking, deployment, checks, backups, restore, rollback |
| `client/playwright.production.config.ts` | Browser checks against the running production build |
| `docker/tests/load.js` | Provider-free k6 infrastructure baseline |

Use Docker Engine/Desktop with **Linux containers**, Compose v2.24+ and BuildKit,
Git, and PowerShell 7.2+ (`pwsh`, on Windows or Linux). The images carry Java, Node,
Maven and PostgreSQL tools; those tools are not required on the deployment host.
Allow roughly 6 GB RAM for the running default stack and 8 GB or more for builds.
Provide disk capacity for images, database growth, backups, and build cache.
Use encrypted host storage; Docker named volumes do not provide encryption by themselves.

Run the documented commands from the repository root. PowerShell scripts stop on
failed Docker commands. They do not print secret values or transmit notifications.

## 1. Configure an environment

```powershell
Copy-Item .env.example .env
pwsh -File scripts/docker/init-secrets.ps1
```

Edit `.env`:

```dotenv
RELEASE_TAG=<git-commit-sha>
COMPOSE_PROJECT_NAME=aca-prod
IMAGE_NAMESPACE=aca
SITE_ADDRESS=app.example.com
APP_ORIGIN=https://app.example.com
ACME_EMAIL=ops@example.com
GITHUB_CLIENT_ID=<production-oauth-client-id>
SESSION_COOKIE_SECURE=true
```

Use a bare hostname for `SITE_ADDRESS` and a matching HTTPS origin without a
trailing slash for `APP_ORIGIN`. Point DNS A/AAAA records at the host; publish only
the configured HTTP/HTTPS ports. Remove an unusable AAAA record rather than sending
part of the traffic to a host that does not serve IPv6. Configure the GitHub OAuth
application callback exactly as:

```text
https://app.example.com/login/oauth2/code/github
```

Use separate OAuth apps, secrets, project names, and databases for staging and
production. For multiple stacks in one checkout, also set a different `CONTROL_DIR`
and host ports. A project name changes volume/network names; keep it stable across
releases or Compose will provision a new empty database volume.

The secret initializer prompts privately for GitHub and OpenRouter credentials and
generates independent database passwords, a token-encryption password, and an
8-byte hexadecimal salt. It refuses to overwrite existing secrets. `.secrets/`,
`.env`, `.deploy/`, and `backups/` are git-ignored and excluded from build contexts.

Compose secrets are host-file mounts, **not an encrypted secret vault**. On Linux
the initializer makes the parent directory owner-only (0700) and files readable
by non-root containers (0444); on Windows it restricts directory ACLs to the user
and SYSTEM. Protect the host, repository parent, backups, and Docker socket. A host
secret manager may populate the same files. Never mount the Docker socket into
application or monitoring containers.

Back up `TOKEN_ENCRYPTOR_PASSWORD` and `TOKEN_ENCRYPTOR_SALT` securely and separately
from database dumps. Losing them makes stored GitHub credentials unreadable.
Changing a secret file does not update an already-running Java configuration.
Database passwords also require SQL role changes: initialization scripts run only
for a fresh volume. Coordinate rotation and container recreation; never delete the
database volume as a password-rotation technique.

**Phase gate:** DNS, origin/callback, credentials, file permissions, storage, and
environment isolation have been checked. No placeholder credentials remain.

## 2. Review configuration and lock images

```powershell
docker version
docker compose version
docker compose --env-file .env config --quiet
pwsh -File scripts/docker/lock-images.ps1
```

The lock helper pulls configured base/service images and writes their immutable
repository digests to `.deploy/images.env`. Deployment scripts automatically use
this overlay. To refresh a tag deliberately, update `.env`, archive/remove the old
lock file, rerun the helper, scan the new images, and repeat integration testing.
For hand-written Compose commands, pass both files:

```powershell
docker compose --env-file .env --env-file .deploy/images.env config --quiet
```

Archive the lock with the release. Pin CI actions to reviewed commit SHAs according
to your organization policy. Update images and dependencies regularly; an immutable
digest provides repeatability but does not apply security updates automatically.

No application secret is a Docker build argument. The Next.js image contains a
fixed `http://server:8080` fallback rewrite; production Caddy handles API/OAuth
routing directly. Browser requests remain relative to the public origin. Changing
Next.js rewrite settings requires rebuilding the client.

Resource defaults: API 2 GB/2 CPUs, database 2 GB/1 CPU, client 512 MB/1 CPU, ingress
256 MB/0.5 CPU, and optional Prometheus 512 MB/0.5 CPU. JVM heap is capped at 65% of
its container limit to leave native/thread headroom. Tune from measurements.
Keep aggregate connection pools within PostgreSQL capacity; the default API pool
is 10. CPU quotas are limits, not guaranteed dedicated capacity.

**Phase gate:** Compose validates, digests are archived, image scans are reviewed,
and the host has sufficient measured capacity.

## 3. Build and deploy

```powershell
pwsh -File scripts/docker/deploy.ps1 -Build -Monitoring
```

For registry-based delivery, set `IMAGE_NAMESPACE` to your authenticated registry
namespace and use a unique immutable release tag. Build/push the three images in
CI, then run on the host:

```powershell
# CI after building with the reviewed environment and image lock:
docker compose --env-file .env --env-file .deploy/images.env push server client edge
# Host with the matching configuration and locked images:
pwsh -File scripts/docker/deploy.ps1 -Pull -Monitoring
```

Do not expose registry credentials in arguments or source files; use the host/CI
credential store. The build runs Maven's tests and packages the JAR. npm uses
`npm ci` and the committed lockfile; the client build performs Next.js compilation
and type checking. Runtime images omit Maven, the JDK, and frontend development
dependencies. Dependency downloads use BuildKit caches; source changes retain the
dependency layers. `next/font/google` currently needs Google font access at build
time; vendor licensed font files if builds must run without that network access.

The deploy script:

1. Validates configuration, serializes releases with a host file lock, and verifies
   image availability. It rejects reuse of a recorded tag with different image IDs.
2. Enables an ingress maintenance response before replacing a running application.
3. Waits up to 30 minutes for indexing to finish (`-DrainTimeoutSeconds` changes
   this), then stops client/API with graceful shutdown and stream-drain time.
4. Backs up an existing database before application replacement.
5. Starts services using health dependencies and waits for health checks.
6. Removes maintenance mode and checks routing, OAuth initiation, session storage,
   schema migrations, permissions, hardening, and optional monitoring.
7. Saves image IDs, configuration snapshot, infrastructure hash, and deployment
   timestamp in `.deploy/releases/<tag>.json` and `<tag>.env`.

On a failure after maintenance begins, inspect the cause and leave traffic blocked
until service integrity is established. The script deliberately does not guess
whether a database migration is safe to reverse. Before the first public release,
perform the authenticated acceptance checks below; automated checks use no paid AI
requests and do not complete a real GitHub login.

Flyway runs before JPA; JPA validates rather than modifies production tables.
The migrator owns schema objects and has no superuser role; `aca_app` has data
permissions and cannot create schema objects. The API holds both credentials
during startup, so this is not a security boundary against a fully compromised
API process. For stronger isolation, run migrations with a separate deployment
identity and remove migration credentials from the serving process.

**Existing development databases:** the production volume is separate. Do not mount
the old development volume into this stack or enable automatic Flyway baselining.
Rehearse an export/import into a new production schema, reconcile constraints and
column types, and verify data before switching. The included V1 migration targets
a fresh database. Never edit an already-applied migration; add the next version.
Changing embedding model/dimensions requires a planned new vector index and reindex.

**Phase gate:** every required container is healthy, migrations succeed, public
checks pass, and authenticated acceptance is signed off before announcing launch.

## 4. Networking, persistence and hardening

Only ingress publishes application ports: host 80 -> container 80 and host 443 ->
container 443 (TCP and UDP). Customize `HTTP_PORT`, `HTTPS_PORT`, and
`EDGE_BIND_ADDRESS`. TLS automation expects publicly reachable standard ports or
appropriate external forwarding. Prometheus publishes only on host loopback.
PostgreSQL, client, API, and management ports are not published.

`application`, `data`, and `monitoring` networks are internal. The API additionally
joins an outbound network for GitHub/OpenRouter, and ingress has public egress for
certificate issuance. Prometheus also has a dedicated UI bridge so Docker can
publish its loopback-only port; its backend scrape uses the internal network.
Trust forwarding headers only because the API is private
and receives browser traffic through Caddy; do not publish port 8080 independently.
Docker bridges protect this single host, but traffic inside them is not TLS-encrypted.
For a remote/managed database, use a private route and verified TLS JDBC settings.

Application and ingress processes run as UID/GID 10001, drop capabilities, enable
`no-new-privileges`, and use read-only root filesystems. Writable caches and `/tmp`
are bounded tmpfs mounts. PostgreSQL retains the official entrypoint's initialization
behavior and writable persistent data directory. Services have PID, memory, and CPU
limits; restart policy is `unless-stopped`.

An unhealthy status alone does **not** restart a container. Restart policies recover
exited processes; monitoring must alert on unhealthy, running containers.

Named volumes retain database, Caddy certificates/config, and Prometheus data across
container recreation. `docker compose down` preserves them; `down --volumes` deletes
them. Never use volume deletion for production updates. Rootless Docker may need
host configuration to bind low ports; test host forwarding and TLS before launch.

## 5. Verification and performance testing

### Automated isolated integration test

```powershell
pwsh -File scripts/docker/integration.ps1
# Keep the isolated stack for browser/load testing:
pwsh -File scripts/docker/integration.ps1 -KeepContainers
```

This generates fake provider credentials, random host ports, a unique
`aca-test-*` project, and separate volumes. It builds all images, runs backend
tests, starts the full production-profile stack with local HTTP, tests migrations,
network access, hardening, persistent OAuth session creation, metrics scraping,
interrupted indexing recovery after API restart, database backup/restore, and prints
resource statistics. Cleanup is restricted to the generated test project and its
volumes. It leaves your existing local `aca-postgres` container alone.

The test-only HTTP configuration disables Secure cookies. Never copy that setting
to a public production environment. Test-only provider keys cannot complete login,
indexing, or chat. `.github/workflows/docker.yml` runs this test in CI.

### Checks against a configured deployment

```powershell
pwsh -File scripts/docker/test.ps1 -Monitoring
docker compose --env-file .env --env-file .deploy/images.env ps
docker compose --env-file .env --env-file .deploy/images.env stats --no-stream

# Optional production browser smoke suite (uses a running deployment, no dev server):
Set-Location client
npm ci
npx playwright install chromium
$env:DEPLOYMENT_URL = 'https://app.example.com'
npx playwright test --config playwright.production.config.ts
```

Run the existing browser regression suite separately with its development/mocked
API setup. A clean container build excludes stale host `.next` and `node_modules`.
Lint is a separate gate: resolve repository lint findings before release; `next build`
does not run ESLint. Neither a successful image build nor a public health check
establishes authenticated business-function correctness.

### Authenticated acceptance checklist

- [ ] Complete real GitHub OAuth and verify Secure/HttpOnly/SameSite=Lax cookies.
- [ ] Confirm `/api/auth/me` returns your user and anonymous requests receive 401.
- [ ] Restart the API and confirm the existing session still works without login.
- [ ] Sync a dedicated small test repository and verify ownership isolation.
- [ ] Start indexing: expect 202, progressing status, eventual READY and chunks.
- [ ] Confirm missing/invalid CSRF tokens reject indexing/chat mutations.
- [ ] Ask a known question: tokens arrive incrementally through public TLS, then
      citations and a completion event; reload to confirm persisted history.
- [ ] Check a second user's repository/session IDs cannot access the first user's data.
- [ ] Exercise provider throttling/outage and a disconnected SSE client in staging.
- [ ] Confirm `/actuator/*` is blocked publicly and no secret/code/prompt appears in logs.
- [ ] Review logout and other unsafe endpoint CSRF coverage before broad public access;
      the existing application explicitly protects indexing/chat mutations.

### Capacity and performance

With k6 installed on an authorized load-generator host:

```text
k6 run -e BASE_URL=https://app.example.com docker/tests/load.js
```

Alternatively run k6 in a disposable container on the load-generator host, mounting
`docker/tests/load.js` read-only and passing `BASE_URL` as above. The validation
run used `grafana/k6:1.8.2`; pin its reviewed digest for repeatability. For a retained
local integration stack, attach the load generator to its `aca-test-*_public`
network, use `BASE_URL=http://edge`, and set `HOST_HEADER=localhost` to match the
test ingress hostname.

The included one-minute baseline ramps to ten virtual users and checks health,
login HTML, and the login-URL API. It requires less than 1% failed requests and
p95 below 750 ms. It does not benchmark authenticated database workloads or AI.
Repeat representative staging workload at twice forecast demand for 30 minutes:
repository listing, bounded indexing, realistic chat concurrency, and long streams.
Use provider simulators for sustained testing and a separately budgeted live smoke.

Track CPU throttling, RSS/heap/native memory, GC pauses, thread count, database
connections/locks, vector-query time, disk space, job progress, and provider 429s.
Pass when latency/error goals hold, memory stays below 85% without continuing growth,
connections remain below 80% of capacity, jobs progress, and no OOM/restarts occur.
Measure p95 first-token and total stream latency separately; provider time is not
the same as application overhead. The current frontend aborts after 60 seconds of
stream inactivity and the backend caps streams at 180 seconds. Caddy flushes
immediately; add heartbeat events before relying on longer upstream silent pauses.

## 6. Logs and monitoring

```powershell
docker compose --env-file .env --env-file .deploy/images.env logs --tail 200 server client edge
docker compose --env-file .env --env-file .deploy/images.env logs --follow --tail 50 server
```

All services log to stdout/stderr with Docker JSON rotation (10 MB x 5 files per
container). Logs can disappear when containers are removed; configure a host log
collector for retention and search. Never enable HTTP wire/debug logging with real
credentials. Ingress access logging stays disabled because OAuth query strings
contain authorization codes; introduce access logs only with reviewed redaction.

With `-Monitoring`, open `http://127.0.0.1:9090` on the host or use an SSH tunnel.
Prometheus scrapes the private management port every 15 seconds and retains up to
15 days/2 GB. Check the `aca-server` target is UP; try
`up{job="aca-server"}`, `jvm_memory_used_bytes`, and
`rate(http_server_requests_seconds_count[5m])`.

Included rules detect backend scrape failure, elevated 5xx rates, and sustained
heap pressure. Rules are evaluated locally; **no external notification destination
is configured**. Before launch connect your organization's Alertmanager or managed
monitoring service, test delivery to the on-call responder, and add host disk,
backup-age, certificate, public availability, provider-spend, and indexing-stall
checks. Dashboard queries alone do not monitor container RSS or host exhaustion;
use host monitoring or a separately reviewed exporter. Do not give it an unrestricted
Docker socket as a shortcut.

## 7. Backups, restoration, rollback and shutdown

```powershell
pwsh -File scripts/docker/backup.ps1
pwsh -File scripts/docker/restore.ps1 -BackupPath backups/<backup>.dump -Database aca_restore_drill
pwsh -File scripts/docker/rollback.ps1 -ReleaseTag <previous-successful-tag>
```

Backups use PostgreSQL custom format and a SHA-256 sidecar. The scripts copy binary
files with `docker compose cp`, avoiding PowerShell binary-redirection corruption.
Schedule backups at an interval matching your RPO, copy them to encrypted off-host
storage, enforce retention, and alert on failures/age. Suggested initial policy:
daily backups, 7 daily/4 weekly/12 monthly copies, monthly restore drills; this gives
up to 24 hours of data loss. For an RPO of 15 minutes, add WAL archiving/PITR or use
a managed database with tested PITR. The included stack does not configure PITR.

Backups contain source chunks, chats, OAuth sessions, and encrypted GitHub tokens:
treat them as sensitive. Database dumps exclude role passwords; preserve your secret
files separately. Caddy certificate volumes also contain private keys. Prometheus
data is optional operational history, not an application data backup.

Restore requires the checksum and creates a **new** `aca_restore_*` database. It
refuses an existing target and never overwrites `aca`. Verify row counts, ownership,
schema history, vector search, and application behavior before any connection switch.
Promotion requires quiescing writes and deliberately changing the API connection
and migration database URL; restoring older data can lose newer writes. Rollback
does not automatically restore a database or revoke compromised credentials.

Application rollback checks the retained image IDs and infrastructure hash, then
uses the previous non-secret environment snapshot and the normal deployment flow.
It requires retained local images; fetch the recorded immutable image from your
registry if absent. Use backward-compatible expand/migrate/contract schema changes
so previous code remains usable. Snapshots reference current secret files; if keys
were rotated, assess compatibility rather than blindly restoring old credentials.
Keep the matching configuration checkout and release artifacts; never prune them
before the rollback retention window expires.

If a failed release leaves maintenance active, inspect logs and restore service
health first. Then, from PowerShell, deliberately reopen traffic:

```powershell
. ./scripts/docker/common.ps1
Initialize-Deployment
Set-Maintenance $false
```

Stop the application deliberately with `pwsh -File scripts/docker/stop.ps1` before a
host restart. This enables maintenance, drains indexing, and retains volumes.
`docker compose stop` honors configured shutdown windows; avoid
`kill` during indexing. On an unexpected API restart, interrupted jobs become
FAILED with a retry message. Reindexing starts again and may incur embedding cost;
partial vectors are removed by the application's existing retry flow.

## 8. Troubleshooting and release checklist

| Symptom | Check and correction |
| --- | --- |
| Docker socket permission denied | Start Docker Desktop/Linux engine and grant the deployment account appropriate access; do not mount the socket into the app. |
| Build cannot download packages/fonts | Check registry/Maven/npm/Google font connectivity, CA trust, and build egress; never bake proxy passwords into images. |
| Container cannot read a secret | Check configured secret path, host ACLs, parent permissions, file contents and container UID. |
| PostgreSQL auth fails after changing files | Existing role passwords do not change through init scripts; rotate SQL credentials and recreate the API together. |
| Flyway refuses a nonempty schema | Wrong volume or unmanaged existing database; rehearse migration into a new schema. Do not enable baseline-on-migrate casually. |
| Readiness unhealthy | Inspect API startup/migration errors and DB connectivity; management port is 8081 and readiness includes DB. |
| Session vanishes after restart | Verify JDBC session tables, serialized-principal compatibility, secret consistency and ACA_SESSION cookie attributes. |
| OAuth loops or mismatches | Match origin, registered callback, cookie Secure setting and ingress route; verify forwarded host/protocol. |
| HTTPS issuance fails | Verify public DNS, firewall, 80/443 reachability and ACME logs; local HTTP test mode does not exercise ACME. |
| Stream buffers or terminates | Check edge/proxy buffering, 60-second client inactivity, 180-second backend cap, provider timeouts and shutdown events. |
| Job remains busy on deployment | Inspect progress/provider throttling; wait or diagnose the job rather than force a normal deployment to kill it. |
| Vector dimension/checksum mismatch | Restore matching model/dimensions or deploy a new migration/index generation and reindex. |
| Prometheus target DOWN | Check private port 8081, management path, network and API health; loopback host port is for the UI only. |
| Memory pressure/OOM | Inspect RSS, heap, native buffers and worker concurrency; tune limits from sustained tests. |
| Rollback reports configuration mismatch | Restore matching infrastructure files and check migration compatibility before retrying. |

Before launch verify:

- [ ] Production configuration, private ports, secrets, and backup keys are correct.
- [ ] Reviewed image digests, unique release tags, scans, and CI evidence are retained.
- [ ] Container and authenticated acceptance checks pass over production HTTPS.
- [ ] Resource/performance targets hold at the expected peak.
- [ ] A restore and application rollback have been rehearsed.
- [ ] Off-host backup schedule, retention, notifications, and incident owners exist.
- [ ] No production API scaling is enabled before distributed job/limiter changes.

## References

- [Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/)
- [Compose health dependency ordering](https://docs.docker.com/compose/how-tos/startup-order/)
- [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)
- [Next.js standalone output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)
- [Spring Session JDBC](https://docs.spring.io/spring-session/reference/guides/boot-jdbc.html)
- [Spring Boot database initialization](https://docs.spring.io/spring-boot/how-to/data-initialization.html)
- [Caddy reverse proxy streaming](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
- [Prometheus releases](https://prometheus.io/download/)
