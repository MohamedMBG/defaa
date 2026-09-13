-- Internal notification workflow (ملف التبليغ). No external recipient account
-- or delivery channel is created by this migration.
CREATE TYPE "NotificationFileType" AS ENUM ('JUDICIAL', 'EXTRAJUDICIAL', 'FORMAL_NOTICE', 'OTHER');
CREATE TYPE "NotificationFileStatus" AS ENUM ('DRAFT', 'PREPARED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "NotificationStepStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

ALTER TABLE "clients"
  ADD CONSTRAINT "clients_id_cabinet_id_key" UNIQUE ("id", "cabinet_id");

CREATE TABLE "notification_files" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "dossier_id" UUID NOT NULL,
  "client_id" UUID NOT NULL,
  "party_to_notify_id" UUID NOT NULL,
  "address" TEXT NOT NULL,
  "type" "NotificationFileType" NOT NULL,
  "subject" TEXT NOT NULL,
  "court" TEXT NOT NULL,
  "template_text" TEXT,
  "notes" TEXT,
  "status" "NotificationFileStatus" NOT NULL DEFAULT 'DRAFT',
  "responsible_membership_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_by" UUID,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "notification_files_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_files_id_cabinet_id_key" UNIQUE ("id", "cabinet_id"),
  CONSTRAINT "notification_files_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_files_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_files_client_id_cabinet_id_fkey" FOREIGN KEY ("client_id", "cabinet_id") REFERENCES "clients"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_files_party_to_notify_id_cabinet_id_fkey" FOREIGN KEY ("party_to_notify_id", "cabinet_id") REFERENCES "parties"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_files_responsible_membership_id_cabinet_id_fkey" FOREIGN KEY ("responsible_membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "notification_procedure_steps" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "notification_file_id" UUID NOT NULL,
  "sequence" INTEGER NOT NULL,
  "label" TEXT NOT NULL,
  "status" "NotificationStepStatus" NOT NULL DEFAULT 'PENDING',
  "due_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "completed_by" UUID,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "notification_procedure_steps_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_procedure_steps_id_cabinet_id_key" UNIQUE ("id", "cabinet_id"),
  CONSTRAINT "notification_procedure_steps_notification_file_id_sequence_key" UNIQUE ("notification_file_id", "sequence"),
  CONSTRAINT "notification_procedure_steps_notification_file_id_cabinet_id_fkey" FOREIGN KEY ("notification_file_id", "cabinet_id") REFERENCES "notification_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_procedure_steps_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "notification_file_attachments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "notification_file_id" UUID NOT NULL,
  "document_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" UUID,
  CONSTRAINT "notification_file_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_file_attachments_notification_file_id_document_id_key" UNIQUE ("notification_file_id", "document_id"),
  CONSTRAINT "notification_file_attachments_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_file_attachments_notification_file_id_cabinet_id_fkey" FOREIGN KEY ("notification_file_id", "cabinet_id") REFERENCES "notification_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "notification_file_attachments_document_id_cabinet_id_fkey" FOREIGN KEY ("document_id", "cabinet_id") REFERENCES "documents"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "notification_files_cabinet_id_dossier_id_status_idx" ON "notification_files"("cabinet_id", "dossier_id", "status");
CREATE INDEX "notification_files_cabinet_id_responsible_membership_id_status_idx" ON "notification_files"("cabinet_id", "responsible_membership_id", "status");
CREATE INDEX "notification_procedure_steps_cabinet_id_notification_file_id_status_due_at_idx" ON "notification_procedure_steps"("cabinet_id", "notification_file_id", "status", "due_at");
CREATE INDEX "notification_file_attachments_cabinet_id_notification_file_id_idx" ON "notification_file_attachments"("cabinet_id", "notification_file_id");

-- Grants are explicit per membership. Backfill the new defaults for existing
-- members without overriding any deliberate custom permission set.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "id", 'notification_file.view', CURRENT_TIMESTAMP
FROM "memberships"
WHERE "role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT', 'SECRETARY')
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" p
    WHERE p."membership_id" = "memberships"."id"
      AND p."permission" = 'notification_file.view'
  );

INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "id", 'notification_file.manage', CURRENT_TIMESTAMP
FROM "memberships"
WHERE "role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT')
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" p
    WHERE p."membership_id" = "memberships"."id"
      AND p."permission" = 'notification_file.manage'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON "notification_files", "notification_procedure_steps", "notification_file_attachments" TO dossier_app;

ALTER TABLE "notification_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_files" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notification_files"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "notification_procedure_steps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_procedure_steps" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notification_procedure_steps"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "notification_file_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_file_attachments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notification_file_attachments"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
