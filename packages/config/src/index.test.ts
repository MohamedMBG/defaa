import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildAuthSessionConfig,
  buildLegalKnowledgeConfig,
  formatEnvIssues,
  validateRuntimeEnv,
} from "./index.js";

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

  it("requires only native session settings when OIDC is omitted", () => {
    const result = runtimeFailure({ AUTH_SESSIONS_ENABLED: "true" });

    expect(result).toContain("APP_BASE_URL");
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
      CLAMAV_HOST: "clamav",
      CLAMAV_PORT: "3310",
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

describe("legal knowledge base configuration", () => {
  it("defaults to a corpus with no embedding provider, which is a supported state", () => {
    const config = buildLegalKnowledgeConfig(validateRuntimeEnv({}));

    // Without an embedding credential the retriever still answers from
    // exact-reference and lexical matching. Degraded recall, never a wrong
    // answer, and no external dependency to stand up first.
    expect(config.embedding.provider).toBe("none");
    expect(config.embedding.dimensions).toBe(1024);
    expect(config.answerModel).toBe("llama-3.3-70b-versatile");
    expect(config.allowTestFixtures).toBe(false);
  });

  it("requires a credential for a hosted embedding provider", () => {
    // Half-configured embeddings are worse than none: ingestion would appear to
    // succeed and store rows semantic search can never find.
    expect(runtimeFailure({ EMBEDDING_PROVIDER: "cohere" })).toContain("EMBEDDING_API_KEY");
  });

  it("refuses an embedding model whose width cannot fill the vector column", () => {
    const result = runtimeFailure({
      EMBEDDING_PROVIDER: "cohere",
      EMBEDDING_API_KEY: "test-key",
      EMBEDDING_MODEL: "embed-multilingual-light-v3.0",
      EMBEDDING_DIMENSIONS: "1024",
    });

    expect(result).toContain("EMBEDDING_DIMENSIONS");
    expect(result).toContain("384");
  });

  it("accepts a truncatable model asked for a narrower vector", () => {
    // text-embedding-3-* accept a `dimensions` request parameter, so a 1536-wide
    // model can legitimately fill a 1024-wide column.
    const config = buildLegalKnowledgeConfig(
      validateRuntimeEnv({
        EMBEDDING_PROVIDER: "openai",
        EMBEDDING_API_KEY: "test-key",
        EMBEDDING_DIMENSIONS: "1024",
      }),
    );

    expect(config.embedding.model).toBe("text-embedding-3-small");
    expect(config.embedding.dimensions).toBe(1024);
  });

  it("refuses an embedding model with no documented width", () => {
    // A guessed dimension is not a configuration warning but a corpus that
    // silently fails to index.
    expect(
      runtimeFailure({
        EMBEDDING_PROVIDER: "openai",
        EMBEDDING_API_KEY: "test-key",
        EMBEDDING_MODEL: "some-unreleased-model",
      }),
    ).toContain("EMBEDDING_MODEL");
  });

  it("refuses the local hashing stub and test fixtures in production", () => {
    expect(
      runtimeFailure({ NODE_ENV: "production", EMBEDDING_PROVIDER: "deterministic" }),
    ).toContain("EMBEDDING_PROVIDER");
    expect(runtimeFailure({ NODE_ENV: "production", LEGAL_ALLOW_TEST_FIXTURES: "true" })).toContain(
      "LEGAL_ALLOW_TEST_FIXTURES",
    );
  });

  it("refuses to send the model more passages than retrieval produces", () => {
    expect(
      runtimeFailure({ LEGAL_RETRIEVAL_CANDIDATES: "4", LEGAL_RETRIEVAL_CONTEXT_SIZE: "8" }),
    ).toContain("LEGAL_RETRIEVAL_CONTEXT_SIZE");
  });
});

describe("blank environment values", () => {
  /**
   * A container orchestrator interpolates an unset variable to an empty string,
   * and an operator leaves `GROQ_API_KEY=` in a file all the time. Neither is a
   * value, and neither may stop the process from booting.
   */
  it("treats a blank optional key as unset rather than as an invalid value", () => {
    const env = validateRuntimeEnv({
      NODE_ENV: "production",
      GROQ_API_KEY: "",
      EMBEDDING_API_KEY: "   ",
      EMBEDDING_MODEL: "",
    });

    expect(env.GROQ_API_KEY).toBeUndefined();
    expect(env.EMBEDDING_API_KEY).toBeUndefined();
    expect(env.EMBEDDING_MODEL).toBeUndefined();
  });

  it("still rejects a blank value for a key that is required", () => {
    // Stripping the blank does not soften the rule: APP_BASE_URL is absent, and
    // sessions cannot be enabled without it.
    expect(() =>
      validateRuntimeEnv({
        NODE_ENV: "production",
        AUTH_SESSIONS_ENABLED: "true",
        SESSION_SECRET: "a-session-secret-of-at-least-32-characters",
        APP_BASE_URL: "",
      }),
    ).toThrow(/APP_BASE_URL is required/);
  });
});
