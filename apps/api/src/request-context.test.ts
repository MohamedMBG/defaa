import type { AuthzSubject, FunctionalPermission } from "@dossier-calm/contracts";
import { describe, expect, it } from "vitest";

import { getApiAuthorizationContext, resolveRequestId } from "./request-context.js";

describe("resolveRequestId", () => {
  it("keeps an already-assigned requestId", () => {
    expect(resolveRequestId({ requestId: "req_existing" })).toBe("req_existing");
  });

  it("honours an inbound x-request-id header", () => {
    expect(resolveRequestId({ headers: { "x-request-id": "req_edge" } })).toBe("req_edge");
  });

  it("takes the first value of a repeated header", () => {
    expect(resolveRequestId({ headers: { "x-request-id": ["req_a", "req_b"] } })).toBe("req_a");
  });

  it("mints a fresh id when none is provided", () => {
    const first = resolveRequestId({});
    const second = resolveRequestId({});

    expect(first).toMatch(/[0-9a-f-]{36}/);
    expect(first).not.toBe(second);
  });
});

describe("getApiAuthorizationContext", () => {
  it("carries the resolved requestId and subject through", () => {
    const subject: AuthzSubject = {
      membershipStatus: "ACTIVE",
      permissions: new Set<FunctionalPermission>(["dossier.view"]),
      accessMode: "ALL_NON_RESTRICTED",
    };

    const context = getApiAuthorizationContext({ requestId: "req_1", authzSubject: subject });

    expect(context).toEqual({ requestId: "req_1", subject });
  });

  it("leaves the subject undefined when unauthenticated", () => {
    expect(getApiAuthorizationContext({ requestId: "req_1" }).subject).toBeUndefined();
  });
});
