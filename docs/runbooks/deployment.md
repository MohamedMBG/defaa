# Deployment runbook

How the three application processes reach a server, and what has to be true
before a real cabinet's files are on it. The stack is
`infra/docker/docker-compose.prod.yml`: Caddy in front, `web`, `api`, and
`worker` behind it, with PostgreSQL, Redis, and MinIO on an internal network
that nothing outside Docker can reach.

This is a single-host deployment. It is honest about that: one machine, one
database, backups on the same disk until you copy them off it (see
[Backups](#backups)).

**This runbook is the client delivery target.** The repository also carries a
Render preview (`render.yaml`, `docs/runbooks/render-preview.md`) and a Fly
topology (`fly/`, `docs/runbooks/fly-deploy.md`). Both exist to smoke-test a
branch on free infrastructure: no document object storage, no malware scanning,
no SMTP, no licence enforcement, no backups. Neither is an install path for a
cabinet, and no real client data belongs on either.

## What the deployment expects

- A Docker host with `docker compose` v2 and outbound network access for image
  pulls and certificate issuance.
- A DNS name pointing at the host. Caddy obtains the certificate itself, so the
  name has to resolve before the first start.
- An `.env.production` file on the host, readable only by the deploying user
  (`chmod 600`). It is never committed.

## Secrets

`.env.production` carries every value the compose file marks `:?` — the stack
refuses to start without them rather than falling back to a default.

| Variable                                              | What it is                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `PUBLIC_HOSTNAME`                                     | The public DNS name Caddy serves and requests a certificate for.                    |
| `APP_BASE_URL`                                        | The same name as an `https://` URL. Configuration refuses plain http in production. |
| `APP_VERSION`                                         | The released version, so a log line identifies the build that wrote it.             |
| `IMAGE_TAG`                                           | Which published image this host runs — the release tag, or a commit sha to pin it.  |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`   | Database credentials. Generate the password; do not reuse the development one.      |
| `SESSION_SECRET`                                      | At least 32 random characters. Rotating it signs every existing session out.        |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `S3_BUCKET` | Document storage credentials and bucket.                                            |
| `SMTP_URL`, `SMTP_FROM`                               | The mail relay deadline reminders are sent through.                                 |
| `GROQ_API_KEY`, `EMBEDDING_*`                         | Only needed if `LEGAL_RESEARCH_ENABLED=true`.                                       |

`LEGAL_RESEARCH_ENABLED` defaults to **false** everywhere, and that default is
the delivery position. Every article in the corpus is `IMPORTED_UNVERIFIED` —
extracted from the official PDF, never read against the publication article by
article — and the two codes a Moroccan firm reaches for first, قانون الالتزامات
والعقود and القانون الجنائي, have no text at all. Enable it only after a person
has read the corpus and accepted it, per the delivery gate. Nothing about the
assistant should be sold until then.

Document uploads are scanned by the internal `clamav` service before they are
written to MinIO. The production stack waits for ClamAV to become healthy; if
the scanner later becomes unavailable, uploads fail closed and no document is
stored.

Generate secrets with `openssl rand -base64 48`. Never copy a value out of
`.env.example`: every value in that file is a local placeholder.

## DEFAA brand rollout

Deploying the DEFAA application does not require renaming a cabinet's existing
PostgreSQL database, database role, MinIO bucket, OIDC realm/client, or session
cookie. Those values are persistent data or authentication locators, not
user-facing product copy. Preserve them in the production environment during
the application rebrand and take a verified database-and-bucket backup first.

Changing any of those identifiers is a separate migration: create the target,
restore and verify the database and document bytes, update configuration, then
test sign-in and a fictional upload before retiring the old location. Never
combine that irreversible operational change with a branding release.

## Images

CI publishes `api`, `worker`, and `web` to `ghcr.io/mohamedmbg/defaa/*`
for every push to `main` and every `v*` tag, labelled with the branch or tag and
with the commit sha. `IMAGE_TAG` selects which of those this host runs; set it to
the release tag for a normal deploy, or to the commit sha when you need the
deployment pinned to bytes that cannot be moved under you. `IMAGE_REGISTRY`
overrides the registry if the images are mirrored somewhere else.

The images are private until the repository or the packages are made public, so
the host needs a read-only pull credential:

```sh
# A classic personal access token with read:packages only, for a machine account
# where possible. It is stored in the deploying user's Docker config, so treat
# that file as a secret too.
docker login ghcr.io -u <user> --password-stdin < /path/to/token
```

`IMAGE_TAG` defaults to `local`, which exists in no registry — so a `pull`
without it fails loudly rather than quietly fetching something else, and
`up --build` still works on a host that is deliberately building from source.

## First deployment

```sh
# 1. On the host, in a checkout of the release tag.
cp .env.example .env.production   # then replace every value, per the table above
chmod 600 .env.production

# 2. Pull the published release, then start. `migrate` runs first and the API
#    waits for it to succeed.
docker compose --env-file .env.production \
  -f infra/docker/docker-compose.prod.yml pull
docker compose --env-file .env.production \
  -f infra/docker/docker-compose.prod.yml up -d --no-build

# 3. Confirm.
docker compose --env-file .env.production \
  -f infra/docker/docker-compose.prod.yml ps
curl -fsS https://$PUBLIC_HOSTNAME/api/v1/health/ready
```

Replace step 2 with `up -d --build` to build on the host instead — correct for a
rehearsal host, or for a commit whose images CI has not published.

`health/ready` answers 503 while the database or Redis is unreachable, so a 200
here means the API is genuinely serving.

The `storage-init` job creates the private bucket named in `S3_BUCKET`.

## Releasing a new version

Migrations are forward-only and run as their own container before anything
serves traffic, so the order below is the whole procedure:

```sh
git fetch --tags && git checkout <tag>
# Set APP_VERSION and IMAGE_TAG in .env.production to that tag before pulling.
bash infra/scripts/backup-pair.sh        # quiesced database + documents
docker compose --env-file .env.production \
  -f infra/docker/docker-compose.prod.yml pull
docker compose --env-file .env.production \
  -f infra/docker/docker-compose.prod.yml up -d --no-build
```

The checkout still matters with published images: the compose file, the Caddy
configuration, and the backup and monitoring scripts come from it, and `migrate`
applies the migrations baked into the image it pulls. Keep the checkout and
`IMAGE_TAG` on the same tag, or the stack is running two releases at once.

If `migrate` exits non-zero, `api` and `worker` never start and the previous
containers keep running. Read its log, fix the migration, deploy again — do not
restart the stack to get past it.

## Backups

Use a Linux host with Bash, flock, GNU coreutils and systemd. Run scripts from
repository root. They source the trusted shell-compatible `ENV_FILE` (default
`.env.production`) and use `COMPOSE_FILE` (default production Compose). Do not
use an env file supplied by an untrusted party. Set `BACKUP_DIR` to an **absolute**
protected host directory, mode 0700, on encrypted storage; backup files contain
all cabinets' confidential data. Reserve room for the dump, compressed archive
and largest uncompressed object. Build the on-demand helper before scheduling:

```sh
docker compose --env-file .env.production -f infra/docker/docker-compose.prod.yml build backup-tools
bash infra/scripts/backup-pair.sh
```

`backup-pair.sh` locks concurrent paired runs and stops Caddy, API, worker and
web for the entire capture. It then calls `backup-postgres.sh` and
`backup-documents.sh` with one UTC `BACKUP_STAMP`. A verified pair comprises:

- `<POSTGRES_DB>-<stamp>.dump`: compressed PostgreSQL custom dump, verified with
  `pg_restore --list`.
- `documents-<stamp>.zip`: compressed current S3 objects plus original keys,
  sizes, SHA-256 hashes and content metadata. Every archived byte is read and
  checked before the temporary archive is renamed to its final name.
- `pair-<stamp>.sha256`: checksums of both complete files, written only after
  both backups succeed. A dump/archive without this marker is not a paired
  recovery point. Verify it with `sha256sum -c pair-<stamp>.sha256` in BACKUP_DIR.

The pair script restarts existing application containers only after success.
Any failure exits nonzero and leaves stopped applications stopped for operator
inspection. Document backup failures remove the partial archive and do not
prune prior archives. Each individual script prunes its own verified backup
files after `RETENTION_DAYS` (14 by default); old pair markers may remain after
their members expire and are not usable recovery points. Keep multiple verified
complete pairs off-host before local retention removes anything. Database dump
verification checks format, not logical restorability; only a restore proves it.

**Consistency requires an exclusive maintenance window.** Stop all other writers,
including imports, deployment jobs, external S3 clients and lifecycle deletion
rules. Do not run individual backup scripts concurrently with a paired run.
Do not accept uploads, run migrations or restart services during capture. Merely
matching timestamps on live independent backups does not establish consistency.
The scripts do not enforce locks against outside writers. This path has downtime
proportional to bucket size; it is not an online point-in-time backup.

The archive captures current object keys (including application version objects)
and content metadata, not S3 historical version IDs, delete markers, object locks,
bucket policies, lifecycle rules or server-side encryption configuration. Restore
those infrastructure settings separately. The production helper uses internal
MinIO; an externally managed S3 endpoint requires adapting its endpoint and
credentials. The backup helper is an on-demand job, not a resident service.

**Local verification is not disaster recovery.** After every successful pair,
copy all three files to encrypted off-host storage using the provider's authenticated
transfer tooling, verify checksums there, and record completion. Configure retention
and immutability with separate credentials so a compromised host cannot delete all
copies. Off-host transfer is provider-specific and is **not automated here**; the
local backup alert does not prove the copy landed. Assign an operator and a daily
check until the provider's transfer job and failure alert are configured.

### Restore a pair

A person must rehearse this on an isolated real host with fictional data before
client delivery, recording release, stamp, duration, checksums and results.

1. Recover the complete pair and verify `sha256sum -c pair-<stamp>.sha256` before
   using it. Configure an isolated database and **empty private bucket**, the same
   release, and the helper image. Keep all application containers and Caddy stopped.
2. Run `bash infra/scripts/restore-postgres.sh <dump-name>` and confirm `RESTORE`.
   It restores in a database transaction. Then run
   `bash infra/scripts/restore-documents.sh documents-<same-stamp>.zip` and confirm
   `RESTORE`. This validates the entire archive before uploading and reads every
   restored object back to check SHA-256. A nonempty bucket is refused.
3. A failed object restore may leave partial objects: leave traffic stopped,
   provision another empty private bucket, correct the cause and retry. There is
   no atomic transaction spanning PostgreSQL and S3. Never reopen a half-restored
   pair or merge it into an existing bucket.
4. Inspect dossier/document relations, submitted versions, private access and
   document downloads. Reconcile reminders sent after the recovery point before
   starting the worker (otherwise external messages can repeat). Only after
   approval start API, worker, web and Caddy using Compose. Keep the recovery
   evidence in the protected delivery record, without real client data.

## Durable logs and minimal host alerting

Production containers use Docker's `journald` driver with a `defaa/` tag.
This requires a Linux systemd host. Before starting the stack, configure
`/etc/systemd/journald.conf.d/dossier.conf` with `Storage=persistent`,
`SystemMaxUse=1G` and `MaxRetentionSec=30day`; create `/var/log/journal` and restart
journald. Recreate existing containers to apply the logging driver. Journal ACLs,
encrypted host disks and retention apply to these confidential operational logs.
Do not enable request-body, document-content or credential logging.

Configure the host's existing rsyslog/syslog-ng or hosting-provider log agent to
forward journal entries with container tags beginning `defaa/`, plus
`dossier-monitor` and both systemd job units, over authenticated TLS to the firm's
approved durable log destination. Use a persistent disk queue, restricted readers
and agreed retention there. The receiver address, trust certificate and agent
configuration are provider-specific; **this repository does not provision an
external receiver or enable forwarding automatically**. Verify retrieval after a
container deletion and after source-host shutdown before signing the delivery gate.
Docker journald logging: [official configuration](https://docs.docker.com/engine/logging/drivers/journald/).

The supplied systemd timers use existing host tools, not a monitoring server.
Install curl, Docker CLI, GNU coreutils, util-linux and a working local journal.
In the protected `.env.production` set `ALERT_WEBHOOK_URL` to an HTTPS receiver
that accepts `{"text":"..."}` and pages the responsible operator; set
`LICENSE_MONITOR_EXPIRY_UTC` to the **earliest active cabinet expiry**, an explicit
UTC ISO timestamp ending in `Z`, or `permanent` only if every licence is permanent.
Update that date after every activation/renewal and verify it against the licence
settings panel. This is an operator-maintained date, not a read of signed licences.

```sh
# Adapt WorkingDirectory in the installed units if the checkout is elsewhere.
sudo install -m 644 infra/docker/dossier-*.service infra/docker/dossier-*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now dossier-monitor.timer dossier-backup.timer
sudo systemctl start dossier-monitor.service
sudo systemctl start dossier-backup.service
sudo journalctl -u dossier-monitor.service -u dossier-backup.service
```

The monitor runs every five minutes and sends only operational codes:

| Signal                    | Check and response                                                                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Process failure           | Missing/stopped/unhealthy containers or nonzero restart count; public API readiness failure. Inspect the service and dependencies. Restart-count alerts persist until recreation; acknowledge/deduplicate at the receiver.        |
| Failed deadline reminders | Worker log `deadline_reminders.run_failed`, positive `failed` count, disabled loop or no finished run in ten minutes. Check SMTP and persisted delivery state; do not blindly resend. Keep the worker interval below ten minutes. |
| Backup failure            | Failed `dossier-backup.service` or no complete-pair marker within 25 hours. Inspect the failed job, stopped applications and off-host copy evidence.                                                                              |
| Low disk                  | At least 85% byte or inode usage on backup, Docker or journal filesystem. Include additional mounted data paths if the host layout differs.                                                                                       |
| Impending licence expiry  | Earliest configured expiry within thirty days, including already expired. Arrange renewal and update the monitoring date after activation.                                                                                        |
| Broken monitoring         | Command/configuration failure triggers `monitor-check-failed`; webhook failures fail the systemd unit.                                                                                                                            |

Configure receiver deduplication for repeated codes. Maintenance backups can
legitimately trigger process/reminder alerts; schedule a bounded maintenance window
at the receiver and verify recovery when it ends. Keep a separate **external** HTTPS
readiness and host/job heartbeat check: a dead host, disabled timer, failed webhook
or broken network cannot reliably page from that host. A hosted check is sufficient;
no additional resident service is required. Configure remote log alerts for reminder
failures too, since polling recent container logs can miss a removed container.
SMTP acceptance does not prove inbox delivery; the real reminder delivery rehearsal
remains required. There is no metrics dashboard or time-series metrics collection.

Before delivery, deliberately stop a fictional deployment's worker, force a reminder
relay failure, fail a backup, exercise disk thresholds in an isolated test environment
and set a near licence date. Confirm each page arrives and retain timestamps. Also
break alert routing and stop the host to prove external detection. No production
alert delivery or off-host log retention is claimed by local script tests.

## What this deployment does not yet have

Stated plainly, because a client deployment should not discover them:

- **No high availability.** One host, one database. A hardware failure is
  downtime until the restore finishes.
- **No time-series metrics or provisioned external monitoring.** Persistent
  journal logging and host alert timers are supplied above; off-host forwarding,
  alert routing, external checks and actual delivery must be configured and
  proven on the target host. Licence monitoring dates require manual updates.
- **In-memory rate limiting.** The login limit is per API instance. It is the
  correct ceiling for this single-instance stack; scaling out needs
  Redis-backed throttler storage.
- **No automated restore test.** The script is written and its syntax is
  checked; the restore itself has to be rehearsed by a person.
- **The stack has been rehearsed locally, never on a real host.** The composed
  stack was brought up end to end against `PUBLIC_HOSTNAME=localhost`: the
  migration container applied all 28 migrations and exited, the API became
  healthy against the database and Redis, Caddy served the web application and
  proxied `/api/v1` under TLS, and only Caddy published a port. What that
  rehearsal cannot cover is a real DNS name and a publicly-issued certificate,
  which is the first thing to check on the real host.
