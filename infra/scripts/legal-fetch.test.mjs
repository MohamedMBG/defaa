import assert from "node:assert/strict";
import test from "node:test";

import {
  extractionRisks,
  marginalNumbers,
  normalise,
  report,
  segment,
  toMarkdown,
} from "./legal-fetch.mjs";

test("segments consecutive Arabic articles when PDF extraction removes heading spacing", () => {
  const text = normalise(`
المادة 1
النص الأول.
المادة2
النص الثاني.
المادة 3
النص الثالث.
`);

  const articles = segment(text, "المادة", 3);

  assert.deepEqual(
    articles.map(({ number, content }) => ({ number, content })),
    [
      { number: 1, content: "النص الأول." },
      { number: 2, content: "النص الثاني." },
      { number: 3, content: "النص الثالث." },
    ],
  );
});

test("recognizes an ordinal first-article heading followed by digit headings", () => {
  const text = normalise(`
المادة األولى
النص الأول.
المادة 2
النص الثاني.
`);

  assert.deepEqual(
    segment(text, "المادة", 2).map(({ number, content }) => ({ number, content })),
    [
      { number: 1, content: "النص الأول." },
      { number: 2, content: "النص الثاني." },
    ],
  );
});

test("does not promote an out-of-sequence inline citation to a heading", () => {
  const text = normalise(`
المادة 1
تطبق المادة 3 عند الاقتضاء.
المادة 2
النص الثاني.
المادة 3
النص الثالث.
`);

  const articles = segment(text, "المادة", 3);

  assert.equal(articles.length, 3);
  assert.match(articles[0].content, /تطبق المادة 3/);
  assert.equal(articles[2].content, "النص الثالث.");
});

test("reports missing articles and renders parser-compatible Markdown", () => {
  const law = { articleKeyword: "الفصل", expectedArticles: 3 };
  const articles = [
    { number: 1, content: "ألف" },
    { number: 3, content: "جيم" },
  ];

  assert.deepEqual(report(law, articles).missing, [2]);
  assert.equal(toMarkdown(law, articles), "## الفصل 1\n\nألف\n\n## الفصل 3\n\nجيم\n");
});

test("rejects known Arabic character-order corruption even at full article coverage", () => {
  assert.deepEqual(extractionRisks("مدونة األسرة واإلجراءات"), [
    "reordered Arabic definite articles: 2",
  ]);
  assert.deepEqual(extractionRisks("مدونة الأسرة والإجراءات"), []);
});

test("does not read a lost space between two words as character-order corruption", () => {
  // «استنادا إلى» printed without its space. The three letters match the shape
  // of the corruption while the hamza is exactly where the source put it.
  assert.deepEqual(extractionRisks("استناداإلى تقرير خبير مختص"), []);
});

test("reads the numbers a document prints in its margins", () => {
  const text = normalise(`
النص الأول.
-26-
النص الثاني.
- 4تم تغيير وتتميم أحكام المادة 4بمقتضى ظهير شريف
`);

  assert.deepEqual(
    [...marginalNumbers(text)].sort((a, b) => a - b),
    [4, 26],
  );
});

test("recovers an article whose number a footnote mark was welded onto", () => {
  // Article 4 is followed by note 4, and extraction drops the mark onto the
  // heading's own digits: «المادة 44» is the only trace article 4 leaves.
  const text = normalise(`
المادة 3
النص الثالث.
- 4تم تغيير وتتميم أحكام المادة 4بمقتضى ظهير شريف
المادة 44
النص الرابع.
`);

  const articles = segment(text, "المادة", 4);

  assert.deepEqual(
    articles.map(({ number }) => number),
    [3, 4],
  );
  assert.equal(articles[1].content, "النص الرابع.");
});

test("leaves a heading number alone when the margins do not print its halves", () => {
  const text = normalise(`
المادة 43
النص الثالث والأربعون.
المادة 44
النص الرابع والأربعون.
`);

  assert.deepEqual(
    segment(text, "المادة", 44).map(({ number }) => number),
    [43, 44],
  );
});

test("recovers an article whose footnote mark kept its space", () => {
  // «المادة 5 130» is article 130 carrying note 5, not article 5.
  const text = normalise(`
المادة 129
النص التاسع والعشرون بعد المائة.
- 5تم تغيير وتتميم أحكام المادة 130بمقتضى قانون
المادة 5 130
النص المعدل.
`);

  const articles = segment(text, "المادة", 130);

  assert.deepEqual(
    articles.map(({ number }) => number),
    [129, 130],
  );
  assert.equal(articles[1].content, "النص المعدل.");
});

test("lifts an inserted bis article out of the article it follows", () => {
  const text = normalise(`
المادة 66
النص السادس والستون.
المادة 66-1
النص المضاف.
المادة 67
النص السابع والستون.
`);

  const articles = segment(text, "المادة", 67);

  assert.deepEqual(
    articles.map(({ number, content }) => ({ number, content })),
    [
      { number: 66, content: "النص السادس والستون." },
      { number: "66-1", content: "النص المضاف." },
      { number: 67, content: "النص السابع والستون." },
    ],
  );
});

test("keeps a cross-reference to another article's bis number as text", () => {
  const text = normalise(`
المادة 66
تراعى في ذلك أحكام
المادة 12-1 من نفس القانون.
المادة 67
النص السابع والستون.
`);

  const articles = segment(text, "المادة", 67);

  assert.deepEqual(
    articles.map(({ number }) => number),
    [66, 67],
  );
  assert.match(articles[0].content, /المادة 12-1 من نفس القانون\./u);
});

test("counts a bis article as found without moving what the code should contain", () => {
  const law = { articleKeyword: "المادة", expectedArticles: 2 };
  const articles = [
    { number: 1, content: "ألف" },
    { number: "1-1", content: "ألف مكرر" },
    { number: 2, content: "باء" },
  ];

  assert.deepEqual(report(law, articles), {
    found: 2,
    total: 3,
    expected: 2,
    highest: 2,
    missing: [],
    shortest: 3,
  });
});
