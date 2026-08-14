import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Integration test for tenant Row-Level Security (migration 20260803120000).
// Requires a live Postgres with migrations applied and connects as the superuser
// from DATABASE_URL, then drops to the non-superuser `dossier_app` role via
// SET LOCAL ROLE so RLS is actually enforced (superusers bypass it). Skipped when
// no database is configured so offline/unit runs stay green.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb("tenant row-level security", () => {
  const client = new Client({ connectionString: DATABASE_URL });

  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  const membershipA = randomUUID();
  const membershipB = randomUUID();

  // Runs a query as dossier_app scoped to a cabinet, in a rolled-back transaction
  // so reads never persist. Pass null to leave the GUC unset (fail-closed).
  async function asScoped<T>(cabinetId: string | null, sql: string, params: unknown[] = []) {
    await client.query("BEGIN");
    try {
      await client.query("SET LOCAL ROLE dossier_app");
      await client.query("SELECT set_config('app.current_cabinet_id', $1, true)", [
        cabinetId ?? "",
      ]);
      return await client.query<T extends object ? T : never>(sql, params);
    } finally {
      await client.query("ROLLBACK");
    }
  }

  beforeAll(async () => {
    await client.connect();
    await client.query(
      `INSERT INTO cabinets (id, name, updated_at) VALUES ($1,'A',now()), ($2,'B',now())`,
      [cabinetA, cabinetB],
    );
    await client.query(
      `INSERT INTO users (id, oidc_subject, email, display_name, updated_at)
       VALUES ($1,$3,$5,'A U',now()), ($2,$4,$6,'B U',now())`,
      [userA, userB, `sub-${userA}`, `sub-${userB}`, `${userA}@x.test`, `${userB}@x.test`],
    );
    await client.query(
      `INSERT INTO memberships (id, cabinet_id, user_id, status, updated_at)
       VALUES ($1,$3,$5,'ACTIVE',now()), ($2,$4,$6,'ACTIVE',now())`,
      [membershipA, membershipB, cabinetA, cabinetB, userA, userB],
    );
  });

  afterAll(async () => {
    await client.query(`DELETE FROM memberships WHERE id = ANY($1)`, [[membershipA, membershipB]]);
    await client.query(`DELETE FROM users WHERE id = ANY($1)`, [[userA, userB]]);
    await client.query(`DELETE FROM cabinets WHERE id = ANY($1)`, [[cabinetA, cabinetB]]);
    await client.end();
  });

  it("the superuser bypasses RLS and sees both cabinets", async () => {
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM memberships WHERE id = ANY($1)`,
      [[membershipA, membershipB]],
    );
    expect(rows).toHaveLength(2);
  });

  it("a scoped connection sees only its own cabinet's memberships", async () => {
    const seen = await asScoped<{ cabinet_id: string }>(
      cabinetA,
      `SELECT cabinet_id FROM memberships`,
    );
    expect(seen.rows.map((r) => r.cabinet_id)).toEqual([cabinetA]);

    const other = await asScoped<{ cabinet_id: string }>(
      cabinetB,
      `SELECT cabinet_id FROM memberships`,
    );
    expect(other.rows.map((r) => r.cabinet_id)).toEqual([cabinetB]);
  });

  it("fails closed: an unscoped connection sees no tenant rows", async () => {
    const { rows } = await asScoped<{ count: string }>(
      null,
      `SELECT count(*)::int AS count FROM memberships`,
    );
    expect(rows[0]?.count).toBe(0);
  });

  it("clients are confined to their cabinet and fail closed when unscoped", async () => {
    // The firm's whole book of business hangs off this table, so it gets the
    // same three proofs as memberships: scoped reads see only their own rows, an
    // unscoped connection sees none, and WITH CHECK refuses a foreign write.
    const partyA = randomUUID();
    const partyB = randomUUID();
    const clientA = randomUUID();
    const clientB = randomUUID();
    await client.query(
      `INSERT INTO parties (id, cabinet_id, type, display_name, search_name, updated_at)
       VALUES ($1,$3,'PERSON','A','a',now()), ($2,$4,'PERSON','B','b',now())`,
      [partyA, partyB, cabinetA, cabinetB],
    );
    await client.query(
      `INSERT INTO clients (id, cabinet_id, party_id, updated_at)
       VALUES ($1,$3,$5,now()), ($2,$4,$6,now())`,
      [clientA, clientB, cabinetA, cabinetB, partyA, partyB],
    );

    try {
      const seen = await asScoped<{ id: string }>(cabinetA, `SELECT id FROM clients`);
      expect(seen.rows.map((r) => r.id)).toEqual([clientA]);

      const unscoped = await asScoped<{ count: number }>(
        null,
        `SELECT count(*)::int AS count FROM clients`,
      );
      expect(unscoped.rows[0]?.count).toBe(0);

      await expect(
        asScoped(
          cabinetA,
          `INSERT INTO clients (id, cabinet_id, party_id, updated_at) VALUES ($1,$2,$3,now())`,
          [randomUUID(), cabinetB, partyB],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await client.query(`DELETE FROM clients WHERE id = ANY($1)`, [[clientA, clientB]]);
      await client.query(`DELETE FROM parties WHERE id = ANY($1)`, [[partyA, partyB]]);
    }
  });

  it("a client cannot reference another cabinet's party, even as superuser", async () => {
    // The composite foreign key, not RLS: migrations, seeds, and admin tooling
    // bypass RLS and must still be unable to cross a tenant.
    const partyB = randomUUID();
    await client.query(
      `INSERT INTO parties (id, cabinet_id, type, display_name, search_name, updated_at)
       VALUES ($1,$2,'PERSON','B','b',now())`,
      [partyB, cabinetB],
    );

    try {
      await expect(
        client.query(
          `INSERT INTO clients (id, cabinet_id, party_id, updated_at) VALUES ($1,$2,$3,now())`,
          [randomUUID(), cabinetA, partyB],
        ),
      ).rejects.toMatchObject({ code: "23503" });
    } finally {
      await client.query(`DELETE FROM parties WHERE id = $1`, [partyB]);
    }
  });

  it("WITH CHECK blocks writing a row into another cabinet", async () => {
    await expect(
      asScoped(
        cabinetA,
        `INSERT INTO memberships (id, cabinet_id, user_id, status, updated_at)
         VALUES ($1,$2,$3,'ACTIVE',now())`,
        [randomUUID(), cabinetB, userB],
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
