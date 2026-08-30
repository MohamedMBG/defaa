import type { AuthSessionConfig } from "@dossier-calm/config";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

import {
  type AuthorizationRequest,
  createAuthorizationRequest,
  type IdTokenClaims,
  validateIdTokenClaims,
} from "./oidc.js";

type EnabledAuthConfig = Extract<AuthSessionConfig, { enabled: true }> & {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
};

export interface OidcDiscovery {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
}

export interface OidcIdentity {
  subject: string;
  email?: string;
  name?: string;
}

export type IdTokenResult =
  | { ok: true; identity: OidcIdentity }
  | { ok: false; reason: "SIGNATURE_INVALID" | "CLAIMS_INVALID" };

interface OidcClientDeps {
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Injectable key resolver for tests; defaults to a remote JWKS from discovery. */
  getKey?: JWTVerifyGetKey;
  /** Seconds since epoch; defaults to the real clock. */
  now?: () => number;
}

/**
 * OpenID Connect client: discovery, authorization-code exchange, and id_token
 * verification against the provider JWKS (via `jose`). The pure request building
 * and claim validation live in `oidc.ts`; this adds the network and signature
 * steps. HTTP dependencies are injectable so the flow is testable offline.
 */
export class OidcClient {
  private readonly config: EnabledAuthConfig;
  private discovery?: OidcDiscovery;
  private jwks?: JWTVerifyGetKey;
  private readonly fetchImpl: typeof fetch;
  private readonly injectedKey?: JWTVerifyGetKey;
  private readonly now: () => number;

  constructor(config: AuthSessionConfig, deps: OidcClientDeps = {}) {
    this.config = config as EnabledAuthConfig;
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.injectedKey = deps.getKey;
    this.now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  }

  async discover(): Promise<OidcDiscovery> {
    if (this.discovery) return this.discovery;

    const url = new URL(".well-known/openid-configuration", `${this.config.issuerUrl}/`);
    const response = await this.fetchImpl(url.toString());
    if (!response.ok) {
      throw new Error(`OIDC discovery failed: ${response.status}`);
    }

    const doc = (await response.json()) as Record<string, unknown>;
    const discovery: OidcDiscovery = {
      issuer: String(doc.issuer),
      authorizationEndpoint: String(doc.authorization_endpoint),
      tokenEndpoint: String(doc.token_endpoint),
      jwksUri: String(doc.jwks_uri),
    };
    this.discovery = discovery;
    return discovery;
  }

  async createLoginRequest(redirectUri: string): Promise<AuthorizationRequest> {
    const discovery = await this.discover();
    return createAuthorizationRequest({
      authorizationEndpoint: discovery.authorizationEndpoint,
      clientId: this.config.clientId,
      redirectUri,
      scopes: this.config.scopes,
    });
  }

  /** Exchanges an authorization code (with its PKCE verifier) for tokens. */
  async exchangeCode(input: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<{ idToken: string }> {
    const discovery = await this.discover();

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      code_verifier: input.codeVerifier,
    });

    const response = await this.fetchImpl(discovery.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!response.ok) {
      throw new Error(`OIDC token exchange failed: ${response.status}`);
    }

    const token = (await response.json()) as { id_token?: string };
    if (!token.id_token) throw new Error("OIDC token response missing id_token");
    return { idToken: token.id_token };
  }

  /**
   * Verifies the id_token signature against the provider JWKS, then its claims
   * (issuer, audience, expiry, and the request `nonce` for replay protection).
   */
  async verifyIdToken(idToken: string, nonce: string): Promise<IdTokenResult> {
    const discovery = await this.discover();
    const getKey = this.injectedKey ?? this.resolveJwks(discovery.jwksUri);

    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(idToken, getKey, {
        issuer: discovery.issuer,
        audience: this.config.clientId,
      }));
    } catch {
      return { ok: false, reason: "SIGNATURE_INVALID" };
    }

    const claims = validateIdTokenClaims(payload as IdTokenClaims, {
      issuer: discovery.issuer,
      clientId: this.config.clientId,
      nonce,
      now: this.now(),
    });
    if (!claims.ok) return { ok: false, reason: "CLAIMS_INVALID" };

    return {
      ok: true,
      identity: {
        subject: claims.subject,
        email: typeof payload.email === "string" ? payload.email : undefined,
        name: typeof payload.name === "string" ? payload.name : undefined,
      },
    };
  }

  private resolveJwks(jwksUri: string): JWTVerifyGetKey {
    this.jwks ??= createRemoteJWKSet(new URL(jwksUri));
    return this.jwks;
  }
}
