-- الوثيقة — persistent dossier documents.
--
-- Additive and forward-safe: documents previously existed only as fictional web
-- rows, so there is nothing to reinterpret or backfill. No existing table is
-- altered.
--
-- The bytes are never stored here. `storage_key` points at an object in the
-- configured S3-compatible bucket and is assigned by the server from the
-- cabinet and dossier ids, so an uploader cannot choose where its file lands or
-- address another tenant's prefix.

CREATE TYPE "DocumentSource" AS ENUM ('CABINET', 'ADVERSE', 'COURT', 'CLIENT', 'INTERNAL');

CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "source" "DocumentSource" NOT NULL DEFAULT 'CABINET',
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "checksum_sha256" TEXT NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploaded_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- A row that claims a stored object must describe it completely: an empty file,
-- a negative size, or a truncated digest means the upload did not finish, and a
-- half-written row must not be readable as a document.
ALTER TABLE "documents" ADD CONSTRAINT "documents_size_bytes_check"
  CHECK ("size_bytes" > 0);
ALTER TABLE "documents" ADD CONSTRAINT "documents_checksum_sha256_check"
  CHECK ("checksum_sha256" ~ '^[0-9a-f]{64}$');

-- Server-assigned keys are unique per cabinet, so a retried upload can never
-- overwrite an unrelated object.
CREATE UNIQUE INDEX "documents_cabinet_id_storage_key_key"
  ON "documents"("cabinet_id", "storage_key");
CREATE INDEX "documents_cabinet_id_dossier_id_uploaded_at_idx"
  ON "documents"("cabinet_id", "dossier_id", "uploaded_at");
CREATE INDEX "documents_cabinet_id_source_idx"
  ON "documents"("cabinet_id", "source");

ALTER TABLE "documents" ADD CONSTRAINT "documents_cabinet_id_fkey"
  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
-- Composite, like hearings/deadlines/tasks: a document attached to another
-- cabinet's dossier is impossible in the database, not merely under RLS.
ALTER TABLE "documents" ADD CONSTRAINT "documents_dossier_id_cabinet_id_fkey"
  FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "documents" TO dossier_app;

ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "documents"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
