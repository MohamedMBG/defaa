import type { AuthSessionConfig } from "@dossier-calm/config";
import { generateKeyPair, type JWTVerifyGetKey, SignJWT } from "jose";
import { describe, expect, it } from "vitest";

import { OidcClient } from "./oidc-client.js";

type EnabledConfig = Extract<AuthSessionConfig, { enabled: true }>;

const ISSUER = "https://idp.test/realms/dossier";
const CLIENT_ID = "dossier-calm";

const config: EnabledConfig = {
  enabled: true,
  appBaseUrl: "https://app.test",
  issuerUrl: ISSUER,
  clientId: CLIENT_ID,
  clientSecret: "client-secret",
  scopes: ["openid", "email"],
  sessionSecret: "test-session-secret-at-least-32-chars-long",
  cookie: { name: "sid", secure: false, sameSite: "lax", ttlSeconds: 3600 },
};

const DISCOVERY = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`,
  token_endpoint: `${ISSUER}/protocol/openid-connect/token`,
  jwks_uri: `${ISSUER}/protocol/openid-connect/certs`,
};

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

/** Fetch stub: discovery doc for well-known, token doc for the token endpoint. */
function fetchStub(tokenBody: unknown): typeof fetch {
  return (async (input: string | URL) => {
    const url = input.toString();
    if (url.includes(".well-known")) return jsonResponse(DISCOVERY);
    if (url.includes("/token")) return jsonResponse(tokenBody);
    throw new Error(`unexpected fetch: ${url}`);
  }) as unknown as typeof fetch;
}

async function signIdToken(
  privateKey: CryptoKey,
  claims: { nonce: string; email?: string },
): Promise<string> {
  return new SignJWT({ nonce: claims.nonce, email: claims.email })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(ISSUER)
    .setAudience(CLIENT_ID)
    .setSubject("user-1")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

describe("OidcClient", () => {
  it("builds a login request from the discovered authorization endpoint", async () => {
    const client = new OidcClient(config, { fetchImpl: fetchStub({}) });
    const request = await client.createLoginRequest("https://app.test/auth/callback");

    expect(request.url).toContain(`${ISSUER}/protocol/openid-connect/auth`);
    expect(request.url).toContain("code_challenge_method=S256");
    expect(request.state).toBeTruthy();
    expect(request.codeVerifier).toBeTruthy();
  });

  it("exchanges a code for an id_token", async () => {
    const client = new OidcClient(config, { fetchImpl: fetchStub({ id_token: "the-id-token" }) });
    const result = await client.exchangeCode({
      code: "abc",
      codeVerifier: "verifier",
      redirectUri: "https://app.test/auth/callback",
    });

    expect(result.idToken).toBe("the-id-token");
  });

  it("verifies a well-formed id_token and returns the identity", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const idToken = await signIdToken(privateKey, { nonce: "n1", email: "a@x.test" });

    const client = new OidcClient(config, {
      fetchImpl: fetchStub({}),
      getKey: (async () => publicKey) as unknown as JWTVerifyGetKey,
    });
    const result = await client.verifyIdToken(idToken, "n1");

    expect(result).toEqual({
      ok: true,
      identity: { subject: "user-1", email: "a@x.test", name: undefined },
    });
  });

  it("rejects an id_token with a mismatched nonce", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const idToken = await signIdToken(privateKey, { nonce: "n1" });

    const client = new OidcClient(config, {
      fetchImpl: fetchStub({}),
      getKey: (async () => publicKey) as unknown as JWTVerifyGetKey,
    });

    expect(await client.verifyIdToken(idToken, "other-nonce")).toEqual({
      ok: false,
      reason: "CLAIMS_INVALID",
    });
  });

  it("rejects an id_token signed by the wrong key", async () => {
    const attacker = await generateKeyPair("RS256");
    const trusted = await generateKeyPair("RS256");
    const idToken = await signIdToken(attacker.privateKey, { nonce: "n1" });

    const client = new OidcClient(config, {
      fetchImpl: fetchStub({}),
      getKey: (async () => trusted.publicKey) as unknown as JWTVerifyGetKey,
    });

    expect(await client.verifyIdToken(idToken, "n1")).toEqual({
      ok: false,
      reason: "SIGNATURE_INVALID",
    });
  });
});
