import { randomUUID } from "node:crypto";

import type { AuthzSubject } from "@dossier-calm/contracts";

import type { ApiAuthorizationContext } from "./authorization.js";

/**
 * The request fields the tenant/authorization layer reads. The web framework's
 * request object is augmented with these at runtime: `requestId` by the
 * request-context middleware, `authzSubject` by the (future) OIDC session layer
 * once it resolves the caller's active membership. Until that lands, protected
 * routes see `authzSubject` undefined and correctly answer 401.
 */
export interface TenantRequest {
  requestId?: string;
  authzSubject?: AuthzSubject;
  /** Active cabinet for the request, set by the auth layer from the session. */
  cabinetId?: string;
  /** Resolved caller identity, set by the auth layer from the session. */
  userId?: string;
  membershipId?: string;
  headers?: Record<string, string | string[] | undefined>;
}

/**
 * A stable id for one request, used in problem-details bodies and logs. Honours
 * an inbound `x-request-id` (edge/proxy correlation) before minting a new one.
 */
export function resolveRequestId(request: TenantRequest): string {
  if (request.requestId) return request.requestId;

  const header = request.headers?.["x-request-id"];
  const inbound = Array.isArray(header) ? header[0] : header;
  return inbound && inbound.length > 0 ? inbound : randomUUID();
}

export function getApiAuthorizationContext(request: TenantRequest): ApiAuthorizationContext {
  return {
    requestId: resolveRequestId(request),
    subject: request.authzSubject,
  };
}
