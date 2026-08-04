import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless signing for the session cookie. The cookie carries only an opaque
 * session id and its expiry, HMAC-signed with `SESSION_SECRET`; the authoritative
 * session record (user, membership, revocation) lives in the database. Signing
 * lets the middleware reject a tampered or expired cookie before any database
 * lookup. The cookie value is never trusted for identity beyond the session id
 * it names.
 */

export interface SessionCookiePayload {
  /** Opaque session id (a database Session row). */
  sid: string;
  /** Absolute expiry, seconds since epoch. */
  exp: number;
}

function base64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function createSessionToken(payload: SessionCookiePayload, secret: string): string {
  const body = base64Url(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

/**
 * Verifies signature then expiry. Returns the payload only for an authentic,
 * unexpired cookie; any tampering, malformed input, or expiry yields null so the
 * caller treats the request as unauthenticated. `now` is seconds since epoch,
 * supplied by the caller.
 */
export function readSessionToken(
  token: string,
  secret: string,
  now: number,
): SessionCookiePayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [body, mac] = parts;
  const expected = sign(body, secret);

  const macBuffer = Buffer.from(mac, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (macBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(macBuffer, expectedBuffer)) return null;

  let payload: SessionCookiePayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (typeof payload?.sid !== "string" || typeof payload?.exp !== "number") return null;
  if (payload.exp <= now) return null;

  return payload;
}
