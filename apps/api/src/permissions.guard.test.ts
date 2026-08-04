import type { AuthzSubject, FunctionalPermission } from "@dossier-calm/contracts";
import type { ExecutionContext } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";

import { PermissionsGuard } from "./permissions.guard.js";
import { getProblemDetailsBody } from "./problem-details.js";
import type { TenantRequest } from "./request-context.js";

function subject(overrides: Partial<AuthzSubject> = {}): AuthzSubject {
  return {
    membershipStatus: "ACTIVE",
    permissions: new Set<FunctionalPermission>(["dossier.view"]),
    accessMode: "ALL_NON_RESTRICTED",
    ...overrides,
  };
}

function executionContext(request: TenantRequest): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

function guardRequiring(permission: FunctionalPermission | undefined): PermissionsGuard {
  const reflector = { getAllAndOverride: () => permission } as unknown as Reflector;
  return new PermissionsGuard(reflector);
}

function expectProblem(run: () => void, expected: { status: number; code: string }) {
  try {
    run();
  } catch (error) {
    const body = getProblemDetailsBody(error);
    expect(body).toMatchObject(expected);
    return;
  }
  throw new Error("expected the guard to throw a problem-details exception");
}

describe("PermissionsGuard", () => {
  it("allows a route with no @RequirePermission, even unauthenticated", () => {
    const guard = guardRequiring(undefined);

    expect(guard.canActivate(executionContext({ authzSubject: undefined }))).toBe(true);
  });

  it("rejects a protected route with no subject as 401", () => {
    const guard = guardRequiring("dossier.update");

    expectProblem(() => guard.canActivate(executionContext({ requestId: "req_1" })), {
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
    });
  });

  it("rejects an inactive membership as 403", () => {
    const guard = guardRequiring("dossier.update");
    const request: TenantRequest = { authzSubject: subject({ membershipStatus: "SUSPENDED" }) };

    expectProblem(() => guard.canActivate(executionContext(request)), {
      status: 403,
      code: "AUTHORIZATION_DENIED",
    });
  });

  it("rejects a missing permission as 403", () => {
    const guard = guardRequiring("dossier.update");
    const request: TenantRequest = { authzSubject: subject() };

    expectProblem(() => guard.canActivate(executionContext(request)), {
      status: 403,
      code: "AUTHORIZATION_DENIED",
    });
  });

  it("allows an active membership holding the required permission", () => {
    const guard = guardRequiring("dossier.view");
    const request: TenantRequest = { authzSubject: subject() };

    expect(guard.canActivate(executionContext(request))).toBe(true);
  });
});
