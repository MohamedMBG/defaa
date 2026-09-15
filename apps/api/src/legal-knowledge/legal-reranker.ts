import { LEGAL_AUTHORITY_WEIGHT, type LegalReference } from "@defaa/contracts";

import { searchTokens } from "./arabic-text.js";
import type {
  LegalCandidate,
  LegalChunkRecord,
  LegalRetrievalStrategy,
} from "./legal-chunk.repository.js";

/**
 * Reranking — the step that turns three disagreeing candidate lists into one
 * ordered set of passages.
 *
 * Retrieval casts a wide net (twenty to thirty candidates); only the strongest
 * handful is sent to the model. That gap is where most of the answer quality
 * lives, because a retriever tuned to find everything will also find the
 * neighbouring article, the repealed version, and a commentary that merely
 * quotes the rule.
 *
 * The scoring is deterministic and its features are recorded on every result,
 * which matters more here than raw ranking quality: when a lawyer disputes a
 * citation, the reason a passage was chosen has to be reconstructable. An
 * external cross-encoder can replace {@link DeterministicLegalReranker} through
 * the interface without any other part of the pipeline changing.
 */

export interface LegalRerankFeatures {
  /** Fused rank score across the strategies that returned this passage. */
  fusion: number;
  /** Best score this passage got from each strategy that returned it. */
  strategyScores: Partial<Record<LegalRetrievalStrategy, number>>;
  /** The user cited this exact article number. */
  exactArticleMatch: boolean;
  /** The user named this passage's law, by title or abbreviation. */
  lawMatch: boolean;
  /** Share of the question's content words that appear in the passage. */
  tokenOverlap: number;
  /** Position in the hierarchy of norms, from LEGAL_AUTHORITY_WEIGHT. */
  authority: number;
  /** In force, per the passage's own version flags. */
  current: boolean;
  /** Published by an official Moroccan source and human-verified against it. */
  trusted: boolean;
}

export interface RerankedChunk {
  chunk: LegalChunkRecord;
  /** Final score in [0,1]. Comparative within one question only. */
  score: number;
  features: LegalRerankFeatures;
}

export interface LegalRerankInput {
  question: string;
  references: readonly LegalReference[];
  candidates: readonly LegalCandidate[];
  limit: number;
}

export interface LegalReranker {
  rerank(input: LegalRerankInput): RerankedChunk[];
}

/**
 * Rank-fusion constant. The standard reciprocal-rank-fusion damping: it keeps
 * the gap between rank 1 and rank 2 meaningful while flattening the long tail,
 * so a passage ranked 18th by one strategy contributes almost nothing.
 */
const RRF_K = 60;

/**
 * Per-strategy trust. Exact reference dominates because the user supplied the
 * citation; lexical outranks vector because a legal question shares vocabulary
 * with the text it is about, while embedding similarity is what confuses
 * «الفصل 230» with «الفصل 231».
 */
const STRATEGY_WEIGHT: Record<LegalRetrievalStrategy, number> = {
  exact: 1,
  lexical: 0.62,
  vector: 0.48,
};

/**
 * Feature weights. Their sum is the score's upper bound before clamping, and
 * they are ordered by how much each one licenses citing a passage as law:
 * having been asked for it, being the right law, saying the right words, being
 * an enacted text rather than commentary, and still being in force.
 */
const WEIGHTS = {
  fusion: 0.34,
  exactArticleMatch: 0.3,
  lawMatch: 0.1,
  tokenOverlap: 0.14,
  authority: 0.07,
  current: 0.03,
  trusted: 0.02,
} as const;

