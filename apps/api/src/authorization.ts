import {
  type AuthzDecision,
  type AuthzSubject,
  type DossierAccessContext,
  type FunctionalPermission,
  canPerformOnDossier,
  hasPermission,
} from "@dossier-calm/contracts";

import { ProblemDetailsException } from "./problem-details.js";

export interface ApiAuthorizationContext {
  requestId: string;
  subject?: AuthzSubject;
}

export type DossierAuthorizationDecision = AuthzDecision & {
  exposedStatus: 200 | 401 | 403 | 404;
};

export function assertAuthenticated(context: ApiAuthorizationContext): AuthzSubject {
  if (!context.subject) {
    throw new ProblemDetailsException({
      status: 401,
      code: "AUTHENTICATION_REQUIRED",
      title: "Authentication required",
      detail: "Sign in before accessing this resource.",
      requestId: context.requestId,
    });
  }

  return context.subject;
}

export function assertFunctionalPermission(
  context: ApiAuthorizationContext,
  permission: FunctionalPermission,
): AuthzSubject {
  const subject = assertAuthenticated(context);

  if (subject.membershipStatus !== "ACTIVE") {
    throw new ProblemDetailsException({
      status: 403,
      code: "AUTHORIZATION_DENIED",
      title: "Access denied",
      detail: "The active cabinet membership requirement is not satisfied.",
      requestId: context.requestId,
    });
  }

  if (!hasPermission(subject, permission)) {
    throw new ProblemDetailsException({
      status: 403,
      code: "AUTHORIZATION_DENIED",
      title: "Access denied",
      detail: "The required permission is not granted.",
      requestId: context.requestId,
    });
  }

  return subject;
}

export function assertDossierAction(
  context: ApiAuthorizationContext,
  permission: FunctionalPermission,
  dossierContext: DossierAccessContext,
): DossierAuthorizationDecision {
  const subject = assertAuthenticated(context);
  const decision = canPerformOnDossier(subject, permission, dossierContext);

  if (decision.granted) return { ...decision, exposedStatus: 200 };

  if (decision.reason === "MEMBERSHIP_INACTIVE") {
    throw new ProblemDetailsException({
      status: 403,
      code: "AUTHORIZATION_DENIED",
      title: "Access denied",
      detail: "The active cabinet membership requirement is not satisfied.",
      requestId: context.requestId,
    });
  }

  if (decision.reason === "MISSING_PERMISSION") {
    throw new ProblemDetailsException({
      status: 403,
      code: "AUTHORIZATION_DENIED",
      title: "Access denied",
      detail: "The required permission is not granted.",
      requestId: context.requestId,
    });
  }

  throw new ProblemDetailsException({
    status: 404,
    code: "RESOURCE_NOT_FOUND",
    title: "Not found",
    detail: "The requested resource was not found.",
    requestId: context.requestId,
  });
}
