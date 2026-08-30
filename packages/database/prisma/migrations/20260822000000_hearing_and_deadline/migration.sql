-- الجلسة و الأجل — Hearing and Deadline (AGENTS.md §1.3, §2, §3).
--
-- Purely additive and forward-safe: four enums, two tables, their indexes and
-- CHECK constraints, six foreign keys, two supporting unique keys on existing
-- tables, and the RLS policies. No existing table, column, constraint, or row is
-- altered, rewritten, or deleted, so this migration applies cleanly on a
-- database at any previous revision, and a fresh database gets it with
-- everything else. The two supporting keys — `dossiers(id, cabinet_id)` and
-- `memberships(id, cabinet_id)` — are new UNIQUE INDEXes on columns that are
-- already unique in practice (`id` is each table's primary key), so they can
-- never fail on existing data.
--
-- NOTHING TO BACKFILL, and nothing to reinterpret. Hearings and deadlines have
-- never been stored anywhere in this system: no column, no JSON blob, and no
-- free-text field currently holds a sitting date or a legal period that this
-- migration could adopt. `dossiers.next_action_text`/`next_action_at` is the
-- closest existing data and is deliberately left alone — it is the file's ONE
-- explicit next action (AGENTS.md §2), not a list of deadlines, and it keeps its
-- exact meaning. Reading it into `deadlines` rows would invent legal periods
-- nobody recorded; only a human knows whether "إيداع المذكرة الجوابية" is an
-- appeal period, a filing date, or a note.
--
-- A cabinet that has been running until now simply has no `hearings` and no
-- `deadlines` rows. Recording one is an ordinary API call, not a migration.
--
-- No permission is added and no role preset is widened: `hearing.view`,
-- `hearing.manage`, `hearing.record_result`, `deadline.view`, `deadline.manage`,
-- and `deadline.verify` have been in `FUNCTIONAL_PERMISSIONS` and in the presets
-- since the authorization core landed, so `permission_grants` is untouched.
--
-- This migration cannot abort and has no remediation path to document.

-- CreateEnum
-- SCHEDULED is the only state a hearing is created in. The other four are
-- outcomes and are written solely by the record-result endpoint.
CREATE TYPE "HearingStatus" AS ENUM ('SCHEDULED', 'HELD', 'POSTPONED', 'ADJOURNED_FOR_DELIBERATION', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HearingPurpose" AS ENUM ('FIRST_HEARING', 'PLEADING', 'EVIDENCE', 'EXPERT_REPORT', 'DELIBERATION', 'JUDGMENT', 'ENFORCEMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "DeadlineKind" AS ENUM ('APPEAL', 'CASSATION', 'OPPOSITION', 'FILING', 'EVIDENCE_SUBMISSION', 'PAYMENT', 'ENFORCEMENT', 'ADMINISTRATIVE', 'OTHER');

-- CreateEnum
-- Three states and no more. There is deliberately no DISMISSED and no SNOOZED:
-- reading or dismissing a notification must never complete a deadline
-- (AGENTS.md §2), and the surest way to guarantee that is to give the
-- notification layer no value to write here.
CREATE TYPE "DeadlineStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "hearings" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "purpose" "HearingPurpose" NOT NULL DEFAULT 'OTHER',
    "purpose_label" TEXT,
    "status" "HearingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "court" TEXT,
    "chamber" TEXT,
    "courtroom" TEXT,
    "judge_panel" TEXT,
    "notes" TEXT,
    "result" TEXT,
    "result_recorded_at" TIMESTAMPTZ(6),
    "result_recorded_by" UUID,
    "next_hearing_id" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "hearings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deadlines" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "DeadlineKind" NOT NULL DEFAULT 'OTHER',
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "is_critical" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(6),
    "verified_by" UUID,
    "status" "DeadlineStatus" NOT NULL DEFAULT 'PENDING',
    "completed_at" TIMESTAMPTZ(6),
    "completed_by" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "responsible_membership_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "deadlines_pkey" PRIMARY KEY ("id")
);

-- Not identity rules — `id` is already the primary key on both tables. These
-- exist so the foreign keys below can be COMPOSITE, the pattern
-- `parties_id_cabinet_id_key` established for `clients`.
CREATE UNIQUE INDEX "dossiers_id_cabinet_id_key" ON "dossiers"("id", "cabinet_id");
CREATE UNIQUE INDEX "memberships_id_cabinet_id_key" ON "memberships"("id", "cabinet_id");

-- A hearing is postponed to at most one follow-up sitting, and a sitting is the
-- follow-up of at most one postponement. تأجيل is therefore a chain, never a
-- fork that two rows could each claim to have produced.
CREATE UNIQUE INDEX "hearings_next_hearing_id_key" ON "hearings"("next_hearing_id");

-- Every index is cabinet-leading: no hearing or deadline query crosses a tenant.
--
-- The calendar window (جلسات اليوم، الجلسات القادمة) is one range scan here.
CREATE INDEX "hearings_cabinet_id_scheduled_at_idx" ON "hearings"("cabinet_id", "scheduled_at");
-- The file workspace's الجلسات tab.
CREATE INDEX "hearings_cabinet_id_dossier_id_idx" ON "hearings"("cabinet_id", "dossier_id");
CREATE INDEX "hearings_cabinet_id_status_idx" ON "hearings"("cabinet_id", "status");

CREATE INDEX "deadlines_cabinet_id_due_at_idx" ON "deadlines"("cabinet_id", "due_at");
-- The dashboard's real question — "which pending deadlines are overdue or due
-- today" — is status and date together, so it gets its own composite index
-- rather than filtering a whole cabinet's history by date first.
CREATE INDEX "deadlines_cabinet_id_status_due_at_idx" ON "deadlines"("cabinet_id", "status", "due_at");
CREATE INDEX "deadlines_cabinet_id_dossier_id_idx" ON "deadlines"("cabinet_id", "dossier_id");
-- "What am I answerable for", per member.
CREATE INDEX "deadlines_cabinet_id_responsible_membership_id_idx" ON "deadlines"("cabinet_id", "responsible_membership_id");

-- Cancellation is the hearing's only removal: there is no hard delete and no
-- `deleted_at`, because a file's procedural history is evidence. The status, the
-- timestamp, and the reason are therefore written together, and the database —
-- not application code — is the last line of defence for that, exactly as
-- `dossiers_archived_status_check` and `clients_archived_status_check` are.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_cancelled_status_check"
  CHECK (("cancelled_at" IS NULL) = ("status" <> 'CANCELLED'));

-- A sitting that vanished from the calendar with no stated reason is the silent
-- removal AGENTS.md §10 forbids. Present exactly when cancelled, so a reason can
-- never linger on a hearing that went ahead either.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_cancel_reason_check"
  CHECK (("cancel_reason" IS NOT NULL) = ("status" = 'CANCELLED'));

-- A recorded result and the instant it was recorded are one fact. Either both
-- are present or neither is.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_result_recorded_check"
  CHECK (("result" IS NULL) = ("result_recorded_at" IS NULL));

-- A hearing that has not happened yet cannot carry what the court did. This is
-- the database half of "the outcome has one writer": the record-result endpoint
-- settles the status and writes the result in the same statement, so no other
-- path can leave the two disagreeing.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_scheduled_no_result_check"
  CHECK ("status" <> 'SCHEDULED' OR "result" IS NULL);

-- A free-text purpose is only meaningful with purpose OTHER; beside a named
-- purpose it is a second, contradictory statement of the same fact. Mirrors the
-- CaseParty `role_label` rule, enforced here as well as in the zod schema.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_purpose_label_check"
  CHECK ("purpose_label" IS NULL OR "purpose" = 'OTHER');

-- Archive/cancel is a deadline's only removal; there is no `deleted_at`. These
-- two keep the lifecycle status and its stamps from ever disagreeing, so a
-- deadline can never read as met without a completion, or as gone without a
-- cancellation.
ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_completed_status_check"
  CHECK (("completed_at" IS NULL) = ("status" <> 'COMPLETED'));

ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_cancelled_status_check"
  CHECK (("cancelled_at" IS NULL) = ("status" <> 'CANCELLED'));

-- Cancelling a legal deadline REQUIRES a reason (AGENTS.md §2: a deadline
-- remains active until completed, cancelled with a reason, or formally
-- rescheduled). Present exactly when cancelled.
ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_cancel_reason_check"
  CHECK (("cancel_reason" IS NOT NULL) = ("status" = 'CANCELLED'));

-- Independent verification of a critical deadline is a claim about WHO checked
-- the date and WHEN. Half of that is not a verification, so the pair is written
-- together or not at all.
ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_verified_check"
  CHECK (("verified_at" IS NULL) = ("verified_by" IS NULL));

-- AddForeignKey
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- COMPOSITE on purpose: (dossier_id, cabinet_id) → dossiers(id, cabinet_id)
-- makes a hearing on another cabinet's file impossible in the database itself,
-- not merely invisible under RLS. Migrations, seeds, and admin tooling run as a
-- superuser and bypass RLS; a foreign key binds them too.
--
-- RESTRICT: deleting a dossier must never erase the record of what happened in
-- it. A file leaves service by being ARCHIVED, which keeps every sitting
-- readable — the same rule `case_parties` follows.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RESTRICT on the self-link too: hearings are never hard-deleted, so the
-- follow-up sitting can never disappear out from under the postponement that
-- created it.
ALTER TABLE "hearings" ADD CONSTRAINT "hearings_next_hearing_id_fkey" FOREIGN KEY ("next_hearing_id") REFERENCES "hearings"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Same composite reasoning as `hearings` above.
ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Also composite, so a deadline can never make a member of ANOTHER cabinet
-- answerable for this cabinet's legal period. The column is nullable — a
-- deadline with no named owner belongs to the file's team — and Postgres treats
-- a composite key with a NULL column as satisfied, so that stays possible.
--
-- RESTRICT: a membership carrying live deadlines is deactivated, never deleted,
-- so the record of who was answerable survives.
ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_responsible_membership_id_cabinet_id_fkey" FOREIGN KEY ("responsible_membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant Row-Level Security (same model as 20260803120000_tenant_rls). Both new
-- tables are tenant-owned via cabinet_id. Without these policies a cabinet's
-- calendar and its appeal periods would be reachable across tenants by id alone.
GRANT SELECT, INSERT, UPDATE, DELETE ON "hearings", "deadlines" TO dossier_app;

ALTER TABLE "hearings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hearings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "hearings"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "deadlines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deadlines" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "deadlines"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
