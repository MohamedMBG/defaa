# 0017 — Cabinet-bound offline licences

Date: 2026-09-10. Status: implemented; security and migration review required before release.

## Context and decision

Client delivery needs a way for the software supplier to issue and renew a
cabinet's right to use the application. It must work without transmitting legal
records or depending on an external billing service.

Use Ed25519 signatures over `DEFAA1.<base64url claims>`. The issuer holds the
private key outside the application. The deployment receives only the public
verification key. Claims contain a version, product, random licence identifier,
cabinet UUID, UTC issue timestamp and nullable UTC expiry. Null expiry means
permanent validity; billing cadence and prices are not inferred from the token.

The verifier accepts the prior signed `MOWAKIL1` / `dossier-calm` form only for
backward compatibility. New issuance always uses `DEFAA1` / `defaa`; the prefix
and product identifier must match, so a signature cannot be replayed under the
new brand.

`cabinets.license_token` and `license_issued_at` inherit forced cabinet RLS.
Activation requires `cabinet.manage`, verifies the signature and cabinet binding,
and rejects expired/future-issued claims. A row lock serializes renewals; the
same token is idempotent, while replacement requires a later issue timestamp.
Cabinet writes use the restricted tenant role; the transaction then restores the
base connection role to append an audit event, matching the existing separation
of tenant access and audit privileges. An audit failure rolls back activation.
Audit metadata contains identifiers and validity times, never the token.

The global licence guard runs after the permission guard. Without a valid
licence, authenticated cabinet requests using methods other than GET, HEAD and
OPTIONS are rejected. Authentication and licence recovery controllers are
exempt. Ordinary authorization still applies to every endpoint. Existing reads
and permitted downloads remain available; worker reminders continue. Expiry
does not delete, complete or reschedule any legal record. Forms retain entered
values when their save is refused. The UI warns during the final thirty days.

## Alternatives and limits

Online subscriptions would enable immediate revocation and automatic billing,
but require another service and an agreed payment provider. Unsigned database
flags or client-only checks would allow licence forgery. Neither is used.

This release has no payment collection, seat limit, hardware binding, grace
period, remote revocation or tamper resistance against a host administrator
who controls the code, database, verification key or clock. Offline licences
are a product control, not DRM against a server owner. A missing or invalid
licence prevents writes, including recording hearing results or completing
deadlines: administrators must renew before expiry and keep an operational
continuity procedure. Thirty-day notices do not replace that procedure.

## Rollout and recovery

Apply the additive migration and distribute the verification key before enabling
enforcement. Development defaults off; production Compose defaults on. Verify
activation using fictional data before onboarding. Back up the database and the
issuer private key separately. Key rotation requires reissuing existing licences
before the deployment verification key is changed; overlapping issuers are not
supported. Roll back application code only after disabling enforcement; keep the
additive columns and audit records. See the licensing and first-client runbooks.
