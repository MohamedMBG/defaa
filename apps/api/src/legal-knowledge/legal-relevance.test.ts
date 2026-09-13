import { describe, expect, it } from "vitest";

import { parseLegalReferences } from "./legal-reference.parser.js";
import type { RerankedChunk } from "./legal-reranker.js";
import { INSUFFICIENT_SOURCES_ANSWER, validateRelevance } from "./legal-relevance.js";
import { chunkFixture } from "./legal-retrieval.fixtures.js";

function ranked(
  score: number,
  features: Partial<RerankedChunk["features"]> = {},
  chunk = chunkFixture(),
): RerankedChunk {
  return {
    chunk,
    score,
    features: {
      fusion: score,
      strategyScores: { lexical: score },
      exactArticleMatch: false,
      lawMatch: false,
      tokenOverlap: 0.4,
      authority: 0.92,
      current: true,
      trusted: false,
      ...features,
    },
  };
}

describe("validateRelevance", () => {
  it("accepts a strong, lexically supported match", () => {
    const decision = validateRelevance({
      references: [],
      ranked: [ranked(0.7), ranked(0.6)],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.sufficient).toBe(true);
    expect(decision.accepted).toHaveLength(2);
    expect(decision.confidence).toBe("high");
  });

  it("reports insufficient sources when nothing clears the threshold", () => {
    const decision = validateRelevance({
      references: [],
      ranked: [ranked(0.12), ranked(0.08)],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.sufficient).toBe(false);
    expect(decision.accepted).toEqual([]);
    expect(decision.diagnostics.reason).toBe("no-candidate-above-threshold");
  });

  it("reports insufficient sources for a cited article the corpus does not hold", () => {
    // The neighbouring article scores well and is about the same subject.
    // Answering «الفصل 999» with the text of «الفصل 230» would be a confident,
    // fluent, wrong answer — the exact failure this branch exists to stop.
    const decision = validateRelevance({
      references: parseLegalReferences("اشرح الفصل 999 من قانون الالتزامات والعقود"),
      ranked: [ranked(0.8, { exactArticleMatch: false, lawMatch: true })],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.sufficient).toBe(false);
    expect(decision.diagnostics.reason).toBe("cited-article-not-in-corpus");
    expect(decision.accepted).toEqual([]);
  });

  it("accepts the cited article at any score, because the citation is the relevance", () => {
    const decision = validateRelevance({
      references: parseLegalReferences("اشرح الفصل 230"),
      ranked: [ranked(0.05, { exactArticleMatch: true })],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.sufficient).toBe(true);
    expect(decision.accepted).toHaveLength(1);
  });

  it("rejects a set that matched on embedding similarity alone with no shared words", () => {
    // A topic neighbourhood, not evidence: the retriever returned its nearest
    // vectors because it always returns something.
    const decision = validateRelevance({
      references: [],
      // Scored high enough to clear both the minimum and the extra bar a
      // vector-only match has to meet — and still rejected, because sharing no
      // content word with the question means it is about something else.
      ranked: [
        ranked(0.72, { strategyScores: { vector: 0.72 }, tokenOverlap: 0 }),
        ranked(0.61, { strategyScores: { vector: 0.61 }, tokenOverlap: 0 }),
      ],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.sufficient).toBe(false);
    expect(decision.diagnostics.reason).toBe("no-lexical-or-exact-support");
  });

  it("accepts a vector-only match that is strong enough on its own", () => {
    const decision = validateRelevance({
      references: [],
      ranked: [ranked(0.7, { strategyScores: { vector: 0.7 }, tokenOverlap: 0.3 })],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.sufficient).toBe(true);
  });

  it("caps the passages sent onward at the configured context size", () => {
    const decision = validateRelevance({
      references: [],
      ranked: Array.from({ length: 20 }, () => ranked(0.6)),
      minScore: 0.32,
      contextSize: 5,
    });

    expect(decision.accepted).toHaveLength(5);
  });

  it("reports high confidence only for a verified official text matching the citation", () => {
    const decision = validateRelevance({
      references: parseLegalReferences("اشرح الفصل 230"),
      ranked: [ranked(0.4, { exactArticleMatch: true, trusted: true })],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(decision.confidence).toBe("high");

    const unverified = validateRelevance({
      references: parseLegalReferences("اشرح الفصل 230"),
      ranked: [ranked(0.4, { exactArticleMatch: true, trusted: false })],
      minScore: 0.32,
      contextSize: 8,
    });

    expect(unverified.confidence).toBe("medium");
  });
});

describe("INSUFFICIENT_SOURCES_ANSWER", () => {
  it("reads as a professional answer, not an internal diagnostic", () => {
    // A lawyer can act on "the knowledge base does not cover this". Nobody can
    // act on a failed similarity check, and showing one would suggest the
    // system is broken when it is behaving correctly.
    expect(INSUFFICIENT_SOURCES_ANSWER).toContain("لم أجد في قاعدة النصوص القانونية");
    expect(INSUFFICIENT_SOURCES_ANSWER).not.toMatch(
      /تعذر اجتياز|threshold|score|vector|embedding|similarity/i,
    );
  });

  it("names something the reader can do next", () => {
    expect(INSUFFICIENT_SOURCES_ANSWER).toMatch(/إعادة صياغة|تحديد القانون|إضافة النص/);
  });
});
