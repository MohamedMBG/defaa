import { describe, expect, it } from "vitest";

import {
  createLawAliasResolver,
  hasExactArticleReference,
  parseLegalReferences,
} from "./legal-reference.parser.js";

// A miniature catalog matching the shape the database loads.
const resolver = createLawAliasResolver([
  {
    code: "DOC",
    nameAr: "قانون الالتزامات والعقود",
    aliases: ["ق.ل.ع", "Code des obligations et des contrats", "DOC"],
  },
  { code: "MOUDAWANA", nameAr: "مدونة الأسرة", aliases: ["القانون رقم 70.03"] },
  { code: "CPC", nameAr: "قانون المسطرة المدنية", aliases: ["ق.م.م", "CPC"] },
  { code: "CCOM", nameAr: "مدونة التجارة", aliases: ["السجل التجاري"] },
  {
    code: "LAW_88_17",
    nameAr: "قانون إحداث المقاولات بطريقة إلكترونية ومواكبتها",
    aliases: ["القانون رقم 88.17"],
  },
  {
    code: "DECREE_2_22_92",
    nameAr: "مرسوم تحديد كيفيات وإجراءات إحداث المقاولات بطريقة إلكترونية ومواكبتها",
    aliases: ["المرسوم رقم 2.22.92"],
  },
]);

