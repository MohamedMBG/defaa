import { describe, expect, it } from "vitest";
import { licenseActivationSchema, licenseClaimsSchema } from "./licensing.js";

describe("licence contracts", () => {
  it("bounds activation inputs and rejects mass assignment", () => {
    expect(licenseActivationSchema.parse({ token: " key " })).toEqual({ token: "key" });
    for (const input of [
      { token: "" },
      { token: "x".repeat(4097) },
      { token: "key", cabinetId: "another" },
      { token: "key", expiresAt: null },
    ])
      expect(licenseActivationSchema.safeParse(input).success).toBe(false);
  });
  it("compares instants correctly with fractional ISO timestamps", () => {
    const claims = {
      version: 1,
      product: "dossier-calm",
      licenseId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      cabinetId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      issuedAt: "2026-09-10T10:00:00Z",
      expiresAt: "2026-09-10T10:00:00.001Z",
    };
    expect(licenseClaimsSchema.safeParse(claims).success).toBe(true);
    expect(licenseClaimsSchema.safeParse({ ...claims, expiresAt: claims.issuedAt }).success).toBe(
      false,
    );
  });
});
