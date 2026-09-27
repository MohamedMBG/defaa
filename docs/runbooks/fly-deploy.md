# Fly.io deployment

How to run the Defaa stack on Fly.io: one public edge in front of two private
applications, talking to an external database. This is an alternative target
to the Render preview (`docs/runbooks/render-preview.md`) and the single-host
Compose deployment (`docs/runbooks/deployment.md`), not a replacement for
either — read whichever of those two matches what you are actually operating
before treating this one as the production path.

> **Not the delivery target.** A paying cabinet is installed with the
> single-host Compose stack in `docs/runbooks/deployment.md`. This topology
> carries none of the delivery gate's storage, scanning, mail, licensing, or
> backup obligations. Never put real client data on it.

## Topology

```
browser --https--> defaa-edge (public, Fly Machines)
                       |
                       | flycast (private IPv6, Fly's WireGuard mesh)
                       |
              +--------+--------+
              |                 |
        defaa-api          defaa-web
        (private)          (private)
              |
        external Postgres (Neon)
```

`defaa-edge` is the only app with a public IP. It runs the same Caddy reverse
proxy design as the Render deployment — `/api/v1/*` to the API, everything
else to the web application — for the same reason: the web client calls the
API at the relative path `/api/v1`, so both have to be served from one public
origin or every request needs a cross-origin exception instead of a same-origin
cookie.

`defaa-api` and `defaa-web` have no public IP. They are reachable only over
flycast, Fly's private IPv6 network between apps in the same organization, at
`defaa-api.flycast` and `defaa-web.flycast`. Note the absence of a port: an
app configured with `[http_service]` publishes ports 80 and 443 through the Fly
proxy and maps them to `internal_port` itself, so addressing the container's
own port (3001, 3000) over flycast reaches a port the proxy does not serve and
the connection is reset. Nothing outside the Fly organization's private network
can reach either app, so there is no second authentication boundary to build in
front of them — the edge app is it.

A fourth app, `defaa-clamav`, exists only to satisfy the runtime configuration
guard that refuses to start the API in production without a malware scanner
address (`packages/config/src/index.ts`, the `CLAMAV_HOST` check). Nothing
connects to it yet, so it is deployed scaled to zero; `fly/clamav/fly.toml`
explains the choice.

Configuration lives in `fly/edge/fly.toml`, `fly/api/fly.toml`,
`fly/web/fly.toml`, `fly/clamav/fly.toml`, and `fly/worker/fly.toml`. The images are the same
Dockerfiles the Render deployment builds (`infra/docker/api.Dockerfile`,
`infra/docker/web.Dockerfile`, `infra/docker/worker.Dockerfile`); only the edge
image differs, because Fly and Render need different Caddy configuration and a
different capability-stripping decision (see the comment in
`infra/docker/fly-edge.Dockerfile`).

`defaa-worker` is optional and is not part of the default deploy order. It only
needs to exist once a background job that runs solely on the worker — deadline
reminders or document malware scanning — is turned on for this deployment; see
`fly/worker/fly.toml`.

## The database is external

Fly does not host the database for this stack. Use a managed Postgres
provider — Neon is the one this deployment was written against — and put its
connection string in the `DATABASE_URL` secret described below. The database
needs the `vector` and `pg_trgm` extensions enabled before the first migration
runs; on Neon, enable both from the project's extensions panel (or
`CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pg_trgm;`
against the database with a role that has the privilege) before running
`infra/scripts/fly-deploy.sh` for the first time. A migration that needs an
extension Postgres does not have fails loudly rather than silently skipping
the feature, which is the correct failure — but it means the extensions have
to exist first, not be fixed up after.

Use the provider's **direct** connection string, not its pooled one. Neon's
pooled endpoint (the host containing `-pooler`) is PgBouncer in transaction
mode, and `prisma migrate deploy` takes a session-level advisory lock that a
transaction pooler cannot hold across statements; the API runs that migration
on every machine start, so a pooled URL turns every deploy into a coin flip.
The direct endpoint is the same host with `-pooler` removed.

`REDIS_URL` likewise points at an external Redis-compatible instance if the
worker is deployed; the API itself does not require Redis for the http-facing
paths this deployment exposes.

## First deployment

1. Log in once: `flyctl auth login`.
2. Enable the two required Postgres extensions on the external database (see
   above) before anything is deployed.
3. Set the API's secrets. These are never written to any `fly.toml` in this
   repository:

   ```sh
   flyctl secrets set \
     DATABASE_URL="postgresql://<user>:<password>@<host>/<db>?sslmode=require" \
     SESSION_SECRET="<at least 32 random characters, e.g. openssl rand -base64 48>" \
     GROQ_API_KEY="<only needed if LEGAL_RESEARCH_ENABLED stays true>" \
     -a defaa-api
   ```

   If `defaa-api` does not exist yet, create it first with
   `flyctl apps create defaa-api --org <your org>` — `flyctl secrets set` needs
   an existing app to attach the secret to.

