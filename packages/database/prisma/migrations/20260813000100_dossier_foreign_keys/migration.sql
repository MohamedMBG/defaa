-- Closes the two placeholder `dossier_id` columns (AGENTS.md §2, ADR 0010).
--
-- `case_parties.dossier_id` and `dossier_access_rules.dossier_id` have carried an
-- opaque UUID since they were created, pointing at a table that did not exist.
-- This migration makes both of them real foreign keys.
--
-- ORPHAN HANDLING — read before applying to a database that already holds data.
--
-- `dossiers` is created empty by the preceding migration, so EVERY pre-existing
-- row in those two tables is an orphan by definition: its `dossier_id` cannot
-- match a dossier that has never been recorded. The guard below therefore ABORTS
-- when any such row exists, rather than deleting it. Deleting is not an option
-- we may take silently: a case_parties row is the record of who was involved in
-- a legal matter, and a dossier_access_rules row is the record of an access
-- decision. Both are evidence.
--
-- On a fresh database (CI, a new developer machine) both tables are empty and
-- the guard is a no-op. On a database carrying experimental party data, this
-- migration fails and the previous one stays applied — so `dossiers` exists and
-- the operator can create the missing files and repoint the rows, then re-run.
-- `docs/runbooks/migrations.md` documents both remediations.

-- Orphan guard. Aborts the transaction with an actionable message instead of
-- deleting evidence.
DO $$
DECLARE
  orphan_case_parties BIGINT;
  orphan_access_rules BIGINT;
BEGIN
  SELECT count(*) INTO orphan_case_parties
  FROM "case_parties" cp
  WHERE NOT EXISTS (SELECT 1 FROM "dossiers" d WHERE d."id" = cp."dossier_id");

  SELECT count(*) INTO orphan_access_rules
  FROM "dossier_access_rules" r
  WHERE NOT EXISTS (SELECT 1 FROM "dossiers" d WHERE d."id" = r."dossier_id");

  IF orphan_case_parties > 0 OR orphan_access_rules > 0 THEN
    RAISE EXCEPTION
      'Cannot add dossier foreign keys: % case_parties row(s) and % dossier_access_rules row(s) reference a dossier that does not exist. These rows are legal and access-decision records and are NOT deleted automatically. See docs/runbooks/migrations.md for the two supported remediations.',
      orphan_case_parties, orphan_access_rules;
  END IF;
END $$;

-- RESTRICT, never CASCADE: deleting a dossier must never erase the record of who
-- was involved in it. A dossier leaves service by being ARCHIVED, which keeps
-- every link readable.
ALTER TABLE "case_parties" ADD CONSTRAINT "case_parties_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "dossiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CASCADE: an ALLOW/DENY naming a dossier that no longer exists grants and
-- denies nothing. This already matches how the rule cascades with its membership.
ALTER TABLE "dossier_access_rules" ADD CONSTRAINT "dossier_access_rules_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "dossiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

