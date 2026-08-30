ALTER TABLE "cabinets"
  ADD COLUMN "address_line" TEXT,
  ADD COLUMN "ice_number" TEXT;

ALTER TABLE "memberships"
  ADD COLUMN "notif_email" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notif_deadline" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "notif_assignment" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "NotificationType" AS ENUM ('DEADLINE', 'ASSIGNMENT', 'SYSTEM');

CREATE TABLE "notifications" (
  "id" UUID NOT NULL,
  "cabinet_id" UUID NOT NULL,
  "membership_id" UUID NOT NULL,
  "type" "NotificationType" NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT,
  "href" TEXT,
  "read_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "dossier_notes" (
  "id" UUID NOT NULL,
  "cabinet_id" UUID NOT NULL,
  "dossier_id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "text" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dossier_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notifications_cabinet_id_membership_id_read_at_created_at_idx"
  ON "notifications"("cabinet_id", "membership_id", "read_at", "created_at");
CREATE INDEX "dossier_notes_cabinet_id_dossier_id_created_at_idx"
  ON "dossier_notes"("cabinet_id", "dossier_id", "created_at");

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_cabinet_id_fkey"
  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_membership_id_cabinet_id_fkey"
  FOREIGN KEY ("membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dossier_notes"
  ADD CONSTRAINT "dossier_notes_cabinet_id_fkey"
  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dossier_notes"
  ADD CONSTRAINT "dossier_notes_dossier_id_cabinet_id_fkey"
  FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "notifications", "dossier_notes" TO dossier_app;

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notifications"
  USING ("cabinet_id" = current_setting('app.current_cabinet_id', true)::uuid)
  WITH CHECK ("cabinet_id" = current_setting('app.current_cabinet_id', true)::uuid);

ALTER TABLE "dossier_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dossier_notes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "dossier_notes"
  USING ("cabinet_id" = current_setting('app.current_cabinet_id', true)::uuid)
  WITH CHECK ("cabinet_id" = current_setting('app.current_cabinet_id', true)::uuid);
