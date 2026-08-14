-- `dossier.manage_access` — writing per-dossier ALLOW/DENY rules (ADR 0011).
--
-- Until now `canManageDossierAccessRule` required `team.manage_access`, which
-- only the OWNER and ADMINISTRATOR presets hold. That left the lawyer running a
-- matter unable to open their own confidential file to a colleague without
-- cabinet-wide team administration — and, with the restriction self-access rule,
-- unable to repair a lockout on a file they own.
--
-- The helper now accepts either permission, so this is widening for LAWYER and a
-- no-op for OWNER/ADMINISTRATOR, who already reach the surface through
-- `team.manage_access`.
--
-- No schema change: `permission_grants.permission` is deliberately free text so
-- the vocabulary can grow without a migration. This migration only backfills.
--
-- Keyed on the membership's role_preset, matching
-- `20260813000200_dossier_assign_permission`. CUSTOM memberships are untouched:
-- their grants were chosen by a human and a migration must not widen them. An
-- assistant who needs this capability is granted it explicitly.
--
-- Additive and idempotent — no grant is removed, and re-running inserts nothing.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "id", 'dossier.manage_access', now()
FROM "memberships"
WHERE "role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER')
  AND "deleted_at" IS NULL
ON CONFLICT ("membership_id", "permission") DO NOTHING;
