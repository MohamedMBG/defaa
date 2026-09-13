CREATE TYPE "EnforcementFileStatus" AS ENUM ('DRAFT', 'IN_PROGRESS', 'SUSPENDED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "EnforcementStepStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

CREATE TABLE "enforcement_files" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "dossier_id" UUID NOT NULL,
  "client_id" UUID NOT NULL,
  "debtor_party_id" UUID NOT NULL,
  "enforcement_number" TEXT,
  "court" TEXT NOT NULL,
  "judgment_reference" TEXT NOT NULL,
  "judgment_date" TIMESTAMPTZ(6) NOT NULL,
  "subject" TEXT NOT NULL,
  "amount_mad" DECIMAL(12,2),
  "responsible_membership_id" UUID,
  "status" "EnforcementFileStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_by" UUID,
  "version" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "enforcement_files_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "enforcement_files_id_cabinet_id_key" UNIQUE ("id", "cabinet_id"),
  CONSTRAINT "enforcement_files_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_files_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_files_client_id_cabinet_id_fkey" FOREIGN KEY ("client_id", "cabinet_id") REFERENCES "clients"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_files_debtor_party_id_cabinet_id_fkey" FOREIGN KEY ("debtor_party_id", "cabinet_id") REFERENCES "parties"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_files_responsible_membership_id_cabinet_id_fkey" FOREIGN KEY ("responsible_membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "enforcement_procedure_steps" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "enforcement_file_id" UUID NOT NULL,
  "sequence" INTEGER NOT NULL,
  "label" TEXT NOT NULL,
  "status" "EnforcementStepStatus" NOT NULL DEFAULT 'PENDING',
  "due_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "completed_by" UUID,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "enforcement_procedure_steps_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "enforcement_procedure_steps_id_cabinet_id_key" UNIQUE ("id", "cabinet_id"),
  CONSTRAINT "enforcement_procedure_steps_file_sequence_key" UNIQUE ("enforcement_file_id", "sequence"),
  CONSTRAINT "enforcement_procedure_steps_file_cabinet_fkey" FOREIGN KEY ("enforcement_file_id", "cabinet_id") REFERENCES "enforcement_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_procedure_steps_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "enforcement_file_attachments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "enforcement_file_id" UUID NOT NULL,
  "document_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" UUID,
  CONSTRAINT "enforcement_file_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "enforcement_file_attachments_file_document_key" UNIQUE ("enforcement_file_id", "document_id"),
  CONSTRAINT "enforcement_file_attachments_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_file_attachments_file_cabinet_fkey" FOREIGN KEY ("enforcement_file_id", "cabinet_id") REFERENCES "enforcement_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "enforcement_file_attachments_document_cabinet_fkey" FOREIGN KEY ("document_id", "cabinet_id") REFERENCES "documents"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "enforcement_files_cabinet_id_dossier_id_status_idx" ON "enforcement_files"("cabinet_id", "dossier_id", "status");
CREATE INDEX "enforcement_files_cabinet_id_responsible_membership_id_status_idx" ON "enforcement_files"("cabinet_id", "responsible_membership_id", "status");
CREATE INDEX "enforcement_procedure_steps_cabinet_id_file_status_due_at_idx" ON "enforcement_procedure_steps"("cabinet_id", "enforcement_file_id", "status", "due_at");
CREATE INDEX "enforcement_file_attachments_cabinet_id_file_idx" ON "enforcement_file_attachments"("cabinet_id", "enforcement_file_id");

INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "id", 'enforcement.view', CURRENT_TIMESTAMP
FROM "memberships"
WHERE "role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT', 'SECRETARY')
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" p
    WHERE p."membership_id" = "memberships"."id" AND p."permission" = 'enforcement.view'
  );

INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "id", 'enforcement.manage', CURRENT_TIMESTAMP
FROM "memberships"
WHERE "role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT')
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" p
    WHERE p."membership_id" = "memberships"."id" AND p."permission" = 'enforcement.manage'
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON "enforcement_files", "enforcement_procedure_steps", "enforcement_file_attachments" TO dossier_app;

ALTER TABLE "enforcement_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "enforcement_files" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "enforcement_files" USING ("cabinet_id" = app_current_cabinet_id()) WITH CHECK ("cabinet_id" = app_current_cabinet_id());
ALTER TABLE "enforcement_procedure_steps" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "enforcement_procedure_steps" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "enforcement_procedure_steps" USING ("cabinet_id" = app_current_cabinet_id()) WITH CHECK ("cabinet_id" = app_current_cabinet_id());
ALTER TABLE "enforcement_file_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "enforcement_file_attachments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "enforcement_file_attachments" USING ("cabinet_id" = app_current_cabinet_id()) WITH CHECK ("cabinet_id" = app_current_cabinet_id());
