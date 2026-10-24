import { describe, expect, it } from "vitest";

import {
  DOSSIER_ACCESS_MANAGE_PERMISSIONS,
  type DossierAccessActor,
  type FunctionalPermission,
  canManageDossierAccessRule,
  dossierAccessRuleCreateSchema,
  dossierAccessRuleInputSchema,
  dossierAccessRuleListQuerySchema,
  dossierAccessRuleUpdateSchema,
  dossierEmergencyAccessSchema,
  isAccessRuleEffectiveAt,
  validateAccessRuleWindow,
} from "./index.js";

const DOSSIER_ID = "11111111-1111-1111-8111-111111111111";
const TARGET_MEMBERSHIP = "22222222-2222-2222-8222-222222222222";
const ACTOR_MEMBERSHIP = "33333333-3333-3333-8333-333333333333";

function actor(
  permissions: FunctionalPermission[],
  overrides: Partial<DossierAccessActor> = {},
): DossierAccessActor {
  return {
    membershipId: ACTOR_MEMBERSHIP,
    membershipStatus: "ACTIVE",
    accessMode: "ALL_EXCEPT_DENIED",
    permissions: new Set<FunctionalPermission>(permissions),
    ...overrides,
  };
}

describe("dossierAccessRuleInputSchema", () => {
  it("accepts a valid allow rule and coerces dates", () => {
    const parsed = dossierAccessRuleInputSchema.parse({
      dossierId: DOSSIER_ID,
      membershipId: TARGET_MEMBERSHIP,
      effect: "ALLOW",
      reason: "  Assigned to appeal team  ",
      validFrom: "2026-08-01T00:00:00.000Z",
      validUntil: "2026-09-01T00:00:00.000Z",
    });

    expect(parsed.effect).toBe("ALLOW");
    expect(parsed.reason).toBe("Assigned to appeal team");
    expect(parsed.validFrom).toEqual(new Date("2026-08-01T00:00:00.000Z"));
  });

  it("requires a non-empty reason", () => {
    expect(
      dossierAccessRuleInputSchema.safeParse({
        dossierId: DOSSIER_ID,
        membershipId: TARGET_MEMBERSHIP,
        effect: "DENY",
        reason: "   ",
      }).success,
    ).toBe(false);
  });

  it("rejects an inverted validity window", () => {
    expect(
      dossierAccessRuleInputSchema.safeParse({
        dossierId: DOSSIER_ID,
        membershipId: TARGET_MEMBERSHIP,
        effect: "ALLOW",
        reason: "temporary",
        validFrom: "2026-09-01T00:00:00.000Z",
        validUntil: "2026-08-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("rejects mass-assignment and non-uuid ids", () => {
    expect(
      dossierAccessRuleInputSchema.safeParse({
        dossierId: DOSSIER_ID,
        membershipId: TARGET_MEMBERSHIP,
        effect: "ALLOW",
        reason: "ok",
        cabinetId: "sneaky",
      }).success,
    ).toBe(false);

    expect(
      dossierAccessRuleInputSchema.safeParse({
        dossierId: "not-a-uuid",
        membershipId: TARGET_MEMBERSHIP,
        effect: "ALLOW",
        reason: "ok",
      }).success,
    ).toBe(false);
  });
});

describe("canManageDossierAccessRule", () => {
  const rule = { membershipId: TARGET_MEMBERSHIP };

  it("allows an active actor holding team.manage_access", () => {
    expect(canManageDossierAccessRule(actor(["team.manage_access"]), rule)).toEqual({
      granted: true,
      reason: "ALLOWED",
    });
  });

  it("denies inactive actors", () => {
    expect(
      canManageDossierAccessRule(
        actor(["team.manage_access"], { membershipStatus: "SUSPENDED" }),
        rule,
      ),
    ).toEqual({ granted: false, reason: "MEMBERSHIP_INACTIVE" });
  });

  it("requires a dossier-access-management permission", () => {
    expect(canManageDossierAccessRule(actor(["team.view"]), rule)).toEqual({
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "dossier.manage_access",
    });
  });

  it("accepts either the dossier-scoped or the cabinet-wide permission", () => {
    // A lawyer holds dossier.manage_access and no team.manage_*; an owner or
    // administrator reaches the same surface through team.manage_access.
    for (const permission of DOSSIER_ACCESS_MANAGE_PERMISSIONS) {
      expect(canManageDossierAccessRule(actor([permission]), rule), permission).toEqual({
        granted: true,
        reason: "ALLOWED",
      });
    }
  });

  it("holding the permission does not by itself reach a dossier", () => {
    // The helper answers "may this actor write rules", never "on which file".
    // The API resolves dossier access separately, so a member cannot hand out
    // access to a file they cannot open themselves.
    expect(canManageDossierAccessRule(actor(["dossier.manage_access"]), rule).granted).toBe(true);
  });

  it("forbids setting a rule on the actor's own membership", () => {
    expect(
      canManageDossierAccessRule(actor(["team.manage_access"]), {
        membershipId: ACTOR_MEMBERSHIP,
      }),
    ).toEqual({ granted: false, reason: "SELF_ACCESS_FORBIDDEN" });
  });
});

describe("isAccessRuleEffectiveAt", () => {
  const at = new Date("2026-08-15T12:00:00.000Z");

  it("treats open-ended rules as always in effect", () => {
    expect(isAccessRuleEffectiveAt({}, at)).toBe(true);
    expect(isAccessRuleEffectiveAt({ validFrom: null, validUntil: null }, at)).toBe(true);
  });

  it("is inactive before validFrom", () => {
    expect(isAccessRuleEffectiveAt({ validFrom: new Date("2026-08-20T00:00:00.000Z") }, at)).toBe(
      false,
    );
  });

  it("is inactive at or after validUntil (exclusive)", () => {
    expect(isAccessRuleEffectiveAt({ validUntil: at }, at)).toBe(false);
    expect(isAccessRuleEffectiveAt({ validUntil: new Date("2026-08-16T00:00:00.000Z") }, at)).toBe(
      true,
    );
  });

  it("is active inside the window", () => {
    expect(
      isAccessRuleEffectiveAt(
        {
          validFrom: new Date("2026-08-01T00:00:00.000Z"),
          validUntil: new Date("2026-09-01T00:00:00.000Z"),
        },
        at,
      ),
    ).toBe(true);
  });
});

describe("dossierAccessRuleCreateSchema", () => {
  const base = { membershipId: TARGET_MEMBERSHIP, effect: "ALLOW" as const, reason: "cover" };

  it("accepts an ALLOW and a DENY with a reason", () => {
    for (const effect of ["ALLOW", "DENY"] as const) {
      expect(dossierAccessRuleCreateSchema.parse({ ...base, effect }).effect).toBe(effect);
    }
  });

  it("accepts a validity window and coerces the dates", () => {
    const parsed = dossierAccessRuleCreateSchema.parse({
      ...base,
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2026-02-01T00:00:00.000Z",
    });
    expect(parsed.validFrom).toBeInstanceOf(Date);
    expect(parsed.validUntil).toBeInstanceOf(Date);
  });

  it("rejects a window that ends before or exactly when it starts", () => {
    for (const validUntil of ["2025-12-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"]) {
      const result = dossierAccessRuleCreateSchema.safeParse({
        ...base,
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil,
      });
      expect(result.success, validUntil).toBe(false);
      if (!result.success) expect(result.error.issues[0]?.path).toEqual(["validUntil"]);
    }
  });

  it("requires a non-empty, bounded reason", () => {
    // An access decision with no recorded justification is not auditable.
    expect(dossierAccessRuleCreateSchema.safeParse({ ...base, reason: undefined }).success).toBe(
      false,
    );
    expect(dossierAccessRuleCreateSchema.safeParse({ ...base, reason: "   " }).success).toBe(false);
    expect(
      dossierAccessRuleCreateSchema.safeParse({ ...base, reason: "x".repeat(501) }).success,
    ).toBe(false);
  });

  it("requires a uuid membership", () => {
    expect(
      dossierAccessRuleCreateSchema.safeParse({ ...base, membershipId: "not-a-uuid" }).success,
    ).toBe(false);
  });

  it("rejects an unknown or client-supplied field", () => {
    // dossierId comes from the route and cabinetId from the session; a rule that
    // took its dossier from the body could be aimed at another cabinet's file.
    for (const field of ["dossierId", "cabinetId", "createdBy", "id"]) {
      expect(
        dossierAccessRuleCreateSchema.safeParse({ ...base, [field]: DOSSIER_ID }).success,
        field,
      ).toBe(false);
    }
  });

  it("rejects an unknown effect", () => {
    expect(dossierAccessRuleCreateSchema.safeParse({ ...base, effect: "MAYBE" }).success).toBe(
      false,
    );
  });
});

describe("dossierAccessRuleUpdateSchema", () => {
  it("accepts a single-field update", () => {
    expect(dossierAccessRuleUpdateSchema.parse({ effect: "DENY" })).toEqual({ effect: "DENY" });
  });

  it("rejects an empty update", () => {
    expect(dossierAccessRuleUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("cannot repoint a rule at a different membership or dossier", () => {
    // Moving a rule would carry the original justification with it.
    for (const field of ["membershipId", "dossierId", "cabinetId"]) {
      expect(
        dossierAccessRuleUpdateSchema.safeParse({ effect: "DENY", [field]: TARGET_MEMBERSHIP })
          .success,
        field,
      ).toBe(false);
    }
  });

  it("still rejects an inverted window supplied in one payload", () => {
    expect(
      dossierAccessRuleUpdateSchema.safeParse({
        validFrom: "2026-02-01T00:00:00.000Z",
        validUntil: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("validateAccessRuleWindow", () => {
  const from = new Date("2026-01-01T00:00:00.000Z");
  const until = new Date("2026-02-01T00:00:00.000Z");

  it("merges a partial update against the stored row", () => {
    // Only one bound is supplied, so ordering can only be judged after merging.
    expect(
      validateAccessRuleWindow({ validFrom: from, validUntil: null }, { validUntil: until }).valid,
    ).toBe(true);

    const inverted = validateAccessRuleWindow(
      { validFrom: until, validUntil: null },
      { validUntil: from },
    );
    expect(inverted.valid).toBe(false);
    if (!inverted.valid) expect(inverted.issues[0]?.path).toEqual(["validUntil"]);
  });

  it("accepts an open-ended rule", () => {
    expect(
      validateAccessRuleWindow({ validFrom: null, validUntil: null }, { effect: "DENY" }).valid,
    ).toBe(true);
  });

  it("lets an update override a stored bound", () => {
    expect(
      validateAccessRuleWindow({ validFrom: from, validUntil: until }, { validFrom: until }).valid,
    ).toBe(false);
  });
});

describe("dossierAccessRuleListQuerySchema", () => {
  it("shows expired and pending rules by default", () => {
    // Reviewing who may open a file means seeing a DENY that lapsed yesterday.
    expect(dossierAccessRuleListQuerySchema.parse({})).toEqual({ effectiveOnly: false });
  });

  it("can narrow to what is in effect now, or to one effect", () => {
    expect(dossierAccessRuleListQuerySchema.parse({ effectiveOnly: "true" }).effectiveOnly).toBe(
      true,
    );
    expect(dossierAccessRuleListQuerySchema.parse({ effect: "DENY" }).effect).toBe("DENY");
  });

  it("rejects an unknown filter", () => {
    expect(dossierAccessRuleListQuerySchema.safeParse({ membershipId: "x" }).success).toBe(false);
  });
});

describe("dossierEmergencyAccessSchema", () => {
  it("accepts a trimmed justification", () => {
    expect(dossierEmergencyAccessSchema.parse({ justification: "  last allow revoked  " })).toEqual(
      { justification: "last allow revoked" },
    );
  });

  it("requires a non-empty, bounded justification", () => {
    // canAccessDossier grants OWNER_EMERGENCY only on the understanding that the
    // caller visibly justifies it; an empty reason defeats the whole point.
    expect(dossierEmergencyAccessSchema.safeParse({}).success).toBe(false);
    expect(dossierEmergencyAccessSchema.safeParse({ justification: "   " }).success).toBe(false);
    expect(dossierEmergencyAccessSchema.safeParse({ justification: "x".repeat(501) }).success).toBe(
      false,
    );
  });

  it("accepts nothing else", () => {
    // The rule it writes is always an open-ended ALLOW for the caller's own
    // membership on the dossier named in the route.
    for (const field of ["membershipId", "dossierId", "cabinetId", "effect", "validUntil"]) {
      expect(
        dossierEmergencyAccessSchema.safeParse({ justification: "ok", [field]: TARGET_MEMBERSHIP })
          .success,
        field,
      ).toBe(false);
    }
  });
});
