import { describe, expect, it } from "vitest";

import { buildAuthzSubject } from "./subject.js";

describe("buildAuthzSubject", () => {
  it("builds a subject from membership fields and grants", () => {
    const subject = buildAuthzSubject({
      membershipStatus: "ACTIVE",
      accessMode: "ALL_NON_RESTRICTED",
      permissions: ["dossier.view", "dossier.update"],
    });

    expect(subject.membershipStatus).toBe("ACTIVE");
    expect(subject.accessMode).toBe("ALL_NON_RESTRICTED");
    expect([...subject.permissions].sort()).toEqual(["dossier.update", "dossier.view"]);
  });

  it("drops grant names outside the current vocabulary", () => {
    const subject = buildAuthzSubject({
      membershipStatus: "ACTIVE",
      accessMode: "ASSIGNED_ONLY",
      permissions: ["dossier.view", "legacy.superpower"],
    });

    expect([...subject.permissions]).toEqual(["dossier.view"]);
  });

  it("yields an empty permission set for no grants", () => {
    const subject = buildAuthzSubject({
      membershipStatus: "SUSPENDED",
      accessMode: "NONE",
      permissions: [],
    });

    expect(subject.permissions.size).toBe(0);
  });
});
