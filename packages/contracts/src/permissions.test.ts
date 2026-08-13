import { describe, expect, it } from "vitest";

import {
  type AuthzSubject,
  type DossierAccessContext,
  type DossierAccessMode,
  FUNCTIONAL_PERMISSIONS,
  ROLE_PRESET_PERMISSIONS,
  canAccessDossier,
  canPerformOnDossier,
  hasPermission,
} from "./permissions.js";

function subject(overrides: Partial<AuthzSubject> = {}): AuthzSubject {
  return {
    membershipStatus: "ACTIVE",
    accessMode: "ALL_NON_RESTRICTED",
    permissions: new Set(["dossier.view"]),
    ...overrides,
  };
}

function ctx(overrides: Partial<DossierAccessContext> = {}): DossierAccessContext {
  return {
    isRestricted: false,
    isAssigned: false,
    isExplicitlyAllowed: false,
    isExplicitlyDenied: false,
    ...overrides,
  };
}

describe("role presets", () => {
  it("owner and administrator get every permission", () => {
    expect(ROLE_PRESET_PERMISSIONS.OWNER).toEqual(FUNCTIONAL_PERMISSIONS);
    expect(ROLE_PRESET_PERMISSIONS.ADMINISTRATOR).toEqual(FUNCTIONAL_PERMISSIONS);
  });

  it("custom preset is least privilege (empty)", () => {
    expect(ROLE_PRESET_PERMISSIONS.CUSTOM).toEqual([]);
  });

  it("read-only auditor gets only view permissions plus audit.view", () => {
    const grants = ROLE_PRESET_PERMISSIONS.READ_ONLY_AUDITOR;
    expect(grants).toContain("audit.view");
    expect(grants.every((p) => p === "audit.view" || p.endsWith(".view"))).toBe(true);
    expect(grants).not.toContain("dossier.update");
  });

  it("dossier.assign is held by the presets that staff files, and no other", () => {
    // An assignment widens who can open a file under ASSIGNED_ONLY, so it is not
    // implied by dossier.update — which LEGAL_ASSISTANT holds.
    for (const preset of ["OWNER", "ADMINISTRATOR", "LAWYER"] as const) {
      expect(ROLE_PRESET_PERMISSIONS[preset], preset).toContain("dossier.assign");
    }

    for (const preset of [
      "ASSOCIATE_LAWYER",
      "LEGAL_ASSISTANT",
      "SECRETARY",
      "TRAINEE",
      "FINANCE_EMPLOYEE",
      "READ_ONLY_AUDITOR",
      "CUSTOM",
    ] as const) {
      expect(ROLE_PRESET_PERMISSIONS[preset], preset).not.toContain("dossier.assign");
    }

    // The assistant preset can edit a matter but cannot staff it.
    expect(ROLE_PRESET_PERMISSIONS.LEGAL_ASSISTANT).toContain("dossier.update");
  });

  it("no preset references an unknown permission", () => {
    const known = new Set<string>(FUNCTIONAL_PERMISSIONS);
    for (const grants of Object.values(ROLE_PRESET_PERMISSIONS)) {
      for (const p of grants) expect(known.has(p)).toBe(true);
    }
  });
});

describe("hasPermission", () => {
  it("grants when active and permission present", () => {
    expect(hasPermission(subject(), "dossier.view")).toBe(true);
  });

  it("denies a permission not in the grant set", () => {
    expect(hasPermission(subject(), "dossier.archive")).toBe(false);
  });

  it("denies every permission when membership is not active", () => {
    for (const status of ["INVITED", "SUSPENDED", "DEACTIVATED"] as const) {
      const s = subject({ membershipStatus: status, permissions: new Set(["dossier.view"]) });
      expect(hasPermission(s, "dossier.view")).toBe(false);
    }
  });
});

describe("canAccessDossier — explicit deny precedence", () => {
  it("explicit deny overrides an otherwise-allowing mode", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ALL_EXCEPT_DENIED" }),
      ctx({ isExplicitlyDenied: true }),
    );
    expect(d).toEqual({ granted: false, reason: "EXPLICIT_DENY" });
  });

  it("explicit deny overrides an explicit allow", () => {
    const d = canAccessDossier(
      subject({ accessMode: "SELECTED_ONLY" }),
      ctx({ isExplicitlyAllowed: true, isExplicitlyDenied: true }),
    );
    expect(d).toEqual({ granted: false, reason: "EXPLICIT_DENY" });
  });

  it("explicit deny overrides assignment", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ASSIGNED_ONLY" }),
      ctx({ isAssigned: true, isExplicitlyDenied: true }),
    );
    expect(d).toEqual({ granted: false, reason: "EXPLICIT_DENY" });
  });
});

