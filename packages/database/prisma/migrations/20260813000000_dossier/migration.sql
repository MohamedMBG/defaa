-- الملف — Dossier and DossierAssignment (AGENTS.md §2, ADR 0010).
--
-- Purely additive: three enums, two tables, their indexes, constraints, and RLS
-- policies. No existing table, column, constraint, or row is altered, dropped,
-- or rewritten here, so this migration always applies cleanly.
--
-- The foreign keys that close the two placeholder `dossier_id` columns are
-- deliberately NOT here — they are the next migration,
-- `20260813000100_dossier_foreign_keys`. Splitting them is what makes the
-- documented recovery possible: that migration aborts when orphaned rows exist,
-- and an operator cannot repoint an orphan at a real dossier unless the
-- `dossiers` table already exists and has committed. See
-- `docs/runbooks/migrations.md`.

-- CreateEnum
CREATE TYPE "DossierStatus" AS ENUM ('DRAFT', 'ACTIVE', 'STAYED', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DossierCategory" AS ENUM ('CIVIL', 'COMMERCIAL', 'CRIMINAL', 'FAMILY', 'ADMINISTRATIVE', 'LABOR', 'REAL_ESTATE', 'OTHER');

-- CreateEnum
CREATE TYPE "DossierStage" AS ENUM ('INTAKE', 'INVESTIGATION', 'PLEADING', 'DELIBERATION', 'JUDGMENT', 'APPEAL', 'CASSATION', 'ENFORCEMENT', 'OTHER');

-- CreateTable
CREATE TABLE "dossiers" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "internal_reference" TEXT NOT NULL,
    "court_reference" TEXT,
    "title" TEXT NOT NULL,
    "category" "DossierCategory" NOT NULL DEFAULT 'OTHER',
    "stage" "DossierStage" NOT NULL DEFAULT 'INTAKE',
    "status" "DossierStatus" NOT NULL DEFAULT 'DRAFT',
    "court" TEXT,
    "city" TEXT,
    "chamber" TEXT,
    "opened_at" TIMESTAMPTZ(6),
    "next_action_text" TEXT,
    "next_action_at" TIMESTAMPTZ(6),
    "is_restricted" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMPTZ(6),
    "archived_by" UUID,

    CONSTRAINT "dossiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dossier_assignments" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "dossier_assignments_pkey" PRIMARY KEY ("id")
);

-- The cabinet's own file number is unique inside the cabinet and nowhere else:
-- two firms numbering their files 2026/001 is normal and must stay possible.
CREATE UNIQUE INDEX "dossiers_cabinet_id_internal_reference_key" ON "dossiers"("cabinet_id", "internal_reference");

-- Every index is cabinet-leading: no dossier query crosses a tenant.
CREATE INDEX "dossiers_cabinet_id_status_idx" ON "dossiers"("cabinet_id", "status");
-- Drives "what needs attention today" without scanning the cabinet's files.
CREATE INDEX "dossiers_cabinet_id_next_action_at_idx" ON "dossiers"("cabinet_id", "next_action_at");
CREATE INDEX "dossiers_cabinet_id_is_restricted_idx" ON "dossiers"("cabinet_id", "is_restricted");

-- Archive is the dossier's only soft delete, so the flag and the lifecycle
-- status must never disagree. Enforced in the database because an access
-- decision and a retention decision both read this state, and application code
-- is not the last line of defence for either.
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_archived_status_check"
  CHECK (("archived_at" IS NULL) = ("status" <> 'ARCHIVED'));

-- One assignment per (dossier, membership). Assignment is a boolean fact — you
-- are responsible for this file or you are not — so a second row would be a
-- duplicate, not a second responsibility.
CREATE UNIQUE INDEX "dossier_assignments_dossier_id_membership_id_key" ON "dossier_assignments"("dossier_id", "membership_id");

CREATE INDEX "dossier_assignments_cabinet_id_dossier_id_idx" ON "dossier_assignments"("cabinet_id", "dossier_id");
-- The access resolver's hot path: "which of these dossiers is this membership
-- assigned to", asked on every party read and every dossier list.
CREATE INDEX "dossier_assignments_membership_id_idx" ON "dossier_assignments"("membership_id");

-- AddForeignKey
ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CASCADE on both sides: an assignment is meaningless without its dossier and
-- without its membership, and it grants access, so a stale row is a security
-- problem rather than lost history. The audit trail records the removal.
ALTER TABLE "dossier_assignments" ADD CONSTRAINT "dossier_assignments_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "dossiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dossier_assignments" ADD CONSTRAINT "dossier_assignments_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant Row-Level Security (same model as 20260803120000_tenant_rls). Both new
-- tables are tenant-owned via cabinet_id. Without these policies a dossier — and
-- with it the whole file — would be reachable across cabinets by id alone.
GRANT SELECT, INSERT, UPDATE, DELETE ON "dossiers", "dossier_assignments" TO dossier_app;

ALTER TABLE "dossiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dossiers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "dossiers"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "dossier_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dossier_assignments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "dossier_assignments"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
