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

/**
 * Native output width of every embedding model this application knows how to
 * call. Never guessed: a wrong width is not a configuration warning but a
 * corpus that silently fails to index, so an unlisted model must be added here
 * with its documented dimension before it can be selected.
 *
 * OpenAI's `text-embedding-3-*` models accept a `dimensions` request parameter
 * that truncates the output, so their entry is the native width and a smaller
 * configured width is honoured by asking the API for it. The other providers
 * emit a fixed width, which must match `EMBEDDING_DIMENSIONS` exactly.
 */
export const EMBEDDING_MODEL_DIMENSIONS: Record<string, { native: number; truncatable: boolean }> =
  {
    "text-embedding-3-small": { native: 1536, truncatable: true },
    "text-embedding-3-large": { native: 3072, truncatable: true },
    "text-embedding-ada-002": { native: 1536, truncatable: false },
    "embed-multilingual-v3.0": { native: 1024, truncatable: false },
    "embed-multilingual-light-v3.0": { native: 384, truncatable: false },
    "jina-embeddings-v3": { native: 1024, truncatable: false },
  };

/** Default model per provider. Multilingual wherever the provider offers one. */
export const EMBEDDING_PROVIDER_DEFAULT_MODEL = {
  none: "none",
  deterministic: "deterministic-hash-v1",
  openai: "text-embedding-3-small",
  cohere: "embed-multilingual-v3.0",
  jina: "jina-embeddings-v3",
} as const;

export const runtimeEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_NAME: z.string().min(1).default("defaa"),
    APP_VERSION: z.string().min(1).default("0.0.0"),
    APP_BASE_URL: z.string().url().optional(),
    API_PORT: z.coerce.number().int().positive().default(3001),
    LICENSE_ENFORCEMENT_ENABLED: booleanEnvSchema.default(false),
    LICENSE_PUBLIC_KEY_BASE64: z.string().min(1).optional(),
    GROQ_API_KEY: z.string().min(1).optional(),
    GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-20b"),
    /**
     * Off unless a deployment turns it on. The corpus ships
     * `IMPORTED_UNVERIFIED`: extracted from the official PDFs and never read
     * back against the publication article by article. A default of `true`
     * meant every deployment path that forgot this variable served unread legal
     * text to a lawyer, and the safe direction for that mistake is off.
     */
    LEGAL_RESEARCH_ENABLED: booleanEnvSchema.default(false),
    /**
     * Groq model used to write the grounded legal answer. It reasons over the
     * passages the retriever selected and never supplies law text of its own,
     * so this is an instruction-following choice rather than a knowledge one.
     * Left as a free string: Groq's catalogue changes faster than a release of
     * this application, and pinning an enum here has already gone stale once.
     * `llama-3.3-70b-versatile` was that stale pin: Groq decommissioned it, and
     * every legal question failed with a 404 until this default moved.
     */
    LEGAL_RESEARCH_MODEL: z.string().min(1).default("openai/gpt-oss-120b"),
    /**
     * Embedding provider for the legal corpus. `none` disables vector search;
     * retrieval then runs on exact-reference and lexical matching alone, which
     * is degraded but correct and needs no external credential.
     * `deterministic` is a local hashing provider for development and tests —
     * it is not a semantic model and must never back a production corpus.
     */
    EMBEDDING_PROVIDER: z
      .enum(["none", "deterministic", "openai", "cohere", "jina"])
      .default("none"),
    EMBEDDING_MODEL: z.string().min(1).optional(),
    EMBEDDING_API_KEY: z.string().min(1).optional(),
    /** Overrides the provider's default endpoint (self-hosted or proxied APIs). */
    EMBEDDING_BASE_URL: z.string().url().optional(),
    /**
     * Must equal the width of the `legal_chunks.embedding` column, which the
     * migration fixes so pgvector can index it. Changing it requires a new
     * migration and a full re-embed; see the knowledge-base runbook.
     */
    EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().max(4096).default(1024),
    /** Candidates pulled from each retrieval strategy before reranking. */
    LEGAL_RETRIEVAL_CANDIDATES: z.coerce.number().int().positive().max(200).default(24),
    /** Passages handed to the model after reranking. */
    LEGAL_RETRIEVAL_CONTEXT_SIZE: z.coerce.number().int().positive().max(20).default(8),
    /**
     * Minimum rerank score a passage needs before it may support an answer.
     * One threshold is never the whole relevance decision — see
     * `legal-relevance.ts` — but a passage below this is not evidence at all.
     */
    LEGAL_RELEVANCE_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.32),
    /**
     * Allows `TEST_FIXTURE` passages to be retrieved. Sample material must
     * never reach a lawyer as if it were law, so this defaults off and the
     * schema refuses it in production entirely.
     */
    LEGAL_ALLOW_TEST_FIXTURES: booleanEnvSchema.default(false),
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
    SESSION_COOKIE_NAME: z.string().min(1).default("defaa_session"),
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
    if (env.LICENSE_ENFORCEMENT_ENABLED && !env.LICENSE_PUBLIC_KEY_BASE64) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["LICENSE_PUBLIC_KEY_BASE64"],
        message: "A licence verification key is required when enforcement is enabled",
      });
    }
    // Half-configured embeddings are worse than none: ingestion would appear to
    // succeed and store rows that can never be found by semantic search.
    if (env.EMBEDDING_PROVIDER !== "none") {
      const model = env.EMBEDDING_MODEL ?? EMBEDDING_PROVIDER_DEFAULT_MODEL[env.EMBEDDING_PROVIDER];

      if (env.EMBEDDING_PROVIDER !== "deterministic" && !env.EMBEDDING_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["EMBEDDING_API_KEY"],
          message: `EMBEDDING_API_KEY is required when EMBEDDING_PROVIDER=${env.EMBEDDING_PROVIDER}`,
        });
      }

      if (env.EMBEDDING_PROVIDER === "deterministic" && env.NODE_ENV === "production") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["EMBEDDING_PROVIDER"],
          message:
            "EMBEDDING_PROVIDER=deterministic is a local hashing stub and cannot back a production corpus",
        });
      }

      const known = EMBEDDING_MODEL_DIMENSIONS[model];
      if (env.EMBEDDING_PROVIDER !== "deterministic") {
        if (!known) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["EMBEDDING_MODEL"],
            message: `Unknown embedding model "${model}". Add it to EMBEDDING_MODEL_DIMENSIONS with its documented output width first.`,
          });
        } else if (
          known.native !== env.EMBEDDING_DIMENSIONS &&
          !(known.truncatable && env.EMBEDDING_DIMENSIONS < known.native)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["EMBEDDING_DIMENSIONS"],
            message: `Embedding model "${model}" emits ${known.native} dimensions, which cannot produce the configured ${env.EMBEDDING_DIMENSIONS}`,
          });
        }
      }
    }

    // Sample legal material must never be answerable as if it were law.
    if (env.LEGAL_ALLOW_TEST_FIXTURES && env.NODE_ENV === "production") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["LEGAL_ALLOW_TEST_FIXTURES"],
        message: "LEGAL_ALLOW_TEST_FIXTURES cannot be true in production",
      });
    }

    if (env.LEGAL_RETRIEVAL_CONTEXT_SIZE > env.LEGAL_RETRIEVAL_CANDIDATES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["LEGAL_RETRIEVAL_CONTEXT_SIZE"],
        message: "LEGAL_RETRIEVAL_CONTEXT_SIZE cannot exceed LEGAL_RETRIEVAL_CANDIDATES",
      });
    }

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
      if (!env.CLAMAV_HOST || !env.CLAMAV_PORT) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["CLAMAV_HOST"],
          message: "CLAMAV_HOST and CLAMAV_PORT are required in production",
        });
      }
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

