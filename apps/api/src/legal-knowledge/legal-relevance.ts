import type { LegalAnswerConfidence, LegalReference } from "@dossier-calm/contracts";

import { hasExactArticleReference } from "./legal-reference.parser.js";
import type { RerankedChunk } from "./legal-reranker.js";

/**
 * Relevance validation — the gate that decides whether the corpus actually
 * answers the question, before the model is asked to write anything.
 *
 * The failure this exists to prevent is specific: a retriever always returns
 * its best matches, even when its best is unrelated, and a language model
 * handed unrelated Moroccan legal text will write a confident Moroccan legal
 * answer from it. Saying "the knowledge base does not cover this" is a correct
 * answer. Answering from the nearest available article is not.
 *
 * No single number decides this. A cosine score of 0.7 means one thing when the
 * user cited an article and the exact article came back, and something else
 * when three unrelated codes came back with no shared vocabulary. The decision
 * therefore reads several signals, and any one of them can be enough or not
 * enough on its own.
 */

export interface RelevanceDecision {
  sufficient: boolean;
  confidence: LegalAnswerConfidence;
  /** The passages that may support an answer, strongest first. */
  accepted: RerankedChunk[];
  /**
   * Why the decision came out this way. For logs and tests only — none of this
   * wording is ever shown to a lawyer, because an internal similarity check is
   * not something a professional reader can act on.
   */
  diagnostics: {
    reason: string;
    candidateCount: number;
    acceptedCount: number;
    topScore: number;
    exactRequested: boolean;
    exactFound: boolean;
    lexicalSupport: boolean;
  };
}

export interface RelevanceInput {
  references: readonly LegalReference[];
  ranked: readonly RerankedChunk[];
  /** Below this, a passage is not evidence regardless of the other signals. */
  minScore: number;
  /** Cap on how many passages reach the model. */
  contextSize: number;
}

/**
 * A passage that matched only on embedding similarity, sharing no content word
 * with the question, is the classic false positive: semantically adjacent, and
 * about a different rule. It needs a clearly higher score before it counts.
 */
const VECTOR_ONLY_PENALTY_THRESHOLD = 0.55;

/** Two independent passages agreeing is the ordinary shape of a sound answer. */
const HIGH_CONFIDENCE_SCORE = 0.62;
const MEDIUM_CONFIDENCE_SCORE = 0.45;

export function validateRelevance(input: RelevanceInput): RelevanceDecision {
  const exactRequested = hasExactArticleReference(input.references);
  const exactFound = input.ranked.some((entry) => entry.features.exactArticleMatch);
  const topScore = input.ranked[0]?.score ?? 0;

  const accepted = input.ranked
    .filter((entry) => qualifies(entry, input.minScore))
    .slice(0, input.contextSize);

  const lexicalSupport = accepted.some(
    (entry) => entry.features.tokenOverlap > 0 || entry.features.exactArticleMatch,
  );

  const diagnostics = {
    reason: "",
    candidateCount: input.ranked.length,
    acceptedCount: accepted.length,
    topScore,
    exactRequested,
    exactFound,
    lexicalSupport,
  };

  // The user named an article and the corpus does not hold it. Anything else
  // retrieved is, at best, a neighbouring provision — and answering "الفصل 230"
  // with the text of another article is precisely the mistake that makes a
  // legal assistant unusable.
  if (exactRequested && !exactFound) {
    return {
      sufficient: false,
      confidence: "low",
      accepted: [],
      diagnostics: { ...diagnostics, reason: "cited-article-not-in-corpus" },
    };
  }

  if (accepted.length === 0) {
    return {
      sufficient: false,
      confidence: "low",
      accepted: [],
      diagnostics: { ...diagnostics, reason: "no-candidate-above-threshold" },
    };
  }

  // Everything that survived came from vector similarity alone and shares no
  // vocabulary with the question. That is a topic neighbourhood, not evidence.
  if (!lexicalSupport) {
    return {
      sufficient: false,
      confidence: "low",
      accepted: [],
      diagnostics: { ...diagnostics, reason: "no-lexical-or-exact-support" },
    };
  }

  return {
    sufficient: true,
    confidence: confidenceFor({ exactFound, topScore, accepted }),
    accepted,
    diagnostics: { ...diagnostics, reason: "sufficient", acceptedCount: accepted.length },
  };
}

function qualifies(entry: RerankedChunk, minScore: number): boolean {
  // An article the user cited by number is evidence at any score: the reference
  // itself is the relevance signal, and the retrieved row is the text of that
  // reference rather than a guess about what they meant.
  if (entry.features.exactArticleMatch) return true;
  if (entry.score < minScore) return false;

  const vectorOnly =
    entry.features.strategyScores.vector !== undefined &&
    entry.features.strategyScores.lexical === undefined &&
    entry.features.strategyScores.exact === undefined;

  if (vectorOnly && entry.features.tokenOverlap === 0) {
    return entry.score >= VECTOR_ONLY_PENALTY_THRESHOLD;
  }

  return true;
}

function confidenceFor(input: {
  exactFound: boolean;
  topScore: number;
  accepted: readonly RerankedChunk[];
}): LegalAnswerConfidence {
  const official = input.accepted.filter((entry) => entry.features.trusted).length;

  // A verified official text matching the citation the user gave is the
  // strongest position this system can be in.
  if (input.exactFound && official > 0) return "high";
  if (input.topScore >= HIGH_CONFIDENCE_SCORE && input.accepted.length >= 2) return "high";
  if (input.topScore >= MEDIUM_CONFIDENCE_SCORE || input.exactFound) return "medium";
  return "low";
}

/**
 * The message a lawyer sees when the corpus cannot support an answer.
 *
 * Deliberately a normal professional sentence about coverage, not a report of
 * an internal check. A reader can act on "the knowledge base does not contain
 * enough verified references for this"; nobody can act on a failed similarity
 * threshold, and showing one would only suggest the system is broken when it is
 * behaving correctly.
 */
export const INSUFFICIENT_SOURCES_ANSWER =
  "لم أجد في قاعدة النصوص القانونية الحالية مراجع كافية للإجابة على هذا السؤال بشكل موثق. " +
  "يمكن إعادة صياغة السؤال أو تحديد القانون والفصل المعنيين، أو إضافة النص الرسمي إلى قاعدة المعرفة القانونية.";
