import type { AuthSessionConfig } from "@dossier-calm/config";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaService } from "../prisma.service.js";
import type { TenantRequest } from "../request-context.js";
import { AuthContextMiddleware } from "./auth-context.middleware.js";
import { AuthController } from "./auth.controller.js";
import type { AuthService } from "./auth.service.js";
import { createSessionToken } from "./session-cookie.js";
import { SessionIdentityService } from "./session-identity.service.js";
import { SessionService } from "./session.service.js";

// End-to-end integration for GET /api/v1/auth/session against a live Postgres
// with migrations applied (DATABASE_URL). The REAL AuthContextMiddleware and the
// REAL session store resolve the cookie, so the unauthenticated cases here are
// the genuine ones — not a stubbed subject. Skipped without DATABASE_URL, so an
// offline run stays green; a skipped run proves nothing and must not be counted.

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

const SECRET = "integration-session-secret-at-least-32-chars";
const COOKIE = "dc_session";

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
    cookie: { name: COOKIE, secure: false, sameSite: "lax", ttlSeconds: 3600 },
  };
}

function fakeResponse() {
  const sent: { status?: number; body?: unknown } = {};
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
      sent.body = body;
    },
  };
  return { res, sent };
}

describeDb("GET /auth/session (integration)", () => {
  const prisma = new PrismaService();
  const sessions = new SessionService(prisma);
  const identities = new SessionIdentityService(prisma);

  // Cabinet A holds the member under test. Cabinet B exists only to prove none
  // of it can ever appear in cabinet A's response.
  const cabinetA = randomUUID();
  const cabinetB = randomUUID();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  let membershipA = "";
  let membershipB = "";
  let suspendedMembership = "";
  const suspendedUserId = randomUUID();

  const GRANTS_A = ["client.view", "dossier.view", "team.view"] as const;

  /**
   * Runs the real middleware then the controller, exactly as a request would.
   * Returns what the client would receive.
   */
  async function call(input: {
    cookieHeader?: string;
    enabled?: boolean;
  }): Promise<{ status?: number; body?: unknown }> {
    const enabled = input.enabled ?? true;
    const middleware = new AuthContextMiddleware(config(enabled), sessions);
    const request: TenantRequest = {
      requestId: randomUUID(),
      headers: input.cookieHeader === undefined ? {} : { cookie: input.cookieHeader },
    };

    await new Promise<void>((resolve) => {
      void middleware.use(request, {}, resolve);
    });

    const controller = new AuthController(
      { enabled } as unknown as AuthService,
      identities,
      config(enabled),
    );
    const { res, sent } = fakeResponse();
    await controller.session(request, res);
    return sent;
  }

  function cookieFor(sessionId: string, expSecondsFromNow = 3600): string {
    const exp = Math.floor(Date.now() / 1000) + expSecondsFromNow;
    return `${COOKIE}=${createSessionToken({ sid: sessionId, exp }, SECRET)}`;
  }

  beforeAll(async () => {
    await prisma.$connect();

    await prisma.cabinet.create({ data: { id: cabinetA, name: "مكتب الفجر" } });
    await prisma.cabinet.create({ data: { id: cabinetB, name: "مكتب النخيل" } });

    await prisma.user.create({
      data: {
        id: userId,
        oidcSubject: `sub-${userId}`,
        email: `${userId}@x.test`,
        displayName: "الأستاذ أمين",
      },
    });
    await prisma.user.create({
      data: {
        id: otherUserId,
        oidcSubject: `sub-${otherUserId}`,
        email: `${otherUserId}@x.test`,
        displayName: "الأستاذة صوفيا",
      },
    });
    await prisma.user.create({
      data: {
        id: suspendedUserId,
        oidcSubject: `sub-${suspendedUserId}`,
        email: `${suspendedUserId}@x.test`,
        displayName: "المساعدة سلمى",
      },
    });

    // The SAME user holds a membership in both cabinets: the multi-cabinet case.
    membershipA = (
      await prisma.membership.create({
        data: {
          cabinetId: cabinetA,
          userId,
          status: "ACTIVE",
          rolePreset: "LAWYER",
          accessMode: "ALL_NON_RESTRICTED",
          language: "ar",
          permissions: {
            create: GRANTS_A.map((permission) => ({ cabinetId: cabinetA, permission })),
          },
        },
        select: { id: true },
      })
    ).id;

    membershipB = (
      await prisma.membership.create({
        data: {
          cabinetId: cabinetB,
          userId,
          status: "ACTIVE",
          rolePreset: "OWNER",
          accessMode: "ALL_EXCEPT_DENIED",
          language: "ar",
          permissions: { create: [{ cabinetId: cabinetB, permission: "cabinet.manage" }] },
        },
        select: { id: true },
      })
    ).id;

    suspendedMembership = (
      await prisma.membership.create({
        data: {
          cabinetId: cabinetA,
          userId: suspendedUserId,
          status: "SUSPENDED",
          rolePreset: "LEGAL_ASSISTANT",
          accessMode: "ASSIGNED_ONLY",
          language: "ar",
          permissions: { create: [{ cabinetId: cabinetA, permission: "dossier.view" }] },
        },
        select: { id: true },
      })
    ).id;
  });

  afterAll(async () => {
    for (const cabinetId of [cabinetA, cabinetB]) {
      await prisma.session.deleteMany({ where: { cabinetId } });
      await prisma.permissionGrant.deleteMany({ where: { cabinetId } });
      await prisma.membership.deleteMany({ where: { cabinetId } });
    }
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId, suspendedUserId] } } });
    await prisma.cabinet.deleteMany({ where: { id: { in: [cabinetA, cabinetB] } } });
    await prisma.$disconnect();
  });

  it("1. returns 200 for a valid active session", async () => {
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const sent = await call({ cookieHeader: cookieFor(session.id) });

    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({
      user: { id: userId, displayName: "الأستاذ أمين" },
      cabinet: { id: cabinetA, name: "مكتب الفجر" },
      membership: {
        id: membershipA,
        status: "ACTIVE",
        rolePreset: "LAWYER",
        accessMode: "ALL_NON_RESTRICTED",
        language: "ar",
        permissions: [...GRANTS_A].sort(),
      },
    });
  });

  it("2. returns exactly the permissions the guard's subject carries", async () => {
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });

    // What the middleware built for PermissionsGuard, from the same request.
    const middleware = new AuthContextMiddleware(config(true), sessions);
    const request: TenantRequest = { headers: { cookie: cookieFor(session.id) } };
    await new Promise<void>((resolve) => {
      void middleware.use(request, {}, resolve);
    });

    const identity = await identities.findForRequest(request);
    const guardPermissions = [...(request.authzSubject?.permissions ?? [])].sort();

    expect(identity?.membership.permissions).toEqual(guardPermissions);
    // And they are the stored grants, not the role preset's defaults: LAWYER's
    // preset is far wider than the three grants this membership actually holds.
    expect(identity?.membership.permissions).toEqual([...GRANTS_A].sort());
  });

  it("3. returns the user and cabinet of the active session context", async () => {
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const sent = (await call({ cookieHeader: cookieFor(session.id) })).body as {
      user: { id: string };
      cabinet: { id: string };
      membership: { id: string };
    };

    expect(sent.user.id).toBe(userId);
    expect(sent.cabinet.id).toBe(cabinetA);
    expect(sent.membership.id).toBe(membershipA);
  });

  it("4. returns 401 with no cookie", async () => {
    const sent = await call({});

    expect(sent.status).toBe(401);
    expect(sent.body).toMatchObject({ status: 401, code: "AUTHENTICATION_REQUIRED" });
  });

  it("5. returns 401 for an invalid cookie", async () => {
    const tampered = await call({ cookieHeader: `${COOKIE}=not.a.valid.token` });
    expect(tampered.status).toBe(401);

    // A well-formed token signed with the wrong secret must fail the same way.
    const wrongSecret = createSessionToken(
      { sid: randomUUID(), exp: Math.floor(Date.now() / 1000) + 3600 },
      "another-secret-that-is-also-at-least-32-chars",
    );
    const forged = await call({ cookieHeader: `${COOKIE}=${wrongSecret}` });

    expect(forged.status).toBe(401);
    expect(forged.body).toEqual(
      expect.objectContaining({ status: 401, code: "AUTHENTICATION_REQUIRED" }),
    );
  });

  it("6. returns 401 for an expired session", async () => {
    const past = new Date(Date.now() - 10_000);
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 1,
      now: past,
    });

    // The cookie itself is still unexpired; the stored session is not. The store
    // is authoritative.
    const sent = await call({ cookieHeader: cookieFor(session.id) });

    expect(sent.status).toBe(401);
    expect(sent.body).toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
  });

  it("7. returns 401 for a revoked session", async () => {
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });
    await sessions.revoke(session.id, new Date());

    const sent = await call({ cookieHeader: cookieFor(session.id) });

    expect(sent.status).toBe(401);
    expect(sent.body).toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
  });

  it("7b. reports every unauthenticated cause with an identical body", async () => {
    const revoked = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });
    await sessions.revoke(revoked.id, new Date());
    const expired = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 1,
      now: new Date(Date.now() - 10_000),
    });

    const bodies = await Promise.all([
      call({}),
      call({ cookieHeader: `${COOKIE}=not.a.valid.token` }),
      call({ cookieHeader: cookieFor(expired.id) }),
      call({ cookieHeader: cookieFor(revoked.id) }),
      call({ cookieHeader: cookieFor(randomUUID()) }),
    ]);

    // requestId differs per request by design; everything else must not.
    const shapes = bodies.map((sent) => {
      const { requestId: _ignored, ...rest } = sent.body as Record<string, unknown>;
      return JSON.stringify({ status: sent.status, ...rest });
    });
    expect(new Set(shapes).size).toBe(1);
  });

  it("8. reports a suspended membership per the existing middleware policy", async () => {
    // AuthContextMiddleware resolves a session whose membership is not ACTIVE and
    // leaves the refusal to PermissionsGuard (403 on protected routes). This
    // endpoint preserves that: 200 with the honest status, never a 401.
    const session = await sessions.create({
      userId: suspendedUserId,
      membershipId: suspendedMembership,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const sent = await call({ cookieHeader: cookieFor(session.id) });

    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({
      user: { id: suspendedUserId },
      membership: { id: suspendedMembership, status: "SUSPENDED", accessMode: "ASSIGNED_ONLY" },
    });
  });

  it("9. returns 404 when sessions are disabled", async () => {
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const sent = await call({ cookieHeader: cookieFor(session.id), enabled: false });

    expect(sent.status).toBe(404);
    expect(sent.body).toBeUndefined();
  });

  it("10. gives a multi-cabinet user only the session's active cabinet", async () => {
    const inA = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });
    const inB = await sessions.create({
      userId,
      membershipId: membershipB,
      cabinetId: cabinetB,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const a = (await call({ cookieHeader: cookieFor(inA.id) })).body as Record<string, never>;
    const b = (await call({ cookieHeader: cookieFor(inB.id) })).body as Record<string, never>;

    expect(a).toMatchObject({
      cabinet: { id: cabinetA, name: "مكتب الفجر" },
      membership: { id: membershipA, rolePreset: "LAWYER", accessMode: "ALL_NON_RESTRICTED" },
    });
    expect(b).toMatchObject({
      cabinet: { id: cabinetB, name: "مكتب النخيل" },
      membership: { id: membershipB, rolePreset: "OWNER", accessMode: "ALL_EXCEPT_DENIED" },
    });

    // Neither response hints that the other cabinet exists.
    expect(JSON.stringify(a)).not.toContain(cabinetB);
    expect(JSON.stringify(a)).not.toContain(membershipB);
    expect(JSON.stringify(a)).not.toContain("مكتب النخيل");
    expect(JSON.stringify(a)).not.toContain("cabinet.manage");
    expect(JSON.stringify(b)).not.toContain(cabinetA);
    expect(JSON.stringify(b)).not.toContain(membershipA);
  });

  it("11. cannot surface cross-cabinet data even when the ids are mismatched", async () => {
    // A session scoped to cabinet A naming cabinet B's membership: RLS confines
    // the read to cabinet A, where that membership does not exist, so the answer
    // is the ordinary 401 rather than cabinet B's row.
    const request: TenantRequest = {
      cabinetId: cabinetA,
      userId,
      membershipId: membershipB,
      authzSubject: {
        membershipStatus: "ACTIVE",
        accessMode: "ALL_NON_RESTRICTED",
        permissions: new Set(["dossier.view"]),
      },
    };

    expect(await identities.findForRequest(request)).toBeNull();

    // And a membership in the right cabinet belonging to a different user is
    // equally unreachable: the read is bound to the session's user.
    expect(
      await identities.findForRequest({
        ...request,
        membershipId: membershipA,
        userId: otherUserId,
      }),
    ).toBeNull();
  });

  it("12. leaks no session id, token, OIDC claim, email, or internal field", async () => {
    const session = await sessions.create({
      userId,
      membershipId: membershipA,
      cabinetId: cabinetA,
      ttlSeconds: 3600,
      now: new Date(),
    });

    const sent = await call({ cookieHeader: cookieFor(session.id) });
    const serialized = JSON.stringify(sent.body);

    expect(serialized).not.toContain(session.id);
    expect(serialized).not.toContain(`${userId}@x.test`);
    expect(serialized).not.toContain(`sub-${userId}`);
    expect(serialized).not.toContain(SECRET);
    for (const field of [
      "oidcSubject",
      "email",
      "token",
      "expiresAt",
      "revokedAt",
      "accessVersion",
      "createdBy",
      "updatedBy",
      "deletedAt",
      "timezone",
      "locale",
      "version",
    ]) {
      expect(serialized).not.toContain(field);
    }

    expect(Object.keys(sent.body as object).sort()).toEqual(["cabinet", "membership", "user"]);
    expect(Object.keys((sent.body as { user: object }).user).sort()).toEqual(["displayName", "id"]);
    expect(Object.keys((sent.body as { cabinet: object }).cabinet).sort()).toEqual(["id", "name"]);
    expect(Object.keys((sent.body as { membership: object }).membership).sort()).toEqual([
      "accessMode",
      "id",
      "language",
      "permissions",
      "rolePreset",
      "status",
    ]);
  });
});
