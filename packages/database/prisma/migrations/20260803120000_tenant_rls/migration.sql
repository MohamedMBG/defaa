-- Tenant Row-Level Security (Master Plan §6, §8): PostgreSQL RLS as a second
-- line of defence behind application repository scoping. Every tenant-owned row
-- is confined to its cabinet based on a per-connection setting the API sets from
-- the authenticated session.
--
-- The runtime must connect as the non-superuser role `dossier_app` and set
-- `app.current_cabinet_id` per request; a superuser (migrations, seeds, admin
-- tooling) bypasses RLS by design. Wiring the API to use `dossier_app` and set
-- the GUC lands with the tenant-context guard slice.

-- Reads the active cabinet from the connection GUC. Returns NULL when unset, so
-- an unscoped connection matches no tenant rows (fail-closed).
CREATE OR REPLACE FUNCTION app_current_cabinet_id() RETURNS uuid
  LANGUAGE sql
  STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_cabinet_id', true), '')::uuid
$$;

-- Non-superuser application role. Created without LOGIN: infrastructure grants a
-- password/login out of band; tests and the runtime reach it via SET ROLE. Kept
-- idempotent so re-running the migration set is safe.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'dossier_app') THEN
    CREATE ROLE dossier_app NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO dossier_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "cabinets", "memberships", "permission_grants", "dossier_access_rules"
  TO dossier_app;

-- Cabinets: the tenant root is keyed on its own id.
ALTER TABLE "cabinets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cabinets" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "cabinets"
  USING ("id" = app_current_cabinet_id())
  WITH CHECK ("id" = app_current_cabinet_id());

-- Tenant-owned tables: confined to the active cabinet. WITH CHECK blocks writing
-- a row into another cabinet even when the caller is scoped to their own.
ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "memberships" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "memberships"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "permission_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "permission_grants" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "permission_grants"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "dossier_access_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dossier_access_rules" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "dossier_access_rules"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
