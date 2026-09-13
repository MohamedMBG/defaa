import { groqLegalAnswerSchema, parseLegalSourceHandle } from "@dossier-calm/contracts";
import { describe, expect, it } from "vitest";

import { buildSourceBlock, validateCitations } from "./legal-citation.validator.js";
import type { RerankedChunk } from "./legal-reranker.js";
import { chunkFixture } from "./legal-retrieval.fixtures.js";

function passage(overrides: Parameters<typeof chunkFixture>[0] = {}): RerankedChunk {
  return {
    chunk: chunkFixture(overrides),
    score: 0.8,
    features: {
      fusion: 0.8,
      strategyScores: { exact: 1 },
      exactArticleMatch: true,
      lawMatch: true,
      tokenOverlap: 0.5,
      authority: 0.92,
      current: true,
      trusted: true,
    },
  };
}

const passages = [
  passage({ id: "00000000-0000-4000-8000-000000000230", articleNumber: "230", articleKey: "230" }),
  passage({ id: "00000000-0000-4000-8000-000000000231", articleNumber: "231", articleKey: "231" }),
];

function modelAnswer(input: {
  answer: string;
  citations?: Array<{ sourceId: string; claim?: string }>;
  insufficientSources?: boolean;
}) {
  return groqLegalAnswerSchema.parse({
    answer: input.answer,
    citations: input.citations ?? [],
    confidence: "high",
    insufficientSources: input.insufficientSources ?? false,
  });
}

