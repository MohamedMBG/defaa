-- `dossier.assign` — a dedicated permission for staffing a dossier (ADR 0010).
--
-- Assignment writes were previously guarded by `dossier.update`, which the
-- LEGAL_ASSISTANT preset holds. That meant an assistant who could edit a matter
-- could also hand a colleague access to it, because an assignment is what
-- `ASSIGNED_ONLY` reads. Editing a file and staffing it are different acts and
-- now need different permissions.
--
-- No schema change: `permission_grants.permission` is deliberately free text so
-- the vocabulary can grow without a migration (see the model comment). This
-- migration only backfills grants.
--
-- Backfill: every membership seeded from a preset that is meant to hold the new
-- permission — OWNER and ADMINISTRATOR (which hold everything) and LAWYER (which
-- runs its own files) — receives it, so no administrator has to re-grant
-- anything. ASSOCIATE_LAWYER, LEGAL_ASSISTANT, SECRETARY, TRAINEE,
-- FINANCE_EMPLOYEE, and READ_ONLY_AUDITOR deliberately do NOT: an assistant can
-- still be granted `dossier.assign` explicitly on their membership.
--
-- Keyed on the membership's role_preset rather than on an existing grant,
-- because this permission is genuinely new rather than split out of another one.
-- CUSTOM memberships are untouched: their grants were chosen by a human and this
-- migration must not widen them.
--
-- Additive and idempotent — no grant is removed, and re-running inserts nothing.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "id", 'dossier.assign', now()
FROM "memberships"
WHERE "role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER')
  AND "deleted_at" IS NULL
ON CONFLICT ("membership_id", "permission") DO NOTHING;
