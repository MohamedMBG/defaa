import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { provideLicenseConfig } from "./license.config.js";

afterEach(() => vi.unstubAllEnvs());
describe("licence configuration", () => {
  it("keeps enforcement off in unconfigured development", () => {
    vi.stubEnv("LICENSE_ENFORCEMENT_ENABLED", "false");
    expect(provideLicenseConfig()).toEqual({ enabled: false });
  });
  it("refuses missing and malformed public keys", () => {
    vi.stubEnv("LICENSE_ENFORCEMENT_ENABLED", "true");
    for (const key of ["", "not-a-key"]) {
      vi.stubEnv("LICENSE_PUBLIC_KEY_BASE64", key);
      expect(() => provideLicenseConfig()).toThrow();
    }
  });
  it("accepts an Ed25519 verification key", () => {
    vi.stubEnv("LICENSE_ENFORCEMENT_ENABLED", "true");
    vi.stubEnv(
      "LICENSE_PUBLIC_KEY_BASE64",
      generateKeyPairSync("ed25519")
        .publicKey.export({ type: "spki", format: "der" })
        .toString("base64"),
    );
    expect(provideLicenseConfig().enabled).toBe(true);
  });
});
