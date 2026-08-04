import { createHash, randomBytes } from "node:crypto";

/**
 * Pure OpenID Connect authorization-code + PKCE protocol helpers. No network,
 * no provider-specific paths, no dependencies — endpoints come from discovery
 * (a separate infra slice) so the integration stays provider-independent.
 *
 * Out of scope here and delivered separately: OIDC discovery, the token
 * exchange, id_token signature verification against the provider JWKS, and
 * session persistence. This module covers the request construction and the
 * pure validation that guards those steps.
 */

const DEFAULT_CLOCK_SKEW_SECONDS = 60;

function base64Url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

/** A PKCE verifier/challenge pair (RFC 7636, S256). */
export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

export function deriveS256Challenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

export function createPkcePair(): PkcePair {
  const codeVerifier = base64Url(randomBytes(32));
  return { codeVerifier, codeChallenge: deriveS256Challenge(codeVerifier) };
}

export interface AuthorizationRequestInput {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
}

/**
 * The state the caller must persist (server-side, tied to the browser) until the
 * callback: `state` and `nonce` defend against CSRF and replay; `codeVerifier`
 * is exchanged for tokens at the callback.
 */
export interface AuthorizationRequest {
  url: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}

export function createAuthorizationRequest(input: AuthorizationRequestInput): AuthorizationRequest {
  const state = base64Url(randomBytes(16));
  const nonce = base64Url(randomBytes(16));
  const { codeVerifier, codeChallenge } = createPkcePair();

  const scopes = input.scopes.includes("openid") ? input.scopes : ["openid", ...input.scopes];

  const url = new URL(input.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  return { url: url.toString(), state, nonce, codeVerifier };
}

export interface CallbackParams {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

export type CallbackResult =
  | { ok: true; code: string }
  | { ok: false; reason: "PROVIDER_ERROR" | "STATE_MISMATCH" | "MISSING_CODE" };

/**
 * Validates the redirect the provider sends back. The state must match the value
 * stored when the request was created (CSRF defence) before the code is trusted.
 */
export function validateCallbackParams(
  received: CallbackParams,
  expectedState: string,
): CallbackResult {
  if (received.error) return { ok: false, reason: "PROVIDER_ERROR" };
  if (!received.state || received.state !== expectedState) {
    return { ok: false, reason: "STATE_MISMATCH" };
  }
  if (!received.code) return { ok: false, reason: "MISSING_CODE" };
  return { ok: true, code: received.code };
}

export interface IdTokenClaims {
  iss?: string;
  aud?: string | string[];
  azp?: string;
  exp?: number;
  iat?: number;
  nonce?: string;
  sub?: string;
}

export interface IdTokenExpectation {
  issuer: string;
  clientId: string;
  nonce: string;
  /** Seconds since epoch; the caller supplies the clock. */
  now: number;
  clockSkewSeconds?: number;
}

export type IdTokenValidation =
  | { ok: true; subject: string }
  | {
      ok: false;
      reason:
        | "ISSUER_MISMATCH"
        | "AUDIENCE_MISMATCH"
        | "EXPIRED"
        | "MISSING_IAT"
        | "NONCE_MISMATCH"
        | "MISSING_SUBJECT";
    };

/**
 * Validates id_token claims (RFC/OIDC core §3.1.3.7). Signature verification
 * against the provider JWKS is a separate step and MUST run before trusting
 * these claims in production.
 */
export function validateIdTokenClaims(
  claims: IdTokenClaims,
  expected: IdTokenExpectation,
): IdTokenValidation {
  const skew = expected.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS;

  if (claims.iss !== expected.issuer) return { ok: false, reason: "ISSUER_MISMATCH" };

  const audiences = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
  if (!audiences.includes(expected.clientId)) return { ok: false, reason: "AUDIENCE_MISMATCH" };
  // With multiple audiences OIDC requires azp to identify the intended client.
  if (audiences.length > 1 && claims.azp !== expected.clientId) {
    return { ok: false, reason: "AUDIENCE_MISMATCH" };
  }

  if (typeof claims.iat !== "number") return { ok: false, reason: "MISSING_IAT" };
  if (typeof claims.exp !== "number" || claims.exp + skew <= expected.now) {
    return { ok: false, reason: "EXPIRED" };
  }
  if (!claims.nonce || claims.nonce !== expected.nonce) {
    return { ok: false, reason: "NONCE_MISMATCH" };
  }
  if (!claims.sub) return { ok: false, reason: "MISSING_SUBJECT" };

  return { ok: true, subject: claims.sub };
}
