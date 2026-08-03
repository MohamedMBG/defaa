import { describe, expect, it } from "vitest";

import {
  type AuthzSubject,
  type FunctionalPermission,
  ROLE_PRESET_PERMISSIONS,
  canAcceptInvitation,
  canInviteMembership,
  invitationCreateSchema,
  resolveInvitedPermissions,
} from "./index.js";

function actor(
  permissions: FunctionalPermission[],
  overrides: Partial<AuthzSubject> = {},
): AuthzSubject {
  return {
    membershipStatus: "ACTIVE",
    accessMode: "ALL_EXCEPT_DENIED",
    permissions: new Set<FunctionalPermission>(permissions),
    ...overrides,
  };
}

describe("invitationCreateSchema", () => {
  it("applies defaults and accepts only invitation fields", () => {
    const parsed = invitationCreateSchema.parse({
      email: "assistant@example.test",
      rolePreset: "LEGAL_ASSISTANT",
    });

    expect(parsed).toEqual({
      email: "assistant@example.test",
      rolePreset: "LEGAL_ASSISTANT",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
    });
  });

  it("rejects mass-assignment and invalid emails", () => {
    expect(
      invitationCreateSchema.safeParse({
        email: "not-an-email",
        rolePreset: "SECRETARY",
      }).success,
    ).toBe(false);

    expect(
      invitationCreateSchema.safeParse({
        email: "x@example.test",
        rolePreset: "SECRETARY",
        cabinetId: "other-cabinet",
        status: "ACTIVE",
      }).success,
    ).toBe(false);
  });
});

describe("resolveInvitedPermissions", () => {
  it("seeds from the preset by default", () => {
    const grants = resolveInvitedPermissions({
      email: "x@example.test",
      rolePreset: "SECRETARY",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
    });

    expect(new Set(grants)).toEqual(new Set(ROLE_PRESET_PERMISSIONS.SECRETARY));
  });

  it("prefers explicit permissions and deduplicates", () => {
    const grants = resolveInvitedPermissions({
      email: "x@example.test",
      rolePreset: "CUSTOM",
      accessMode: "ASSIGNED_ONLY",
      language: "fr",
      permissions: ["dossier.view", "dossier.view", "client.view"],
    });

    expect(grants).toEqual(["dossier.view", "client.view"]);
  });
});

describe("canInviteMembership", () => {
  const invite = invitationCreateSchema.parse({
    email: "assistant@example.test",
    rolePreset: "SECRETARY",
  });

  it("allows an active actor holding team.invite plus the seeded grants", () => {
    const grantor = actor(["team.invite", ...ROLE_PRESET_PERMISSIONS.SECRETARY]);
    expect(canInviteMembership(grantor, invite)).toEqual({ granted: true, reason: "ALLOWED" });
  });

  it("lets cabinet.manage holders invite any preset without holding every grant", () => {
    const owner = actor(["team.invite", "cabinet.manage"]);
    const adminInvite = invitationCreateSchema.parse({
      email: "admin@example.test",
      rolePreset: "ADMINISTRATOR",
    });
    expect(canInviteMembership(owner, adminInvite)).toEqual({ granted: true, reason: "ALLOWED" });
  });

  it("denies inactive actors", () => {
    const grantor = actor(["team.invite"], { membershipStatus: "SUSPENDED" });
    expect(canInviteMembership(grantor, invite)).toEqual({
      granted: false,
      reason: "MEMBERSHIP_INACTIVE",
    });
  });

  it("requires team.invite", () => {
    const grantor = actor(["team.view"]);
    expect(canInviteMembership(grantor, invite)).toEqual({
      granted: false,
      reason: "MISSING_PERMISSION",
      missingPermission: "team.invite",
    });
  });

  it("requires cabinet.manage to invite an owner", () => {
    const grantor = actor(["team.invite", ...ROLE_PRESET_PERMISSIONS.OWNER]);
    const ownerInvite = invitationCreateSchema.parse({
      email: "owner@example.test",
      rolePreset: "OWNER",
    });
    // Even holding every functional permission, OWNER needs cabinet.manage gate.
    expect(canInviteMembership(actor(["team.invite"]), ownerInvite)).toEqual({
      granted: false,
      reason: "OWNER_ROLE_REQUIRES_CABINET_MANAGE",
    });
    expect(grantor.permissions.has("cabinet.manage")).toBe(true);
  });

  it("blocks seeding a permission the actor does not hold", () => {
    const grantor = actor(["team.invite", "client.view"]);
    const escalating = invitationCreateSchema.parse({
      email: "x@example.test",
      rolePreset: "CUSTOM",
      permissions: ["client.view", "dossier.archive"],
    });
    expect(canInviteMembership(grantor, escalating)).toEqual({
      granted: false,
      reason: "CANNOT_GRANT_UNHELD_PERMISSION",
      missingPermission: "dossier.archive",
    });
  });
});

describe("canAcceptInvitation", () => {
  it("allows the invited identity to accept", () => {
    expect(canAcceptInvitation("INVITED", "New@Example.test", "new@example.test ")).toEqual({
      granted: true,
    });
  });

  it("rejects non-invited memberships", () => {
    expect(canAcceptInvitation("ACTIVE", "a@example.test", "a@example.test")).toEqual({
      granted: false,
      reason: "NOT_INVITED",
    });
  });

  it("rejects a mismatched identity", () => {
    expect(canAcceptInvitation("INVITED", "a@example.test", "b@example.test")).toEqual({
      granted: false,
      reason: "IDENTITY_MISMATCH",
    });
  });
});
