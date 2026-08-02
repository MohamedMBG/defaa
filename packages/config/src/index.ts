import { z } from "zod";

const booleanEnvSchema = z.preprocess((value) => {
  if (value === undefined) return undefined;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}, z.boolean());

export const runtimeEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_NAME: z.string().min(1).default("dossier-calm"),
    APP_VERSION: z.string().min(1).default("0.0.0"),
    APP_BASE_URL: z.string().url().optional(),
    API_PORT: z.coerce.number().int().positive().default(3001),
    WORKER_HEALTH_PORT: z.coerce.number().int().positive().default(3002),
    DATABASE_URL: z.string().url().optional(),
    REDIS_URL: z.string().url().optional(),
    S3_ENDPOINT: z.string().url().optional(),
    S3_BUCKET: z.string().min(1).optional(),
    AUTH_SESSIONS_ENABLED: booleanEnvSchema.default(false),
    OIDC_ISSUER_URL: z.string().url().optional(),
    OIDC_CLIENT_ID: z.string().min(1).optional(),
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    OIDC_SCOPES: z.string().min(1).default("openid profile email"),
    SESSION_SECRET: z.string().min(32).optional(),
    SESSION_COOKIE_NAME: z.string().min(1).default("dossier_calm_session"),
    SESSION_COOKIE_SECURE: booleanEnvSchema.optional(),
    SESSION_COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
    SESSION_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .max(60 * 60 * 24)
      .default(60 * 60 * 8),
    MAILPIT_SMTP_URL: z.string().url().optional(),
    CLAMAV_HOST: z.string().min(1).optional(),
    CLAMAV_PORT: z.coerce.number().int().positive().optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  })
  .superRefine((env, ctx) => {
    if (!env.AUTH_SESSIONS_ENABLED) return;

    for (const key of [
      "APP_BASE_URL",
      "OIDC_ISSUER_URL",
      "OIDC_CLIENT_ID",
      "OIDC_CLIENT_SECRET",
      "SESSION_SECRET",
    ] as const) {
      if (!env[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when AUTH_SESSIONS_ENABLED=true`,
        });
      }
    }

    if (env.NODE_ENV === "production") {
      if (env.APP_BASE_URL && new URL(env.APP_BASE_URL).protocol !== "https:") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["APP_BASE_URL"],
          message: "APP_BASE_URL must use https in production when sessions are enabled",
        });
      }

      if (env.OIDC_ISSUER_URL && new URL(env.OIDC_ISSUER_URL).protocol !== "https:") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["OIDC_ISSUER_URL"],
          message: "OIDC_ISSUER_URL must use https in production when sessions are enabled",
        });
      }

      if (env.SESSION_COOKIE_SECURE === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SESSION_COOKIE_SECURE"],
          message: "SESSION_COOKIE_SECURE cannot be false in production when sessions are enabled",
        });
      }
    }
  });

export type RuntimeEnv = z.infer<typeof runtimeEnvSchema>;

export function validateRuntimeEnv(input: NodeJS.ProcessEnv = process.env): RuntimeEnv {
  return runtimeEnvSchema.parse(input);
}

export type AuthSessionConfig =
  | { enabled: false }
  | {
      enabled: true;
      appBaseUrl: string;
      issuerUrl: string;
      clientId: string;
      clientSecret: string;
      scopes: string[];
      sessionSecret: string;
      cookie: {
        name: string;
        secure: boolean;
        sameSite: "lax" | "strict" | "none";
        ttlSeconds: number;
      };
    };

export function buildAuthSessionConfig(env: RuntimeEnv): AuthSessionConfig {
  if (!env.AUTH_SESSIONS_ENABLED) return { enabled: false };

  return {
    enabled: true,
    appBaseUrl: requireAuthValue(env.APP_BASE_URL, "APP_BASE_URL"),
    issuerUrl: requireAuthValue(env.OIDC_ISSUER_URL, "OIDC_ISSUER_URL"),
    clientId: requireAuthValue(env.OIDC_CLIENT_ID, "OIDC_CLIENT_ID"),
    clientSecret: requireAuthValue(env.OIDC_CLIENT_SECRET, "OIDC_CLIENT_SECRET"),
    scopes: env.OIDC_SCOPES.split(/\s+/).filter(Boolean),
    sessionSecret: requireAuthValue(env.SESSION_SECRET, "SESSION_SECRET"),
    cookie: {
      name: env.SESSION_COOKIE_NAME,
      secure: env.SESSION_COOKIE_SECURE ?? env.NODE_ENV === "production",
      sameSite: env.SESSION_COOKIE_SAME_SITE,
      ttlSeconds: env.SESSION_TTL_SECONDS,
    },
  };
}

function requireAuthValue(value: string | undefined, key: string): string {
  if (!value) {
    throw new Error(`${key} is required when AUTH_SESSIONS_ENABLED=true`);
  }

  return value;
}

export function formatEnvIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
}
