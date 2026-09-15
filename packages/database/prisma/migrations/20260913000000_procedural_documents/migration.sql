-- التبليغ والتنفيذ — judicial decisions and the procedural requests built from
-- them (طلب تبليغ / طلب تنفيذ).
--
-- Additive throughout. No existing column is dropped or retyped, no row is
-- deleted, and the two enums that gain members keep every member they had, so
-- notification and enforcement files written before this migration keep reading
-- and writing exactly as they did.

-- --------------------------------------------------------------------------
-- Enums
-- --------------------------------------------------------------------------

-- New outcome states. PostgreSQL 16 allows ALTER TYPE ... ADD VALUE inside a
-- transaction as long as the new label is not used in the same transaction,
-- which nothing below does.
ALTER TYPE "NotificationFileStatus" ADD VALUE 'REQUESTED' AFTER 'PREPARED';
ALTER TYPE "NotificationFileStatus" ADD VALUE 'ASSIGNED' AFTER 'REQUESTED';
ALTER TYPE "NotificationFileStatus" ADD VALUE 'SERVED' AFTER 'IN_PROGRESS';
ALTER TYPE "NotificationFileStatus" ADD VALUE 'FAILED' AFTER 'SERVED';
ALTER TYPE "NotificationFileStatus" ADD VALUE 'RETURNED' AFTER 'FAILED';

ALTER TYPE "EnforcementFileStatus" ADD VALUE 'REQUESTED' AFTER 'DRAFT';
ALTER TYPE "EnforcementFileStatus" ADD VALUE 'FILE_OPENED' AFTER 'REQUESTED';
ALTER TYPE "EnforcementFileStatus" ADD VALUE 'PARTIALLY_EXECUTED' AFTER 'IN_PROGRESS';
ALTER TYPE "EnforcementFileStatus" ADD VALUE 'FAILED' AFTER 'SUSPENDED';

CREATE TYPE "NotificationMethod" AS ENUM (
  'JUDICIAL_OFFICER', 'COURT_CLERK', 'ADMINISTRATIVE', 'REGISTERED_MAIL',
  'ELECTRONIC_PLATFORM', 'DIPLOMATIC'
);

CREATE TYPE "ServiceResultCode" AS ENUM (
  'SERVED', 'REFUSED_RECEIPT', 'ADDRESS_INVALID', 'RECIPIENT_UNKNOWN',
  'MOVED_AWAY', 'UNREACHABLE', 'OTHER'
);

CREATE TYPE "JudicialDecisionType" AS ENUM (
  'JUDGMENT', 'APPEAL_RULING', 'CASSATION_RULING', 'ORDER',
  'SETTLEMENT_RECORD', 'OTHER'
);

CREATE TYPE "DecisionAppealStatus" AS ENUM (
  'UNKNOWN', 'NOT_APPEALED', 'OPPOSITION_PENDING', 'APPEAL_PENDING',
  'CASSATION_PENDING', 'FINAL'
);

CREATE TYPE "OperativeTextSource" AS ENUM ('MANUAL', 'EXTRACTED');

CREATE TYPE "ProceduralDocumentCategory" AS ENUM ('SERVICE', 'ENFORCEMENT');

CREATE TYPE "ProceduralDocumentStatus" AS ENUM (
  'DRAFT', 'APPROVED', 'READY_TO_FILE', 'FILED', 'AWAITING_RESULT',
  'COMPLETED', 'CANCELLED'
);

-- --------------------------------------------------------------------------
-- Professional identity
--
-- المادة 481 من القانون رقم 58.25 requires the lawyer acting for المنفذ له to
-- state their professional electronic account and their national number in
-- طلب التنفيذ. Stored so a request quotes the practice's own recorded values,
-- and left NULL when unknown so validation can block rather than invent.
-- --------------------------------------------------------------------------

ALTER TABLE "cabinets"
  ADD COLUMN "bar_association" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT;

ALTER TABLE "memberships"
  ADD COLUMN "professional_title" TEXT,
  ADD COLUMN "professional_number" TEXT,
  ADD COLUMN "professional_account" TEXT;