describe("buildSourceBlock", () => {
  it("labels passages with opaque handles and no other identifier the model could copy", () => {
    const block = buildSourceBlock(passages);

    expect(block).toContain("[SOURCE_1]");
    expect(block).toContain("[SOURCE_2]");
    // The model must not be able to reconstruct a citation for itself. It gets
    // the law name and the text so it can reason and quote, but never a
    // database id and never a URL to complete or adapt.
    expect(block).not.toContain(passages[0]!.chunk.id);
    expect(block).not.toMatch(/https?:\/\//u);
  });

  it("tells the model whether a passage is still in force and whether it is verified", () => {
    const block = buildSourceBlock([
      passage({ isCurrent: false, effectiveUntil: new Date("2021-12-31") }),
    ]);

    expect(block).toContain("منسوخ أو معدَّل");
    expect(block).toContain("2021-12-31");
    expect(block).toContain("مادة اختبار غير رسمية");
  });
});

describe("validateCitations", () => {
  it("resolves a valid handle to the passage's stored metadata", () => {
    const result = validateCitations(
      modelAnswer({
        answer: "العقد ملزم لطرفيه SOURCE_1.",
        citations: [{ sourceId: "SOURCE_1", claim: "القوة الملزمة" }],
      }),
      passages,
    );

    expect(result.rejectedHandles).toEqual([]);
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]).toMatchObject({
      id: "00000000-0000-4000-8000-000000000230",
      marker: 1,
      lawCode: "DOC",
      articleNumber: "230",
      lawName: "قانون الالتزامات والعقود",
    });
    expect(result.answer).toBe("العقد ملزم لطرفيه [1].");
  });

  it("rejects an invented handle and leaves no trace of it in the answer", () => {
    // The hallucination this whole design exists to make impossible: a model
    // citing a source it was never given. SOURCE_999 resolves to nothing, and
    // leaving the text visible would read as a citation that failed to render.
    const result = validateCitations(
      modelAnswer({
        answer: "القاعدة مقررة في SOURCE_999 وكذلك SOURCE_1.",
        citations: [{ sourceId: "SOURCE_999" }, { sourceId: "SOURCE_1" }],
      }),
      passages,
    );

    expect(result.rejectedHandles).toEqual(["SOURCE_999"]);
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]?.id).toBe("00000000-0000-4000-8000-000000000230");
    expect(result.answer).not.toContain("SOURCE_999");
    expect(result.answer).not.toContain("999");
  });

  it("rejects every malformed handle shape", () => {
    const result = validateCitations(
      modelAnswer({
        answer: "نص.",
        citations: [
          { sourceId: "SOURCE_0" },
          { sourceId: "source_1" },
          { sourceId: "SOURCE_" },
          { sourceId: "الفصل 230 من قانون الالتزامات والعقود" },
          { sourceId: "https://www.sgg.gov.ma/" },
        ],
      }),
      passages,
    );

    expect(result.citations).toEqual([]);
    expect(result.rejectedHandles).toHaveLength(5);
  });

  it("numbers markers by order of use, not by retrieval rank", () => {
    const result = validateCitations(
      modelAnswer({
        answer: "أولاً SOURCE_2 ثم SOURCE_1.",
        citations: [{ sourceId: "SOURCE_2" }, { sourceId: "SOURCE_1" }],
      }),
      passages,
    );

    expect(result.citations.map((citation) => citation.articleNumber)).toEqual(["231", "230"]);
    expect(result.citations.map((citation) => citation.marker)).toEqual([1, 2]);
    expect(result.answer).toBe("أولاً [1] ثم [2].");
  });

  it("cites a passage once even when the model lists it twice", () => {
    const result = validateCitations(
      modelAnswer({
        answer: "SOURCE_1 و SOURCE_1.",
        citations: [{ sourceId: "SOURCE_1" }, { sourceId: "SOURCE_1" }],
      }),
      passages,
    );

    expect(result.citations).toHaveLength(1);
  });

  it("carries the version state through to the citation card", () => {
    const superseded = [
      passage({
        id: "00000000-0000-4000-8000-0000000000ff",
        isCurrent: false,
        version: 1,
        effectiveFrom: new Date("2004-02-05"),
        effectiveUntil: new Date("2021-12-31"),
        versionLabel: "نسخة 2004",
      }),
    ];

    const result = validateCitations(
      modelAnswer({ answer: "SOURCE_1", citations: [{ sourceId: "SOURCE_1" }] }),
      superseded,
    );

    expect(result.citations[0]).toMatchObject({
      isCurrent: false,
      effectiveFrom: "2004-02-05",
      effectiveUntil: "2021-12-31",
      versionLabel: "نسخة 2004",
    });
  });

  it("never emits a source URL the passage does not have", () => {
    const result = validateCitations(
      modelAnswer({
        answer: "انظر SOURCE_1 على https://example.invalid/fake",
        citations: [{ sourceId: "SOURCE_1" }],
      }),
      passages,
    );

    // The link a lawyer clicks comes from the stored row. The model writing a
    // URL in its prose cannot become one.
    expect(result.citations[0]?.sourceUrl).toBeUndefined();
  });

  it("truncates a long passage on a word boundary", () => {
    const long = passage({
      id: "00000000-0000-4000-8000-00000000long",
      content: "كلمة ".repeat(400).trim(),
    });
    const result = validateCitations(
      modelAnswer({ answer: "SOURCE_1", citations: [{ sourceId: "SOURCE_1" }] }),
      [long],
    );

    expect(result.citations[0]!.excerpt.length).toBeLessThanOrEqual(601);
    expect(result.citations[0]!.excerpt).toMatch(/…$/u);
    expect(result.citations[0]!.excerpt).not.toMatch(/كل…$/u);
  });
});

describe("parseLegalSourceHandle", () => {
  it("maps handles to zero-based indexes and refuses anything else", () => {
    expect(parseLegalSourceHandle("SOURCE_1")).toBe(0);
    expect(parseLegalSourceHandle(" SOURCE_10 ")).toBe(9);
    expect(parseLegalSourceHandle("SOURCE_0")).toBeUndefined();
    expect(parseLegalSourceHandle("SOURCE_999")).toBeUndefined();
    expect(parseLegalSourceHandle("SOURCE_1x")).toBeUndefined();
  });
});
