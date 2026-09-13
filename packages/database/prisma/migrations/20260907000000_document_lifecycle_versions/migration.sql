-- Document lifecycle and immutable version lineage.
CREATE TYPE "DocumentStatus" AS ENUM ('DRAFT', 'REVIEWED', 'APPROVED', 'SUBMITTED');

ALTER TABLE "documents" ADD COLUMN "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT';
ALTER TABLE "documents" ADD COLUMN "version_group_id" UUID;
ALTER TABLE "documents" ADD COLUMN "supersedes_id" UUID;

UPDATE "documents" SET "version_group_id" = "id" WHERE "version_group_id" IS NULL;
ALTER TABLE "documents" ALTER COLUMN "version_group_id" SET NOT NULL;

ALTER TABLE "documents"
  ADD CONSTRAINT "documents_id_cabinet_id_key" UNIQUE ("id", "cabinet_id");

ALTER TABLE "documents"
  ADD CONSTRAINT "documents_supersedes_id_fkey"
  FOREIGN KEY ("supersedes_id", "cabinet_id") REFERENCES "documents"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "documents_cabinet_id_version_group_id_version_idx"
  ON "documents"("cabinet_id", "version_group_id", "version");
CREATE INDEX "documents_cabinet_id_status_idx"
  ON "documents"("cabinet_id", "status");
CREATE UNIQUE INDEX "documents_cabinet_id_version_group_id_version_key"
  ON "documents"("cabinet_id", "version_group_id", "version");
