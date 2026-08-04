import type { AuthSessionConfig } from "@dossier-calm/config";
import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";

import { AUTH_SESSION_CONFIG } from "./auth-session.config.js";
import { readCookie } from "./auth-context.middleware.js";
import { AUTH_REQUEST_COOKIE, AuthService } from "./auth.service.js";

type EnabledConfig = Extract<AuthSessionConfig, { enabled: true }>;

interface HttpResponse {
  cookie(name: string, value: string, options: Record<string, unknown>): void;
  clearCookie(name: string, options: Record<string, unknown>): void;
  redirect(url: string): void;
  status(code: number): HttpResponse;
  send(body?: unknown): void;
}

interface HttpRequest {
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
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
export class AuthController {
  constructor(
    private readonly auth: AuthService,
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

  @Get("login")
  async login(@Res() res: HttpResponse): Promise<void> {
    if (!this.auth.enabled) return void res.status(404).send();

    const { redirectUrl, cookie } = await this.auth.beginLogin(nowSeconds());
    res.cookie(AUTH_REQUEST_COOKIE, cookie.value, this.cookieOptions(cookie.maxAgeSeconds));
    res.redirect(redirectUrl);
  }

  @Get("callback")
  async callback(@Req() req: HttpRequest, @Res() res: HttpResponse): Promise<void> {
    if (!this.auth.enabled) return void res.status(404).send();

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
