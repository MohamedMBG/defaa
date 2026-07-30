-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "CabinetStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AuditSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "RolePreset" AS ENUM ('OWNER', 'ADMINISTRATOR', 'LAWYER', 'ASSOCIATE_LAWYER', 'LEGAL_ASSISTANT', 'SECRETARY', 'TRAINEE', 'FINANCE_EMPLOYEE', 'READ_ONLY_AUDITOR', 'CUSTOM');

-- CreateEnum
CREATE TYPE "DossierAccessMode" AS ENUM ('ALL_NON_RESTRICTED', 'ASSIGNED_ONLY', 'SELECTED_ONLY', 'ALL_EXCEPT_DENIED', 'NONE');

-- CreateEnum
CREATE TYPE "DossierAccessEffect" AS ENUM ('ALLOW', 'DENY');

-- CreateTable
CREATE TABLE "cabinets" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Casablanca',
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "status" "CabinetStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cabinets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "severity" "AuditSeverity" NOT NULL DEFAULT 'INFO',
    "request_id" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "oidc_subject" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'INVITED',
    "role_preset" "RolePreset" NOT NULL DEFAULT 'CUSTOM',
    "access_mode" "DossierAccessMode" NOT NULL DEFAULT 'ASSIGNED_ONLY',
    "language" TEXT NOT NULL DEFAULT 'fr',
    "access_version" INTEGER NOT NULL DEFAULT 1,
    "invited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission_grants" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "permission_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dossier_access_rules" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "effect" "DossierAccessEffect" NOT NULL,
    "reason" TEXT,
    "valid_from" TIMESTAMPTZ(6),
    "valid_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "dossier_access_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_events_cabinet_id_created_at_idx" ON "audit_events"("cabinet_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "users_oidc_subject_key" ON "users"("oidc_subject");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "memberships_cabinet_id_status_idx" ON "memberships"("cabinet_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_cabinet_id_user_id_key" ON "memberships"("cabinet_id", "user_id");

-- CreateIndex
CREATE INDEX "permission_grants_cabinet_id_membership_id_idx" ON "permission_grants"("cabinet_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "permission_grants_membership_id_permission_key" ON "permission_grants"("membership_id", "permission");

-- CreateIndex
CREATE INDEX "dossier_access_rules_cabinet_id_dossier_id_idx" ON "dossier_access_rules"("cabinet_id", "dossier_id");

-- CreateIndex
CREATE UNIQUE INDEX "dossier_access_rules_membership_id_dossier_id_key" ON "dossier_access_rules"("membership_id", "dossier_id");

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_grants" ADD CONSTRAINT "permission_grants_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dossier_access_rules" ADD CONSTRAINT "dossier_access_rules_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