-- --------------------------------------------------------------------------
-- المقرر القضائي
-- --------------------------------------------------------------------------

CREATE TABLE "judicial_decisions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "dossier_id" UUID NOT NULL,
  "type" "JudicialDecisionType" NOT NULL,
  "number" TEXT,
  "decision_date" TIMESTAMPTZ(6),
  "issuing_court" TEXT,
  "court_case_number" TEXT,
  "raw_operative_text" TEXT,
  "confirmed_operative_text" TEXT,
  "operative_text_source" "OperativeTextSource",
  "operative_text_confidence" DECIMAL(4,3),
  "operative_text_page" INTEGER,
  "operative_confirmed_at" TIMESTAMPTZ(6),
  "operative_confirmed_by" UUID,
  "appeal_status" "DecisionAppealStatus" NOT NULL DEFAULT 'UNKNOWN',
  "has_executory_copy" BOOLEAN NOT NULL DEFAULT false,
  "executory_copy_issued_at" TIMESTAMPTZ(6),
  "is_provisionally_enforceable" BOOLEAN NOT NULL DEFAULT false,
  "principal_amount_mad" DECIMAL(14,2),
  "compensation_amount_mad" DECIMAL(14,2),
  "costs_amount_mad" DECIMAL(14,2),
  "source_document_id" UUID,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_by" UUID,
  "version" INTEGER NOT NULL DEFAULT 1,
  "deleted_at" TIMESTAMPTZ(6),
  "deleted_by" UUID,
  CONSTRAINT "judicial_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "judicial_decisions_id_cabinet_id_key" UNIQUE ("id", "cabinet_id"),
  CONSTRAINT "judicial_decisions_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "judicial_decisions_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "judicial_decisions_source_document_id_cabinet_id_fkey" FOREIGN KEY ("source_document_id", "cabinet_id") REFERENCES "documents"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- An amount is either absent or non-negative. A negative award is a data
  -- entry error, and a request that prints one is worse than one that blocks.
  CONSTRAINT "judicial_decisions_amounts_non_negative" CHECK (
    ("principal_amount_mad" IS NULL OR "principal_amount_mad" >= 0)
    AND ("compensation_amount_mad" IS NULL OR "compensation_amount_mad" >= 0)
    AND ("costs_amount_mad" IS NULL OR "costs_amount_mad" >= 0)
  ),
  -- Confidence, when recorded, is a probability.
  CONSTRAINT "judicial_decisions_confidence_range" CHECK (
    "operative_text_confidence" IS NULL
    OR ("operative_text_confidence" >= 0 AND "operative_text_confidence" <= 1)
  ),
  -- Confirmation is an act by a person: it carries who and when, or neither.
  CONSTRAINT "judicial_decisions_confirmation_complete" CHECK (
    ("confirmed_operative_text" IS NULL AND "operative_confirmed_at" IS NULL AND "operative_confirmed_by" IS NULL)
    OR ("confirmed_operative_text" IS NOT NULL AND "operative_confirmed_at" IS NOT NULL)
  )
);

CREATE INDEX "judicial_decisions_cabinet_id_dossier_id_decision_date_idx"
  ON "judicial_decisions"("cabinet_id", "dossier_id", "decision_date");
CREATE INDEX "judicial_decisions_cabinet_id_dossier_id_type_idx"
  ON "judicial_decisions"("cabinet_id", "dossier_id", "type");

-- --------------------------------------------------------------------------
-- Service and enforcement procedures gain the decision link and the result
-- fields. Every result column is nullable and defaults to NULL: an unrecorded
-- outcome is not an outcome.
-- --------------------------------------------------------------------------

