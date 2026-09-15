import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { LicenseClaims } from "@defaa/contracts";
import { licenseStatus, verifyLicense } from "./license-policy.js";

const keys = generateKeyPairSync("ed25519");
const cabinetId = randomUUID();
const now = new Date("2026-09-10T10:00:00.000Z");
const claims: LicenseClaims = {
  version: 1,
  product: "defaa",
  licenseId: randomUUID(),
  cabinetId,
  issuedAt: "2026-09-01T00:00:00.000Z",
  expiresAt: "2027-09-01T00:00:00.000Z",
};
function token(input: unknown = claims, prefix = "DEFAA1") {
  const body = `${prefix}.${Buffer.from(JSON.stringify(input)).toString("base64url")}`;
  return `${body}.${sign(null, Buffer.from(body), keys.privateKey).toString("base64url")}`;
}

describe("signed cabinet licensing", () => {
  it("verifies an authentic licence only for its cabinet and issuer", () => {
    expect(verifyLicense(token(), keys.publicKey, cabinetId)).toEqual(claims);
    expect(verifyLicense(token(), keys.publicKey, randomUUID())).toBeNull();
    expect(verifyLicense(token(), generateKeyPairSync("ed25519").publicKey, cabinetId)).toBeNull();
  });
  it("continues to verify valid licences issued before the DEFAA rebrand", () => {
    const legacyClaims = { ...claims, product: "dossier-calm" as const };
    expect(verifyLicense(token(legacyClaims, "MOWAKIL1"), keys.publicKey, cabinetId)).toEqual(
      legacyClaims,
    );
    expect(verifyLicense(token(legacyClaims, "DEFAA1"), keys.publicKey, cabinetId)).toBeNull();
  });
  it("rejects altered payloads and malformed or oversized keys", () => {
    const parts = token().split(".");
    parts[1] = Buffer.from(JSON.stringify({ ...claims, expiresAt: null })).toString("base64url");
    for (const value of [
      parts.join("."),
      "",
      "DEFAA1.e30.invalid",
      token() + ".extra",
      "a".repeat(4097),
    ])
      expect(verifyLicense(value, keys.publicKey, cabinetId)).toBeNull();
  });
  it("rejects unexpected products, versions and mass-assigned fields even if signed", () => {
    for (const change of [
      { product: "other" },
      { version: 2 },
      { admin: true },
      { expiresAt: claims.issuedAt },
      { issuedAt: "invalid" },
    ])
      expect(verifyLicense(token({ ...claims, ...change }), keys.publicKey, cabinetId)).toBeNull();
  });
  it("preserves permanent validity and expires at the exact UTC instant", () => {
    expect(licenseStatus(cabinetId, claims, now)).toMatchObject({
      status: "ACTIVE",
      canWrite: true,
    });
    expect(licenseStatus(cabinetId, { ...claims, expiresAt: null }, now)).toMatchObject({
      status: "ACTIVE",
      canWrite: true,
    });
    expect(
      licenseStatus(cabinetId, { ...claims, expiresAt: now.toISOString() }, now),
    ).toMatchObject({ status: "EXPIRED", canWrite: false });
    expect(
      licenseStatus(
        cabinetId,
        { ...claims, expiresAt: new Date(now.getTime() + 1).toISOString() },
        now,
      ),
    ).toMatchObject({ status: "EXPIRING", canWrite: true });
  });
  it("warns thirty days before expiry and refuses future-issued licences", () => {
    const expiry = new Date(now.getTime() + 30 * 86400_000).toISOString();
    expect(licenseStatus(cabinetId, { ...claims, expiresAt: expiry }, now).status).toBe("EXPIRING");
    expect(
      licenseStatus(
        cabinetId,
        { ...claims, issuedAt: new Date(now.getTime() + 1).toISOString() },
        now,
      ),
    ).toMatchObject({ status: "INVALID", canWrite: false });
  });
});
