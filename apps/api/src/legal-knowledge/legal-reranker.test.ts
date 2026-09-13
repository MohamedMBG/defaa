import { describe, expect, it } from "vitest";

import type { LegalCandidate } from "./legal-chunk.repository.js";
import { parseLegalReferences, createLawAliasResolver } from "./legal-reference.parser.js";
import { DeterministicLegalReranker } from "./legal-reranker.js";
import { chunkFixture } from "./legal-retrieval.fixtures.js";

const reranker = new DeterministicLegalReranker();
const resolver = createLawAliasResolver([
  { code: "DOC", nameAr: "قانون الالتزامات والعقود", aliases: ["ق.ل.ع"] },
  { code: "CTRAV", nameAr: "مدونة الشغل", aliases: [] },
]);

function candidate(
  overrides: Parameters<typeof chunkFixture>[0],
  strategy: LegalCandidate["strategy"],
  rank: number,
  score = 0.5,
): LegalCandidate {
  return { chunk: chunkFixture(overrides), strategy, score, rank };
}

describe("DeterministicLegalReranker", () => {
  it("puts the cited article first even when another passage is a closer semantic match", () => {
    // The failure this prevents: embedding similarity ranks الفصل 231 above
    // الفصل 230 for a question about 230, because the two articles are about
    // the same subject and share most of their vocabulary.
    const question = "اشرح الفصل 230 من قانون الالتزامات والعقود";
    const ranked = reranker.rerank({
      question,
      references: parseLegalReferences(question, resolver),
      candidates: [
        candidate(
          { id: "00000000-0000-4000-8000-000000000231", articleNumber: "231", articleKey: "231" },
          "vector",
          1,
          0.95,
        ),
        candidate({ articleNumber: "230", articleKey: "230" }, "exact", 1, 1),
      ],
      limit: 5,
    });

    expect(ranked[0]?.chunk.articleNumber).toBe("230");
    expect(ranked[0]?.features.exactArticleMatch).toBe(true);
    expect(ranked[1]?.features.exactArticleMatch).toBe(false);
  });

  it("merges a passage found by several strategies instead of listing it twice", () => {
    const ranked = reranker.rerank({
      question: "القوة الملزمة للعقد",
      references: [],
      candidates: [candidate({}, "lexical", 1, 0.8), candidate({}, "vector", 1, 0.9)],
      limit: 5,
    });

    expect(ranked).toHaveLength(1);
    expect(ranked[0]?.features.strategyScores).toEqual({ lexical: 0.8, vector: 0.9 });
  });

  it("ranks an enacted text above commentary that says the same thing", () => {
    const ranked = reranker.rerank({
      question: "القوة الملزمة للعقد",
      references: [],
      candidates: [
        candidate(
          {
            id: "00000000-0000-4000-8000-0000000000d1",
            sourceType: "DOCTRINE",
            authorityLevel: "DOCTRINE",
          },
          "lexical",
          1,
          0.6,
        ),
        candidate(
          { id: "00000000-0000-4000-8000-0000000000l1", authorityLevel: "LEGISLATION" },
          "lexical",
          2,
          0.6,
        ),
      ],
      limit: 5,
    });

    expect(ranked[0]?.chunk.authorityLevel).toBe("LEGISLATION");
  });

  it("prefers the version in force when two versions match equally", () => {
    const ranked = reranker.rerank({
      question: "القوة الملزمة للعقد",
      references: [],
      candidates: [
        candidate(
          {
            id: "00000000-0000-4000-8000-00000000v001",
            version: 1,
            isCurrent: false,
            effectiveUntil: new Date("2021-12-31"),
          },
          "lexical",
          1,
          0.7,
        ),
        candidate(
          { id: "00000000-0000-4000-8000-00000000v002", version: 2, isCurrent: true },
          "lexical",
          1,
          0.7,
        ),
      ],
      limit: 5,
    });

    expect(ranked[0]?.chunk.version).toBe(2);
    expect(ranked[0]?.chunk.isCurrent).toBe(true);
  });

  it("scores a passage from an unrelated law below one that shares the question's words", () => {
    const ranked = reranker.rerank({
      question: "ما هي القوة الملزمة للعقد في القانون المغربي؟",
      references: [],
      candidates: [
        candidate(
          {
            id: "00000000-0000-4000-8000-0000000000c1",
            lawCode: "CTRAV",
            lawNameAr: "مدونة الشغل",
            articleNumber: "16",
            articleKey: "16",
            content: "نص اختباري حول مدة عقد الشغل المحدد المدة.",
            contentNormalized: "نص اختباري حول مده عقد الشغل المحدد المده",
          },
          "vector",
          1,
          0.6,
        ),
        candidate({}, "vector", 2, 0.55),
      ],
      limit: 5,
    });

    expect(ranked[0]?.chunk.lawCode).toBe("DOC");
    expect(ranked[0]?.features.tokenOverlap).toBeGreaterThan(ranked[1]!.features.tokenOverlap);
  });

  it("orders identical scores deterministically, so one question gives one citation list", () => {
    const build = () =>
      reranker.rerank({
        question: "القوة الملزمة للعقد",
        references: [],
        candidates: [
          candidate({ id: "00000000-0000-4000-8000-00000000000b" }, "lexical", 1, 0.5),
          candidate({ id: "00000000-0000-4000-8000-00000000000a" }, "lexical", 1, 0.5),
        ],
        limit: 5,
      });

    expect(build().map((entry) => entry.chunk.id)).toEqual(build().map((entry) => entry.chunk.id));
  });

  it("keeps every score inside [0,1]", () => {
    const question = "الفصل 230 من قانون الالتزامات والعقود والقوة الملزمة للعقد";
    const ranked = reranker.rerank({
      question,
      references: parseLegalReferences(question, resolver),
      candidates: [
        candidate({}, "exact", 1, 1),
        candidate({}, "lexical", 1, 1),
        candidate({}, "vector", 1, 1),
      ],
      limit: 5,
    });

    for (const entry of ranked) {
      expect(entry.score).toBeGreaterThanOrEqual(0);
      expect(entry.score).toBeLessThanOrEqual(1);
    }
  });
});
