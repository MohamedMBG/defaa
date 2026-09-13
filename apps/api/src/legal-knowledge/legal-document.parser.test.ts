import { describe, expect, it } from "vitest";

import {
  chunkArticle,
  parseArticlesFromStructured,
  parseArticlesFromText,
} from "./legal-document.parser.js";

describe("parseArticlesFromText", () => {
  it("splits on article headings and keeps each article's own text", () => {
    const articles = parseArticlesFromText(`
# قانون تجريبي

## الفصل 230

نص الفصل الأول.

## الفصل 231

نص الفصل الثاني.
`);

    expect(articles).toHaveLength(2);
    expect(articles[0]).toMatchObject({ articleNumber: "230", articleKey: "230" });
    expect(articles[0]?.content).toBe("نص الفصل الأول.");
    expect(articles[1]?.content).toBe("نص الفصل الثاني.");
  });

  it("discards front matter before the first article", () => {
    // A title page attached to article one would be quoted as part of the law.
    const articles = parseArticlesFromText(`
منشورات الجريدة الرسمية
طبعة 2024

الفصل 1

النص القانوني.
`);

    expect(articles).toHaveLength(1);
    expect(articles[0]?.content).toBe("النص القانوني.");
  });

  it("reads مادة, Article, and headings written without Markdown", () => {
    expect(parseArticlesFromText("المادة 49\nنص.").map((a) => a.articleNumber)).toEqual(["49"]);
    expect(parseArticlesFromText("Article 230\ntexte.").map((a) => a.articleNumber)).toEqual([
      "230",
    ]);
    expect(parseArticlesFromText("**الفصل 12**\nنص.").map((a) => a.articleNumber)).toEqual(["12"]);
  });

  it("keeps a title written after the article number", () => {
    const [article] = parseArticlesFromText("### الفصل 230 — القوة الملزمة\n\nالنص.");
    expect(article).toMatchObject({ articleNumber: "230", articleTitle: "القوة الملزمة" });
    expect(article?.content).toBe("النص.");
  });

  it("records the section path an article sits under", () => {
    const [article] = parseArticlesFromText(`
# الكتاب الأول

## الباب الثاني

### الفصل 230

النص.
`);

    expect(article?.sectionPath).toEqual(["الكتاب الأول", "الباب الثاني"]);
  });

  it("does not read «الفصل الأول» as an article, because a chapter is not one", () => {
    // Moroccan drafting uses الفصل for both. A digit is what makes it a
    // citable article; an ordinal word makes it a chapter heading.
    const articles = parseArticlesFromText("## الفصل الأول\n\nمقدمة.\n\n### الفصل 1\n\nالنص.");
    expect(articles).toHaveLength(1);
    expect(articles[0]?.content).toBe("النص.");
  });

  it("normalizes Arabic-Indic digits in a heading", () => {
    expect(parseArticlesFromText("الفصل ٢٣٠\nنص.")[0]).toMatchObject({
      articleNumber: "230",
      articleKey: "230",
    });
  });

  it("finds nothing in a document with no article heading", () => {
    // Reported as an error by ingestion rather than stored as one giant chunk.
    expect(parseArticlesFromText("نص عادي بدون أي عنوان فصل.")).toEqual([]);
  });
});

describe("parseArticlesFromStructured", () => {
  it("accepts already-parsed articles and drops empty ones", () => {
    expect(
      parseArticlesFromStructured([
        { articleNumber: "٢٣٠", content: " النص " },
        { articleNumber: "231", content: "   " },
      ]),
    ).toEqual([
      {
        articleNumber: "230",
        articleKey: "230",
        content: "النص",
        sectionPath: [],
      },
    ]);
  });
});

describe("chunkArticle", () => {
  const base = { articleNumber: "230", articleKey: "230", sectionPath: [] };

  it("keeps a normal article whole", () => {
    const chunks = chunkArticle({ ...base, content: "نص قصير." });
    expect(chunks).toEqual([{ ...base, content: "نص قصير.", chunkIndex: 0, chunkCount: 1 }]);
  });

  it("splits a long article at paragraph boundaries, keeping its identity on every part", () => {
    const paragraph = `${"كلمة ".repeat(150).trim()}.`;
    const chunks = chunkArticle({
      ...base,
      content: `${paragraph}\n\n${paragraph}\n\n${paragraph}`,
    });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // A citation must still resolve to الفصل 230 whichever part matched.
      expect(chunk.articleNumber).toBe("230");
      expect(chunk.chunkCount).toBe(chunks.length);
      expect(chunk.content.length).toBeLessThanOrEqual(1600);
    }
    expect(chunks.map((chunk) => chunk.chunkIndex)).toEqual(chunks.map((_, index) => index));
  });

  it("loses no text when it splits", () => {
    const content = Array.from({ length: 6 }, (_, index) => `${"كلمة ".repeat(80)}${index}.`).join(
      "\n\n",
    );
    const rejoined = chunkArticle({ ...base, content })
      .map((chunk) => chunk.content)
      .join("\n\n");

    expect(rejoined.replace(/\s+/gu, " ")).toBe(content.replace(/\s+/gu, " "));
  });

  it("does not leave a stub part at the end", () => {
    const chunks = chunkArticle({
      ...base,
      content: `${"كلمة ".repeat(400).trim()}.\n\nذيل قصير.`,
    });
    expect(chunks[chunks.length - 1]!.content.length).toBeGreaterThan(200);
  });
});
