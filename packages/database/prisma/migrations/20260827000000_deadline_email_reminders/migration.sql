-- Deadline SMTP reminders.
--
-- Additive and forward-safe: existing deadlines keep an empty recipient list,
-- and no reminder delivery is backfilled. A reminder is created only by the
-- worker when a pending deadline with explicit `emails` reaches the configured
-- window. Delivery state lives outside the legal deadline lifecycle, so reading,
-- sending, failing, or retrying a reminder never completes, cancels, or
-- reschedules the deadline.

CREATE TYPE "DeadlineReminderKind" AS ENUM ('BEFORE_48H');
CREATE TYPE "DeadlineReminderStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

ALTER TABLE "deadlines"
  ADD COLUMN "emails" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Not an identity rule: `id` is already the primary key. This composite key
-- lets reminder deliveries carry a (deadline_id, cabinet_id) foreign key, so a
-- delivery can never point at another cabinet's deadline even in maintenance
-- code that bypasses RLS.
CREATE UNIQUE INDEX "deadlines_id_cabinet_id_key" ON "deadlines"("id", "cabinet_id");

CREATE TABLE "deadline_reminder_deliveries" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "deadline_id" UUID NOT NULL,
    "kind" "DeadlineReminderKind" NOT NULL DEFAULT 'BEFORE_48H',
    "email" TEXT NOT NULL,
    "due_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "DeadlineReminderStatus" NOT NULL DEFAULT 'PENDING',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "last_attempt_at" TIMESTAMPTZ(6),
    "lock_expires_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "last_error_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "deadline_reminder_deliveries_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_email_check"
  CHECK (length(trim("email")) > 0);

ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_attempt_count_check"
  CHECK ("attempt_count" >= 0);

ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_sent_status_check"
  CHECK (("sent_at" IS NULL) = ("status" <> 'SENT'));

ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_lock_status_check"
  CHECK ("lock_expires_at" IS NULL OR "status" = 'SENDING');

CREATE UNIQUE INDEX "deadline_reminder_deliveries_deadline_kind_email_due_at_key"
  ON "deadline_reminder_deliveries"("deadline_id", "kind", "email", "due_at");
CREATE INDEX "deadline_reminder_deliveries_cabinet_id_status_updated_at_idx"
  ON "deadline_reminder_deliveries"("cabinet_id", "status", "updated_at");
CREATE INDEX "deadline_reminder_deliveries_cabinet_id_deadline_id_idx"
  ON "deadline_reminder_deliveries"("cabinet_id", "deadline_id");

ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_cabinet_id_fkey"
  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_deadline_id_cabinet_id_fkey"
  FOREIGN KEY ("deadline_id", "cabinet_id") REFERENCES "deadlines"("id", "cabinet_id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "deadline_reminder_deliveries" TO dossier_app;

ALTER TABLE "deadline_reminder_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deadline_reminder_deliveries" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "deadline_reminder_deliveries"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