describe("canAccessDossier — restricted dossiers", () => {
  it("restricted requires an explicit allow even in ALL_EXCEPT_DENIED", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ALL_EXCEPT_DENIED" }),
      ctx({ isRestricted: true }),
    );
    expect(d).toEqual({ granted: false, reason: "RESTRICTED_NO_ALLOW" });
  });

  it("restricted with explicit allow is granted", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ALL_NON_RESTRICTED" }),
      ctx({ isRestricted: true, isExplicitlyAllowed: true }),
    );
    expect(d.granted).toBe(true);
  });

  it("assignment alone does not open a restricted dossier", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ASSIGNED_ONLY" }),
      ctx({ isRestricted: true, isAssigned: true }),
    );
    expect(d).toEqual({ granted: false, reason: "RESTRICTED_NO_ALLOW" });
  });

  it("owner emergency access opens a restricted dossier and is flagged for audit", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ALL_NON_RESTRICTED" }),
      ctx({ isRestricted: true, ownerEmergencyAccess: true }),
    );
    expect(d).toEqual({ granted: true, reason: "OWNER_EMERGENCY" });
  });

  it("explicit deny beats owner emergency access", () => {
    const d = canAccessDossier(
      subject({ accessMode: "ALL_EXCEPT_DENIED" }),
      ctx({ isRestricted: true, ownerEmergencyAccess: true, isExplicitlyDenied: true }),
    );
    expect(d).toEqual({ granted: false, reason: "EXPLICIT_DENY" });
  });
});

describe("canAccessDossier — access modes on non-restricted dossiers", () => {
  const cases: Array<[DossierAccessMode, Partial<DossierAccessContext>, boolean]> = [
    ["NONE", {}, false],
    ["ALL_NON_RESTRICTED", {}, true],
    ["ALL_EXCEPT_DENIED", {}, true],
    ["ASSIGNED_ONLY", {}, false],
    ["ASSIGNED_ONLY", { isAssigned: true }, true],
    ["ASSIGNED_ONLY", { isExplicitlyAllowed: true }, true],
    ["SELECTED_ONLY", {}, false],
    ["SELECTED_ONLY", { isExplicitlyAllowed: true }, true],
  ];

  it.each(cases)("mode %s with %o => granted=%s", (accessMode, over, expected) => {
    expect(canAccessDossier(subject({ accessMode }), ctx(over)).granted).toBe(expected);
  });
});

describe("canPerformOnDossier — full pipeline", () => {
  it("fails on missing functional permission before checking dossier access", () => {
    const d = canPerformOnDossier(
      subject({ permissions: new Set(["dossier.view"]) }),
      "dossier.update",
      ctx(),
    );
    expect(d).toEqual({ granted: false, reason: "MISSING_PERMISSION" });
  });

  it("fails when membership is inactive regardless of grants", () => {
    const d = canPerformOnDossier(
      subject({ membershipStatus: "SUSPENDED", permissions: new Set(["dossier.update"]) }),
      "dossier.update",
      ctx(),
    );
    expect(d).toEqual({ granted: false, reason: "MEMBERSHIP_INACTIVE" });
  });

  it("grants when permission held and dossier accessible", () => {
    const d = canPerformOnDossier(
      subject({ permissions: new Set(["dossier.update"]), accessMode: "ALL_NON_RESTRICTED" }),
      "dossier.update",
      ctx(),
    );
    expect(d.granted).toBe(true);
  });

  it("has permission but denied by restricted access => non-disclosing deny", () => {
    const d = canPerformOnDossier(
      subject({ permissions: new Set(["dossier.update"]), accessMode: "ALL_NON_RESTRICTED" }),
      "dossier.update",
      ctx({ isRestricted: true }),
    );
    expect(d).toEqual({ granted: false, reason: "RESTRICTED_NO_ALLOW" });
  });
});
