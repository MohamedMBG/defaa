import type { FunctionalPermission } from "@dossier-calm/contracts";
import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { assertFunctionalPermission } from "./authorization.js";
import { getApiAuthorizationContext, type TenantRequest } from "./request-context.js";

export const REQUIRE_PERMISSION = "require_permission";

/**
 * Marks a route (or controller) as requiring a functional permission. The
 * {@link PermissionsGuard} enforces it against the authenticated subject.
 */
export const RequirePermission = (permission: FunctionalPermission) =>
  SetMetadata(REQUIRE_PERMISSION, permission);

/**
 * Turns the pure `authorization.ts` decision into request enforcement. Routes
 * without `@RequirePermission` are public (health, version, OIDC callbacks).
 * Denials throw a localisable, non-disclosing problem-details response:
 * 401 unauthenticated, 403 inactive membership or missing permission.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<FunctionalPermission | undefined>(
      REQUIRE_PERMISSION,
      [context.getHandler(), context.getClass()],
    );

    if (!required) return true;

    const request = context.switchToHttp().getRequest<TenantRequest>();
    assertFunctionalPermission(getApiAuthorizationContext(request), required);
    return true;
  }
}
