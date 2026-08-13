/**
 * `?auth_error=<reason>` values the API's OIDC callback redirects with
 * (`AuthController.callback`, `AuthService.completeLogin`, `oidc.ts`). Kept
 * in sync with those reason strings by hand — there is no shared contracts
 * package for them since they never cross into a JSON response body.
 */
const KNOWN_AUTH_ERRORS: ReadonlySet<string> = new Set([
  "DISABLED",
  "NO_AUTH_REQUEST",
  "AUTH_REQUEST_INVALID",
  "PROVIDER_ERROR",
  "STATE_MISMATCH",
  "MISSING_CODE",
  "ISSUER_MISMATCH",
  "AUDIENCE_MISMATCH",
  "MISSING_IAT",
  "EXPIRED",
  "NONCE_MISMATCH",
  "MISSING_SUBJECT",
  "SIGNATURE_INVALID",
  "CLAIMS_INVALID",
  "NO_ACTIVE_MEMBERSHIP",
]);

export type AuthErrorMessageKey =
  | "auth.error.providerError"
  | "auth.error.noMembership"
  | "auth.error.loginFailed"
  | "auth.error.unknown";

const KEY_BY_REASON: Record<string, AuthErrorMessageKey> = {
  PROVIDER_ERROR: "auth.error.providerError",
  NO_ACTIVE_MEMBERSHIP: "auth.error.noMembership",
  DISABLED: "auth.error.loginFailed",
  NO_AUTH_REQUEST: "auth.error.loginFailed",
  AUTH_REQUEST_INVALID: "auth.error.loginFailed",
  STATE_MISMATCH: "auth.error.loginFailed",
  MISSING_CODE: "auth.error.loginFailed",
  ISSUER_MISMATCH: "auth.error.loginFailed",
  AUDIENCE_MISMATCH: "auth.error.loginFailed",
  MISSING_IAT: "auth.error.loginFailed",
  EXPIRED: "auth.error.loginFailed",
  NONCE_MISMATCH: "auth.error.loginFailed",
  MISSING_SUBJECT: "auth.error.loginFailed",
  SIGNATURE_INVALID: "auth.error.loginFailed",
  CLAIMS_INVALID: "auth.error.loginFailed",
};

/**
 * Maps a raw `auth_error` query value to an i18n key. Never returns or
 * echoes the raw value — an unrecognized value (tampered, stale from a
 * previous deploy) maps to the same generic key as any other unknown input.
 */
export function authErrorMessageKey(raw: string | null): AuthErrorMessageKey | null {
  if (!raw) return null;
  if (!KNOWN_AUTH_ERRORS.has(raw)) return "auth.error.unknown";
  return KEY_BY_REASON[raw] ?? "auth.error.unknown";
}
