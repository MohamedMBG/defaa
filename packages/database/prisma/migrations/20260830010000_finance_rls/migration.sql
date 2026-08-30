-- Finance tables were added after the original tenant-RLS migration. Keep the
-- same least-privilege grants and cabinet isolation as every other tenant table.
GRANT SELECT, INSERT, UPDATE, DELETE ON "invoices", "payments" TO dossier_app;

ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "invoices"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payments"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
