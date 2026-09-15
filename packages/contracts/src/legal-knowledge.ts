import { z } from "zod";

/**
 * قاعدة المعرفة القانونية — the Moroccan legal knowledge base wire contract.
 *
 * The database is the source of truth for Moroccan law. The language model
 * never supplies a law name, an article number, or a source URL: it receives
 * opaque `SOURCE_n` handles for the passages the retriever selected and may
 * cite nothing else. Everything a lawyer reads on a citation card in this
 * contract therefore comes from a stored row, resolved server-side after the
 * model answered.
 */

// ---------------------------------------------------------------------------
// Vocabulary. Mirrors the Prisma enums in packages/database/prisma/schema.prisma.
// ---------------------------------------------------------------------------

export const LEGAL_SOURCE_TYPES = [
  "LEGISLATION",
  "JURISPRUDENCE",
  "REGULATION",
  "DOCTRINE",
  "PROCEDURE",
  "TEMPLATE",
] as const;
export const legalSourceTypeSchema = z.enum(LEGAL_SOURCE_TYPES);
export type LegalSourceType = z.infer<typeof legalSourceTypeSchema>;

/**
 * Where a passage sits in the Moroccan hierarchy of norms. Retrieval ranks on
 * this: an enacted text outranks a commentary that merely describes it, and a
 * Cour de cassation ruling outranks a first-instance one. It is deliberately
 * finer-grained than {@link LEGAL_SOURCE_TYPES}, which says what kind of
 * document a passage came from rather than how much authority it carries.
 */
export const LEGAL_AUTHORITY_LEVELS = [
  "CONSTITUTION",
  "ORGANIC_LAW",
  "LEGISLATION",
  "REGULATION",
  "CASSATION_JURISPRUDENCE",
  "LOWER_JURISPRUDENCE",
  "ADMINISTRATIVE_GUIDANCE",
  "DOCTRINE",
] as const;
export const legalAuthorityLevelSchema = z.enum(LEGAL_AUTHORITY_LEVELS);
export type LegalAuthorityLevel = z.infer<typeof legalAuthorityLevelSchema>;

/** Descending authority weight used by the reranker. Higher outranks lower. */
export const LEGAL_AUTHORITY_WEIGHT: Record<LegalAuthorityLevel, number> = {
  CONSTITUTION: 1,
  ORGANIC_LAW: 0.96,
  LEGISLATION: 0.92,
  REGULATION: 0.82,
  CASSATION_JURISPRUDENCE: 0.7,
  LOWER_JURISPRUDENCE: 0.58,
  ADMINISTRATIVE_GUIDANCE: 0.45,
  DOCTRINE: 0.35,
};

/**
 * Which corpus a passage belongs to. `LEGAL_GLOBAL` is shared reference law and
 * carries no cabinet. `CABINET_PRIVATE` is one firm's own material and is
 * confined to that cabinet by row-level security. The two never mix in a single
 * retrieval result set without the caller asking for both explicitly, and a
 * private passage is never visible to another tenant.
 */
export const LEGAL_KNOWLEDGE_DOMAINS = ["LEGAL_GLOBAL", "CABINET_PRIVATE"] as const;
export const legalKnowledgeDomainSchema = z.enum(LEGAL_KNOWLEDGE_DOMAINS);
export type LegalKnowledgeDomain = z.infer<typeof legalKnowledgeDomainSchema>;

/**
 * Provenance state of a stored passage.
 *
 * - `OFFICIAL_VERIFIED` — transcribed from an official Moroccan source and
 *   checked by a human against that source.
 * - `IMPORTED_UNVERIFIED` — ingested but not yet checked. Usable, ranked lower,
 *   and surfaced to the reader as unverified.
 * - `TEST_FIXTURE` — sample material for automated tests. Never eligible for a
 *   production answer; the retriever excludes it unless fixtures are enabled.
 */
export const LEGAL_VERIFICATIONS = [
  "OFFICIAL_VERIFIED",
  "IMPORTED_UNVERIFIED",
  "TEST_FIXTURE",
] as const;
export const legalVerificationSchema = z.enum(LEGAL_VERIFICATIONS);
export type LegalVerification = z.infer<typeof legalVerificationSchema>;

export const LEGAL_LANGUAGES = ["AR", "FR"] as const;
export const legalLanguageSchema = z.enum(LEGAL_LANGUAGES);
export type LegalLanguage = z.infer<typeof legalLanguageSchema>;

