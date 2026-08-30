-- Supports the composite tenant-scoped Invoice relation used by Payment.
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_id_cabinet_id_key"
  ON "invoices"("id", "cabinet_id");
