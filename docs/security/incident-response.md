# Incident response

What the operator does when something goes wrong on a cabinet installation.
This covers the single-host Compose deployment described in
`docs/runbooks/deployment.md`; the Render and Fly topologies are previews and
never hold cabinet data, so nothing here applies to them.

The data at stake is privileged. A dossier holds identified parties, tribunal
references, and documents a lawyer holds under professional secrecy. Every
procedure below is written so that the first move preserves evidence and
confidentiality rather than restoring service quickly.

## Severity

| Level | Meaning                                                                 | First response   |
| ----- | ----------------------------------------------------------------------- | ---------------- |
| S1    | Confidential data may have left the cabinet's control, or is destroyed. | Immediate        |
| S2    | The cabinet cannot work: the stack is down, or writes are blocked.      | Same day         |
| S3    | One workflow is degraded; a documented workaround exists.               | Next working day |

Severity is assigned on what is plausible, not on what is proven. An unexplained
administrative session is S1 until the audit trail shows otherwise.

## Roles

- **Cabinet contact** — the lawyer who owns the installation. Decides whether
  work stops, and is the only person who may speak to affected parties.
- **Operator** — whoever holds the host credentials and the licence issuer key.
  Executes every procedure here and writes the record.

The two roles are never merged silently. The operator does not decide alone
that an incident touching client files needs no notification.

## Common incidents

### Suspected unauthorised access to cabinet data (S1)

1. Do not restart or rebuild anything: a container restart discards the running
   process's state and can rotate logs that are the only evidence.
2. Snapshot the host: `docker compose -f infra/docker/docker-compose.prod.yml logs --no-color > incident-<stamp>.log`, and take a paired
   backup (`infra/scripts/backup-pair.sh`) to a fresh destination. Do not
   overwrite the existing backup set — the latest good copy may predate the
   incident and is the one that matters.
3. Query the audit trail for the window: who signed in, which dossiers were
   read, which documents were downloaded or exported. Exports and downloads are
   recorded precisely because this question gets asked.
4. Invalidate sessions and rotate `SESSION_SECRET`, then rotate
   `POSTGRES_PASSWORD` and `MINIO_ROOT_PASSWORD` in `.env.production` and
   restart. Every signed-in user is logged out; tell the cabinet first.
5. Tell the cabinet contact what was accessed, by which account, and when — in
   writing, on the day. Under loi 09-08 the cabinet is the data controller: the
   decision to notify the CNDP and the affected people is theirs, and the
   operator's duty is to give them the facts they need to make it. See
   [Data protection](#data-protection).

### Host loss or ransomware (S1)

The single-host deployment has no high availability. Recovery is a restore, not
a failover.

1. Do not pay, and do not attempt to clean the host. Build a new host.
2. Restore from the most recent off-host encrypted pair — database **and**
   document storage, from the same `BACKUP_STAMP`. A database restored against
   a different document snapshot produces dossiers whose documents are missing
   or belong to a different version, which is worse than an older consistent
   pair.
3. Follow `docs/runbooks/deployment.md` for the restore, then verify before
   reopening: a sample of dossiers resolves its documents, the audit trail ends
   where the backup was taken, and the licence still activates.
4. Record the recovery duration. The cabinet is entitled to know how long they
   would be unable to work if this happens again.

### Malware detected in an upload (S2 or S3)

ClamAV scanning is fail-closed: an infected file is refused, and an unreachable
scanner refuses uploads rather than accepting unscanned ones. A detection is
therefore normally S3 — the system worked.

1. Confirm from the audit trail that the file was refused and never stored.
2. Tell the cabinet which user uploaded which file, so they can deal with the
   source. The infected file came from somewhere, usually an email.
3. It becomes S1 if the audit trail shows the same file was stored earlier,
   when scanning was unavailable and the fail-closed path was bypassed.

### Uploads blocked because scanning is down (S2)

Uploads refuse while ClamAV is unreachable. This is the intended behaviour and
it is not to be worked around by disabling scanning on a live cabinet.

1. Check the container and its signature database; restart the scanner alone.
2. If it cannot be restored the same day, tell the cabinet that uploads are
   unavailable and that other work continues normally.

### Writes blocked by licence expiry (S2)

An expired licence leaves reads working and blocks writes. This is contractual,
not a fault.

1. Confirm the status in the licence settings panel.
2. Issue and verify a renewal (`docs/runbooks/licensing.md`), including the
   `pnpm license verify` check before the file leaves the operator machine.
3. If renewal is genuinely disputed, the cabinet still reads its own records.
   Never resolve a billing dispute by deleting or withholding cabinet data.

### Reminders not delivered (S3)

Deadline reminders go through the configured SMTP relay. Silent non-delivery is
the dangerous case, because a lawyer may be relying on a reminder for a
procedural deadline.

1. Check the worker's send failures and the relay's rejections.
2. Tell the cabinet the window during which reminders may not have arrived, and
   let them re-check deadlines in that window themselves. Do not assume the
   in-application deadline list was consulted.

## Data protection

The cabinet is the data controller and the operator is its processor. Morocco's
loi 09-08 on the protection of individuals with regard to the processing of
personal data governs the processing, and the CNDP is the supervisory
authority. Two consequences for incidents:

- The operator never notifies anyone on the cabinet's behalf, and never
  contacts a party named in a dossier.
- The operator supplies facts — accounts, timestamps, dossiers, documents,
  exports — within the day, so the cabinet can meet its own obligations.

Registration of the processing with the CNDP and the processing agreement
between cabinet and operator are prerequisites of delivery, not incident
tasks. They belong to `docs/product/delivery-agreement.md`.

## Record

Every S1 and S2 incident gets a written record kept by the operator, containing:
detection time and how it was noticed; severity and why; affected cabinet,
accounts, dossiers and documents; actions taken with timestamps; what was
restored and from which backup stamp; recovery duration; what is changed so it
does not recur. Redact document contents and personal identifiers from the
record itself — reference dossiers and documents by their identifiers.