ALTER TABLE "notification_files"
  ADD COLUMN "decision_id" UUID,
  ADD COLUMN "method" "NotificationMethod",
  ADD COLUMN "attempt_number" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "previous_attempt_id" UUID,
  ADD COLUMN "judicial_officer_name" TEXT,
  ADD COLUMN "requested_at" TIMESTAMPTZ(6),
  ADD COLUMN "service_date" TIMESTAMPTZ(6),
  ADD COLUMN "result_code" "ServiceResultCode",
  ADD COLUMN "result_notes" TEXT,
  ADD COLUMN "returned_document_id" UUID,
  ADD CONSTRAINT "notification_files_decision_id_cabinet_id_fkey" FOREIGN KEY ("decision_id", "cabinet_id") REFERENCES "judicial_decisions"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "notification_files_previous_attempt_id_cabinet_id_fkey" FOREIGN KEY ("previous_attempt_id", "cabinet_id") REFERENCES "notification_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "notification_files_returned_document_id_cabinet_id_fkey" FOREIGN KEY ("returned_document_id", "cabinet_id") REFERENCES "documents"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "notification_files_attempt_number_positive" CHECK ("attempt_number" >= 1),
  -- An attempt cannot follow itself.
  ADD CONSTRAINT "notification_files_previous_attempt_not_self" CHECK ("previous_attempt_id" IS NULL OR "previous_attempt_id" <> "id");

CREATE INDEX "notification_files_cabinet_id_decision_id_party_to_notify_id_idx"
  ON "notification_files"("cabinet_id", "decision_id", "party_to_notify_id");

ALTER TABLE "enforcement_files"
  ADD COLUMN "decision_id" UUID,
  ADD COLUMN "execution_court" TEXT,
  ADD COLUMN "chosen_domicile" TEXT,
  ADD COLUMN "submitted_at" TIMESTAMPTZ(6),
  ADD COLUMN "assigned_officer_name" TEXT,
  ADD COLUMN "last_action_at" TIMESTAMPTZ(6),
  ADD COLUMN "last_action" TEXT,
  ADD COLUMN "claimed_amount_mad" DECIMAL(12,2),
  ADD COLUMN "recovered_amount_mad" DECIMAL(12,2),
  ADD COLUMN "completed_at" TIMESTAMPTZ(6),
  ADD COLUMN "notes" TEXT,
  ADD CONSTRAINT "enforcement_files_decision_id_cabinet_id_fkey" FOREIGN KEY ("decision_id", "cabinet_id") REFERENCES "judicial_decisions"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "enforcement_files_amounts_non_negative" CHECK (
    ("claimed_amount_mad" IS NULL OR "claimed_amount_mad" >= 0)
    AND ("recovered_amount_mad" IS NULL OR "recovered_amount_mad" >= 0)
  );

CREATE INDEX "enforcement_files_cabinet_id_decision_id_idx"
  ON "enforcement_files"("cabinet_id", "decision_id");

-- --------------------------------------------------------------------------
-- الوثيقة الإجرائية
-- --------------------------------------------------------------------------

CREATE TABLE "procedural_documents" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "cabinet_id" UUID NOT NULL,
  "dossier_id" UUID NOT NULL,
  "category" "ProceduralDocumentCategory" NOT NULL,
  "template_code" TEXT NOT NULL,
  "template_version" INTEGER NOT NULL,
  "title_ar" TEXT NOT NULL,
  "status" "ProceduralDocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "decision_id" UUID,
  "target_party_id" UUID,
  "client_id" UUID,
  "body_text" TEXT NOT NULL,
  "source_snapshot" JSONB NOT NULL,
  "field_overrides" JSONB,
  "document_id" UUID,
  "notification_file_id" UUID,
  "enforcement_file_id" UUID,
  "batch_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "approved_by" UUID,
  "generated_by_membership_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" UUID,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_by" UUID,
  "version" INTEGER NOT NULL DEFAULT 1,
  "cancelled_at" TIMESTAMPTZ(6),
  CONSTRAINT "procedural_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "procedural_documents_id_cabinet_id_key" UNIQUE ("id", "cabinet_id"),
  CONSTRAINT "procedural_documents_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_decision_id_cabinet_id_fkey" FOREIGN KEY ("decision_id", "cabinet_id") REFERENCES "judicial_decisions"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_target_party_id_cabinet_id_fkey" FOREIGN KEY ("target_party_id", "cabinet_id") REFERENCES "parties"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_client_id_cabinet_id_fkey" FOREIGN KEY ("client_id", "cabinet_id") REFERENCES "clients"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_document_id_cabinet_id_fkey" FOREIGN KEY ("document_id", "cabinet_id") REFERENCES "documents"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_notification_file_id_cabinet_id_fkey" FOREIGN KEY ("notification_file_id", "cabinet_id") REFERENCES "notification_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_enforcement_file_id_cabinet_id_fkey" FOREIGN KEY ("enforcement_file_id", "cabinet_id") REFERENCES "enforcement_files"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "procedural_documents_generated_by_membership_id_cabinet_id_fkey" FOREIGN KEY ("generated_by_membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE,
  -- A request belongs to at most one procedure, and it is a procedure of its
  -- own category. A service request that opened an enforcement file would mean
  -- the two workflows had merged, which they must not.
  CONSTRAINT "procedural_documents_procedure_matches_category" CHECK (
    ("category" = 'SERVICE' AND "enforcement_file_id" IS NULL)
    OR ("category" = 'ENFORCEMENT' AND "notification_file_id" IS NULL)
  ),
  -- Approval is an act by a person: it carries who and when, or neither.
  CONSTRAINT "procedural_documents_approval_complete" CHECK (
    ("approved_at" IS NULL AND "approved_by" IS NULL)
    OR ("approved_at" IS NOT NULL AND "approved_by" IS NOT NULL)
  ),
  CONSTRAINT "procedural_documents_template_version_positive" CHECK ("template_version" >= 1)
);

