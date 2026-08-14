import type { AuthzSubject, DossierAccessMode } from "@dossier-calm/contracts";
import type { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { DossierAccessResolver } from "./dossier-access.resolver.js";

// The resolver feeds real facts to `canAccessDossier`. These cases pin the
// translation from stored rows to a decision, without a database: the same
// matrix is exercised end-to-end against Postgres in
// dossiers/dossier.service.integration.test.ts.

interface Row {
  id: string;
  isRestricted: boolean;
}

interface RuleRow {
  dossierId: string;
  effect: "ALLOW" | "DENY";
  validFrom: Date | null;
  validUntil: Date | null;
}

function tx(input: {
  dossiers: Row[];
  assigned?: string[];
  rules?: RuleRow[];
}): Prisma.TransactionClient {
  return {
    dossier: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        input.dossiers.filter((d) => where.id.in.includes(d.id)),
    },
    dossierAssignment: {
      findMany: async () => (input.assigned ?? []).map((dossierId) => ({ dossierId })),
    },
    dossierAccessRule: {
      findMany: async () => input.rules ?? [],
    },
  } as unknown as Prisma.TransactionClient;
}

function subject(accessMode: DossierAccessMode): AuthzSubject {
  return { membershipStatus: "ACTIVE", accessMode, permissions: new Set(["dossier.view"]) };
}

const OPEN: Row = { id: "d-open", isRestricted: false };
const SECRET: Row = { id: "d-secret", isRestricted: true };
const ALL = [OPEN, SECRET];
const ids = ALL.map((d) => d.id);

const rule = (dossierId: string, effect: "ALLOW" | "DENY", validUntil: Date | null = null) => ({
  dossierId,
  effect,
  validFrom: null,
  validUntil,
});

const resolver = new DossierAccessResolver();
const visible = (client: Prisma.TransactionClient, mode: DossierAccessMode, now = new Date()) =>
  resolver.accessibleDossierIds(client, subject(mode), "m-1", ids, now);

describe("DossierAccessResolver", () => {
  it("ALL_NON_RESTRICTED sees ordinary files and not confidential ones", async () => {
    const seen = await visible(tx({ dossiers: ALL }), "ALL_NON_RESTRICTED");
    expect([...seen]).toEqual(["d-open"]);
  });

  it("ALL_EXCEPT_DENIED still needs an explicit ALLOW for a confidential file", async () => {
    const seen = await visible(tx({ dossiers: ALL }), "ALL_EXCEPT_DENIED");
    expect([...seen]).toEqual(["d-open"]);

    const withAllow = await visible(
      tx({ dossiers: ALL, rules: [rule("d-secret", "ALLOW")] }),
      "ALL_EXCEPT_DENIED",
    );
    expect([...withAllow].sort()).toEqual(["d-open", "d-secret"]);
  });

  it("ASSIGNED_ONLY sees assignments, and nothing else", async () => {
    const seen = await visible(tx({ dossiers: ALL, assigned: ["d-open"] }), "ASSIGNED_ONLY");
    expect([...seen]).toEqual(["d-open"]);

    const none = await visible(tx({ dossiers: ALL }), "ASSIGNED_ONLY");
    expect([...none]).toEqual([]);
  });

  it("ASSIGNED_ONLY does not open a confidential file on assignment alone", async () => {
    const seen = await visible(tx({ dossiers: ALL, assigned: ["d-secret"] }), "ASSIGNED_ONLY");
    expect([...seen]).toEqual([]);
  });

  it("SELECTED_ONLY ignores assignments and reads only explicit ALLOWs", async () => {
    const seen = await visible(
      tx({ dossiers: ALL, assigned: ["d-open"], rules: [] }),
      "SELECTED_ONLY",
    );
    expect([...seen]).toEqual([]);

    const allowed = await visible(
      tx({ dossiers: ALL, rules: [rule("d-open", "ALLOW")] }),
      "SELECTED_ONLY",
    );
    expect([...allowed]).toEqual(["d-open"]);
  });

  it("NONE sees nothing whatever is assigned or allowed", async () => {
    const seen = await visible(
      tx({ dossiers: ALL, assigned: ["d-open"], rules: [rule("d-open", "ALLOW")] }),
      "NONE",
    );
    expect([...seen]).toEqual([]);
  });

  it("an explicit DENY overrides assignment, ALLOW, and access mode", async () => {
    const client = tx({
      dossiers: ALL,
      assigned: ["d-open"],
      rules: [rule("d-open", "ALLOW"), rule("d-open", "DENY")],
    });

    for (const mode of [
      "ALL_NON_RESTRICTED",
      "ALL_EXCEPT_DENIED",
      "ASSIGNED_ONLY",
      "SELECTED_ONLY",
    ] as const) {
      expect([...(await visible(client, mode))], mode).toEqual([]);
    }
  });

  it("an expired ALLOW stops allowing and an expired DENY stops blocking", async () => {
    const now = new Date("2026-08-13T00:00:00.000Z");
    const past = new Date("2026-01-01T00:00:00.000Z");

    const expiredAllow = await visible(
      tx({ dossiers: ALL, rules: [rule("d-secret", "ALLOW", past)] }),
      "ALL_NON_RESTRICTED",
      now,
    );
    expect([...expiredAllow]).toEqual(["d-open"]);

    const expiredDeny = await visible(
      tx({ dossiers: ALL, rules: [rule("d-open", "DENY", past)] }),
      "ALL_NON_RESTRICTED",
      now,
    );
    expect([...expiredDeny]).toEqual(["d-open"]);
  });

  it("an inactive membership sees nothing", async () => {
    const seen = await resolver.accessibleDossierIds(
      tx({ dossiers: ALL, assigned: ids }),
      { membershipStatus: "SUSPENDED", accessMode: "ALL_EXCEPT_DENIED", permissions: new Set() },
      "m-1",
      ids,
    );
    expect([...seen]).toEqual([]);
  });

  it("an id with no dossier row is simply absent", async () => {
    // Another cabinet's dossier yields no row under RLS, so a cross-tenant id and
    // a nonexistent id are indistinguishable — what the 404 needs.
    const seen = await resolver.accessibleDossierIds(
      tx({ dossiers: [] }),
      subject("ALL_EXCEPT_DENIED"),
      "m-1",
      ["d-elsewhere"],
    );
    expect([...seen]).toEqual([]);
  });

  it("asks nothing of the database for an empty id list", async () => {
    const exploding = new Proxy(
      {},
      {
        get() {
          throw new Error("no query expected");
        },
      },
    ) as Prisma.TransactionClient;

    expect([
      ...(await resolver.accessibleDossierIds(exploding, subject("NONE"), "m-1", [])),
    ]).toEqual([]);
  });

  it("canAccess answers for a single dossier", async () => {
    const client = tx({ dossiers: ALL, assigned: ["d-open"] });
    expect(await resolver.canAccess(client, subject("ASSIGNED_ONLY"), "m-1", "d-open")).toBe(true);
    expect(await resolver.canAccess(client, subject("ASSIGNED_ONLY"), "m-1", "d-secret")).toBe(
      false,
    );
  });
});
