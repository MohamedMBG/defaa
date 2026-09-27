# Render free preview

This runbook describes the intentionally limited Render preview defined in
`render.yaml`. It is a smoke-test deployment for the current branch, not a
production cabinet environment.

> **Not the delivery target.** A paying cabinet is installed with the
> single-host Compose stack in `docs/runbooks/deployment.md`. This preview has
> no document object storage, no malware scanning, no SMTP, no licence
> enforcement, and no backups. Never put real client data on it.

## Services

- `defaa-edge-preview` — public Caddy entry point. Its image removes Caddy's
  unused low-port file capability because Render's restricted runtime rejects
  that capability at process start;
- `defaa-api-preview` — free web service running the API. Its image-owned
  entrypoint applies forward-only Prisma migrations and then starts the API;
- `defaa-web-preview` — free web service running the Arabic web application;
- `defaa-preview-db` — free Render Postgres instance;
- `defaa-preview-redis` — free Render Key Value instance without persistence.

The edge service keeps the browser and API on one origin, so the API does not
need a permissive cross-origin policy. Because Render free web services cannot
receive private-network traffic, the edge proxies to the API and web services'
public preview URLs.

## Deliberate limitations

The free preview does not provision MinIO or another object store, ClamAV,
SMTP, or a legal-model provider. Document uploads, malware scanning, reminder
delivery, and grounded external legal answers are therefore disabled or
unavailable. Never enter real cabinet, client, dossier, or document data into
this preview.

The free Postgres instance is temporary and the free Key Value instance has no
persistence. Use a paid, backed-up deployment with external S3-compatible
storage and mail before any operational use.

## First deployment

1. Open Render Dashboard → **New** → **Blueprint**.
2. Select `MohamedMBG/defaa` and branch `chore/render-free-preview`.
3. Render reads the root `render.yaml`; review the five resources and generated
   `SESSION_SECRET`.
4. Deploy the Blueprint and wait for the edge health check to pass.
5. Open the generated `defaa-edge-preview.onrender.com` URL and verify the
   native sign-in flow with fictional data only.

The API service runs `prisma migrate deploy` from its container entrypoint
before starting. Render uses the Dockerfile `CMD`; do not replace it with a
quoted shell command in the service settings. If the generated public hostname
differs from `defaa-edge-preview.onrender.com`, update
`APP_BASE_URL` on `defaa-api-preview` before testing sign-in.

## Teardown

Delete the Blueprint resources from Render after the preview is no longer
needed. Deleting the free database removes its preview data.
