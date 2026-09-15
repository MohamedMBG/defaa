import type { LegalKnowledgeConfig } from "@defaa/config";
import type { LegalReference } from "@defaa/contracts";
import { createLogger } from "@defaa/observability";
import { Inject, Injectable } from "@nestjs/common";

import { PrismaService } from "../prisma.service.js";
import { toTsQueryInput } from "./arabic-text.js";
import {
  EmbeddingUnavailableError,
  toVectorLiteral,
  type EmbeddingProvider,
} from "./embedding.provider.js";
import { LegalCatalogService } from "./legal-catalog.service.js";
import {
  LegalChunkRepository,
  type LegalCandidate,
  type LegalChunkRecord,
  type LegalRetrievalScope,
} from "./legal-chunk.repository.js";
import {
  LEGAL_EMBEDDING_PROVIDER,
  LEGAL_KNOWLEDGE_CONFIG,
  LEGAL_RERANKER,
} from "./legal-knowledge.config.js";
import { hasExactArticleReference, parseLegalReferences } from "./legal-reference.parser.js";
import type { LegalReranker, RerankedChunk } from "./legal-reranker.js";
import { validateRelevance, type RelevanceDecision } from "./legal-relevance.js";

/**
 * Hybrid retrieval over the Moroccan legal corpus.
 *
 * The order of operations is the design. An explicit citation is resolved
 * deterministically first, because the user already told the system which text
 * they mean; only then does the wide search run, and only then is the combined
 * set narrowed. Semantic similarity is the last and weakest voice in that
 * sequence rather than the first and loudest, which is the difference between
 * retrieving «الفصل 230» and retrieving something that reads like it.
 *
 * All three strategies run inside one tenant transaction, so row-level
 * security — not an application-level filter — decides what is visible: shared
 * law for every cabinet, a firm's own material for that firm alone.
 */

export interface LegalRetrievalInput {
  question: string;
  /** Last user prompt, used to retrieve context for a short follow-up. */
  contextQuestion?: string;
  cabinetId: string;
  includeHistorical: boolean;
  asOfDate?: string;
  requestId: string;
}

export interface LegalRetrievalResult {
  /** References in the current message only; exact-quotation mode uses these. */
  currentReferences: LegalReference[];
  /** References in the current message plus prior user context. */
  references: LegalReference[];
  candidates: LegalCandidate[];
  ranked: RerankedChunk[];
  decision: RelevanceDecision;
  /** Which strategies actually ran, for logs and for the readiness picture. */
  strategies: { exact: number; lexical: number; vector: number | "unavailable" };
}

@Injectable()
export class LegalRetrievalService {
  private readonly logger = createLogger("api");

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: LegalChunkRepository,
    private readonly catalog: LegalCatalogService,
    @Inject(LEGAL_EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(LEGAL_RERANKER) private readonly reranker: LegalReranker,
    @Inject(LEGAL_KNOWLEDGE_CONFIG) private readonly config: LegalKnowledgeConfig,
  ) {}