/** How a user's wording maps onto a canonical law in the catalog. */
export const LEGAL_ALIAS_KINDS = [
  "FULL_TITLE_AR",
  "ABBREVIATION_AR",
  "FULL_TITLE_FR",
  "ABBREVIATION_FR",
  "INTERNAL_CODE",
] as const;
export const legalAliasKindSchema = z.enum(LEGAL_ALIAS_KINDS);
export type LegalAliasKind = z.infer<typeof legalAliasKindSchema>;

/**
 * What kind of pointer the user wrote. Moroccan drafting is not uniform: the
 * Code of Obligations and Contracts is divided into فصول (articles, "الفصل"),
 * while most later codes use مواد ("المادة"). Both mean "article" in English,
 * so the distinction is preserved here rather than flattened, and both are
 * matched against the same stored `articleNumber`.
 */
export const LEGAL_REFERENCE_TYPES = ["article", "law", "chapter"] as const;
export const legalReferenceTypeSchema = z.enum(LEGAL_REFERENCE_TYPES);
export type LegalReferenceType = z.infer<typeof legalReferenceTypeSchema>;

// ---------------------------------------------------------------------------
// Detected references
// ---------------------------------------------------------------------------

/**
 * One explicit legal pointer found in a question, e.g.
 * «الفصل 230 من قانون الالتزامات والعقود» or «article 230 DOC».
 *
 * `lawCode` is filled only when the wording resolved to a law in the catalog;
 * `law` keeps the user's own words either way, so an unrecognised law name is
 * still visible in diagnostics instead of silently disappearing.
 */
export const legalReferenceSchema = z.object({
  referenceType: legalReferenceTypeSchema,
  /** The law as the user wrote it, trimmed. Undefined for a bare article number. */
  law: z.string().min(1).optional(),
  /** Canonical catalog code (e.g. `DOC`), when the wording resolved to one. */
  lawCode: z.string().min(1).optional(),
  /** Western-digit article number as written, e.g. `230` or `12-3`. */
  articleNumber: z.string().min(1).optional(),
  provisionType: z.enum(["فصل", "مادة"]).optional(),
});

export type LegalReference = z.infer<typeof legalReferenceSchema>;

// ---------------------------------------------------------------------------
// Retrieved sources and citations
// ---------------------------------------------------------------------------

/**
 * A retrieved passage as the API exposes it. Embeddings, normalized search
 * text, and internal scoring features are deliberately absent: they are
 * retrieval mechanics, not something a lawyer can act on, and shipping them
 * would invite a client to re-rank results the server is responsible for.
 */
export const legalCitationSchema = z.object({
  id: z.string().uuid(),
  /** 1-based marker rendered in the answer text as `[1]`, `[2]`, … */
  marker: z.number().int().positive(),
  sourceType: legalSourceTypeSchema,
  authorityLevel: legalAuthorityLevelSchema,
  lawCode: z.string().min(1),
  lawName: z.string().min(1),
  lawNameFr: z.string().min(1).optional(),
  articleNumber: z.string().min(1).optional(),
  articleTitle: z.string().min(1).optional(),
  /** Canonical stored wording, truncated for display. Never model-generated. */
  excerpt: z.string().min(1),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url().optional(),
  /** True when the passage came from an official Moroccan publisher. */
  officialSource: z.boolean(),
  verification: legalVerificationSchema,
  isCurrent: z.boolean(),
  effectiveFrom: z.string().optional(),
  effectiveUntil: z.string().optional(),
  publicationDate: z.string().optional(),
  version: z.number().int().positive(),
  versionLabel: z.string().min(1).optional(),
  sourceTitle: z.string().optional(),
  consolidationDate: z.string().optional(),
  retrievedAt: z.string().optional(),
  sourceSha256: z.string().optional(),
  currencyStatus: z.enum(["unconfirmed"]).optional(),
  pageStart: z.number().int().positive().optional(),
  pageEnd: z.number().int().positive().optional(),
  language: legalLanguageSchema,
  /** Final rerank score in [0,1]. Comparative only; not a confidence measure. */
  score: z.number().min(0).max(1),
});

export type LegalCitation = z.infer<typeof legalCitationSchema>;

export const LEGAL_ANSWER_CONFIDENCES = ["high", "medium", "low"] as const;
export const legalAnswerConfidenceSchema = z.enum(LEGAL_ANSWER_CONFIDENCES);
export type LegalAnswerConfidence = z.infer<typeof legalAnswerConfidenceSchema>;

