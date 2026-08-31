import { z } from "zod";

const booleanEnvSchema = z.preprocess((value) => {
  if (value === undefined) return undefined;
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}, z.boolean());

const smtpUrlSchema = z
  .string()
  .url()
  .refine((value) => ["smtp:", "smtps:"].includes(new URL(value).protocol), {
    message: "SMTP URLs must use smtp:// or smtps://",
  });

export const runtimeEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_NAME: z.string().min(1).default("dossier-calm"),
    APP_VERSION: z.string().min(1).default("0.0.0"),
    APP_BASE_URL: z.string().url().optional(),
    API_PORT: z.coerce.number().int().positive().default(3001),
    GROQ_API_KEY: z.string().min(1).optional(),
    GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-20b"),
    WORKER_HEALTH_PORT: z.coerce.number().int().positive().default(3002),
    DATABASE_URL: z.string().url().optional(),
    REDIS_URL: z.string().url().optional(),
    S3_ENDPOINT: z.string().url().optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_REGION: z.string().min(1).default("us-east-1"),
    /**
     * MinIO and most self-hosted gateways address a bucket by path rather than
     * by DNS subdomain, which is why this defaults on. Set it false only for a
     * provider that actually serves virtual-hosted style.
     */
    S3_FORCE_PATH_STYLE: booleanEnvSchema.default(true),
    AUTH_SESSIONS_ENABLED: booleanEnvSchema.default(false),
    NATIVE_AUTH_ENABLED: booleanEnvSchema.default(true),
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
    SMTP_URL: smtpUrlSchema.optional(),
    SMTP_FROM: z.string().email().optional(),
    MAILPIT_SMTP_URL: smtpUrlSchema.optional(),
    DEADLINE_REMINDERS_ENABLED: booleanEnvSchema.default(false),
    DEADLINE_REMINDER_INTERVAL_SECONDS: z.coerce.number().int().positive().default(300),
    DEADLINE_REMINDER_WINDOW_HOURS: z.coerce.number().int().positive().default(48),
    DEADLINE_REMINDER_BATCH_SIZE: z.coerce.number().int().positive().max(500).default(50),
    DEADLINE_REMINDER_MAX_ATTEMPTS: z.coerce.number().int().positive().max(20).default(5),
    CLAMAV_HOST: z.string().min(1).optional(),
    CLAMAV_PORT: z.coerce.number().int().positive().optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  })
  .superRefine((env, ctx) => {
    if (env.DEADLINE_REMINDERS_ENABLED) {
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["DATABASE_URL"],
          message: "DATABASE_URL is required when DEADLINE_REMINDERS_ENABLED=true",
        });
      }

      if (!env.SMTP_URL && !env.MAILPIT_SMTP_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SMTP_URL"],
          message: "SMTP_URL or MAILPIT_SMTP_URL is required when DEADLINE_REMINDERS_ENABLED=true",
        });
      }

      if (!env.SMTP_FROM) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["SMTP_FROM"],
          message: "SMTP_FROM is required when DEADLINE_REMINDERS_ENABLED=true",
        });
      }
    }

    if (!env.AUTH_SESSIONS_ENABLED) return;

    for (const key of ["APP_BASE_URL", "SESSION_SECRET"] as const) {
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
      issuerUrl?: string;
      clientId?: string;
      clientSecret?: string;
      scopes: string[];
      sessionSecret: string;
      cookie: {
        name: string;
        secure: boolean;
        sameSite: "lax" | "strict" | "none";
        ttlSeconds: number;
      };
      smtp?: { url: string; from: string };
    };

export function buildAuthSessionConfig(env: RuntimeEnv): AuthSessionConfig {
  if (!env.AUTH_SESSIONS_ENABLED) return { enabled: false };

  return {
    enabled: true,
    appBaseUrl: requireAuthValue(env.APP_BASE_URL, "APP_BASE_URL"),
    issuerUrl: env.OIDC_ISSUER_URL,
    clientId: env.OIDC_CLIENT_ID,
    clientSecret: env.OIDC_CLIENT_SECRET,
    scopes: env.OIDC_SCOPES.split(/\s+/).filter(Boolean),
    sessionSecret: requireAuthValue(env.SESSION_SECRET, "SESSION_SECRET"),
    cookie: {
      name: env.SESSION_COOKIE_NAME,
      secure: env.SESSION_COOKIE_SECURE ?? env.NODE_ENV === "production",
      sameSite: env.SESSION_COOKIE_SAME_SITE,
      ttlSeconds: env.SESSION_TTL_SECONDS,
    },
    ...((env.SMTP_URL || env.MAILPIT_SMTP_URL) && env.SMTP_FROM
      ? { smtp: { url: env.SMTP_URL ?? env.MAILPIT_SMTP_URL!, from: env.SMTP_FROM } }
      : {}),
  };
}

function requireAuthValue(value: string | undefined, key: string): string {
  if (!value) {
    throw new Error(`${key} is required when AUTH_SESSIONS_ENABLED=true`);
  }

  return value;
}

export type SmtpConfig =
  | { enabled: false }
  | {
      enabled: true;
      url: string;
      from: string;
    };

export function buildSmtpConfig(env: RuntimeEnv): SmtpConfig {
  if (!env.DEADLINE_REMINDERS_ENABLED) return { enabled: false };

  return {
    enabled: true,
    url: requireReminderValue(env.SMTP_URL ?? env.MAILPIT_SMTP_URL, "SMTP_URL"),
    from: requireReminderValue(env.SMTP_FROM, "SMTP_FROM"),
  };
}

export interface DeadlineReminderConfig {
  enabled: boolean;
  intervalSeconds: number;
  windowHours: number;
  batchSize: number;
  maxAttempts: number;
}

export function buildDeadlineReminderConfig(env: RuntimeEnv): DeadlineReminderConfig {
  return {
    enabled: env.DEADLINE_REMINDERS_ENABLED,
    intervalSeconds: env.DEADLINE_REMINDER_INTERVAL_SECONDS,
    windowHours: env.DEADLINE_REMINDER_WINDOW_HOURS,
    batchSize: env.DEADLINE_REMINDER_BATCH_SIZE,
    maxAttempts: env.DEADLINE_REMINDER_MAX_ATTEMPTS,
  };
}

function requireReminderValue(value: string | undefined, key: string): string {
  if (!value) {
    throw new Error(`${key} is required when DEADLINE_REMINDERS_ENABLED=true`);
  }

  return value;
}

export function formatEnvIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
}

/**
 * Object storage for الوثائق. Disabled unless an endpoint, a bucket, and both
 * credentials are configured: half-configured storage is worse than none,
 * because an upload would appear to succeed and then have nowhere to land.
 */
export type StorageConfig =
  | { enabled: false }
  | {
      enabled: true;
      endpoint: string;
      bucket: string;
      region: string;
      accessKeyId: string;
      secretAccessKey: string;
      forcePathStyle: boolean;
    };

export function buildStorageConfig(env: RuntimeEnv): StorageConfig {
  if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    return { enabled: false };
  }

  return {
    enabled: true,
    endpoint: env.S3_ENDPOINT,
    bucket: env.S3_BUCKET,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  };
}