4. Run the deploy script from the repository root:

   ```sh
   infra/scripts/fly-deploy.sh
   ```

   It creates the four apps if they do not already exist, allocates a private
   IPv6 address for each private one, refuses to continue if `DATABASE_URL` or
   `SESSION_SECRET` is missing from `defaa-api`, and then deploys
   `defaa-clamav`, `defaa-api`, `defaa-web`, and `defaa-edge` in that order —
   private apps before the public one that depends on them. It is safe to
   re-run; every step checks current state first.

5. Load the legal corpus, which lives in the repository but not in the
   database. Run it from a source checkout rather than inside the API
   container: the runtime image ships `dist/` only, and the CLI runs from
   source.

   ```sh
   DATABASE_URL="<the same connection string>" pnpm legal:ingest
   ```

   Restart the API afterwards — `flyctl machine restart <id> -a defaa-api`.
   An API process that served lexical searches while `legal_chunks` was empty
   keeps returning zero candidates for them after the import; a restart clears
   it. Nothing about the imported rows is wrong, and the exact-article path is
   unaffected, which makes this easy to misread as a retrieval bug.

   Until this runs, `POST /api/v1/legal/ask` answers every question with
   "لم أجد في قاعدة النصوص القانونية الحالية مراجع كافية" — a correct
   no-sources answer rather than an error, but not one to demonstrate. Only
   the codes with source text under `legal-data/legislation/` are imported;
   the remaining entries in `legal-data/catalog.json` stay empty until their
   text is added.

6. Open `https://defaa-edge.fly.dev` (or the hostname `flyctl status -a
defaa-edge` reports, if it differs) and confirm the native sign-in flow.
   `/signup` creates a cabinet and its owner account in one request, so no
   seeding step is needed to get a usable tenant.

Set `FLY_ORG` in the environment before running the script if the target
organization is not `personal`.

## How migrations run

There is no separate migration step to remember. `infra/docker/api-entrypoint.sh`
runs `prisma migrate deploy` and then execs the API process; that is the image's
`CMD`, unconditionally, on every start of every `defaa-api` machine. The first
deploy applies every migration in `packages/database/prisma/migrations` against
whatever `DATABASE_URL` points at. If a migration fails, the entrypoint exits
non-zero, the health check never passes, and Fly keeps routing to the previous
running machine instead of the broken one — read the failure with `flyctl logs
-a defaa-api`, fix it, and deploy again. Never skip this by editing the image's
`CMD`.

## Deploying an update

Re-run `infra/scripts/fly-deploy.sh`, or deploy a single app directly:

```sh
flyctl deploy --config fly/api/fly.toml --remote-only .
```

Run it from the repository root — the Dockerfiles need the whole pnpm
workspace as their build context, which only the root provides.

## Scaling and stopping machines

`defaa-api` and `defaa-web` are configured with `min_machines_running = 0` and
`auto_stop_machines = "stop"`: idle machines stop, and a new request wakes one,
at the cost of that first request's cold-start latency. `defaa-edge` keeps
`min_machines_running = 1` because it is the public entry point and cannot itself
be woken by an incoming request the way a private, flycast-fronted app can.

To keep an API or web machine warm during a demo or a load test:

```sh
flyctl scale count 1 -a defaa-api --min-machines-running 1
```

Set `min_machines_running` back to `0` in `fly/api/fly.toml` and redeploy (or
run the equivalent `flyctl scale` command) once the machine no longer needs to
stay warm continuously, or it accrues cost while idle.

## Logs

```sh
flyctl logs -a defaa-api
flyctl logs -a defaa-web
flyctl logs -a defaa-edge
```

`defaa-api` logs include the Prisma migration output from every start, not
only application logs — that is the first place to look when a deploy's health
check never turns green.

## What this deployment does not have

The same limitations documented for the Render preview apply here unless
addressed separately: no document object storage, no malware scanning, no SMTP
relay for deadline reminders, and `LEGAL_RESEARCH_ENABLED` is set to `false`
here, as it now is by default everywhere: the corpus is `IMPORTED_UNVERIFIED`
end to end — see the `LEGAL_RESEARCH_ENABLED` discussion in
`docs/runbooks/deployment.md` before enabling it anywhere a real cabinet can
reach. This runbook does not itself provision or rehearse backups for
the external Postgres instance; that is the managed provider's responsibility
and its own runbook, not this one.
