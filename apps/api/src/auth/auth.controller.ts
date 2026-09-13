import type { AuthSessionConfig } from "@dossier-calm/config";
import { nativeLoginSchema, signupSchema, type SessionIdentity } from "@dossier-calm/contracts";
import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";

import { createProblemDetails } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { AUTH_SESSION_CONFIG } from "./auth-session.config.js";
import { readCookie } from "./auth-context.middleware.js";
import { AUTH_REQUEST_COOKIE, AuthService } from "./auth.service.js";
import { SessionIdentityService } from "./session-identity.service.js";
import { LicenseRecovery } from "../licensing/license.guard.js";

type EnabledConfig = Extract<AuthSessionConfig, { enabled: true }>;

interface HttpResponse {
  cookie(name: string, value: string, options: Record<string, unknown>): void;
  clearCookie(name: string, options: Record<string, unknown>): void;
  redirect(url: string): void;
  status(code: number): HttpResponse;
  send(body?: unknown): void;
  json(body: unknown): void;
}

interface HttpRequest {
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  body?: unknown;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * OIDC login endpoints. Thin Express glue over {@link AuthService}: read cookies,
 * set cookies, redirect. All routes are public (no `@RequirePermission`); when
 * sessions are disabled they answer 404.
 */
@Controller("auth")
@LicenseRecovery()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly identities: SessionIdentityService,
    @Inject(AUTH_SESSION_CONFIG) private readonly config: AuthSessionConfig,
  ) {}

  private enabledConfig(): EnabledConfig {
    if (!this.config.enabled) throw new Error("sessions disabled");
    return this.config;
  }

  private cookieOptions(maxAgeSeconds: number): Record<string, unknown> {
    const { cookie } = this.enabledConfig();
    return {
      httpOnly: true,
      secure: cookie.secure,
      sameSite: cookie.sameSite,
      path: "/",
      maxAge: maxAgeSeconds * 1000,
    };
  }

  private setSession(
    res: HttpResponse,
    result: { sessionToken: string; maxAgeSeconds: number },
  ): void {
    res.cookie(
      this.enabledConfig().cookie.name,
      result.sessionToken,
      this.cookieOptions(result.maxAgeSeconds),
    );
  }

  /**
   * Sign-up creates a cabinet, so a burst of them is abuse rather than a
   * mistyped password. Five an hour per address is far above what any real
   * person needs.
   */
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post("register")
  async register(@Req() req: HttpRequest, @Res() res: HttpResponse): Promise<void> {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success)
      return void res
        .status(422)
        .json({ status: 422, code: "VALIDATION_FAILED", detail: "Invalid registration details." });
    const result = await this.auth.register(parsed.data);
    if (!result.ok)
      return void res.status(result.reason === "EMAIL_EXISTS" ? 409 : 404).json({
        status: result.reason === "EMAIL_EXISTS" ? 409 : 404,
        code: result.reason,
        detail: "Registration could not be completed.",
      });
    this.setSession(res, result);
    res.status(201).json({ ok: true });
  }

  /**
   * The password-guessing surface. Ten attempts a minute is more than a person
   * who has forgotten which password they used will ever need, and it takes an
   * offline-speed guessing loop down to a rate a human would have to wait out.
   * The reply to an over-limit caller is 429, not a hint about the account.
   */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post("login")
  async nativeLogin(@Req() req: HttpRequest, @Res() res: HttpResponse): Promise<void> {
    const parsed = nativeLoginSchema.safeParse(req.body);
    if (!parsed.success)
      return void res
        .status(422)
        .json({ status: 422, code: "VALIDATION_FAILED", detail: "Invalid sign-in details." });
    const result = await this.auth.loginNative(parsed.data);
    if (!result.ok)
      return void res.status(401).json({
        status: 401,
        code: "AUTHENTICATION_FAILED",
        detail: "Email or password is incorrect.",
      });
    this.setSession(res, result);
    res.status(204).send();
  }

  @Get("login")
  async login(@Res() res: HttpResponse): Promise<void> {
    if (!this.auth.enabled || this.auth.oidcEnabled === false) return void res.status(404).send();

    const { redirectUrl, cookie } = await this.auth.beginLogin(nowSeconds());
    res.cookie(AUTH_REQUEST_COOKIE, cookie.value, this.cookieOptions(cookie.maxAgeSeconds));
    res.redirect(redirectUrl);
  }

  @Get("callback")
  async callback(@Req() req: HttpRequest, @Res() res: HttpResponse): Promise<void> {
    if (!this.auth.enabled || this.auth.oidcEnabled === false) return void res.status(404).send();

    const config = this.enabledConfig();
    const query = req.query ?? {};
    const result = await this.auth.completeLogin({
      query: {
        code: typeof query.code === "string" ? query.code : undefined,
        state: typeof query.state === "string" ? query.state : undefined,
        error: typeof query.error === "string" ? query.error : undefined,
      },
      authRequestToken: readCookie(req.headers?.cookie, AUTH_REQUEST_COOKIE),
      now: nowSeconds(),
    });

    res.clearCookie(AUTH_REQUEST_COOKIE, { path: "/" });

    if (!result.ok) {
      const target = new URL("/", config.appBaseUrl);
      target.searchParams.set("auth_error", result.reason);
      return void res.redirect(target.toString());
    }

    res.cookie(config.cookie.name, result.sessionToken, this.cookieOptions(result.maxAgeSeconds));
    res.redirect(new URL("/", config.appBaseUrl).toString());
  }

  /**
   * The caller's own session context: who they are, which cabinet and membership
   * are active, and what that membership may do.
   *
   * Public at the controller level like its siblings — a `@RequirePermission`
   * here would be circular, since a client cannot know which permissions it
   * holds until it has asked. Authentication still gates the answer: the route
   * reads only what {@link AuthContextMiddleware} already resolved from the
   * session cookie, and answers 401 when there is nothing.
   *
   * The response describes the ACTIVE cabinet and membership only. A user with
   * memberships in several cabinets sees the one their session is scoped to and
   * learns nothing about the others; cabinet switching is a later slice.
   *
   * A non-ACTIVE membership (INVITED, SUSPENDED, DEACTIVATED) is reported
   * honestly with its status rather than refused, preserving the middleware's
   * existing policy: it resolves such a session and leaves the refusal to
   * `PermissionsGuard`, which answers 403 on every protected route. Collapsing
   * that into a 401 here would send a suspended member back to a login that
   * succeeds, and round again.
   */
  @Get("session")
  async session(@Req() req: HttpRequest & TenantRequest, @Res() res: HttpResponse): Promise<void> {
    if (!this.auth.enabled) return void res.status(404).send();

    const identity: SessionIdentity | null = await this.identities.findForRequest(req);
    if (!identity) {
      // One body for every unauthenticated cause. Which of them applied —
      // missing cookie, tampered cookie, expired or revoked session — is not the
      // caller's to learn.
      return void res.status(401).json(
        createProblemDetails({
          status: 401,
          code: "AUTHENTICATION_REQUIRED",
          title: "Authentication required",
          detail: "Sign in before accessing this resource.",
          requestId: resolveRequestId(req),
        }),
      );
    }

    res.status(200).json(identity);
  }

  @Post("logout")
  async logout(@Req() req: HttpRequest, @Res() res: HttpResponse): Promise<void> {
    if (!this.auth.enabled) return void res.status(404).send();

    const config = this.enabledConfig();
    const token = readCookie(req.headers?.cookie, config.cookie.name);
    await this.auth.logout(token, nowSeconds());
    res.clearCookie(config.cookie.name, { path: "/" });
    res.status(204).send();
  }
}
