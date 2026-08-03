import { describe, expect, it } from "vitest";

import {
  type DossierAccessActor,
  type FunctionalPermission,
  canManageDossierAccessRule,
  dossierAccessRuleInputSchema,
  isAccessRuleEffectiveAt,
} from "./index.js";

const DOSSIER_ID = "11111111-1111-1111-1111-111111111111";
const TARGET_MEMBERSHIP = "22222222-2222-2222-2222-222222222222";
const ACTOR_MEMBERSHIP = "33333333-3333-3333-3333-333333333333";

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

  it("requires team.manage_access", () => {
    expect(canManageDossierAccessRule(actor(["team.view"]), rule)).toEqual({
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "team.manage_access",
    });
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
