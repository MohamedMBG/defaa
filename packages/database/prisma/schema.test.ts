import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// Offline guard: a live Postgres is not available in unit CI, so we cannot apply
// the migration here. Instead we assert the schema and the generated init
// migration stay in sync on their table set — this catches a schema edit that
// forgot to regenerate the migration (`prisma migrate diff`).

const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, "schema.prisma"), "utf8");

const migrationsDir = join(here, "migrations");
const migrationSql = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => readFileSync(join(migrationsDir, e.name, "migration.sql"), "utf8"))
  .join("\n");

const EXPECTED_TABLES = [
  "cabinets",
  "audit_events",
  "users",
  "memberships",
  "permission_grants",
  "dossier_access_rules",
  "sessions",
  "invitations",
  "parties",
  "case_parties",
  "dossiers",
  "dossier_assignments",
  "clients",
];

describe("prisma schema / migration parity", () => {
  it("every model @@map has a matching CREATE TABLE in the migrations", () => {
    const mapped = [...schema.matchAll(/@@map\("([^"]+)"\)/g)].map((m) => m[1]).sort();
    expect(mapped).toEqual([...EXPECTED_TABLES].sort());
    for (const table of mapped) {
      expect(migrationSql).toContain(`CREATE TABLE "${table}"`);
    }
  });

  it("tenant-owned tables carry cabinet_id for scoping and RLS", () => {
    for (const table of [
      "audit_events",
      "memberships",
      "permission_grants",
      "dossier_access_rules",
      "sessions",
      "invitations",
      "parties",
      "case_parties",
      "dossiers",
      "dossier_assignments",
      "clients",
    ]) {
      const create = migrationSql.match(new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\);`));
      expect(create, `${table} missing`).not.toBeNull();
      expect(create![1]).toContain("cabinet_id");
    }
  });

  it("every tenant-owned table has an RLS policy in the migrations", () => {
    for (const table of ["parties", "case_parties", "dossiers", "dossier_assignments", "clients"]) {
      expect(migrationSql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(migrationSql).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
      expect(migrationSql).toContain(`CREATE POLICY tenant_isolation ON "${table}"`);
    }
  });

  it("removing a party from a case never cascades into the party record", () => {
    // ON DELETE CASCADE here would let deleting a party erase the history of the
    // files they were involved in.
    expect(migrationSql).toContain(
      'ALTER TABLE "case_parties" ADD CONSTRAINT "case_parties_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT',
    );
  });

  it("party identifiers are indexed but never globally unique", () => {
    // Names are not unique and CIN/RC/ICE are frequently missing or malformed;
    // a unique constraint would reject legitimate records.
    //
    // `parties_id_cabinet_id_key` is the one permitted exception and is not an
    // identifier rule: `id` is already the primary key, and the composite key
    // only exists so `clients` can carry a (party_id, cabinet_id) foreign key.
    const uniques = [...migrationSql.matchAll(/CREATE UNIQUE INDEX "([^"]+)" ON "parties"/g)].map(
      (match) => match[1],
    );
    expect(uniques).toEqual(["parties_id_cabinet_id_key"]);
    expect(migrationSql).toContain(
      'CREATE INDEX "parties_cabinet_id_national_id_idx" ON "parties"("cabinet_id", "national_id")',
    );
  });

  it("every dossier_id column is a real foreign key", () => {
    // The whole point of the dossier migration: no table may keep pointing at a
    // dossier that does not exist.
    expect(migrationSql).toContain(
      'ALTER TABLE "case_parties" ADD CONSTRAINT "case_parties_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "dossiers"("id") ON DELETE RESTRICT',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "dossier_access_rules" ADD CONSTRAINT "dossier_access_rules_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "dossiers"("id") ON DELETE CASCADE',
    );
  });

  it("the dossier foreign keys are guarded by an orphan check, not a delete", () => {
    // Deleting orphaned case_parties or access rules would destroy legal and
    // access-decision records. The migration must abort instead.
    expect(migrationSql).toContain("Cannot add dossier foreign keys");
    expect(migrationSql).not.toMatch(/DELETE FROM "case_parties"/);
    expect(migrationSql).not.toMatch(/DELETE FROM "dossier_access_rules"/);
  });

  it("a dossier's internal reference is unique per cabinet, never globally", () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "dossiers_cabinet_id_internal_reference_key" ON "dossiers"("cabinet_id", "internal_reference")',
    );
  });

  it("archive state and lifecycle status cannot disagree", () => {
    expect(migrationSql).toContain(
      'ALTER TABLE "dossiers" ADD CONSTRAINT "dossiers_archived_status_check"',
    );
  });

  it("an assignment cannot be recorded twice for the same membership", () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "dossier_assignments_dossier_id_membership_id_key" ON "dossier_assignments"("dossier_id", "membership_id")',
    );
  });

  it("a client references a party rather than copying its identity", () => {
    // The whole point of the client model: one human is never stored twice
    // (ADR 0009, ADR 0013).
    const create = migrationSql.match(/CREATE TABLE "clients" \(([\s\S]*?)\);/);
    expect(create).not.toBeNull();
    expect(create![1]).toContain("party_id");
    for (const identityColumn of [
      "display_name",
      "search_name",
      "national_id",
      "registration_number",
      "ice_number",
      "phone",
      "email",
      "address_line",
      "city",
    ]) {
      expect(create![1], identityColumn).not.toContain(identityColumn);
    }
  });

  it("a client cannot reference another cabinet's party", () => {
    // Composite foreign key, so this holds for a superuser too — RLS alone would
    // not bind migrations, seeds, or admin tooling.
    expect(migrationSql).toContain(
      'ALTER TABLE "clients" ADD CONSTRAINT "clients_party_id_cabinet_id_fkey" FOREIGN KEY ("party_id", "cabinet_id") REFERENCES "parties"("id", "cabinet_id") ON DELETE RESTRICT',
    );
  });

  it("a party cannot be registered as a client twice in one cabinet", () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "clients_cabinet_id_party_id_key" ON "clients"("cabinet_id", "party_id")',
    );
  });

  it("a client's archive state and status cannot disagree", () => {
    expect(migrationSql).toContain(
      'ALTER TABLE "clients" ADD CONSTRAINT "clients_archived_status_check"',
    );
  });

  it("there is no second table claiming to know a dossier's client", () => {
    // موكل المكتب is `case_parties.is_firm_client` and nothing else (ADR 0009,
    // ADR 0013). A client-to-dossier link table would be a second answer that
    // could disagree with the first.
    expect(migrationSql).not.toMatch(/CREATE TABLE "(client_dossiers|dossier_clients)"/);
    const dossiers = migrationSql.match(/CREATE TABLE "dossiers" \(([\s\S]*?)\);/);
    expect(dossiers![1]).not.toContain("client_id");
  });

  it("users are global identity — no cabinet_id column", () => {
    const create = migrationSql.match(/CREATE TABLE "users" \(([\s\S]*?)\);/);
    expect(create).not.toBeNull();
    expect(create![1]).not.toContain("cabinet_id");
  });

  it("membership is unique per (cabinet, user)", () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "memberships_cabinet_id_user_id_key" ON "memberships"("cabinet_id", "user_id")',
    );
  });
});
