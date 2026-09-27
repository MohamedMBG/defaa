-- The auth bootstrap role.
--
-- Session resolution, sign-up, sign-in, and invitation acceptance all have to
-- touch tenant-owned tables BEFORE a cabinet is known: a session cookie carries
-- only a session id, a sign-in carries only an email, and a sign-up creates the
-- cabinet it will then be scoped to. Until now those queries ran on the base
-- connection and depended on that connection being a superuser, because
-- `FORCE ROW LEVEL SECURITY` (20260803120000_tenant_rls) subjects even the table
-- owner to the tenant policies.
--
-- That assumption does not survive a managed Postgres, where the application
-- connects as the database owner and no superuser login exists: every one of
-- those queries fails with 42501 "new row violates row-level security policy".
--
-- So the privilege the auth path needs becomes explicit instead of implied. A
-- dedicated `dossier_auth` role carries permissive policies on exactly the
-- tables the pre-tenant auth path reads and writes, and the application enters
-- it deliberately, per transaction, through `PrismaService.withAuthBootstrap`.
-- Every other query keeps running under the ordinary tenant policies: the
-- membership grants below are `INHERIT FALSE`, so no connection holds this
-- privilege until it asks for it with `SET LOCAL ROLE`, and it is dropped again
-- when the transaction ends.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'dossier_auth') THEN
    CREATE ROLE dossier_auth NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO dossier_auth;

-- `users` is global identity and carries no RLS policy; it is listed here only
-- because the bootstrap role still needs table privileges on it.
GRANT SELECT, INSERT, UPDATE ON
  "users", "cabinets", "memberships", "permission_grants", "sessions", "invitations"
  TO dossier_auth;

-- Permissive policies OR with `tenant_isolation`, so a transaction that has
-- entered `dossier_auth` sees every row of these six tables and no other.
CREATE POLICY auth_bootstrap ON "cabinets" TO dossier_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_bootstrap ON "memberships" TO dossier_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_bootstrap ON "permission_grants" TO dossier_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_bootstrap ON "sessions" TO dossier_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_bootstrap ON "invitations" TO dossier_auth USING (true) WITH CHECK (true);

-- The runtime roles may enter the bootstrap role but never inherit it: without
-- `SET LOCAL ROLE dossier_auth` their queries stay under `tenant_isolation`.
-- Two statements per grantee: PostgreSQL accepts one option per GRANT, and an
-- altering grant retains the options it omits.
GRANT dossier_auth TO dossier_app WITH SET TRUE;
GRANT dossier_auth TO dossier_app WITH INHERIT FALSE;

-- The role that runs the migrations is the role the application connects as on a
-- managed database. Granting it explicitly keeps `withAuthBootstrap` working
-- there; a superuser connection (local, CI) already holds every membership and
-- the statement is a no-op for it.
DO $$
BEGIN
  EXECUTE format('GRANT dossier_auth TO %I WITH SET TRUE', current_user);
  EXECUTE format('GRANT dossier_auth TO %I WITH INHERIT FALSE', current_user);
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;
