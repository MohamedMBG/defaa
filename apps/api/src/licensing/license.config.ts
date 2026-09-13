import { createPublicKey, type KeyObject } from "node:crypto";
import { validateRuntimeEnv } from "@dossier-calm/config";

export const LICENSE_CONFIG = "LICENSE_CONFIG";
export type LicenseConfig = { enabled: false } | { enabled: true; publicKey: KeyObject };

export function provideLicenseConfig(): LicenseConfig {
  const env = validateRuntimeEnv();
  if (!env.LICENSE_ENFORCEMENT_ENABLED) return { enabled: false };
  try {
    const publicKey = createPublicKey({
      key: Buffer.from(env.LICENSE_PUBLIC_KEY_BASE64!, "base64"),
      format: "der",
      type: "spki",
    });
    if (publicKey.asymmetricKeyType !== "ed25519") throw new Error();
    return { enabled: true, publicKey };
  } catch {
    throw new Error("LICENSE_PUBLIC_KEY_BASE64 must contain an Ed25519 SPKI public key");
  }
}
