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
  "custom_roles",
  "custom_role_permissions",
  "dossier_access_rules",
  "sessions",
  "invitations",
  "parties",
  "case_parties",
  "dossiers",
  "dossier_assignments",
  "clients",
  "hearings",
  "deadlines",
  "deadline_reminder_deliveries",
  "tasks",
  "documents",
  "notifications",
  "dossier_notes",
  "invoices",
  "payments",
  "legal_codes",
  "legal_code_aliases",
  "legal_chunks",
  "legal_ingestion_runs",
  "judicial_decisions",
  "notification_files",
  "notification_procedure_steps",
  "notification_file_attachments",
  "procedural_documents",
  "enforcement_files",
  "enforcement_procedure_steps",
  "enforcement_file_attachments",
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
      "custom_roles",
      "custom_role_permissions",
      "dossier_access_rules",
      "sessions",
      "invitations",
      "parties",
      "case_parties",
      "dossiers",
      "dossier_assignments",
      "clients",
      "hearings",
      "deadlines",
      "deadline_reminder_deliveries",
      "tasks",
      "notifications",
      "dossier_notes",
      "judicial_decisions",
      "notification_files",
      "notification_procedure_steps",
      "notification_file_attachments",
      "procedural_documents",
      "enforcement_files",
      "enforcement_procedure_steps",
      "enforcement_file_attachments",
    ]) {
      const create = migrationSql.match(new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\);`));
      expect(create, `${table} missing`).not.toBeNull();
      expect(create![1]).toContain("cabinet_id");
    }
  });

  it("every tenant-owned table has an RLS policy in the migrations", () => {
    for (const table of [
      "parties",
      "case_parties",
      "dossiers",
      "dossier_assignments",
      "clients",
      "hearings",
      "deadlines",
      "deadline_reminder_deliveries",
      "tasks",
      "notifications",
      "dossier_notes",
      "judicial_decisions",
      "custom_roles",
      "custom_role_permissions",
      "notification_files",
      "notification_procedure_steps",
      "notification_file_attachments",
      "procedural_documents",
      "enforcement_files",
      "enforcement_procedure_steps",
      "enforcement_file_attachments",
    ]) {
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

  it("a hearing, deadline, or task cannot attach to another cabinet's file", () => {
    // Composite foreign keys, so this holds for a superuser too — RLS alone
    // would not bind migrations, seeds, or admin tooling.
    expect(migrationSql).toContain(
      'ALTER TABLE "hearings" ADD CONSTRAINT "hearings_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_dossier_id_cabinet_id_fkey" FOREIGN KEY ("dossier_id", "cabinet_id") REFERENCES "dossiers"("id", "cabinet_id") ON DELETE RESTRICT',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_responsible_membership_id_cabinet_id_fkey" FOREIGN KEY ("responsible_membership_id", "cabinet_id") REFERENCES "memberships"("id", "cabinet_id") ON DELETE RESTRICT',
    );
    expect(migrationSql).toMatch(
      /ALTER TABLE "tasks" ADD CONSTRAINT "tasks_dossier_id_cabinet_id_fkey"\s+FOREIGN KEY \("dossier_id", "cabinet_id"\) REFERENCES "dossiers"\("id", "cabinet_id"\)\s+ON DELETE RESTRICT/,
    );
    expect(migrationSql).toMatch(
      /ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assigned_membership_id_cabinet_id_fkey"\s+FOREIGN KEY \("assigned_membership_id", "cabinet_id"\) REFERENCES "memberships"\("id", "cabinet_id"\)\s+ON DELETE RESTRICT/,
    );
  });

  it("deleting a dossier can never erase its hearings, deadlines, or tasks", () => {
    // RESTRICT, matching case_parties: a file leaves service by being ARCHIVED.
    // Bounded to the one statement: `[\s\S]*?` would run past the semicolon and
    // report an unrelated table's legitimate CASCADE as this constraint's.
    expect(migrationSql).not.toMatch(
      /"(hearings|deadlines|tasks)_dossier_id_cabinet_id_fkey"[^;]*?ON DELETE CASCADE/,
    );
  });

  it("tasks have an explicit terminal lifecycle and no hard-delete marker", () => {
    const create = migrationSql.match(/CREATE TABLE "tasks" \(([\s\S]*?)\);/);
    expect(create).not.toBeNull();
    expect(create![1]).not.toContain("deleted_at");
    expect(migrationSql).toContain(
      'ALTER TABLE "tasks" ADD CONSTRAINT "tasks_completed_status_check"',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "tasks" ADD CONSTRAINT "tasks_cancelled_status_check"',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "tasks" ADD CONSTRAINT "tasks_cancel_reason_check"',
    );
    const enumDefinition = migrationSql.match(/CREATE TYPE "TaskStatus" AS ENUM \(([^)]*)\)/);
    expect(enumDefinition?.[1]).toBe("'PENDING', 'COMPLETED', 'CANCELLED'");
  });

  it("a hearing and a deadline are removed by cancellation, never by deletion", () => {
    // No deleted_at column anywhere, and the status must agree with its stamps.
    for (const table of ["hearings", "deadlines"]) {
      const create = migrationSql.match(new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\);`));
      expect(create, `${table} missing`).not.toBeNull();
      expect(create![1], table).not.toContain("deleted_at");
      expect(migrationSql).toContain(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${table}_cancelled_status_check"`,
      );
      // Cancelling a sitting or a legal period requires a stored reason.
      expect(migrationSql).toContain(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${table}_cancel_reason_check"`,
      );
    }
    expect(migrationSql).toContain(
      'ALTER TABLE "deadlines" ADD CONSTRAINT "deadlines_completed_status_check"',
    );
  });

  it("a scheduled hearing cannot already carry an outcome", () => {
    expect(migrationSql).toContain(
      'ALTER TABLE "hearings" ADD CONSTRAINT "hearings_scheduled_no_result_check"',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "hearings" ADD CONSTRAINT "hearings_result_recorded_check"',
    );
  });

  it("the deadline status vocabulary offers nothing to dismiss into", () => {
    // Reading or dismissing a notification must never complete a deadline
    // (AGENTS.md §2), so the enum itself carries no such value.
    const enumDefinition = migrationSql.match(/CREATE TYPE "DeadlineStatus" AS ENUM \(([^)]*)\)/);
    expect(enumDefinition).not.toBeNull();
    expect(enumDefinition![1]).toBe("'PENDING', 'COMPLETED', 'CANCELLED'");
  });

  it("deadline reminder delivery state is separate from the legal deadline lifecycle", () => {
    const create = migrationSql.match(
      /CREATE TABLE "deadline_reminder_deliveries" \(([\s\S]*?)\);/,
    );
    expect(create).not.toBeNull();
    expect(create![1]).toContain("deadline_id");
    expect(create![1]).toContain("email");
    expect(create![1]).toContain("due_at");
    expect(migrationSql).toContain(
      'ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_deadline_id_cabinet_id_fkey"',
    );
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "deadline_reminder_deliveries_deadline_kind_email_due_at_key"',
    );
    expect(migrationSql).toContain(
      'ALTER TABLE "deadline_reminder_deliveries" ADD CONSTRAINT "deadline_reminder_deliveries_sent_status_check"',
    );
  });

  it("users are global identity — no cabinet_id column", () => {
    const create = migrationSql.match(/CREATE TABLE "users" \(([\s\S]*?)\);/);
    expect(create).not.toBeNull();
    expect(create![1]).not.toContain("cabinet_id");
  });

  it("shared law belongs to no cabinet and private material must name one", () => {
    // Getting this pairing wrong is how a firm's own material would leak into
    // the corpus every other firm is answered from, so the database refuses it
    // rather than trusting the writer.
    expect(migrationSql).toContain(
      'ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_domain_cabinet_check"',
    );
    expect(migrationSql).toMatch(/"knowledge_domain" = 'LEGAL_GLOBAL' AND "cabinet_id" IS NULL/);
    expect(migrationSql).toMatch(
      /"knowledge_domain" = 'CABINET_PRIVATE' AND "cabinet_id" IS NOT NULL/,
    );
  });

  it("a cabinet reads shared law but can never write it", () => {
    expect(migrationSql).toContain('ALTER TABLE "legal_chunks" ENABLE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('ALTER TABLE "legal_chunks" FORCE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('CREATE POLICY legal_chunk_read ON "legal_chunks" FOR SELECT');

    // Every write policy is confined to the caller's own private material.
    for (const policy of ["legal_chunk_write", "legal_chunk_update", "legal_chunk_delete"]) {
      const statement = migrationSql.match(
        new RegExp(`CREATE POLICY ${policy} ON "legal_chunks"[^;]*;`),
      );
      expect(statement, policy).not.toBeNull();
      expect(statement![0], policy).toContain("'CABINET_PRIVATE'");
      expect(statement![0], policy).toContain("app_current_cabinet_id()");
    }
  });

  it("the law catalog is readable by every tenant and writable by none", () => {
    for (const table of ["legal_codes", "legal_code_aliases"]) {
      expect(migrationSql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(migrationSql).toContain(`CREATE POLICY legal_catalog_read ON "${table}" FOR SELECT`);
      // No WITH CHECK policy anywhere, so an application-role write is refused.
      expect(migrationSql).not.toMatch(
        new RegExp(`CREATE POLICY [a-z_]+ ON "${table}"[^;]*WITH CHECK`),
      );
    }
  });

  it("an alias cannot designate two laws", () => {
    // Ambiguity here becomes a confident mis-citation at query time.
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "legal_code_aliases_alias_normalized_key"');
  });

  it("one row per law, article, version, and part — the key that makes ingestion idempotent", () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "legal_chunks_scope_id_law_code_article_key_version_chunk_index_key"',
    );
    // scope_id exists only so that index works: PostgreSQL treats NULL
    // cabinet_ids as distinct, which would let the same global article in twice.
    expect(migrationSql).toContain(
      'ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_scope_id_check"',
    );
  });

  it("an amended law never overwrites the version it replaced", () => {
    const create = migrationSql.match(/CREATE TABLE "legal_chunks" \(([\s\S]*?)\);/);
    expect(create).not.toBeNull();
    // Version, effective range, and current flag all live on the row, so a
    // superseded text is retired rather than deleted.
    for (const column of ["version", "is_current", "effective_from", "effective_until"]) {
      expect(create![1], column).toContain(column);
    }
    expect(migrationSql).toContain(
      'ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_effective_range_check"',
    );
  });

  it("keeps the quotable text separate from the search form", () => {
    const create = migrationSql.match(/CREATE TABLE "legal_chunks" \(([\s\S]*?)\);/);
    // `content` is what gets quoted and is never normalized; the lossy form is
    // a second column, and the tsvector is generated from that one.
    expect(create![1]).toContain('"content" TEXT NOT NULL');
    expect(create![1]).toContain('"content_normalized" TEXT NOT NULL');
    expect(migrationSql).toMatch(
      /"search_vector" tsvector GENERATED ALWAYS AS \([\s\S]*?"content_normalized"[\s\S]*?\) STORED/,
    );
    expect(migrationSql).not.toMatch(/GENERATED ALWAYS AS \([^)]*coalesce\("content",/);
  });

  it("declares the vector extension and an index the retriever can use", () => {
    expect(migrationSql).toContain("CREATE EXTENSION IF NOT EXISTS vector");
    expect(migrationSql).toContain('"embedding" vector(1024)');
    expect(migrationSql).toContain(
      'CREATE INDEX "legal_chunks_embedding_hnsw_idx"\n  ON "legal_chunks" USING hnsw ("embedding" vector_cosine_ops)',
    );
    expect(migrationSql).toContain(
      'CREATE INDEX "legal_chunks_search_vector_idx" ON "legal_chunks" USING GIN ("search_vector")',
    );
  });

  it("deleting a cabinet can never erase the legal corpus", () => {
    expect(migrationSql).toContain(
      'ALTER TABLE "legal_chunks" ADD CONSTRAINT "legal_chunks_cabinet_id_fkey"\n  FOREIGN KEY ("cabinet_id") REFERENCES "cabinets"("id")\n  ON DELETE RESTRICT',
    );
  });

  it("membership is unique per (cabinet, user)", () => {
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "memberships_cabinet_id_user_id_key" ON "memberships"("cabinet_id", "user_id")',
    );
  });
});
