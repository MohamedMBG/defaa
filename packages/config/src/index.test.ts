import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildAuthSessionConfig, formatEnvIssues, validateRuntimeEnv } from "./index.js";

describe("validateRuntimeEnv", () => {
  it("applies safe local defaults", () => {
    const env = validateRuntimeEnv({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.AUTH_SESSIONS_ENABLED).toBe(false);
    expect(env.API_PORT).toBe(3001);
    expect(env.WORKER_HEALTH_PORT).toBe(3002);
  });

  it("rejects invalid dependency URLs", () => {
    expect(() => validateRuntimeEnv({ DATABASE_URL: "not-a-url" })).toThrow(z.ZodError);
  });

  it("formats validation issues without exposing raw environment dumps", () => {
    const result = runtimeFailure({ REDIS_URL: "redis-local" });

    expect(result).toContain("REDIS_URL");
    expect(result).not.toContain("DATABASE_URL");
  });

  it("does not require OIDC or session secrets while sessions are disabled", () => {
    const env = validateRuntimeEnv({ AUTH_SESSIONS_ENABLED: "false" });

    expect(buildAuthSessionConfig(env)).toEqual({ enabled: false });
  });

  it("requires OIDC and session settings when sessions are enabled", () => {
    const result = runtimeFailure({ AUTH_SESSIONS_ENABLED: "true" });

    expect(result).toContain("APP_BASE_URL");
    expect(result).toContain("OIDC_ISSUER_URL");
    expect(result).toContain("OIDC_CLIENT_ID");
    expect(result).toContain("OIDC_CLIENT_SECRET");
    expect(result).toContain("SESSION_SECRET");
  });

  it("accepts local HTTP OIDC settings in development", () => {
    const env = validateRuntimeEnv({
      AUTH_SESSIONS_ENABLED: "true",
      APP_BASE_URL: "http://localhost:5173",
      OIDC_ISSUER_URL: "http://localhost:8080/realms/dossier-calm",
      OIDC_CLIENT_ID: "dossier-calm-local",
      OIDC_CLIENT_SECRET: "replace-me-local-only",
      SESSION_SECRET: "replace-me-with-at-least-32-local-chars",
    });

    expect(buildAuthSessionConfig(env)).toEqual({
      enabled: true,
      appBaseUrl: "http://localhost:5173",
      issuerUrl: "http://localhost:8080/realms/dossier-calm",
      clientId: "dossier-calm-local",
      clientSecret: "replace-me-local-only",
      scopes: ["openid", "profile", "email"],
      sessionSecret: "replace-me-with-at-least-32-local-chars",
      cookie: {
        name: "dossier_calm_session",
        secure: false,
        sameSite: "lax",
        ttlSeconds: 28800,
      },
    });
  });

  it("requires HTTPS and secure cookies for enabled production sessions", () => {
    const result = runtimeFailure({
      NODE_ENV: "production",
      AUTH_SESSIONS_ENABLED: "true",
      APP_BASE_URL: "http://app.example.invalid",
      OIDC_ISSUER_URL: "http://auth.example.invalid/realms/dossier-calm",
      OIDC_CLIENT_ID: "dossier-calm",
      OIDC_CLIENT_SECRET: "replace-me-production",
      SESSION_SECRET: "replace-me-with-at-least-32-production-chars",
      SESSION_COOKIE_SECURE: "false",
    });

    expect(result).toContain("APP_BASE_URL must use https");
    expect(result).toContain("OIDC_ISSUER_URL must use https");
    expect(result).toContain("SESSION_COOKIE_SECURE cannot be false");
  });

  it("defaults session cookies to secure for enabled production sessions", () => {
    const env = validateRuntimeEnv({
      NODE_ENV: "production",
      AUTH_SESSIONS_ENABLED: "true",
      APP_BASE_URL: "https://app.example.invalid",
      OIDC_ISSUER_URL: "https://auth.example.invalid/realms/dossier-calm",
      OIDC_CLIENT_ID: "dossier-calm",
      OIDC_CLIENT_SECRET: "replace-me-production",
      SESSION_SECRET: "replace-me-with-at-least-32-production-chars",
    });

    const config = buildAuthSessionConfig(env);

    expect(config.enabled).toBe(true);
    if (config.enabled) {
      expect(config.cookie.secure).toBe(true);
    }
  });
});

function runtimeFailure(input: NodeJS.ProcessEnv) {
  try {
    validateRuntimeEnv(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return formatEnvIssues(error);
    }
  }

  throw new Error("Expected validation failure");
}
