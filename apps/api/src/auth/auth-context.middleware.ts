import type { AuthSessionConfig } from "@dossier-calm/config";
import { Inject, Injectable, type NestMiddleware } from "@nestjs/common";

import type { TenantRequest } from "../request-context.js";
import { AUTH_SESSION_CONFIG } from "./auth-session.config.js";
import { readSessionToken } from "./session-cookie.js";
import { SessionService } from "./session.service.js";
import { buildAuthzSubject } from "./subject.js";
import type { DossierAccessMode, MembershipStatus } from "@dossier-calm/contracts";

/** Reads a named cookie out of a raw `Cookie` header. */
export function readCookie(header: string | string[] | undefined, name: string): string | null {
  const raw = Array.isArray(header) ? header.join("; ") : header;
  if (!raw) return null;

  for (const pair of raw.split(";")) {
    const index = pair.indexOf("=");
    if (index === -1) continue;
    if (pair.slice(0, index).trim() === name) {
      return decodeURIComponent(pair.slice(index + 1).trim());
    }
  }
  return null;
}

/**
 * Resolves the session cookie to the request's authorization subject and cabinet.
 * Runs after {@link RequestContextMiddleware} and before the permission guard.
 * Any failure to resolve a valid session leaves the request unauthenticated
 * (no subject) rather than erroring, so the guard answers 401 on protected
 * routes. When sessions are disabled it is a no-op.
 */
@Injectable()
export class AuthContextMiddleware implements NestMiddleware {
  constructor(
    @Inject(AUTH_SESSION_CONFIG) private readonly config: AuthSessionConfig,
    private readonly sessions: SessionService,
  ) {}

  async use(request: TenantRequest, _response: unknown, next: () => void): Promise<void> {
    if (!this.config.enabled) return next();

    const token = readCookie(request.headers?.cookie, this.config.cookie.name);
    if (!token) return next();

    const now = new Date();
    const payload = readSessionToken(
      token,
      this.config.sessionSecret,
      Math.floor(now.getTime() / 1000),
    );
    if (!payload) return next();

    const session = await this.sessions.findValid(payload.sid, now);
    if (!session) return next();

    request.authzSubject = buildAuthzSubject({
      membershipStatus: session.membership.status as MembershipStatus,
      accessMode: session.membership.accessMode as DossierAccessMode,
      permissions: session.membership.permissions.map((grant) => grant.permission),
    });
    request.cabinetId = session.membership.cabinetId;
    request.userId = session.userId;
    request.membershipId = session.membership.id;
    next();
  }
}
