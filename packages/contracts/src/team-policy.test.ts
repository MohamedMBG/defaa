import { describe, expect, it } from "vitest";

import {
  type FunctionalPermission,
  type TeamPolicySubject,
  canAdministerMembershipUpdate,
  membershipAdminUpdateSchema,
} from "./index.js";

function actor(overrides: Partial<TeamPolicySubject> = {}): TeamPolicySubject {
  return {
    membershipId: "actor-membership",
    membershipStatus: "ACTIVE",
    rolePreset: "ADMINISTRATOR",
    accessMode: "ALL_EXCEPT_DENIED",
    permissions: new Set<FunctionalPermission>([
      "team.manage_roles",
      "team.manage_access",
      "cabinet.manage",
      "dossier.view",
    ]),
    ...overrides,
  };
}

const target = {
  membershipId: "target-membership",
  status: "ACTIVE" as const,
};

describe("membershipAdminUpdateSchema", () => {
  it("accepts only administrable membership fields", () => {
    const parsed = membershipAdminUpdateSchema.parse({
      rolePreset: "LEGAL_ASSISTANT",
      permissions: ["client.view", "dossier.view"],
      accessMode: "ASSIGNED_ONLY",
      status: "SUSPENDED",
      language: "ar",
    });

    expect(parsed).toEqual({
      rolePreset: "LEGAL_ASSISTANT",
      permissions: ["client.view", "dossier.view"],
      accessMode: "ASSIGNED_ONLY",
      status: "SUSPENDED",
      language: "ar",
    });
  });

  it("rejects mass-assignment fields", () => {
    const parsed = membershipAdminUpdateSchema.safeParse({
      userId: "other-user",
      cabinetId: "other-cabinet",
      accessVersion: 99,
      permissions: ["dossier.view"],
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects empty updates and invitation status assignment", () => {
    expect(membershipAdminUpdateSchema.safeParse({}).success).toBe(false);
    expect(membershipAdminUpdateSchema.safeParse({ status: "INVITED" }).success).toBe(false);
  });
});

describe("canAdministerMembershipUpdate", () => {
  it("allows an authorized actor to update another membership", () => {
    const decision = canAdministerMembershipUpdate(actor(), target, {
      rolePreset: "LEGAL_ASSISTANT",
      permissions: ["client.view", "dossier.view"],
      accessMode: "ASSIGNED_ONLY",
    });

    expect(decision).toEqual({ granted: true, reason: "ALLOWED" });
  });

  it("denies inactive actors", () => {
    const decision = canAdministerMembershipUpdate(
      actor({ membershipStatus: "SUSPENDED" }),
      target,
      { accessMode: "NONE" },
    );

    expect(decision).toEqual({ granted: false, reason: "MEMBERSHIP_INACTIVE" });
  });

  it("denies changes to deactivated memberships", () => {
    const decision = canAdministerMembershipUpdate(
      actor(),
      { ...target, status: "DEACTIVATED" },
      { accessMode: "NONE" },
    );

    expect(decision).toEqual({ granted: false, reason: "TARGET_INACTIVE" });
  });

  it("denies self-modification of security-sensitive fields", () => {
    const decision = canAdministerMembershipUpdate(
      actor(),
      { membershipId: "actor-membership", status: "ACTIVE" },
      { permissions: ["cabinet.manage"] },
    );

    expect(decision).toEqual({ granted: false, reason: "SELF_MODIFICATION_FORBIDDEN" });
  });

  it("requires team.manage_roles for role and permission changes", () => {
    const decision = canAdministerMembershipUpdate(
      actor({ permissions: new Set<FunctionalPermission>(["team.manage_access"]) }),
      target,
      { rolePreset: "LAWYER" },
    );

    expect(decision).toEqual({
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "team.manage_roles",
    });
  });

  it("requires team.manage_access for access, status, and language changes", () => {
    const decision = canAdministerMembershipUpdate(
      actor({ permissions: new Set<FunctionalPermission>(["team.manage_roles"]) }),
      target,
      { status: "SUSPENDED" },
    );

    expect(decision).toEqual({
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "team.manage_access",
    });
  });

  it("requires cabinet.manage to assign the owner preset", () => {
    const decision = canAdministerMembershipUpdate(
      actor({ permissions: new Set<FunctionalPermission>(["team.manage_roles"]) }),
      target,
      { rolePreset: "OWNER" },
    );

    expect(decision).toEqual({
      granted: false,
      reason: "OWNER_ROLE_REQUIRES_CABINET_MANAGE",
    });
  });

  it("prevents granting permissions the actor does not hold unless cabinet.manage is held", () => {
    const decision = canAdministerMembershipUpdate(
      actor({
        permissions: new Set<FunctionalPermission>(["team.manage_roles", "dossier.view"]),
      }),
      target,
      { permissions: ["dossier.view", "dossier.archive"] },
    );

    expect(decision).toEqual({
      granted: false,
      reason: "CANNOT_GRANT_UNHELD_PERMISSION",
    });
  });
});