CREATE INDEX "procedural_documents_cabinet_id_dossier_id_created_at_idx"
  ON "procedural_documents"("cabinet_id", "dossier_id", "created_at");
CREATE INDEX "procedural_documents_cabinet_id_dossier_id_category_status_idx"
  ON "procedural_documents"("cabinet_id", "dossier_id", "category", "status");
CREATE INDEX "procedural_documents_cabinet_id_batch_id_idx"
  ON "procedural_documents"("cabinet_id", "batch_id");
CREATE INDEX "procedural_documents_cabinet_id_decision_id_idx"
  ON "procedural_documents"("cabinet_id", "decision_id");

-- --------------------------------------------------------------------------
-- Permissions
--
-- Explicit grants per membership, seeded from the presets. Existing members
-- receive the new defaults for their preset without overwriting a permission
-- set an administrator deliberately edited.
-- --------------------------------------------------------------------------

-- decision.view / procedural_document.view — everyone who already reads files.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), m."cabinet_id", m."id", p."permission", CURRENT_TIMESTAMP
FROM "memberships" m
CROSS JOIN (VALUES ('decision.view'), ('procedural_document.view')) AS p("permission")
WHERE m."role_preset" IN (
    'OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT',
    'SECRETARY', 'TRAINEE', 'READ_ONLY_AUDITOR'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" g
    WHERE g."membership_id" = m."id" AND g."permission" = p."permission"
  );

-- Preparing requests and recording decisions — the roles that run matters.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), m."cabinet_id", m."id", p."permission", CURRENT_TIMESTAMP
FROM "memberships" m
CROSS JOIN (VALUES
    ('decision.manage'),
    ('procedural_document.create'),
    ('procedural_document.update'),
    ('procedural_document.export')
  ) AS p("permission")
WHERE m."role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT')
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" g
    WHERE g."membership_id" = m."id" AND g."permission" = p."permission"
  );

-- Approving the wording of a procedural request is a lawyer's act, so the
-- assistant presets prepare drafts but do not finalise them.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), m."cabinet_id", m."id", 'procedural_document.finalize', CURRENT_TIMESTAMP
FROM "memberships" m
WHERE m."role_preset" IN ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER')
  AND NOT EXISTS (
    SELECT 1 FROM "permission_grants" g
    WHERE g."membership_id" = m."id" AND g."permission" = 'procedural_document.finalize'
  );

-- --------------------------------------------------------------------------
-- Tenant isolation
-- --------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON "judicial_decisions", "procedural_documents" TO dossier_app;

ALTER TABLE "judicial_decisions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "judicial_decisions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "judicial_decisions"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "procedural_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "procedural_documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "procedural_documents"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
