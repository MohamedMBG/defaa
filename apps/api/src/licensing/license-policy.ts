import { verify, type KeyObject } from "node:crypto";
import { licenseClaimsSchema, type LicenseClaims, type LicenseStatus } from "@defaa/contracts";

const CURRENT_PREFIX = "DEFAA1";
// Compatibility only: never issue this prefix again. A previously issued
// signature remains valid for the named cabinet until it expires.
const LEGACY_PREFIX = "MOWAKIL1";
const PRODUCT_BY_PREFIX = {
  [CURRENT_PREFIX]: "defaa",
  [LEGACY_PREFIX]: "dossier-calm",
} as const;

/** Verify the exact signed bytes before decoding claims. No client-supplied algorithm. */
export function verifyLicense(
  token: string,
  publicKey: KeyObject,
  cabinetId: string,
): LicenseClaims | null {
  if (token.length > 4096) return null;
  const parts = token.split(".");
  const [prefix, payload, signature] = parts;
  if (parts.length !== 3 || prefix === undefined || !(prefix in PRODUCT_BY_PREFIX)) return null;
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
    if (!verify(null, Buffer.from(`${prefix}.${payload}`), publicKey, bytes)) return null;
    const parsed = licenseClaimsSchema.safeParse(
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    );
    return parsed.success &&
      parsed.data.cabinetId === cabinetId &&
      parsed.data.product === PRODUCT_BY_PREFIX[prefix as keyof typeof PRODUCT_BY_PREFIX]
      ? parsed.data
      : null;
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
