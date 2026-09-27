import type { AuthSessionConfig } from "@defaa/config";
import { describe, expect, it, vi } from "vitest";

import { AUTH_REQUEST_COOKIE, AuthService } from "./auth.service.js";
import type { OidcClient } from "./oidc-client.js";
import type { PrismaService } from "../prisma.service.js";
import type { InvitationService } from "../team/invitation.service.js";
import { readSessionToken } from "./session-cookie.js";
import { readCookiePayload, signCookiePayload } from "./signed-cookie.js";
import type { SessionService } from "./session.service.js";

void AUTH_REQUEST_COOKIE;

const SECRET = "test-session-secret-at-least-32-chars-long";
const NOW = 1_000_000;

const config: AuthSessionConfig = {
  enabled: true,
  appBaseUrl: "https://app.test",
  issuerUrl: "https://idp.test",
  clientId: "defaa",
  clientSecret: "secret",
  scopes: ["openid"],
  sessionSecret: SECRET,
  cookie: { name: "sid", secure: false, sameSite: "lax", ttlSeconds: 3600 },
};

function authRequestToken(overrides: Record<string, unknown> = {}): string {
  return signCookiePayload(
    {
      state: "st",
      nonce: "no",
      codeVerifier: "cv",
      redirectUri: "https://app.test/api/v1/auth/callback",
      exp: NOW + 600,
      ...overrides,
    },
    SECRET,
  );
}

function oidcStub(overrides: Partial<OidcClient> = {}): OidcClient {
  return {
    createLoginRequest: vi.fn(async () => ({
      url: "https://idp.test/auth?x=1",
      state: "st",
      nonce: "no",
      codeVerifier: "cv",
    })),
    exchangeCode: vi.fn(async () => ({ idToken: "tok" })),
    verifyIdToken: vi.fn(async () => ({
      ok: true as const,
      identity: { subject: "u1", email: "a@x.test" },
    })),
    ...overrides,
  } as unknown as OidcClient;
}

function prismaStub(membership: { id: string; cabinetId: string } | null): PrismaService {
  // The OIDC callback reads identity and membership before a cabinet is known,
  // so both go through `withAuthBootstrap`.
  return {
    withAuthBootstrap: async (work: (tx: unknown) => Promise<unknown>) =>
      work({
        user: { upsert: vi.fn(async () => ({ id: "user-1" })) },
        membership: { findFirst: vi.fn(async () => membership) },
      }),
  } as unknown as PrismaService;
}

function sessionsStub(revoke = vi.fn()): SessionService {
  return {
    create: vi.fn(async () => ({ id: "s1", expiresAt: new Date((NOW + 3600) * 1000) })),
    revoke,
  } as unknown as SessionService;
}

function invitationsStub(
  membership: { id: string; cabinetId: string } | null = null,
): InvitationService {
  return { acceptForLogin: vi.fn(async () => membership) } as unknown as InvitationService;
}

function service(overrides: {
  config?: AuthSessionConfig;
  oidc?: OidcClient | null;
  prisma?: PrismaService;
  sessions?: SessionService;
  invitations?: InvitationService;
}): AuthService {
  return new AuthService(
    overrides.config ?? config,
    overrides.oidc === undefined ? oidcStub() : overrides.oidc,
    overrides.prisma ?? prismaStub({ id: "m1", cabinetId: "c1" }),
    overrides.sessions ?? sessionsStub(),
    overrides.invitations ?? invitationsStub(),
  );
}

describe("AuthService.beginLogin", () => {
  it("returns the provider redirect and a signed auth-request cookie", async () => {
    const result = await service({}).beginLogin(NOW);

    expect(result.redirectUrl).toBe("https://idp.test/auth?x=1");
    const payload = readCookiePayload<{ state: string; codeVerifier: string; exp: number }>(
      result.cookie.value,
      SECRET,
    );
    expect(payload).toMatchObject({ state: "st", codeVerifier: "cv", exp: NOW + 600 });
  });
});

describe("AuthService.completeLogin", () => {
  const query = { code: "abc", state: "st" };

  it("provisions the user, opens a session, and returns a session cookie", async () => {
    const result = await service({}).completeLogin({
      query,
      authRequestToken: authRequestToken(),
      now: NOW,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(readSessionToken(result.sessionToken, SECRET, NOW)).toEqual({
      sid: "s1",
      exp: NOW + 3600,
    });
  });

  it("is DISABLED when no OIDC client is configured", async () => {
    const result = await service({ oidc: null }).completeLogin({
      query,
      authRequestToken: authRequestToken(),
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "DISABLED" });
  });

  it("requires the auth-request cookie", async () => {
    const result = await service({}).completeLogin({ query, authRequestToken: null, now: NOW });
    expect(result).toEqual({ ok: false, reason: "NO_AUTH_REQUEST" });
  });

  it("rejects an expired auth request", async () => {
    const result = await service({}).completeLogin({
      query,
      authRequestToken: authRequestToken({ exp: NOW - 1 }),
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "AUTH_REQUEST_INVALID" });
  });

  it("rejects a state mismatch before any token exchange", async () => {
    const oidc = oidcStub();
    const result = await service({ oidc }).completeLogin({
      query: { code: "abc", state: "wrong" },
      authRequestToken: authRequestToken(),
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "STATE_MISMATCH" });
    expect(oidc.exchangeCode).not.toHaveBeenCalled();
  });

  it("propagates an id_token verification failure", async () => {
    const oidc = oidcStub({
      verifyIdToken: vi.fn(async () => ({
        ok: false as const,
        reason: "SIGNATURE_INVALID" as const,
      })),
    });
    const result = await service({ oidc }).completeLogin({
      query,
      authRequestToken: authRequestToken(),
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "SIGNATURE_INVALID" });
  });

  it("fails when the user has no active membership and no invitation", async () => {
    const result = await service({ prisma: prismaStub(null) }).completeLogin({
      query,
      authRequestToken: authRequestToken(),
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "NO_ACTIVE_MEMBERSHIP" });
  });

  it("accepts a pending invitation when the user has no membership yet", async () => {
    const result = await service({
      prisma: prismaStub(null),
      invitations: invitationsStub({ id: "m2", cabinetId: "c2" }),
    }).completeLogin({ query, authRequestToken: authRequestToken(), now: NOW });

    expect(result.ok).toBe(true);
  });
});

describe("AuthService.logout", () => {
  it("revokes the cookie's session", async () => {
    const revoke = vi.fn();
    const sessions = sessionsStub(revoke);
    const { createSessionToken } = await import("./session-cookie.js");
    const token = createSessionToken({ sid: "s1", exp: NOW + 3600 }, SECRET);

    await service({ sessions }).logout(token, NOW);
    expect(revoke).toHaveBeenCalledWith("s1", expect.any(Date));
  });

  it("is a no-op without a token", async () => {
    const revoke = vi.fn();
    await service({ sessions: sessionsStub(revoke) }).logout(null, NOW);
    expect(revoke).not.toHaveBeenCalled();
  });
});
