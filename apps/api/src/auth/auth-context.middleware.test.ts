import type { AuthSessionConfig } from "@dossier-calm/config";
import { describe, expect, it } from "vitest";

import type { TenantRequest } from "../request-context.js";
import { AuthContextMiddleware, readCookie } from "./auth-context.middleware.js";
import { createSessionToken } from "./session-cookie.js";
import type { ResolvedSession, SessionService } from "./session.service.js";

const SECRET = "test-session-secret-at-least-32-chars-long";

function config(enabled: boolean): AuthSessionConfig {
  if (!enabled) return { enabled: false };
  return {
    enabled: true,
    appBaseUrl: "https://app.test",
    issuerUrl: "https://idp.test",
    clientId: "dossier-calm",
    clientSecret: "secret",
    scopes: ["openid"],
    sessionSecret: SECRET,
    cookie: { name: "sid", secure: false, sameSite: "lax", ttlSeconds: 3600 },
  };
}

function fakeSessions(session: ResolvedSession | null): SessionService {
  return { findValid: async () => session } as unknown as SessionService;
}

const resolved: ResolvedSession = {
  id: "sess-1",
  userId: "user-1",
  membership: {
    id: "mem-1",
    cabinetId: "cab-1",
    status: "ACTIVE",
    accessMode: "ALL_NON_RESTRICTED",
    permissions: [{ permission: "dossier.view" }],
  },
};

function requestWithToken(sid: string): TenantRequest {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = createSessionToken({ sid, exp }, SECRET);
  return { headers: { cookie: `sid=${token}` } };
}

async function run(mw: AuthContextMiddleware, request: TenantRequest): Promise<boolean> {
  let called = false;
  await mw.use(request, {}, () => {
    called = true;
  });
  return called;
}

describe("readCookie", () => {
  it("extracts a named cookie", () => {
    expect(readCookie("a=1; sid=xyz; b=2", "sid")).toBe("xyz");
  });

  it("returns null when absent or empty", () => {
    expect(readCookie("a=1", "sid")).toBeNull();
    expect(readCookie(undefined, "sid")).toBeNull();
  });
});

describe("AuthContextMiddleware", () => {
  it("is a no-op when sessions are disabled", async () => {
    const mw = new AuthContextMiddleware(config(false), fakeSessions(resolved));
    const request = requestWithToken("sess-1");

    expect(await run(mw, request)).toBe(true);
    expect(request.authzSubject).toBeUndefined();
  });

  it("resolves a valid session to a subject and cabinet", async () => {
    const mw = new AuthContextMiddleware(config(true), fakeSessions(resolved));
    const request = requestWithToken("sess-1");

    expect(await run(mw, request)).toBe(true);
    expect(request.cabinetId).toBe("cab-1");
    expect(request.authzSubject?.membershipStatus).toBe("ACTIVE");
    expect([...(request.authzSubject?.permissions ?? [])]).toEqual(["dossier.view"]);
  });

  it("stays unauthenticated when no valid session is found", async () => {
    const mw = new AuthContextMiddleware(config(true), fakeSessions(null));
    const request = requestWithToken("sess-1");

    expect(await run(mw, request)).toBe(true);
    expect(request.authzSubject).toBeUndefined();
  });

  it("ignores a request without the session cookie", async () => {
    const mw = new AuthContextMiddleware(config(true), fakeSessions(resolved));
    const request: TenantRequest = { headers: {} };

    expect(await run(mw, request)).toBe(true);
    expect(request.authzSubject).toBeUndefined();
  });

  it("ignores a tampered cookie", async () => {
    const mw = new AuthContextMiddleware(config(true), fakeSessions(resolved));
    const request: TenantRequest = { headers: { cookie: "sid=not.valid" } };

    expect(await run(mw, request)).toBe(true);
    expect(request.authzSubject).toBeUndefined();
  });
});
