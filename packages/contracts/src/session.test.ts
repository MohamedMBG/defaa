import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { hasPermission } from "./permissions.js";
import { sessionIdentitySchema, subjectFromSession, type SessionIdentity } from "./session.js";

function identity(overrides: Partial<SessionIdentity> = {}): SessionIdentity {
  return {
    user: { id: randomUUID(), displayName: "الأستاذ أمين" },
    cabinet: { id: randomUUID(), name: "مكتب الفجر" },
    membership: {
      id: randomUUID(),
      status: "ACTIVE",
      rolePreset: "LAWYER",
      accessMode: "ALL_NON_RESTRICTED",
      language: "ar",
      permissions: ["client.view", "dossier.view"],
    },
    ...overrides,
  };
}

describe("sessionIdentitySchema", () => {
  it("accepts a well-formed session identity", () => {
    expect(sessionIdentitySchema.safeParse(identity()).success).toBe(true);
  });

  it("rejects an unknown top-level field", () => {
    // `.strict()` is the guard against a future response quietly growing a
    // session id, a token, or an OIDC claim.
    const parsed = sessionIdentitySchema.safeParse({
      ...identity(),
      session: { id: randomUUID() },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown membership field", () => {
    const base = identity();
    const parsed = sessionIdentitySchema.safeParse({
      ...base,
      membership: { ...base.membership, accessVersion: 3 },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects a permission outside the vocabulary", () => {
    const base = identity();
    const parsed = sessionIdentitySchema.safeParse({
      ...base,
      membership: { ...base.membership, permissions: ["dossier.view", "dossier.delete_all"] },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown status, role preset, or access mode", () => {
    const base = identity();
    for (const membership of [
      { ...base.membership, status: "PENDING" },
      { ...base.membership, rolePreset: "SUPERUSER" },
      { ...base.membership, accessMode: "EVERYTHING" },
    ]) {
      expect(sessionIdentitySchema.safeParse({ ...base, membership }).success).toBe(false);
    }
  });

  it("rejects a non-uuid id", () => {
    const base = identity();
    const parsed = sessionIdentitySchema.safeParse({
      ...base,
      cabinet: { ...base.cabinet, id: "cab-1" },
    });
    expect(parsed.success).toBe(false);
  });
});

describe("subjectFromSession", () => {
  it("carries status, access mode, and the explicit grants", () => {
    const subject = subjectFromSession(identity());

    expect(subject.membershipStatus).toBe("ACTIVE");
    expect(subject.accessMode).toBe("ALL_NON_RESTRICTED");
    expect([...subject.permissions].sort()).toEqual(["client.view", "dossier.view"]);
  });

  it("feeds the same evaluator the API uses", () => {
    const subject = subjectFromSession(identity());

    expect(hasPermission(subject, "dossier.view")).toBe(true);
    expect(hasPermission(subject, "dossier.archive")).toBe(false);
  });

  it("reads the grants, not the role preset's defaults", () => {
    // An OWNER preset whose grants were edited down must evaluate as the grants
    // say. The preset is a starting point, never the authority.
    const subject = subjectFromSession(
      identity({
        membership: {
          id: randomUUID(),
          status: "ACTIVE",
          rolePreset: "OWNER",
          accessMode: "ASSIGNED_ONLY",
          language: "ar",
          permissions: ["dossier.view"],
        },
      }),
    );

    expect(hasPermission(subject, "dossier.view")).toBe(true);
    expect(hasPermission(subject, "cabinet.manage")).toBe(false);
  });

  it("denies everything for a non-active membership", () => {
    const subject = subjectFromSession(
      identity({
        membership: {
          id: randomUUID(),
          status: "SUSPENDED",
          rolePreset: "OWNER",
          accessMode: "ALL_NON_RESTRICTED",
          language: "ar",
          permissions: ["dossier.view"],
        },
      }),
    );

    expect(hasPermission(subject, "dossier.view")).toBe(false);
  });
});
