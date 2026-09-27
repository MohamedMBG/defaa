import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { PrismaService } from "../prisma.service.js";
import type { TenantRequest } from "../request-context.js";
import { SessionIdentityService } from "./session-identity.service.js";
import { buildAuthzSubject } from "./subject.js";

// Unit coverage for the branches that need no database: the context guards, and
// the rule that permissions come from the guard's own subject rather than from a
// second read. The DATABASE_URL-gated integration test covers the real queries.

const cabinetId = randomUUID();
const userId = randomUUID();
const membershipId = randomUUID();

function fakePrisma(overrides: { membership?: unknown; user?: unknown } = {}): PrismaService {
  return {
    withTenant: async (_cabinetId: string, work: (tx: unknown) => Promise<unknown>) =>
      work({
        membership: {
          findFirst: async () =>
            overrides.membership === undefined
              ? {
                  id: membershipId,
                  rolePreset: "LAWYER",
                  language: "ar",
                  cabinet: { id: cabinetId, name: "مكتب الفجر" },
                }
              : overrides.membership,
        },
      }),
    withAuthBootstrap: async (work: (tx: unknown) => Promise<unknown>) =>
      work({
        user: {
          findUnique: async () =>
            overrides.user === undefined
              ? { id: userId, displayName: "الأستاذ أمين" }
              : overrides.user,
        },
      }),
  } as unknown as PrismaService;
}

function request(overrides: Partial<TenantRequest> = {}): TenantRequest {
  return {
    cabinetId,
    userId,
    membershipId,
    authzSubject: buildAuthzSubject({
      membershipStatus: "ACTIVE",
      accessMode: "ALL_NON_RESTRICTED",
      permissions: ["dossier.view", "client.view"],
    }),
    ...overrides,
  };
}

describe("SessionIdentityService", () => {
  it("projects the resolved request context", async () => {
    const service = new SessionIdentityService(fakePrisma());

    expect(await service.findForRequest(request())).toEqual({
      user: { id: userId, displayName: "الأستاذ أمين" },
      cabinet: { id: cabinetId, name: "مكتب الفجر" },
      membership: {
        id: membershipId,
        status: "ACTIVE",
        rolePreset: "LAWYER",
        accessMode: "ALL_NON_RESTRICTED",
        language: "ar",
        permissions: ["client.view", "dossier.view"],
      },
    });
  });

  it("returns null when the request carries no subject", async () => {
    const service = new SessionIdentityService(fakePrisma());
    expect(await service.findForRequest(request({ authzSubject: undefined }))).toBeNull();
  });

  it("returns null when any part of the session context is missing", async () => {
    const service = new SessionIdentityService(fakePrisma());

    expect(await service.findForRequest(request({ cabinetId: undefined }))).toBeNull();
    expect(await service.findForRequest(request({ userId: undefined }))).toBeNull();
    expect(await service.findForRequest(request({ membershipId: undefined }))).toBeNull();
  });

  it("returns null when the membership or the user has gone", async () => {
    expect(
      await new SessionIdentityService(fakePrisma({ membership: null })).findForRequest(request()),
    ).toBeNull();
    expect(
      await new SessionIdentityService(fakePrisma({ user: null })).findForRequest(request()),
    ).toBeNull();
  });

  it("sorts permissions so the response is stable", async () => {
    const service = new SessionIdentityService(fakePrisma());
    const identity = await service.findForRequest(
      request({
        authzSubject: buildAuthzSubject({
          membershipStatus: "ACTIVE",
          accessMode: "ALL_NON_RESTRICTED",
          permissions: ["team.view", "client.view", "dossier.view"],
        }),
      }),
    );

    expect(identity?.membership.permissions).toEqual(["client.view", "dossier.view", "team.view"]);
  });

  it("drops a stored grant outside the vocabulary, as the guard's subject does", async () => {
    const service = new SessionIdentityService(fakePrisma());
    const identity = await service.findForRequest(
      request({
        authzSubject: buildAuthzSubject({
          membershipStatus: "ACTIVE",
          accessMode: "ALL_NON_RESTRICTED",
          permissions: ["dossier.view", "dossier.delete_everything"],
        }),
      }),
    );

    expect(identity?.membership.permissions).toEqual(["dossier.view"]);
  });

  it("reports status and access mode from the subject the guard evaluates", async () => {
    const service = new SessionIdentityService(fakePrisma());
    const identity = await service.findForRequest(
      request({
        authzSubject: buildAuthzSubject({
          membershipStatus: "SUSPENDED",
          accessMode: "NONE",
          permissions: [],
        }),
      }),
    );

    expect(identity?.membership.status).toBe("SUSPENDED");
    expect(identity?.membership.accessMode).toBe("NONE");
    expect(identity?.membership.permissions).toEqual([]);
  });
});
