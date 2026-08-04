import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Generic HMAC-signed JSON cookie value. Used for short-lived state that must
 * survive a browser round-trip without a server-side record — currently the
 * OIDC auth-request (state/nonce/PKCE verifier) between the login redirect and
 * the callback. The session cookie has its own typed module; this is for
 * transient payloads. Callers embed and check their own expiry.
 */

function base64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signCookiePayload(payload: unknown, secret: string): string {
  const body = base64Url(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

export function readCookiePayload<T>(token: string, secret: string): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [body, mac] = parts;
  const expected = sign(body, secret);
  const macBuffer = Buffer.from(mac, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (macBuffer.length !== expectedBuffer.length) return null;
  if (!timingSafeEqual(macBuffer, expectedBuffer)) return null;

  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}
