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
    ]) {
      const create = migrationSql.match(new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\);`));
      expect(create, `${table} missing`).not.toBeNull();
      expect(create![1]).toContain("cabinet_id");
    }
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
