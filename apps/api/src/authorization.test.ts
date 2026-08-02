import type {
  AuthzSubject,
  DossierAccessContext,
  FunctionalPermission,
} from "@dossier-calm/contracts";
import { describe, expect, it } from "vitest";

import {
  type ApiAuthorizationContext,
  assertAuthenticated,
  assertDossierAction,
  assertFunctionalPermission,
} from "./authorization.js";
import { getProblemDetailsBody } from "./problem-details.js";

const requestId = "req_test_123";

function subject(overrides: Partial<AuthzSubject> = {}): AuthzSubject {
  return {
    membershipStatus: "ACTIVE",
    permissions: new Set<FunctionalPermission>(["dossier.view", "dossier.update"]),
    accessMode: "ALL_NON_RESTRICTED",
    ...overrides,
  };
}

function context(overrides: Partial<ApiAuthorizationContext> = {}): ApiAuthorizationContext {
  return {
    requestId,
    subject: subject(),
    ...overrides,
  };
}

function dossier(overrides: Partial<DossierAccessContext> = {}): DossierAccessContext {
  return {
    isRestricted: false,
    isAssigned: false,
    isExplicitlyAllowed: false,
    isExplicitlyDenied: false,
    ...overrides,
  };
}

describe("assertAuthenticated", () => {
  it("throws a problem-details 401 when no subject is resolved", () => {
    expectProblem(() => assertAuthenticated({ requestId }), {
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
      requestId,
    });
  });

  it("returns the resolved subject", () => {
    const resolved = subject();

    expect(assertAuthenticated(context({ subject: resolved }))).toBe(resolved);
  });
});

describe("assertFunctionalPermission", () => {
  it("allows an active membership with the required permission", () => {
    expect(assertFunctionalPermission(context(), "dossier.update")).toMatchObject({
      membershipStatus: "ACTIVE",
    });
  });

  it("maps inactive membership to 403", () => {
    expectProblem(
      () =>
        assertFunctionalPermission(
          context({ subject: subject({ membershipStatus: "SUSPENDED" }) }),
          "dossier.update",
        ),
      {
        status: 403,
        code: "AUTHORIZATION_DENIED",
        detail: "The active cabinet membership requirement is not satisfied.",
      },
    );
  });

  it("maps missing functional permission to 403", () => {
    expectProblem(
      () =>
        assertFunctionalPermission(
          context({ subject: subject({ permissions: new Set(["dossier.view"]) }) }),
          "dossier.update",
        ),
      {
        status: 403,
        code: "AUTHORIZATION_DENIED",
        detail: "The required permission is not granted.",
      },
    );
  });
});

describe("assertDossierAction", () => {
  it("returns an allowed decision when permission and dossier access pass", () => {
    expect(assertDossierAction(context(), "dossier.update", dossier())).toEqual({
      granted: true,
      reason: "ALLOWED",
      exposedStatus: 200,
    });
  });

  it("maps missing functional permission to 403 before dossier access", () => {
    expectProblem(
      () =>
        assertDossierAction(
          context({ subject: subject({ permissions: new Set(["dossier.view"]) }) }),
          "dossier.update",
          dossier({ isExplicitlyDenied: true }),
        ),
      {
        status: 403,
        code: "AUTHORIZATION_DENIED",
        detail: "The required permission is not granted.",
      },
    );
  });

  it("maps explicit dossier denial to a non-disclosing 404", () => {
    let body;

    try {
      assertDossierAction(context(), "dossier.update", dossier({ isExplicitlyDenied: true }));
    } catch (error) {
      body = getProblemDetailsBody(error);
    }

    expect(body).toEqual({
      type: "https://dossier-calm.invalid/problems/resource-not-found",
      title: "Not found",
      status: 404,
      code: "RESOURCE_NOT_FOUND",
      detail: "The requested resource was not found.",
      requestId,
    });
    expect(JSON.stringify(body)).not.toContain("EXPLICIT_DENY");
  });

  it("maps restricted dossier without explicit allow to a non-disclosing 404", () => {
    let body;

    try {
      assertDossierAction(context(), "dossier.update", dossier({ isRestricted: true }));
    } catch (error) {
      body = getProblemDetailsBody(error);
    }

    expect(body).toMatchObject({
      status: 404,
      code: "RESOURCE_NOT_FOUND",
      requestId,
    });
    expect(JSON.stringify(body)).not.toContain("RESTRICTED_NO_ALLOW");
  });
});

function expectProblem(
  action: () => unknown,
  expected: {
    status: number;
    code: string;
    requestId?: string;
    detail?: string;
  },
) {
  let body;

  try {
    action();
  } catch (error) {
    body = getProblemDetailsBody(error);
  }

  expect(body).toMatchObject(expected);
}