export class DeterministicLegalReranker implements LegalReranker {
  rerank(input: LegalRerankInput): RerankedChunk[] {
    const questionTokens = new Set(searchTokens(input.question));
    const citedArticles = new Set(
      input.references
        .filter((reference) => reference.referenceType === "article")
        .map((reference) => reference.articleNumber)
        .filter((value): value is string => Boolean(value)),
    );
    const citedLawCodes = new Set(
      input.references
        .map((reference) => reference.lawCode)
        .filter((value): value is string => Boolean(value)),
    );

    const merged = new Map<string, { chunk: LegalChunkRecord; candidates: LegalCandidate[] }>();
    for (const candidate of input.candidates) {
      const entry = merged.get(candidate.chunk.id);
      if (entry) entry.candidates.push(candidate);
      else merged.set(candidate.chunk.id, { chunk: candidate.chunk, candidates: [candidate] });
    }

    // Fusion is normalized against the best achievable score for the
    // strategies that actually returned something — not all three.
    //
    // Counting an absent strategy in the denominator would cap every passage
    // for a question that cites no article at roughly half its score, purely
    // because exact-reference retrieval had nothing to match. That is the most
    // common kind of legal question, and it would sit below the relevance
    // threshold for a reason that has nothing to do with its relevance.
    const activeStrategies = new Set(input.candidates.map((candidate) => candidate.strategy));
    const maxFusion =
      [...activeStrategies].reduce((sum, strategy) => sum + STRATEGY_WEIGHT[strategy], 0) /
      (RRF_K + 1);

    const scored = [...merged.values()].map(({ chunk, candidates }) => {
      const strategyScores: Partial<Record<LegalRetrievalStrategy, number>> = {};
      let fusion = 0;

      for (const candidate of candidates) {
        const previous = strategyScores[candidate.strategy];
        if (previous === undefined || candidate.score > previous) {
          strategyScores[candidate.strategy] = candidate.score;
        }
        // Rank fusion rather than score fusion: `ts_rank` and cosine similarity
        // are not on a common scale, and normalizing them against each other
        // would invent a comparison neither measure supports.
        fusion += STRATEGY_WEIGHT[candidate.strategy] / (RRF_K + candidate.rank);
      }

      const features: LegalRerankFeatures = {
        fusion: maxFusion > 0 ? Math.min(1, fusion / maxFusion) : 0,
        strategyScores,
        exactArticleMatch: Boolean(
          chunk.articleNumber &&
          citedArticles.has(normalizedArticle(chunk)) &&
          input.references.some(
            (reference) =>
              reference.referenceType === "article" &&
              reference.articleNumber === normalizedArticle(chunk) &&
              (reference.lawCode ? reference.lawCode === chunk.lawCode : !reference.law),
          ),
        ),
        lawMatch: citedLawCodes.has(chunk.lawCode),
        tokenOverlap: overlap(questionTokens, chunk),
        authority: LEGAL_AUTHORITY_WEIGHT[chunk.authorityLevel] ?? 0.35,
        current: chunk.isCurrent,
        trusted: chunk.officialSource && chunk.verification === "OFFICIAL_VERIFIED",
      };

      return { chunk, score: combine(features), features };
    });

    return scored
      .sort((a, b) => b.score - a.score || tieBreak(a.chunk, b.chunk))
      .slice(0, input.limit);
  }
}

function normalizedArticle(chunk: LegalChunkRecord): string {
  // `articleKey` is already the normalized number, which is exactly the form
  // the reference parser produces.
  return chunk.articleKey;
}

function overlap(questionTokens: ReadonlySet<string>, chunk: LegalChunkRecord): number {
  if (questionTokens.size === 0) return 0;

  const chunkTokens = new Set(
    searchTokens(`${chunk.lawNameAr} ${chunk.articleTitle ?? ""} ${chunk.contentNormalized}`),
  );
  let hits = 0;
  for (const token of questionTokens) {
    if (chunkTokens.has(token)) hits += 1;
  }
  return hits / questionTokens.size;
}

function combine(features: LegalRerankFeatures): number {
  const score =
    WEIGHTS.fusion * features.fusion +
    WEIGHTS.exactArticleMatch * (features.exactArticleMatch ? 1 : 0) +
    WEIGHTS.lawMatch * (features.lawMatch ? 1 : 0) +
    WEIGHTS.tokenOverlap * Math.min(1, features.tokenOverlap) +
    WEIGHTS.authority * features.authority +
    WEIGHTS.current * (features.current ? 1 : 0) +
    WEIGHTS.trusted * (features.trusted ? 1 : 0);

  return Math.min(1, Math.max(0, score));
}

/**
 * Deterministic ordering for passages that score identically, so the same
 * question never produces two different citation lists. Current before
 * superseded, then higher version, then article order, then id.
 */
function tieBreak(a: LegalChunkRecord, b: LegalChunkRecord): number {
  if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
  if (a.version !== b.version) return b.version - a.version;
  if (a.chunkIndex !== b.chunkIndex) return a.chunkIndex - b.chunkIndex;
  return a.id.localeCompare(b.id);
}
