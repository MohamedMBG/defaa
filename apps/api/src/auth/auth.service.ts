import type { AuthSessionConfig } from "@defaa/config";
import { Inject, Injectable } from "@nestjs/common";
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { FUNCTIONAL_PERMISSIONS, type NativeLoginInput, type SignupInput } from "@defaa/contracts";

import { PrismaService } from "../prisma.service.js";
import { InvitationService } from "../team/invitation.service.js";
import { AUTH_SESSION_CONFIG } from "./auth-session.config.js";
import { OIDC_CLIENT } from "./oidc.providers.js";
import { OidcClient } from "./oidc-client.js";
import { validateCallbackParams, type CallbackParams } from "./oidc.js";
import { createSessionToken, readSessionToken } from "./session-cookie.js";
import { readCookiePayload, signCookiePayload } from "./signed-cookie.js";
import { SessionService } from "./session.service.js";

export const AUTH_REQUEST_COOKIE = "dc_auth_request";
const AUTH_REQUEST_TTL_SECONDS = 600;
const scrypt = promisify(scryptCallback);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derived.toString("base64url")}`;
}

async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [, salt, value] = encoded.split(":");
  if (!salt || !value) return false;
  const expected = Buffer.from(value, "base64url");
  const actual = (await scrypt(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

interface AuthRequestPayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  exp: number;
}

export interface BeginLogin {
  redirectUrl: string;
  cookie: { value: string; maxAgeSeconds: number };
}

export type CompleteLogin =
  | { ok: true; sessionToken: string; maxAgeSeconds: number }
  | {
      ok: false;
      reason:
        | "DISABLED"
        | "NO_AUTH_REQUEST"
        | "AUTH_REQUEST_INVALID"
        | "PROVIDER_ERROR"
        | "STATE_MISMATCH"
        | "MISSING_CODE"
        | "SIGNATURE_INVALID"
        | "CLAIMS_INVALID"
        | "NO_ACTIVE_MEMBERSHIP";
    };

/**
 * Drives the OIDC authorization-code login and logout without touching the web
 * framework, so every branch is testable. The controller is thin Express glue
 * over these methods. `now` is seconds since epoch, supplied by the caller.
 */
@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_SESSION_CONFIG) private readonly config: AuthSessionConfig,
    @Inject(OIDC_CLIENT) private readonly oidc: OidcClient | null,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly invitations: InvitationService,
  ) {}

  get enabled(): boolean {
    return this.config.enabled;
  }

  get oidcEnabled(): boolean {
    return this.config.enabled && this.oidc !== null;
  }

  private async createNativeSession(
    userId: string,
    membership: { id: string; cabinetId: string },
    now: number,
  ) {
    const session = await this.sessions.create({
      userId,
      membershipId: membership.id,
      cabinetId: membership.cabinetId,
      ttlSeconds: this.config.enabled ? this.config.cookie.ttlSeconds : 0,
      now: new Date(now * 1000),
    });
    return {
      ok: true as const,
      sessionToken: createSessionToken(
        { sid: session.id, exp: Math.floor(session.expiresAt.getTime() / 1000) },
        this.config.enabled ? this.config.sessionSecret : "",
      ),
      maxAgeSeconds: this.config.enabled ? this.config.cookie.ttlSeconds : 0,
    };
  }

  async register(input: SignupInput, now = Math.floor(Date.now() / 1000)) {
    if (!this.config.enabled) return { ok: false as const, reason: "DISABLED" as const };
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hashPassword(input.password);
    try {
      // Sign-up creates the cabinet it will be scoped to, so there is no tenant
      // context to run under yet: the whole transaction takes the auth
      // bootstrap role (see `PrismaService.withAuthBootstrap`).
      const result = await this.prisma.withAuthBootstrap(async (tx) => {
        const user = await tx.user.create({
          data: { email, displayName: input.displayName.trim(), passwordHash },
        });
        if (input.inviteToken) {
          const invitation = await tx.invitation.findFirst({
            where: { id: input.inviteToken, email, status: "PENDING" },
          });
          if (!invitation || (invitation.expiresAt && invitation.expiresAt <= new Date(now * 1000)))
            throw new Error("INVITATION_INVALID");
          const membership = await tx.membership.create({
            data: {
              cabinetId: invitation.cabinetId,
              userId: user.id,
              status: "ACTIVE",
              rolePreset: invitation.rolePreset,
              accessMode: invitation.accessMode,
              language: invitation.language,
              activatedAt: new Date(now * 1000),
            },
          });
          await tx.permissionGrant.createMany({
            data: invitation.permissions.map((permission) => ({
              cabinetId: invitation.cabinetId,
              membershipId: membership.id,
              permission,
            })),
          });
          await tx.invitation.update({
            where: { id: invitation.id },
            data: { status: "ACCEPTED", acceptedAt: new Date(now * 1000) },
          });
          return { userId: user.id, membershipId: membership.id, cabinetId: membership.cabinetId };
        }
        const cabinet = await tx.cabinet.create({
          data: { name: input.cabinetName.trim(), locale: "ar" },
        });
        const membership = await tx.membership.create({
          data: {
            cabinetId: cabinet.id,
            userId: user.id,
            status: "ACTIVE",
            rolePreset: "OWNER",
            accessMode: "ALL_NON_RESTRICTED",
            language: "ar",
            activatedAt: new Date(now * 1000),
          },
        });
        await tx.permissionGrant.createMany({
          data: FUNCTIONAL_PERMISSIONS.map((permission) => ({
            cabinetId: cabinet.id,
            membershipId: membership.id,
            permission,
          })),
        });
        return { userId: user.id, membershipId: membership.id, cabinetId: cabinet.id };
      });
      return this.createNativeSession(
        result.userId,
        { id: result.membershipId, cabinetId: result.cabinetId },
        now,
      );
    } catch (error) {
      if (error instanceof Error && error.message === "INVITATION_INVALID")
        return { ok: false as const, reason: "INVITATION_INVALID" as const };
      if (
        error instanceof Error &&
        "code" in error &&
        (error as { code?: string }).code === "P2002"
      )
        return { ok: false as const, reason: "EMAIL_EXISTS" as const };
      throw error;
    }
  }

  async loginNative(input: NativeLoginInput, now = Math.floor(Date.now() / 1000)) {
    if (!this.config.enabled) return { ok: false as const, reason: "DISABLED" as const };
    const user = await this.prisma.withAuthBootstrap((tx) =>
      tx.user.findUnique({
        where: { email: input.email.trim().toLowerCase() },
        select: { id: true, passwordHash: true },
      }),
    );
    if (!user?.passwordHash || !(await verifyPassword(input.password, user.passwordHash)))
      return { ok: false as const, reason: "INVALID_CREDENTIALS" as const };
    // Which cabinet the address belongs to is what this query answers, so it
    // cannot itself be cabinet-scoped.
    const membership = await this.prisma.withAuthBootstrap((tx) =>
      tx.membership.findFirst({
        where: { userId: user.id, status: "ACTIVE", deletedAt: null },
        select: { id: true, cabinetId: true },
      }),
    );
    if (!membership) return { ok: false as const, reason: "NO_ACTIVE_MEMBERSHIP" as const };
    return this.createNativeSession(user.id, membership, now);
  }

  private callbackUri(): string {
    if (!this.config.enabled) throw new Error("sessions disabled");
    return new URL("api/v1/auth/callback", `${this.config.appBaseUrl}/`).toString();
  }

  async beginLogin(now: number): Promise<BeginLogin> {
    if (!this.config.enabled || !this.oidc) throw new Error("sessions disabled");

    const redirectUri = this.callbackUri();
    const request = await this.oidc.createLoginRequest(redirectUri);
    const payload: AuthRequestPayload = {
      state: request.state,
      nonce: request.nonce,
      codeVerifier: request.codeVerifier,
      redirectUri,
      exp: now + AUTH_REQUEST_TTL_SECONDS,
    };

    return {
      redirectUrl: request.url,
      cookie: {
        value: signCookiePayload(payload, this.config.sessionSecret),
        maxAgeSeconds: AUTH_REQUEST_TTL_SECONDS,
      },
    };
  }

  async completeLogin(input: {
    query: CallbackParams;
    authRequestToken: string | null;
    now: number;
  }): Promise<CompleteLogin> {
    if (!this.config.enabled || !this.oidc) return { ok: false, reason: "DISABLED" };
    if (!input.authRequestToken) return { ok: false, reason: "NO_AUTH_REQUEST" };

    const request = readCookiePayload<AuthRequestPayload>(
      input.authRequestToken,
      this.config.sessionSecret,
    );
    if (!request || request.exp <= input.now) return { ok: false, reason: "AUTH_REQUEST_INVALID" };

    const callback = validateCallbackParams(input.query, request.state);
    if (!callback.ok) return { ok: false, reason: callback.reason };

    const { idToken } = await this.oidc.exchangeCode({
      code: callback.code,
      codeVerifier: request.codeVerifier,
      redirectUri: request.redirectUri,
    });

    const verified = await this.oidc.verifyIdToken(idToken, request.nonce);
    if (!verified.ok) return { ok: false, reason: verified.reason };

    const user = await this.prisma.withAuthBootstrap((tx) =>
      tx.user.upsert({
        where: { oidcSubject: verified.identity.subject },
        create: {
          oidcSubject: verified.identity.subject,
          email: verified.identity.email ?? `${verified.identity.subject}@users.noreply`,
          displayName:
            verified.identity.name ?? verified.identity.email ?? verified.identity.subject,
        },
        update: {
          email: verified.identity.email ?? undefined,
          displayName: verified.identity.name ?? undefined,
        },
        select: { id: true },
      }),
    );

    // A user may hold memberships in several cabinets; cabinet selection is a
    // later slice. For now the first active membership scopes the session. A
    // first-time invitee has no membership yet — consume a pending invitation
    // matching their verified email to create and activate one.
    let membership = await this.prisma.withAuthBootstrap((tx) =>
      tx.membership.findFirst({
        where: { userId: user.id, status: "ACTIVE" },
        select: { id: true, cabinetId: true },
      }),
    );
    if (!membership && verified.identity.email) {
      membership = await this.invitations.acceptForLogin(
        user.id,
        verified.identity.email,
        new Date(input.now * 1000),
      );
    }
    if (!membership) return { ok: false, reason: "NO_ACTIVE_MEMBERSHIP" };

    const session = await this.sessions.create({
      userId: user.id,
      membershipId: membership.id,
      cabinetId: membership.cabinetId,
      ttlSeconds: this.config.cookie.ttlSeconds,
      now: new Date(input.now * 1000),
    });

    const sessionToken = createSessionToken(
      { sid: session.id, exp: Math.floor(session.expiresAt.getTime() / 1000) },
      this.config.sessionSecret,
    );

    return { ok: true, sessionToken, maxAgeSeconds: this.config.cookie.ttlSeconds };
  }

  /** Revokes the cookie's session if present. Always safe to call. */
  async logout(sessionToken: string | null, now: number): Promise<void> {
    if (!this.config.enabled || !sessionToken) return;

    const payload = readSessionToken(sessionToken, this.config.sessionSecret, now);
    if (!payload) return;

    await this.sessions.revoke(payload.sid, new Date(now * 1000));
  }
}
