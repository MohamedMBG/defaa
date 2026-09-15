import type {
  LegalAuthorityLevel,
  LegalKnowledgeDomain,
  LegalLanguage,
  LegalSourceType,
  LegalVerification,
} from "@defaa/contracts";
import { Prisma } from "@prisma/client";

/**
 * Storage-side retrieval for the legal corpus.
 *
 * Three independent strategies live here — exact reference, lexical, and
 * vector — because they fail in different ways. An exact article lookup finds
 * nothing when the user did not cite one; lexical search misses a passage that
 * uses different words for the same rule; vector search happily returns
 * «الفصل 231» for a question about «الفصل 230». Fusing them is the retriever's
 * job, and keeping them separate here is what makes that fusion inspectable.
 *
 * Every query runs on the caller's tenant transaction, so row-level security
 * decides visibility: shared law for everyone, a cabinet's own material for
 * that cabinet alone. The SQL never filters on `cabinet_id` as its only
 * protection, because an application-level filter is not an isolation
 * guarantee.
 */

/** A stored passage as retrieval sees it. The embedding never leaves the database. */
export interface LegalChunkRecord {
  id: string;
  knowledgeDomain: LegalKnowledgeDomain;
  cabinetId: string | null;
  sourceType: LegalSourceType;
  authorityLevel: LegalAuthorityLevel;
  lawCode: string;
  lawNameAr: string;
  lawNameFr: string | null;
  articleNumber: string | null;
  articleKey: string;
  articleTitle: string | null;
  content: string;
  contentNormalized: string;
  language: LegalLanguage;
  sourceName: string;
  sourceUrl: string | null;
  officialSource: boolean;
  verification: LegalVerification;
  publicationDate: Date | null;
  effectiveFrom: Date | null;
  effectiveUntil: Date | null;
  version: number;
  versionLabel: string | null;
  isCurrent: boolean;
  chunkIndex: number;
  chunkCount: number;
  metadata?: Record<string, unknown>;
}

/** Which strategy produced a candidate, and how strongly. */
export type LegalRetrievalStrategy = "exact" | "lexical" | "vector";

export interface LegalCandidate {
  chunk: LegalChunkRecord;
  strategy: LegalRetrievalStrategy;
  /** Strategy-local score in [0,1]. Comparable only within one strategy. */
  score: number;
  /** 1-based position within this strategy's own result list. */
  rank: number;
}

export interface LegalRetrievalScope {
  /**
   * Prefer texts in force. False also considers superseded versions, which a
   * lawyer needs when the governing law is the one that applied at the time of
   * the facts rather than the one in force today.
   */
  includeHistorical: boolean;
  /** ISO date. Answers as the law stood then, bounded by the effective range. */
  asOfDate?: string;
  /** Sample material stays out of answers unless a test explicitly wants it. */
  allowTestFixtures: boolean;
  /** Restricts to one corpus. Omitted means shared law plus own material. */
  knowledgeDomains?: readonly LegalKnowledgeDomain[];
  limit: number;
}

const SELECT_COLUMNS = Prisma.sql`
  c."id",
  c."knowledge_domain"   AS "knowledgeDomain",
  c."cabinet_id"         AS "cabinetId",
  c."source_type"        AS "sourceType",
  c."authority_level"    AS "authorityLevel",
  c."law_code"           AS "lawCode",
  c."law_name_ar"        AS "lawNameAr",
  c."law_name_fr"        AS "lawNameFr",
  c."article_number"     AS "articleNumber",
  c."article_key"        AS "articleKey",
  c."article_title"      AS "articleTitle",
  c."content",
  c."content_normalized" AS "contentNormalized",
  c."language",
  c."source_name"        AS "sourceName",
  c."source_url"         AS "sourceUrl",
  c."official_source"    AS "officialSource",
  c."verification",
  c."publication_date"   AS "publicationDate",
  c."effective_from"     AS "effectiveFrom",
  c."effective_until"    AS "effectiveUntil",
  c."version",
  c."version_label"      AS "versionLabel",
  c."is_current"         AS "isCurrent",
  c."chunk_index"        AS "chunkIndex",
  c."chunk_count"        AS "chunkCount",
  c."metadata"
`;

/**
 * The filters every strategy shares: which versions are in scope, and whether
 * sample material counts. Written once so a new retrieval path cannot
 * accidentally omit them and surface a repealed article as current law.
 */
function scopeFilter(scope: LegalRetrievalScope): Prisma.Sql {
  const clauses: Prisma.Sql[] = [];

  if (scope.asOfDate) {
    const asOf = Prisma.sql`${scope.asOfDate}::date`;
    clauses.push(
      Prisma.sql`(c."effective_from" IS NULL OR c."effective_from" <= ${asOf})`,
      Prisma.sql`(c."effective_until" IS NULL OR c."effective_until" >= ${asOf})`,
    );
  } else if (!scope.includeHistorical) {
    clauses.push(Prisma.sql`c."is_current" = true`);
  }

  if (!scope.allowTestFixtures) {
    clauses.push(Prisma.sql`c."verification" <> 'TEST_FIXTURE'`);
  }

  if (scope.knowledgeDomains && scope.knowledgeDomains.length > 0) {
    clauses.push(
      Prisma.sql`c."knowledge_domain"::text = ANY(${[...scope.knowledgeDomains]}::text[])`,
    );
  }

  return clauses.length === 0 ? Prisma.sql`TRUE` : Prisma.join(clauses, " AND ");
}