/**
 * The answer contract. `citations` is a separate structured list rather than
 * markup inside `answer`, so the interface never has to parse metadata out of
 * generated prose — and so a citation that failed validation simply is not
 * there, instead of remaining as convincing-looking text.
 *
 * `grounded` is false only for the insufficient-evidence answer, which is a
 * legitimate, professionally worded response and not an error.
 */
export const legalAnswerSchema = z.object({
  answer: z.string().min(1),
  citations: z.array(legalCitationSchema),
  grounded: z.boolean(),
  insufficientSources: z.boolean(),
  confidence: legalAnswerConfidenceSchema,
  /** References the parser recognised, echoed back for the interface. */
  detectedReferences: z.array(legalReferenceSchema),
});

export type LegalAnswer = z.infer<typeof legalAnswerSchema>;

/**
 * Prior turns help resolve follow-up questions ("what should I do next?").
 * They are context only, never legal evidence; the answer still has to cite
 * sources retrieved for this request.
 */
export const legalConversationTurnSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(600),
  })
  .strict();

export type LegalConversationTurn = z.infer<typeof legalConversationTurnSchema>;

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

export const LEGAL_QUESTION_MAX_LENGTH = 1200;

export const legalAskSchema = z
  .object({
    question: z.string().trim().min(3).max(LEGAL_QUESTION_MAX_LENGTH),
    /**
     * Retrieval prefers texts in force. Set this to also consider superseded
     * versions, which a lawyer needs when the governing law is the one that
     * applied at the time of the facts.
     */
    includeHistorical: z.boolean().default(false),
    /**
     * Answer as the law stood on this date (ISO `YYYY-MM-DD`). Implies
     * historical retrieval bounded by the date rather than by `isCurrent`.
     */
    asOfDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "asOfDate must be an ISO date (YYYY-MM-DD)")
      .optional(),
    /** Bounded prior turns for legal follow-ups; never used as a source. */
    conversation: z.array(legalConversationTurnSchema).max(6).optional(),
  })
  .strict();

export type LegalAsk = z.infer<typeof legalAskSchema>;

// ---------------------------------------------------------------------------
// Model output
// ---------------------------------------------------------------------------

/**
 * Opaque handle format the model is allowed to cite. Sequential and
 * meaningless on purpose: the model cannot derive a law, an article, or a URL
 * from it, so the only way to produce a valid citation is to use a passage it
 * was actually given.
 */
export const LEGAL_SOURCE_HANDLE_PATTERN = /^SOURCE_(\d{1,2})$/;

export function legalSourceHandle(index: number): string {
  return `SOURCE_${index + 1}`;
}

/**
 * Parses a model-supplied handle back to a 0-based index into the passage set.
 * Returns undefined for anything malformed, including the invented handles a
 * model produces when it has nothing to cite (`SOURCE_999`).
 */
export function parseLegalSourceHandle(value: string): number | undefined {
  const match = LEGAL_SOURCE_HANDLE_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const index = Number(match[1]) - 1;
  return index >= 0 ? index : undefined;
}

/**
 * What the language model must return. Validated server-side before any part
 * of it reaches a lawyer: a response that does not parse is treated as a
 * provider failure, never as an answer.
 */
export const groqLegalAnswerSchema = z
  .object({
    answer: z.string().trim().min(1),
    citations: z
      .array(
        z.object({
          sourceId: z.string().trim().min(1),
          claim: z.string().trim().min(1).max(400).optional(),
        }),
      )
      .default([]),
    confidence: legalAnswerConfidenceSchema.default("medium"),
    insufficientSources: z.boolean().default(false),
  })
  .passthrough();

export type GroqLegalAnswer = z.infer<typeof groqLegalAnswerSchema>;

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

/** One canonical Moroccan law as the catalog endpoint exposes it. */
export const legalCodeSummarySchema = z.object({
  code: z.string().min(1),
  nameAr: z.string().min(1),
  nameFr: z.string().min(1).optional(),
  sourceType: legalSourceTypeSchema,
  authorityLevel: legalAuthorityLevelSchema,
  officialSourceName: z.string().min(1),
  officialSourceUrl: z.string().url().optional(),
  /** Number of retrievable passages currently stored for this law. */
  chunkCount: z.number().int().nonnegative(),
  /** Number of those passages that are human-verified against the official text. */
  verifiedChunkCount: z.number().int().nonnegative(),
});

export type LegalCodeSummary = z.infer<typeof legalCodeSummarySchema>;
