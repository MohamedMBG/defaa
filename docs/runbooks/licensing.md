# Issuing and renewing cabinet licences

The software supplier issues keys. Cabinet administrators activate them from
الإعدادات → ترخيص المكتب. Assistants see expiry warnings but cannot activate
unless explicitly granted `cabinet.manage`. No legal client account is created.

## Prepare the issuer

Use the repository's supported Node and pnpm versions. Create a protected
directory **outside this checkout and outside the client's server**. On Windows,
restrict its ACL to the issuing operator; POSIX mode bits alone do not enforce
Windows file permissions. Never commit or send the private key.

```sh
pnpm license keygen --directory /secure/licence-issuer
```

This writes `issuer.license-private.pem` and `issuer.license-public.txt` without
overwriting existing files. Keep an encrypted offline backup of the private key.
Copy only the contents of the public file into `LICENSE_PUBLIC_KEY_BASE64` on
the API deployment. Set `LICENSE_ENFORCEMENT_ENABLED=true` for delivery.

Both variables are validated on API startup. Enforcement defaults false in the
shared runtime for backward-compatible local development and true in production
Compose. The deployment operator owns this setting. The public key is required
by production Compose even when an operator temporarily disables enforcement.

## Issue a licence

Create the cabinet owner account through ordinary onboarding, then copy the
cabinet identifier shown in the licence settings panel. An unlicensed cabinet
can sign in and activate, but cannot save operational changes.

```sh
pnpm license issue --private-key /secure/licence-issuer/issuer.license-private.pem --cabinet <cabinet-uuid> --expires <future-UTC-ISO-timestamp> --output /secure/first-cabinet.license
```

Use an explicit UTC expiry, including `Z`, agreed with the customer. For example,
an annual licence uses the agreed end instant one year later; the command does
not invent a billing agreement. Use `--permanent` instead of `--expires` for a
permanent licence. A monthly licence is the same mechanism with a monthly expiry.
No charges are collected automatically.

Check the file on the operator machine before it leaves it:

```sh
pnpm license verify --license /secure/first-cabinet.license --public-key /secure/licence-issuer/issuer.license-public.txt --cabinet <cabinet-uuid>
```

It prints `ACCEPTED` with the licence id, status and expiry, or `REJECTED`, and
exits non-zero on anything a cabinet would refuse. This is the same verifier the
API runs, so it is also how the delivery gate's "an altered or foreign key
fails" evidence is produced: re-run it against a licence issued for another
cabinet, against a byte-edited copy, and against a different issuer's public
key. All three must print `REJECTED`. Never produce that evidence by pasting a
bad licence into a running cabinet.

Deliver only the `.license` file to the cabinet administrator through the agreed
private channel. Paste its complete contents into مفتاح الترخيص and activate.
The status must become active, show the expected expiry in Moroccan local time,
and permit a test write. Do not use real legal records for this rehearsal.

New licences are issued as `DEFAA1` tokens with product identifier `defaa`.
The verifier also accepts a valid, cabinet-bound legacy `MOWAKIL1` /
`dossier-calm` licence so an existing cabinet can complete its agreed term after
the rebrand. The legacy format is verification-only: never issue it for a new
or renewed licence.

## Renewal and failures

Issue a new key for the same cabinet with the agreed new expiry. The new issue
instant must be later than the previous one. Activation is atomic and audited;
repeating the same activation does not create duplicate audit entries. Changed,
foreign-cabinet, expired, future-issued and older replacement keys are rejected.

Expiry is evaluated at the exact UTC instant using the API clock. Keep host time
synchronized. Within thirty days the app displays a warning. At expiry, reads,
authorized downloads, login, logout and activation remain available, and worker
reminders continue. Saving operational records is blocked until renewal. The
licence must therefore be renewed before staff need to record hearings or
deadline completion. No legal record is removed or changed by expiry.

On a failed activation, check cabinet binding, expiry, host time and the configured
issuer public key. Never paste a private key into the application or logs.
Connection failures preserve the entered activation text for retry. A deployment
operator may explicitly disable enforcement during an incident, restart the API,
record that operational change and restore enforcement after recovery. This is
not an in-app permission bypass.

There is no remote revocation, billing integration, seat cap or automatic key
rotation. Database administrators can alter the deployment; this is not hardware
DRM. Rotate an issuer only with a reissue plan for every cabinet.

## Validation

```sh
pnpm --filter @defaa/contracts test
pnpm --filter @defaa/api exec vitest run src/licensing
pnpm --filter @defaa/web exec vitest run src/components/license-panel.test.tsx
```

Set `DATABASE_URL` to an isolated migrated test database to include the licence
integration suite (activation, RLS, replay, concurrent renewal and audit rollback).
Without it that suite is skipped, not passed. Never point tests at client data.