describe("parseLegalReferences", () => {
  it("reads an article and its law from the full Arabic wording", () => {
    expect(parseLegalReferences("اشرح الفصل 230 من قانون الالتزامات والعقود", resolver)).toEqual([
      {
        referenceType: "article",
        articleNumber: "230",
        provisionType: "فصل",
        law: "قانون الالتزامات والعقود",
        lawCode: "DOC",
      },
    ]);
  });

  it("reads the Arabic abbreviation written directly after the number", () => {
    // «الفصل 230 ق.ل.ع» has no connector; the abbreviation still has to resolve.
    expect(parseLegalReferences("ما معنى الفصل 230 ق.ل.ع؟", resolver)).toEqual([
      {
        referenceType: "article",
        articleNumber: "230",
        provisionType: "فصل",
        law: "ق.ل.ع",
        lawCode: "DOC",
      },
    ]);
  });

  it("reads the French notation", () => {
    expect(parseLegalReferences("Que dit l'article 230 DOC ?", resolver)).toEqual([
      { referenceType: "article", articleNumber: "230", law: "DOC", lawCode: "DOC" },
    ]);
  });

  it("reads مادة as well as فصل, which different Moroccan codes use", () => {
    expect(parseLegalReferences("المادة 49 من مدونة الأسرة", resolver)).toEqual([
      {
        referenceType: "article",
        articleNumber: "49",
        provisionType: "مادة",
        law: "مدونة الأسرة",
        lawCode: "MOUDAWANA",
      },
    ]);
  });

  it("resolves commercial-register provisions and the electronic-registration law", () => {
    expect(parseLegalReferences("المادة 75 من السجل التجاري", resolver)[0]).toMatchObject({
      articleNumber: "75",
      lawCode: "CCOM",
    });
    expect(parseLegalReferences("المادة 1-42 من مدونة التجارة", resolver)[0]).toMatchObject({
      articleNumber: "1-42",
      lawCode: "CCOM",
    });
    expect(parseLegalReferences("المادة 7 من القانون رقم 88.17", resolver)[0]).toMatchObject({
      articleNumber: "7",
      lawCode: "LAW_88_17",
    });
    expect(parseLegalReferences("المادة 21 من المرسوم رقم 2.22.92", resolver)[0]).toMatchObject({
      articleNumber: "21",
      lawCode: "DECREE_2_22_92",
    });
  });

  it("reads a bare article number with no law", () => {
    // Legitimate and common in a follow-up question. The law is left undefined
    // rather than guessed; retrieval widens across codes and the reranker uses
    // the rest of the question.
    expect(parseLegalReferences("وماذا عن المادة 32؟", resolver)).toEqual([
      { referenceType: "article", articleNumber: "32", provisionType: "مادة" },
    ]);
  });

  it("normalizes Arabic-Indic digits in an article number", () => {
    expect(parseLegalReferences("الفصل ٢٣٠ من ق.ل.ع", resolver)[0]).toMatchObject({
      articleNumber: "230",
      lawCode: "DOC",
    });
  });

  it("reads a law named without an article", () => {
    expect(parseLegalReferences("ماذا تقول مدونة الأسرة عن النفقة؟", resolver)).toEqual([
      { referenceType: "law", law: "مدونة الأسرة", lawCode: "MOUDAWANA" },
    ]);
  });

  it("reads a law identified only by its enacting number", () => {
    expect(parseLegalReferences("ما هو القانون رقم 70.03؟", resolver)).toEqual([
      { referenceType: "law", law: "القانون رقم 70.03", lawCode: "MOUDAWANA" },
    ]);
  });

  it("keeps the user's wording when the law is not in the catalog", () => {
    // Losing it would hide the fact that the question named a law the corpus
    // does not know, which is exactly what the diagnostics need to show.
    const [reference] = parseLegalReferences("الفصل 15 من قانون الطيران المدني", resolver);
    expect(reference).toMatchObject({ referenceType: "article", articleNumber: "15" });
    expect(reference?.law).toContain("قانون");
    expect(reference?.lawCode).toBeUndefined();
  });

  it("reads several references in the order written", () => {
    const references = parseLegalReferences(
      "قارن بين الفصل 230 من قانون الالتزامات والعقود والمادة 49 من مدونة الأسرة",
      resolver,
    );
    expect(references.map((reference) => reference.articleNumber)).toEqual(["230", "49"]);
    expect(references.map((reference) => reference.lawCode)).toEqual(["DOC", "MOUDAWANA"]);
  });

  it("counts a repeated citation once", () => {
    const references = parseLegalReferences(
      "الفصل 230 من ق.ل.ع ثم مرة أخرى الفصل 230 من ق.ل.ع",
      resolver,
    );
    expect(references).toHaveLength(1);
  });

  it("finds nothing in a question that cites nothing", () => {
    expect(parseLegalReferences("ما هي القوة الملزمة للعقد في القانون المغربي؟", resolver)).toEqual(
      [],
    );
  });

  it("does not read the words after a number as a law without a connector", () => {
    // «الفصل 230 يقول إن…» names no law. Treating "يقول إن" as one would send
    // retrieval after a law that was never mentioned.
    const [reference] = parseLegalReferences("الفصل 230 ينص على قاعدة مهمة", resolver);
    expect(reference).toEqual({
      referenceType: "article",
      articleNumber: "230",
      provisionType: "فصل",
    });
  });

  it("works with no catalog loaded", () => {
    expect(parseLegalReferences("الفصل 230 من قانون الالتزامات والعقود")).toEqual([
      {
        referenceType: "article",
        articleNumber: "230",
        provisionType: "فصل",
        law: "قانون الالتزامات والعقود",
      },
    ]);
  });
});

describe("createLawAliasResolver", () => {
  it("refuses an alias claimed by two laws", () => {
    // An ambiguous alias produces a confident mis-citation. Failing when the
    // catalog loads makes that a data error someone can fix.
    expect(() =>
      createLawAliasResolver([
        { code: "A", nameAr: "قانون الكراء", aliases: ["ق.ك"] },
        { code: "B", nameAr: "قانون آخر", aliases: ["ق.ك"] },
      ]),
    ).toThrow(/Ambiguous legal alias/);
  });

  it("accepts the same alias repeated for one law", () => {
    expect(() =>
      createLawAliasResolver([
        { code: "DOC", nameAr: "قانون الالتزامات والعقود", aliases: ["الالتزامات والعقود"] },
      ]),
    ).not.toThrow();
  });
});

describe("hasExactArticleReference", () => {
  it("is true only when an article number was actually cited", () => {
    expect(hasExactArticleReference(parseLegalReferences("الفصل 230", resolver))).toBe(true);
    expect(hasExactArticleReference(parseLegalReferences("مدونة الأسرة", resolver))).toBe(false);
    expect(hasExactArticleReference([])).toBe(false);
  });
});
