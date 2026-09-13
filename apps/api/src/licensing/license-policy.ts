import { verify, type KeyObject } from "node:crypto";
import {
  licenseClaimsSchema,
  type LicenseClaims,
  type LicenseStatus,
} from "@dossier-calm/contracts";

const PREFIX = "MOWAKIL1";

/** Verify the exact signed bytes before decoding claims. No client-supplied algorithm. */
export function verifyLicense(
  token: string,
  publicKey: KeyObject,
  cabinetId: string,
): LicenseClaims | null {
  if (token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, payload, signature] = parts;
  if (
    !payload ||
    !signature ||
    !/^[A-Za-z0-9_-]+$/.test(payload) ||
    !/^[A-Za-z0-9_-]+$/.test(signature)
  )
    return null;
  try {
    const bytes = Buffer.from(signature, "base64url");
    if (bytes.length !== 64 || bytes.toString("base64url") !== signature) return null;
    if (!verify(null, Buffer.from(`${PREFIX}.${payload}`), publicKey, bytes)) return null;
    const parsed = licenseClaimsSchema.safeParse(
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    );
    return parsed.success && parsed.data.cabinetId === cabinetId ? parsed.data : null;
  } catch {
    return null;
  }
}

export function licenseStatus(cabinetId: string, claims: LicenseClaims, now: Date): LicenseStatus {
  const remaining =
    claims.expiresAt === null ? Infinity : Date.parse(claims.expiresAt) - now.getTime();
  const status =
    Date.parse(claims.issuedAt) > now.getTime()
      ? "INVALID"
      : remaining <= 0
        ? "EXPIRED"
        : remaining <= 30 * 86400_000
          ? "EXPIRING"
          : "ACTIVE";
  return {
    cabinetId,
    status,
    licenseId: claims.licenseId,
    expiresAt: claims.expiresAt,
    canWrite: status === "ACTIVE" || status === "EXPIRING",
  };
}