/**
 * An environment variable set to nothing is not set.
 *
 * `.env` files and container orchestrators both produce empty strings for a
 * variable an operator left blank — `GROQ_API_KEY=` in a file, `${VAR:-}` in a
 * compose interpolation. Zod sees a present value and rejects it against
 * `min(1)`, so a blank optional key refuses to boot the process rather than
 * being the absence it plainly is. Blank required values still fail, because
 * they are stripped to undefined and the field is not optional.
 */
function withoutBlankValues(input: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string" && value.trim() === "") continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export function validateRuntimeEnv(input: NodeJS.ProcessEnv = process.env): RuntimeEnv {
  return runtimeEnvSchema.parse(withoutBlankValues(input));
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

/** Malware scanning endpoint for uploaded legal documents. */
export type MalwareScanConfig = { enabled: false } | { enabled: true; host: string; port: number };

export function buildMalwareScanConfig(env: RuntimeEnv): MalwareScanConfig {
  if (!env.CLAMAV_HOST || !env.CLAMAV_PORT) return { enabled: false };
  return { enabled: true, host: env.CLAMAV_HOST, port: env.CLAMAV_PORT };
}

/**
 * قاعدة المعرفة القانونية — retrieval and grounded-generation settings for the
 * Moroccan legal knowledge base.
 *
 * Answer generation and embedding are separate capabilities on purpose. Groq
 * writes the explanation; it does not produce embeddings, and the corpus must
 * stay searchable even when no embedding credential exists. Either can be
 * absent without disabling the other.
 */
export interface EmbeddingConfig {
  provider: "none" | "deterministic" | "openai" | "cohere" | "jina";
  model: string;
  apiKey?: string;
  baseUrl?: string;
  dimensions: number;
}

export function buildEmbeddingConfig(env: RuntimeEnv): EmbeddingConfig {
  return {
    provider: env.EMBEDDING_PROVIDER,
    model: env.EMBEDDING_MODEL ?? EMBEDDING_PROVIDER_DEFAULT_MODEL[env.EMBEDDING_PROVIDER],
    ...(env.EMBEDDING_API_KEY ? { apiKey: env.EMBEDDING_API_KEY } : {}),
    ...(env.EMBEDDING_BASE_URL ? { baseUrl: env.EMBEDDING_BASE_URL } : {}),
    dimensions: env.EMBEDDING_DIMENSIONS,
  };
}

export interface LegalKnowledgeConfig {
  /** Grounded legal answering is available at all. */
  enabled: boolean;
  groqApiKey?: string;
  /** Model that writes the answer from retrieved passages. */
  answerModel: string;
  embedding: EmbeddingConfig;
  candidateCount: number;
  contextSize: number;
  minRelevanceScore: number;
  allowTestFixtures: boolean;
}

export function buildLegalKnowledgeConfig(env: RuntimeEnv): LegalKnowledgeConfig {
  return {
    enabled: env.LEGAL_RESEARCH_ENABLED,
    ...(env.GROQ_API_KEY ? { groqApiKey: env.GROQ_API_KEY } : {}),
    answerModel: env.LEGAL_RESEARCH_MODEL,
    embedding: buildEmbeddingConfig(env),
    candidateCount: env.LEGAL_RETRIEVAL_CANDIDATES,
    contextSize: env.LEGAL_RETRIEVAL_CONTEXT_SIZE,
    minRelevanceScore: env.LEGAL_RELEVANCE_MIN_SCORE,
    allowTestFixtures: env.LEGAL_ALLOW_TEST_FIXTURES,
  };
}
