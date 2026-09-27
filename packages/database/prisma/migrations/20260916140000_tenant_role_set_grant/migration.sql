-- Let the connecting role enter `dossier_app`.
--
-- `PrismaService.withTenant` issues `SET LOCAL ROLE dossier_app` on every
-- tenant-scoped transaction, which needs membership in that role with the SET
-- option. A superuser connection (local, CI) has it implicitly, and 20260803120000
-- created the role without granting it to anyone, because the runtime was expected
-- to connect as `dossier_app` itself.
--
-- On a managed database the application connects as the database owner, and
-- creating a role in PostgreSQL 16 does not by itself let the creator enter it:
-- every tenant query answered 42501, "permission denied to set role dossier_app".
-- So grant it the same way 20260916120000_auth_bootstrap_role grants the bootstrap
-- role: SET without INHERIT, so the connection can enter the tenant role
-- deliberately and holds none of its policies otherwise.

DO $$
BEGIN
  IF current_user = 'dossier_app' THEN
    RETURN; -- Already the tenant role; a role cannot be a member of itself.
  END IF;
  EXECUTE format('GRANT dossier_app TO %I WITH SET TRUE', current_user);
  EXECUTE format('GRANT dossier_app TO %I WITH INHERIT FALSE', current_user);
EXCEPTION
  WHEN insufficient_privilege THEN
    -- A connection that may not administer `dossier_app` is one that was given
    -- its membership out of band; failing the migration here would block every
    -- deploy on that database.
    RAISE WARNING 'could not grant dossier_app to %: withTenant requires SET on that role', current_user;
END $$;