  async retrieve(input: LegalRetrievalInput): Promise<LegalRetrievalResult> {
    const startedAt = Date.now();
    const resolver = await this.catalog.resolver();
    const currentReferences = parseLegalReferences(input.question, resolver);
    const references = parseLegalReferences(
      [input.contextQuestion, input.question].filter(Boolean).join("\n"),
      resolver,
    );
    const retrievalQuestion = [input.contextQuestion, input.question].filter(Boolean).join("\n");

    const scope: LegalRetrievalScope = {
      includeHistorical: input.includeHistorical,
      ...(input.asOfDate ? { asOfDate: input.asOfDate } : {}),
      allowTestFixtures: this.config.allowTestFixtures,
      limit: this.config.candidateCount,
    };

    // Embedding is a network call and must not hold a database transaction
    // open. A failure here removes one strategy; it never fails the question,
    // because exact and lexical retrieval are independently sufficient.
    const exactRequested = hasExactArticleReference(references);
    const embeddingLiteral = exactRequested
      ? undefined
      : await this.embedQuestion(retrievalQuestion, input.requestId);

    const tsQuery = toTsQueryInput(retrievalQuestion);
    const articleKeys = [
      ...new Set(
        references
          .filter((reference) => reference.referenceType === "article")
          .map((reference) => reference.articleNumber)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const lawCodes = [
      ...new Set(
        references
          .map((reference) => reference.lawCode)
          .filter((value): value is string => Boolean(value)),
      ),
    ];

    const { exact, lexical, vector, byLawName } = await this.prisma.withTenant(
      input.cabinetId,
      async (tx) => {
        const [exactRows, lexicalRows, vectorRows] = await Promise.all([
          this.repository.findByReference(tx, articleKeys, lawCodes, scope),
          exactRequested ? Promise.resolve([]) : this.repository.searchLexical(tx, tsQuery, scope),
          embeddingLiteral
            ? this.repository.searchVector(tx, embeddingLiteral, scope)
            : Promise.resolve([]),
        ]);

        // A question that names a law without citing an article still deserves
        // that law's provisions, even where the wording never matched a stored
        // alias exactly.
        const unresolvedLawName = references.find(
          (reference) => reference.law && !reference.lawCode,
        )?.law;
        const byLawNameRows = unresolvedLawName
          ? await this.repository.searchByLawName(tx, unresolvedLawName, scope)
          : [];

        return {
          exact: exactRows,
          lexical: lexicalRows,
          vector: vectorRows,
          byLawName: byLawNameRows,
        };
      },
    );

    const candidates: LegalCandidate[] = [
      ...rank(exact, "exact", () => 1),
      ...rank(byLawName, "lexical", () => 0.5),
      ...rank(lexical, "lexical", (row) => normalizeTsRank(row.score)),
      ...rank(vector, "vector", (row) => clamp01(row.score)),
    ];

    const ranked = this.reranker.rerank({
      question: retrievalQuestion,
      references,
      candidates,
      // Rerank the whole candidate set; the relevance gate does the narrowing,
      // so a passage is never dropped before its features have been computed.
      limit: this.config.candidateCount,
    });

    const decision = validateRelevance({
      references,
      ranked,
      minScore: this.config.minRelevanceScore,
      contextSize: this.config.contextSize,
    });

    // Ids, counts, and timings only. A question and a legal passage are both
    // confidential and neither belongs in an operational log.
    this.logger.info("legal.retrieval.completed", {
      requestId: input.requestId,
      durationMs: Date.now() - startedAt,
      referenceCount: references.length,
      exactReferenceCount: articleKeys.length,
      candidateCount: candidates.length,
      uniqueCandidateCount: ranked.length,
      acceptedCount: decision.accepted.length,
      sufficient: decision.sufficient,
      reason: decision.diagnostics.reason,
      topScore: Number(decision.diagnostics.topScore.toFixed(4)),
      vectorSearch: embeddingLiteral ? "used" : "unavailable",
    });

    return {
      currentReferences,
      references,
      candidates,
      ranked,
      decision,
      strategies: {
        exact: exact.length,
        lexical: lexical.length + byLawName.length,
        vector: embeddingLiteral ? vector.length : "unavailable",
      },
    };
  }

  private async embedQuestion(question: string, requestId: string): Promise<string | undefined> {
    if (!this.embeddings.enabled) return undefined;

    try {
      const [vector] = await this.embeddings.embed([question]);
      return vector ? toVectorLiteral(vector) : undefined;
    } catch (error) {
      this.logger.error("legal.embedding.failed", {
        requestId,
        provider: this.embeddings.name,
        model: this.embeddings.model,
        // The provider's message can quote the request body, which is the
        // lawyer's question. Only the error class is recorded.
        errorType: error instanceof EmbeddingUnavailableError ? "unavailable" : "unexpected",
      });
      return undefined;
    }
  }
}

function rank<T extends LegalChunkRecord>(
  rows: readonly T[],
  strategy: LegalCandidate["strategy"],
  score: (row: T) => number,
): LegalCandidate[] {
  return rows.map((row, index) => ({
    chunk: row,
    strategy,
    score: score(row),
    rank: index + 1,
  }));
}

/**
 * `ts_rank` is unbounded above and typically small. It is squashed into [0,1]
 * only so the value is comparable within its own strategy — rank fusion, not
 * this number, is what compares strategies to each other.
 */
function normalizeTsRank(score: number): number {
  return clamp01(score / (score + 0.1));
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}