/**
 * Orders competing versions of the same article. Current first, then the most
 * recently effective, then the highest version number — so a historical query
 * that matches three versions still presents the one that governed last.
 */
const VERSION_ORDER = Prisma.sql`
  c."is_current" DESC,
  c."effective_from" DESC NULLS LAST,
  c."version" DESC
`;

export class LegalChunkRepository {
  /**
   * Exact article lookup — the strongest signal the system has, because the
   * user supplied the citation themselves.
   *
   * `articleKeys` are normalized article numbers. `lawCodes` narrows to the
   * laws the reference parser resolved; when it resolved none, the lookup runs
   * across every law and the reranker decides using the rest of the question.
   */
  async findByReference(
    tx: Prisma.TransactionClient,
    articleKeys: readonly string[],
    lawCodes: readonly string[],
    scope: LegalRetrievalScope,
  ): Promise<LegalChunkRecord[]> {
    if (articleKeys.length === 0) return [];

    const lawFilter =
      lawCodes.length > 0
        ? Prisma.sql`AND c."law_code" = ANY(${[...lawCodes]}::text[])`
        : Prisma.empty;

    return tx.$queryRaw<LegalChunkRecord[]>`
      SELECT ${SELECT_COLUMNS}
      FROM "legal_chunks" c
      WHERE c."article_key" = ANY(${[...articleKeys]}::text[])
        ${lawFilter}
        AND ${scopeFilter(scope)}
      ORDER BY ${VERSION_ORDER}, c."chunk_index" ASC
      LIMIT ${scope.limit}
    `;
  }

  /**
   * Full-text search over the generated `search_vector`.
   *
   * `to_tsquery` with the `simple` configuration, over terms the Arabic
   * normalizer has already stripped of punctuation — so the input can never
   * carry tsquery operators, and there is no configuration whose stemmer would
   * mangle Arabic. Terms are OR-ed by the caller; `ts_rank` and the reranker
   * decide which of the matches is actually evidence.
   */
  async searchLexical(
    tx: Prisma.TransactionClient,
    tsQuery: string,
    scope: LegalRetrievalScope,
  ): Promise<Array<LegalChunkRecord & { score: number }>> {
    if (!tsQuery.trim()) return [];

    return tx.$queryRaw<Array<LegalChunkRecord & { score: number }>>`
      SELECT ${SELECT_COLUMNS},
             ts_rank(c."search_vector", query) AS "score"
      FROM "legal_chunks" c, to_tsquery('simple', ${tsQuery}) query
      WHERE c."search_vector" @@ query
        AND ${scopeFilter(scope)}
      ORDER BY "score" DESC, ${VERSION_ORDER}
      LIMIT ${scope.limit}
    `;
  }

  /**
   * Cosine nearest neighbours over pgvector. Rows without an embedding are
   * skipped rather than treated as distant: an un-embedded article is missing
   * from this strategy, not irrelevant, and the other two strategies still see
   * it.
   */
  async searchVector(
    tx: Prisma.TransactionClient,
    embeddingLiteral: string,
    scope: LegalRetrievalScope,
  ): Promise<Array<LegalChunkRecord & { score: number }>> {
    return tx.$queryRaw<Array<LegalChunkRecord & { score: number }>>`
      SELECT ${SELECT_COLUMNS},
             1 - (c."embedding" <=> ${embeddingLiteral}::vector) AS "score"
      FROM "legal_chunks" c
      WHERE c."embedding" IS NOT NULL
        AND ${scopeFilter(scope)}
      ORDER BY c."embedding" <=> ${embeddingLiteral}::vector
      LIMIT ${scope.limit}
    `;
  }

  /**
   * Trigram match on the stored law title, for a question that names a law
   * without citing an article. Complements the alias catalog: the catalog
   * resolves wordings someone thought to register, this catches the rest.
   */
  async searchByLawName(
    tx: Prisma.TransactionClient,
    lawName: string,
    scope: LegalRetrievalScope,
  ): Promise<LegalChunkRecord[]> {
    if (!lawName.trim()) return [];

    return tx.$queryRaw<LegalChunkRecord[]>`
      SELECT ${SELECT_COLUMNS}
      FROM "legal_chunks" c
      WHERE similarity(c."law_name_ar", ${lawName}) > 0.4
        AND ${scopeFilter(scope)}
      ORDER BY similarity(c."law_name_ar", ${lawName}) DESC, ${VERSION_ORDER}
      LIMIT ${scope.limit}
    `;
  }
}
