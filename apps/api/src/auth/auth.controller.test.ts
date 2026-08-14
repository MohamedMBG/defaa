import type { AuthSessionConfig } from "@dossier-calm/config";
import type { SessionIdentity } from "@dossier-calm/contracts";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { TenantRequest } from "../request-context.js";
import { AuthController } from "./auth.controller.js";
import type { AuthService } from "./auth.service.js";
import type { SessionIdentityService } from "./session-identity.service.js";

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

/** Records what the controller wrote, so the response can be asserted whole. */
function fakeResponse() {
  const sent: { status?: number; body?: unknown; jsonCalled: boolean } = { jsonCalled: false };
  const res = {
    cookie: () => {},
    clearCookie: () => {},
    redirect: () => {},
    status(code: number) {
      sent.status = code;
      return res;
    },
    send(body?: unknown) {
      sent.body = body;
    },
    json(body: unknown) {
      sent.jsonCalled = true;
      sent.body = body;
    },
  };
  return { res, sent };
}

function fakeAuth(enabled: boolean): AuthService {
  return { enabled } as unknown as AuthService;
}

function fakeIdentities(identity: SessionIdentity | null): SessionIdentityService {
  return { findForRequest: async () => identity } as unknown as SessionIdentityService;
}

function identity(overrides: Partial<SessionIdentity> = {}): SessionIdentity {
  return {
    user: { id: randomUUID(), displayName: "الأستاذ أمين" },
    cabinet: { id: randomUUID(), name: "مكتب الفجر" },
    membership: {
      id: randomUUID(),
      status: "ACTIVE",
      rolePreset: "LAWYER",
      accessMode: "ALL_NON_RESTRICTED",
      language: "ar",
      permissions: ["client.view", "dossier.view"],
    },
    ...overrides,
  };
}

function controller(input: { enabled: boolean; identity: SessionIdentity | null }): AuthController {
  return new AuthController(
    fakeAuth(input.enabled),
    fakeIdentities(input.identity),
    config(input.enabled),
  );
}

describe("AuthController.session", () => {
  it("answers 404 when sessions are disabled, like its sibling auth routes", async () => {
    const { res, sent } = fakeResponse();
    await controller({ enabled: false, identity: identity() }).session({} as TenantRequest, res);

    expect(sent.status).toBe(404);
    expect(sent.jsonCalled).toBe(false);
    expect(sent.body).toBeUndefined();
  });

  it("answers 401 problem-details when the request carries no session", async () => {
    const { res, sent } = fakeResponse();
    await controller({ enabled: true, identity: null }).session({} as TenantRequest, res);

    expect(sent.status).toBe(401);
    expect(sent.body).toMatchObject({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
      title: "Authentication required",
    });
  });

  it("carries the request id on the 401 so a support request is traceable", async () => {
    const { res, sent } = fakeResponse();
    const request = { requestId: "req-42" } as TenantRequest;
    await controller({ enabled: true, identity: null }).session(request, res);

    expect(sent.body).toMatchObject({ requestId: "req-42" });
  });

  it("returns the identity unchanged on 200", async () => {
    const expected = identity();
    const { res, sent } = fakeResponse();
    await controller({ enabled: true, identity: expected }).session({} as TenantRequest, res);

    expect(sent.status).toBe(200);
    expect(sent.body).toEqual(expected);
  });

  it("reports a suspended membership rather than refusing it", async () => {
    // Preserves AuthContextMiddleware's policy: it resolves such a session and
    // PermissionsGuard answers 403 on protected routes. A 401 here would loop a
    // suspended member through a login that keeps succeeding.
    const suspended = identity({
      membership: {
        id: randomUUID(),
        status: "SUSPENDED",
        rolePreset: "LEGAL_ASSISTANT",
        accessMode: "ASSIGNED_ONLY",
        language: "ar",
        permissions: ["dossier.view"],
      },
    });
    const { res, sent } = fakeResponse();
    await controller({ enabled: true, identity: suspended }).session({} as TenantRequest, res);

    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ membership: { status: "SUSPENDED" } });
  });

  it("never sends a session id, token, or OIDC claim", async () => {
    const { res, sent } = fakeResponse();
    await controller({ enabled: true, identity: identity() }).session({} as TenantRequest, res);

    const serialized = JSON.stringify(sent.body);
    for (const forbidden of [
      "sessionId",
      "sid",
      "token",
      "oidc",
      "oidcSubject",
      "email",
      "secret",
      "expiresAt",
      "accessVersion",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(Object.keys(sent.body as object).sort()).toEqual(["cabinet", "membership", "user"]);
  });
});
