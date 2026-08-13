-- الموكل — Client (AGENTS.md §1.3, §2, ADR 0013).
--
-- Purely additive and forward-safe: one enum, one table, its indexes, one CHECK
-- constraint, two foreign keys, one supporting unique key on `parties`, and the
-- RLS policy. No existing table, column, or row is altered, rewritten, or
-- deleted, so this migration always applies cleanly on a database at any
-- previous revision, and a fresh database gets it with everything else.
--
-- NOTHING TO BACKFILL. A client is a party the firm represents, and which party
-- that is per dossier has been recorded since `20260809000000_party` in
-- `case_parties.is_firm_client` — which stays the single source of truth for
-- موكل المكتب (ADR 0009). This migration does not read, copy, or reinterpret
-- that column, and adds no second place for the same fact. Existing
-- `case_parties`, `parties`, `dossiers`, and access-rule rows keep their exact
-- meaning.
--
-- A cabinet that already worked with firm-client flags simply has no `clients`
-- rows yet; registering one is an ordinary API call, not a migration, because
-- only a human knows which of the parties in a file the firm actually retains.

-- CreateEnum
CREATE TYPE "ClientStatus" AS ENUM ('PROSPECT', 'ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateTable
CREATE TABLE "clients" (
    "id" UUID NOT NULL,
    "cabinet_id" UUID NOT NULL,
    "party_id" UUID NOT NULL,
    "reference" TEXT,
    "status" "ClientStatus" NOT NULL DEFAULT 'ACTIVE',
    "client_since" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMPTZ(6),
    "archived_by" UUID,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- Every index is cabinet-leading: no client query crosses a tenant.
CREATE INDEX "clients_cabinet_id_status_idx" ON "clients"("cabinet_id", "status");

-- One client per party per cabinet. Registering the same party twice is a
-- duplicate relationship, not a second one, and the constraint says so under
-- concurrency rather than leaving it to a read-then-write race. Archiving does
-- NOT free the slot: re-registering an archived client revives that row, so the
-- relationship keeps one continuous, auditable history.
CREATE UNIQUE INDEX "clients_cabinet_id_party_id_key" ON "clients"("cabinet_id", "party_id");

-- The cabinet's own client number, unique inside the cabinet and nowhere else:
-- two firms numbering their clients M/2026/001 is normal. NULLs are distinct in
-- Postgres, so any number of clients may carry no reference at all.
CREATE UNIQUE INDEX "clients_cabinet_id_reference_key" ON "clients"("cabinet_id", "reference");

-- Not an identity rule — `id` is already the primary key. This exists so the
-- foreign key below can be composite.
CREATE UNIQUE INDEX "parties_id_cabinet_id_key" ON "parties"("id", "cabinet_id");

-- Archive is the client's only soft delete, so the flag and the lifecycle status
-- must never disagree. Enforced in the database, matching `dossiers`: a
-- retention decision is not something application code is the last line of
-- defence for.
ALTER TABLE "clients" ADD CONSTRAINT "clients_archived_status_check"
  CHECK (("archived_at" IS NULL) = ("status" <> 'ARCHIVED'));

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- COMPOSITE on purpose: (party_id, cabinet_id) → parties(id, cabinet_id) makes a
-- client that points at another cabinet's party impossible in the database
-- itself, not merely invisible under RLS. Migrations, seeds, and admin tooling
-- run as a superuser and bypass RLS; a foreign key binds them too.
--
-- RESTRICT: deleting a party must never erase the record that the firm
-- represented them. Parties are archived, not deleted, in normal operation.
ALTER TABLE "clients" ADD CONSTRAINT "clients_party_id_cabinet_id_fkey" FOREIGN KEY ("party_id", "cabinet_id") REFERENCES "parties"("id", "cabinet_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant Row-Level Security (same model as 20260803120000_tenant_rls). `clients`
-- is tenant-owned via cabinet_id. Without this policy a client — and through it
-- the firm's whole book of business — would be reachable across cabinets by id
-- alone.
GRANT SELECT, INSERT, UPDATE, DELETE ON "clients" TO dossier_app;

ALTER TABLE "clients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "clients" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "clients"
  USING ("cabinet_id" = app_current_cabinet_id())
  WITH CHECK ("cabinet_id" = app_current_cabinet_id());
