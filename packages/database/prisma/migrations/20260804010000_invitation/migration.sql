-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role_preset" "RolePreset" NOT NULL,
    "access_mode" "DossierAccessMode" NOT NULL DEFAULT 'ASSIGNED_ONLY',
    "language" TEXT NOT NULL DEFAULT 'fr',
    "permissions" TEXT[],
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invited_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "accepted_at" TIMESTAMPTZ(6),

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invitations_email_status_idx" ON "invitations"("email", "status");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_cabinet_id_email_key" ON "invitations"("cabinet_id", "email");

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant Row-Level Security for invitations (same model as 20260803120000_tenant_rls).
-- Invitations are tenant-owned via cabinet_id. Acceptance matches by email on the
-- base (superuser) connection before the tenant context is known, so it bypasses
-- RLS by design; these policies confine every in-cabinet invitation query (create,
-- list, revoke) to the active cabinet.
GRANT SELECT, INSERT, UPDATE, DELETE ON "invitations" TO dossier_app;

ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "invitations"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
