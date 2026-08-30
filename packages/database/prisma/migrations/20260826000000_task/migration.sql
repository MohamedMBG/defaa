-- المهمة — persistent dossier tasks.
--
-- Additive and forward-safe: tasks previously existed only as fictional web
-- rows, so there is no production data to reinterpret or backfill. Existing
-- dossier, membership, hearing, and deadline records are unchanged.

CREATE TYPE "TaskPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');
CREATE TYPE "TaskStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "TaskStatus" NOT NULL DEFAULT 'PENDING',
    "assigned_membership_id" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "completed_by" UUID,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- Lifecycle facts are written atomically. A task cannot claim completion or
-- cancellation without its timestamp, and cancellation always keeps a reason.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_completed_status_check"
  CHECK (("completed_at" IS NULL) = ("status" <> 'COMPLETED'));
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_cancelled_status_check"
  CHECK (("cancelled_at" IS NULL) = ("status" <> 'CANCELLED'));
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_cancel_reason_check"
  CHECK (("cancel_reason" IS NOT NULL) = ("status" = 'CANCELLED'));

CREATE INDEX "tasks_cabinet_id_status_due_at_idx"
  ON "tasks"("cabinet_id", "status", "due_at");
CREATE INDEX "tasks_cabinet_id_dossier_id_idx"
  ON "tasks"("cabinet_id", "dossier_id");
CREATE INDEX "tasks_cabinet_id_assigned_membership_id_status_due_at_idx"
  ON "tasks"("cabinet_id", "assigned_membership_id", "status", "due_at");

ALTER TABLE "tasks" ADD CONSTRAINT "tasks_cabinet_id_fkey"
  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_dossier_id_cabinet_id_fkey"
  FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assigned_membership_id_cabinet_id_fkey"
  FOREIGN KEY ("assigned_membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "tasks" TO dossier_app;

ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tasks" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "tasks"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
