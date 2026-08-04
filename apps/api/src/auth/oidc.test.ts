import { describe, expect, it } from "vitest";

import {
  createAuthorizationRequest,
  createPkcePair,
  deriveS256Challenge,
  validateCallbackParams,
  validateIdTokenClaims,
  type IdTokenClaims,
  type IdTokenExpectation,
} from "./oidc.js";

describe("PKCE", () => {
  it("derives an S256 challenge that matches its verifier", () => {
    const { codeVerifier, codeChallenge } = createPkcePair();

    expect(codeChallenge).toBe(deriveS256Challenge(codeVerifier));
    expect(codeChallenge).toMatch(/^[A-Za-z0-9_-]+$/); // base64url, no padding
  });

  it("produces a fresh verifier each call", () => {
    expect(createPkcePair().codeVerifier).not.toBe(createPkcePair().codeVerifier);
  });
});

describe("createAuthorizationRequest", () => {
  const input = {
    authorizationEndpoint: "https://idp.test/authorize",
    clientId: "dossier-calm",
    redirectUri: "https://app.test/auth/callback",
    scopes: ["profile", "email"],
  };

  it("builds an authorization-code + S256 PKCE URL", () => {
    const request = createAuthorizationRequest(input);
    const url = new URL(request.url);

    expect(url.origin + url.pathname).toBe("https://idp.test/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("dossier-calm");
    expect(url.searchParams.get("redirect_uri")).toBe(input.redirectUri);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe(request.state);
    expect(url.searchParams.get("nonce")).toBe(request.nonce);
    expect(url.searchParams.get("code_challenge")).toBe(deriveS256Challenge(request.codeVerifier));
  });

  it("always requests the openid scope", () => {
    const url = new URL(createAuthorizationRequest(input).url);
    expect(url.searchParams.get("scope")).toBe("openid profile email");
  });

  it("does not duplicate openid when already present", () => {
    const url = new URL(createAuthorizationRequest({ ...input, scopes: ["openid", "email"] }).url);
    expect(url.searchParams.get("scope")).toBe("openid email");
  });
});

describe("validateCallbackParams", () => {
  it("accepts a matching state and returns the code", () => {
    expect(validateCallbackParams({ code: "abc", state: "s1" }, "s1")).toEqual({
      ok: true,
      code: "abc",
    });
  });

  it("rejects a provider error", () => {
    expect(validateCallbackParams({ error: "access_denied", state: "s1" }, "s1")).toEqual({
      ok: false,
      reason: "PROVIDER_ERROR",
    });
  });

  it("rejects a mismatched or missing state (CSRF)", () => {
    expect(validateCallbackParams({ code: "abc", state: "other" }, "s1").ok).toBe(false);
    expect(validateCallbackParams({ code: "abc" }, "s1")).toEqual({
      ok: false,
      reason: "STATE_MISMATCH",
    });
  });

  it("rejects a missing code", () => {
    expect(validateCallbackParams({ state: "s1" }, "s1")).toEqual({
      ok: false,
      reason: "MISSING_CODE",
    });
  });
});

describe("validateIdTokenClaims", () => {
  const now = 1_000_000;
  const base: IdTokenExpectation = {
    issuer: "https://idp.test",
    clientId: "dossier-calm",
    nonce: "n1",
    now,
  };
  const validClaims: IdTokenClaims = {
    iss: "https://idp.test",
    aud: "dossier-calm",
    exp: now + 300,
    iat: now - 5,
    nonce: "n1",
    sub: "user-123",
  };

  it("accepts valid claims and returns the subject", () => {
    expect(validateIdTokenClaims(validClaims, base)).toEqual({ ok: true, subject: "user-123" });
  });

  it("rejects an issuer mismatch", () => {
    expect(validateIdTokenClaims({ ...validClaims, iss: "https://evil.test" }, base).ok).toBe(
      false,
    );
  });

  it("rejects when the client is not in the audience", () => {
    expect(validateIdTokenClaims({ ...validClaims, aud: "someone-else" }, base)).toEqual({
      ok: false,
      reason: "AUDIENCE_MISMATCH",
    });
  });

  it("requires azp to match with multiple audiences", () => {
    const multi = { ...validClaims, aud: ["dossier-calm", "other"], azp: "other" };
    expect(validateIdTokenClaims(multi, base).ok).toBe(false);
    expect(validateIdTokenClaims({ ...multi, azp: "dossier-calm" }, base).ok).toBe(true);
  });

  it("rejects an expired token beyond the clock skew", () => {
    expect(validateIdTokenClaims({ ...validClaims, exp: now - 120 }, base)).toEqual({
      ok: false,
      reason: "EXPIRED",
    });
  });

  it("tolerates a token just expired within the clock skew", () => {
    expect(validateIdTokenClaims({ ...validClaims, exp: now - 30 }, base).ok).toBe(true);
  });

  it("rejects a nonce mismatch (replay)", () => {
    expect(validateIdTokenClaims({ ...validClaims, nonce: "other" }, base)).toEqual({
      ok: false,
      reason: "NONCE_MISMATCH",
    });
  });

  it("rejects missing iat or subject", () => {
    expect(validateIdTokenClaims({ ...validClaims, iat: undefined }, base).ok).toBe(false);
    expect(validateIdTokenClaims({ ...validClaims, sub: undefined }, base).ok).toBe(false);
  });
});
