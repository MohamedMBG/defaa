-- الأطراف — Party and CaseParty (AGENTS.md §2).
--
-- Additive and forward-safe: two new tables, two new enums, one new permission
-- grant backfill. No existing table, column, constraint, or row is altered or
-- dropped. Nothing to migrate from legacy data — no Client, Dossier, or
-- opponent/adverse-party column exists in this database yet, so there is no
-- ambiguous free-text opponent string to reinterpret as a legal role.

-- CreateEnum
CREATE TYPE "PartyType" AS ENUM ('PERSON', 'COMPANY', 'ORGANIZATION', 'ADMINISTRATION', 'OTHER');

-- CreateEnum
CREATE TYPE "PartyRole" AS ENUM ('PLAINTIFF', 'DEFENDANT', 'APPELLANT', 'RESPONDENT', 'APPLICANT', 'RESPONDING_PARTY', 'COMPLAINANT', 'ACCUSED', 'VICTIM', 'INTERVENING_PARTY', 'CIVIL_RESPONSIBLE_PARTY', 'OTHER');

-- CreateTable
CREATE TABLE "parties" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "type" "PartyType" NOT NULL,
    "display_name" TEXT NOT NULL,
    "search_name" TEXT NOT NULL,
    "national_id" TEXT,
    "registration_number" TEXT,
    "ice_number" TEXT,
    "legal_representative" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address_line" TEXT,
    "city" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_parties" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "role" "PartyRole" NOT NULL,
    "role_label" TEXT,
    "is_firm_client" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "deleted_at" TIMESTAMPTZ(6),
    "deleted_by" UUID,

    CONSTRAINT "case_parties_pkey" PRIMARY KEY ("id")
);

-- Party indexes. Every one is cabinet-leading: no query crosses a tenant, so a
-- global index on an identifier would be both useless and a cross-cabinet
-- probing surface.
--
-- Deliberately NOT unique. Names are never unique; a CIN, RC, or ICE is often
-- missing, mistyped, or shared across historical records, and the same
-- identifier can legitimately appear twice while a merge is pending. A unique
-- constraint would reject a legitimate filing at the worst possible moment.
-- Duplicate detection is advisory and runs in PartyService, which reports
-- candidates instead of blocking the write.
CREATE INDEX "parties_cabinet_id_search_name_idx" ON "parties"("cabinet_id", "search_name");
CREATE INDEX "parties_cabinet_id_type_idx" ON "parties"("cabinet_id", "type");
CREATE INDEX "parties_cabinet_id_national_id_idx" ON "parties"("cabinet_id", "national_id");
CREATE INDEX "parties_cabinet_id_registration_number_idx" ON "parties"("cabinet_id", "registration_number");
CREATE INDEX "parties_cabinet_id_ice_number_idx" ON "parties"("cabinet_id", "ice_number");
CREATE INDEX "parties_cabinet_id_phone_idx" ON "parties"("cabinet_id", "phone");

-- CaseParty indexes: the dossier workspace lists parties by dossier, the party
-- profile lists matters by party, and the firm-client lookup answers "who is our
-- client in this file".
CREATE INDEX "case_parties_cabinet_id_dossier_id_idx" ON "case_parties"("cabinet_id", "dossier_id");
CREATE INDEX "case_parties_cabinet_id_party_id_idx" ON "case_parties"("cabinet_id", "party_id");
CREATE INDEX "case_parties_dossier_id_is_firm_client_idx" ON "case_parties"("dossier_id", "is_firm_client");

-- One link per (dossier, party, role). The same party may hold TWO roles in one
-- dossier — plaintiff and civilly responsible party is ordinary — so the role is
-- part of the key rather than blocking on (dossier, party). The constraint spans
-- soft-deleted rows on purpose: re-adding a previously removed party revives its
-- row (PartyService.linkToDossier) instead of stacking duplicates, which keeps
-- the involvement history a single readable record.
CREATE UNIQUE INDEX "case_parties_dossier_id_party_id_role_key" ON "case_parties"("dossier_id", "party_id", "role");

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RESTRICT, never CASCADE: deleting a party must never silently erase the record
-- of which files they were involved in. Removing a party from a dossier is a
-- soft delete on this row; the global party survives untouched.
ALTER TABLE "case_parties" ADD CONSTRAINT "case_parties_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- `case_parties.dossier_id` has no foreign key, matching `dossier_access_rules`:
-- the Dossier table lands in Milestone 3. Until then the column is a tenant-
-- scoped opaque UUID and dossier authorization is enforced in the service layer
-- against the caller's access mode and explicit access rules.

-- Tenant Row-Level Security (same model as 20260803120000_tenant_rls). Both
-- tables are tenant-owned via cabinet_id. Without these policies a party would
-- be reachable across cabinets by id alone.
GRANT SELECT, INSERT, UPDATE, DELETE ON "parties", "case_parties" TO dossier_app;

ALTER TABLE "parties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "parties" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "parties"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

ALTER TABLE "case_parties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "case_parties" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "case_parties"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());

-- Backfill: `party.view` is a new permission split out of the existing
-- `party.manage` (reads and writes were previously one grant). Every membership
-- that can already manage parties keeps working without an administrator having
-- to re-grant anything. Additive and idempotent — no grant is removed.
INSERT INTO "permission_grants" ("id", "cabinet_id", "membership_id", "permission", "created_at")
SELECT gen_random_uuid(), "cabinet_id", "membership_id", 'party.view', now()
FROM "permission_grants"
WHERE "permission" = 'party.manage'
ON CONFLICT ("membership_id", "permission") DO NOTHING;
