#!/usr/bin/env node
/**
 * Acquires official Moroccan legal PDFs and prepares review candidates under
 * `legal-data/.staging/`. It never writes the canonical `legislation/` corpus:
 * PDF extraction can preserve all article numbers while still corrupting
 * Arabic character order, so a person must compare and promote the candidate.
 *
 *   node infra/scripts/legal-fetch.mjs                 # every source
 *   node infra/scripts/legal-fetch.mjs --law MOUDAWANA # one law
 *   node infra/scripts/legal-fetch.mjs --report        # extract, write nothing
 *   node infra/scripts/legal-fetch.mjs --promote       # also write passing text into legislation/
 *
 * Sources are declared in legal-data/sources.json. Downloads are cached under
 * legal-data/.cache/ and candidates under legal-data/.staging/; neither is
 * committed. Only reviewed UTF-8 text belongs in `legal-data/legislation/`.
 *
 * Requires `pdftotext` (poppler) on PATH. Its default mode is the only one that
 * preserves Arabic reading order — `-raw` reverses it, which is exactly the
 * silent corruption that makes PDF a dangerous source format.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { setDefaultResultOrder } from "node:dns";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { extractLayout, segmentLayout } from "./legal-pdf-layout.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dataRoot = join(repoRoot, "legal-data");
const cacheRoot = join(dataRoot, ".cache");
const stagingRoot = join(dataRoot, ".staging");

// Adala currently publishes an IPv6 address that is not reachable from every
// operator network. Prefer its IPv4 address while retaining Node's normal DNS
// fallback behavior.
setDefaultResultOrder("ipv4first");

/** Zero-width marks, bidi controls, and the BOM. PDF extraction emits them around every digit run. */
const INVISIBLE = /[​-‏‪-‮⁦-⁩﻿]/gu;

/**
 * A heading is `المادة 12` or `الفصل 230` that opens an article, which is not
 * the same string used to cite one. Two signals separate them, and both have to
 * hold:
 *
 *   - what precedes it ends a sentence — the start of the document, a newline,
 *     or `.`/`:`/`؛`. A citation sits mid-sentence, after «طبقا ل» or «من».
 *   - the number is followed by a space or a newline. «المادة 82أعلاه» is a
 *     reference whose digits run straight into the next word.
 *
 * The plural «المواد» never matches: a list of cross-referenced articles cannot
 * be mistaken for a heading.
 */
export function normalise(text) {
  return text
    .replace(INVISIBLE, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function download(url, cachePath) {
  if (existsSync(cachePath)) return readFileSync(cachePath);

  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "defaa-legal-ingest/1.0 (+legal-data/README.md)" },
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);

      const body = Buffer.from(await response.arrayBuffer());
      mkdirSync(dirname(cachePath), { recursive: true });
      writeFileSync(cachePath, body);
      return body;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolveDelay) => setTimeout(resolveDelay, attempt * 500));
    }
  }

  // Some Adala edge nodes currently time out only for Node/Undici while the
  // system TLS client succeeds. Poppler is already an operator prerequisite,
  // so curl is an explicit resilience fallback rather than a hidden runtime
  // dependency. A partial response is never promoted to the cache path.
  const partialPath = `${cachePath}.part`;
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    execFileSync(
      "curl",
      [
        "--fail",
        "--location",
        "--retry",
        "2",
        "--retry-all-errors",
        "--connect-timeout",
        "30",
        "--max-time",
        "90",
        "--silent",
        "--show-error",
        "--output",
        partialPath,
        url,
      ],
      { stdio: "pipe" },
    );
    renameSync(partialPath, cachePath);
    return readFileSync(cachePath);
  } catch (curlError) {
    rmSync(partialPath, { force: true });
    throw new Error(
      `download failed with fetch and curl: ${lastError instanceof Error ? lastError.message : "fetch error"}; ${curlError instanceof Error ? curlError.message : "curl error"}`,
    );
  }
}

function pdfToText(pdfPath) {
  const txtPath = `${pdfPath}.txt`;
  execFileSync("pdftotext", ["-enc", "UTF-8", "-nopgbrk", pdfPath, txtPath], { stdio: "pipe" });
  return readFileSync(txtPath, "utf8");
}

/**
 * The numbers the page furniture prints: the page number in the footer
 * («- 44 -») and the footnote references defined under it («- 4 تم تغيير
 * وتتميم أحكام المادة 4»).
 *
 * Neither belongs to the text of the law, and both sit close enough to an
 * article heading that extraction can weld one onto its number. Reading them
 * from the document is what makes that weld safe to undo: a digit run is only
 * split off a heading when the document is known to print that exact number in
 * its margins.
 */
export function marginalNumbers(text) {
  const numbers = new Set();
  for (const match of text.matchAll(/(?:^|\n)\s*-\s*(\d{1,3})\s*(?=[؀-ۿ])/gu)) {
    numbers.add(Number(match[1]));
  }
  for (const match of text.matchAll(
    /(?:^|\n)[ \t]*-[ \t]*-?[ \t]*(\d{1,4})[ \t]*-?[ \t]*(?=\n|$)/gu,
  )) {
    numbers.add(Number(match[1]));
  }
  return numbers;
}

/**
 * Splits a marginal number off a heading number that it was welded onto.
 *
 * The Ministry PDFs print the page number and the footnote marks a hair away
 * from the article number, and extraction drops them onto the same digit run:
 * article 4 carrying note 4 comes out as «المادة 44», article 66-1 on page 47
 * as «المادة 4766-1». Left alone the article is lost outright — its heading no
 * longer carries its own number — which is what reduced the criminal-procedure
 * code to 4% coverage.
 *
 * Which side the marginal number lands on depends on how the bidirectional run
 * around it was laid out, so both are read. The split only holds where the
 * document is known to print that exact number in its margins, so «المادة 44»
 * is still article 44 when neither page 4 nor note 4 exists.
 */
function splitMarginalNumber(digits, wanted, marginal) {
  if (digits === wanted) return "";

  if (digits.endsWith(wanted)) {
    const leading = digits.slice(0, digits.length - wanted.length);
    if (isMarginalRun(leading, marginal)) return leading;
  }
  if (digits.startsWith(wanted)) {
    const trailing = digits.slice(wanted.length);
    if (isMarginalRun(trailing, marginal)) return trailing;
  }

  return null;
}

/** Whether a digit run is one of the numbers this document prints in its margins. */
function isMarginalRun(run, marginal) {
  return /^\d+$/.test(run) && !run.startsWith("0") && marginal.has(Number(run));
}

/**
 * What follows a number that is being cited rather than opened: «المادة 5
 * أعلاه», «المادة 12 المذكورة». No article begins its own text with one of
 * these words, so they mark the occurrence as a reference even where it sits at
 * the start of a sentence, which is otherwise the signature of a heading.
 */
const CITATION_TAIL = /^[ \t]*(?:أعلاه|أدناه|بعده|السالف|السالفة|المشار|المذكور|المذكورة)/u;

/**
 * Every article number a heading token could denote, once the marginal numbers
 * that may sit beside it are accounted for.
 *
 * The walk needs this in both directions, and they are not the same set:
 *
 *   - `numbers` is what the token can be the heading of. A bis suffix numbers
 *     an inserted article, so «66-1» never answers for article 66.
 *   - `ordering` is every article the token points at, bis included. It is what
 *     tells the walk it has gone past the article it is looking for.
 */
export function candidateNumbers(digits, marginal, limit) {
  const numbers = new Set();
  const ordering = new Set();

  const add = (into, run) => {
    if (run.length === 0 || run.startsWith("0")) return;
    const value = Number(run);
    if (value >= 1 && value <= limit) into.add(value);
  };

  // The marginal number keeps its space about half the time («المادة 5 130» is
  // article 130 carrying note 5), so a two-number token is read as a heading
  // whenever one of its halves is a number the margins print.
  const tokens = new Set([digits]);
  const parts = digits.split(/[ \t]+/);
  if (parts.length === 2) {
    if (isMarginalRun(parts[0], marginal)) tokens.add(parts[1]);
    if (isMarginalRun(parts[1], marginal)) tokens.add(parts[0]);
  }

  for (const token of tokens) {
    const bis = token.includes("-");
    const base = (bis ? token.slice(0, token.indexOf("-")) : token).trim();
    if (!/^\d+$/.test(base)) continue;

    add(ordering, base);
    if (!bis) add(numbers, base);

    for (let cut = 1; cut < base.length; cut++) {
      for (const half of [base.slice(cut), base.slice(0, cut)]) {
        if (splitMarginalNumber(base, half, marginal) === null) continue;
        add(ordering, half);
        if (!bis) add(numbers, half);
      }
    }
  }

  return { numbers, ordering };
}

/**
 * Cuts the document at its article headings by walking the numbers in order:
 * article 1, then the first article 2 that follows it, and so on.
 *
 * Scanning for headings and sorting afterwards does not work on these
 * documents. Every code opens with amendment notes that cite articles by
 * number — «القانون رقم 65.21 القاضي بتغيير المادة 15» — and a citation of
 * article 15 in the front matter is indistinguishable, on its own, from the
 * heading of article 15. Anchoring on the sequence makes the difference
 * structural: the heading of article 15 is the one that comes after article 14.
 *
 * A number that cannot be found at all is reported as missing rather than
 * guessed at, and the walk continues from the next one, so one repealed or
 * mis-extracted article never truncates the rest of the code.
 */
export function segment(text, keyword, expectedArticles) {
  // PDF extraction occasionally removes the spacing around a digit run
  // (`المادة82`). The sequential walk below is the safety boundary that lets
  // us accept that layout defect without mistaking an arbitrary citation for
  // an article heading.
  // The number may carry a bis suffix — «المادة 66-1» is an article inserted
  // between 66 and 67, not article 66 — so the token is captured whole and the
  // suffix decided afterwards.
  // A marginal number keeps its space as often as it loses it, so the token
  // extends over a second digit run when one follows: «المادة 5 130».
  const number = `\\d{1,4}(?:[ \\t]*-[ \\t]*\\d{1,3})?`;
  const token = `${number}(?:[ \\t]+${number})?`;
  const strict = new RegExp(`(?:^|[\\n.:؛])\\s*${keyword}\\s*(${token})(?=[\\s\\n])`, "gu");
  const loose = new RegExp(`${keyword}\\s*(${token})(?=[\\s\\n])`, "gu");
  const firstOrdinal = new RegExp(
    `(?:^|[\\n.:؛])\\s*${keyword}\\s+(?:الأولى|األولى)(?=[\\s\\n])`,
    "gu",
  );

  const marginal = marginalNumbers(text);
  const byNumber = new Map();
  const allDigitRuns = [];
  for (const [pattern, kind] of [
    [strict, "strict"],
    [loose, "loose"],
  ]) {
    for (const match of text.matchAll(pattern)) {
      const at = match.index + match[0].length - match[1].length;
      const headingStart = match.index + match[0].indexOf(keyword);
      if (kind === "strict" && !CITATION_TAIL.test(text.slice(at + match[1].length))) {
        allDigitRuns.push({ digits: match[1], at, start: headingStart });
      }

      // `byNumber` is the plain reading of a heading, kept for the documents
      // that need no repair at all. A bis heading numbers its own article and
      // never answers for the base one, and a token holding two numbers has to
      // be resolved against the margins first, so both stay out of it.
      if (!/^\d+$/.test(match[1])) continue;

      const value = Number(match[1]);
      const list = byNumber.get(value) ?? [];
      list.push({ at, start: headingStart, end: at + match[1].length, kind });
      byNumber.set(value, list);
    }
  }

  const strictRuns = allDigitRuns.sort((a, b) => a.at - b.at);

  // Recent Moroccan laws commonly spell the first heading «المادة الأولى»
  // while numbering every later article with digits. Poppler may also expose
  // the known hamza-order defect in that word, so both extracted forms are
  // recognized; the defect remains separately reported by extractionRisks.
  for (const match of text.matchAll(firstOrdinal)) {
    const headingStart = match.index + match[0].indexOf(keyword);
    const list = byNumber.get(1) ?? [];
    list.push({
      at: headingStart,
      start: headingStart,
      end: match.index + match[0].length,
      kind: "strict",
    });
    byNumber.set(1, list);
  }

  const headings = [];
  let cursor = 0;
  const limit = expectedArticles ?? Math.max(0, ...byNumber.keys());

  for (let number = 1; number <= limit; number++) {
    const candidates = (byNumber.get(number) ?? [])
      .filter((candidate) => candidate.at >= cursor)
      .sort((a, b) => a.at - b.at);

    // A heading that opens a sentence is preferred over one that sits inside
    // another article's text; the loose match is the fallback for a document
    // whose punctuation did not survive extraction.
    let chosen = candidates.find((c) => c.kind === "strict") ?? candidates[0];

    // Headings appear in order, which bounds how far this one may be looked
    // for: the search stops at the first heading that belongs to a later
    // article. Past that point every occurrence of this number is a citation,
    // and taking one would file the later article's text under this number —
    // so the article is reported missing instead.
    //
    // Along the way a heading whose number a page number or footnote mark was
    // welded onto is read for what it is («المادة 44» for article 4 followed by
    // note 4, «المادة 4766-1» for article 66-1 preceded by note 47).
    const boundary = { at: Number.POSITIVE_INFINITY };
    for (const run of strictRuns) {
      if (run.at < cursor) continue;
      const { numbers, ordering } = candidateNumbers(run.digits, marginal, limit);
      if (numbers.has(number)) {
        const welded = {
          at: run.at,
          start: run.start,
          end: run.at + run.digits.length,
          kind: "strict",
        };
        if (!chosen || welded.at < chosen.at) chosen = welded;
        break;
      }
      if ([...ordering].some((candidate) => candidate > number)) {
        boundary.at = run.at;
        break;
      }
    }

    if (chosen && chosen.at > boundary.at) chosen = undefined;
    if (!chosen) continue;

    headings.push({ number, start: chosen.start, bodyStart: chosen.end });
    cursor = chosen.end;
  }

  const articles = [];
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    const end = i + 1 < headings.length ? headings[i + 1].start : text.length;
    // The same reference mark sometimes lands beside the number with its space
    // intact («المادة 6 6»), which leaves the note number at the head of the
    // article body instead of welded to its heading. Removing it is limited to
    // numbers the document prints in its margins, so an article that genuinely
    // opens on a figure keeps it.
    const content = text
      .slice(heading.bodyStart, end)
      .replace(/^[ \t]*(\d{1,3})(?=[\s\n])/u, (match, digits) =>
        marginal.has(Number(digits)) ? "" : match,
      )
      .trim();
    if (content.length === 0) continue;
    articles.push(...splitBisArticles(heading.number, content, keyword, marginal));
  }

  return articles;
}

/**
 * Lifts the bis articles out of an article body.
 *
 * Amending laws insert articles without renumbering the code, so article 66 is
 * followed by 66-1 and 66-2 before 67. The sequential walk cuts on the base
 * numbers only, which leaves those inserted articles buried in the body of the
 * article they follow — quoted, in the assistant's answers, under a citation
 * that is not theirs.
 *
 * A heading is only lifted when its base is the article being split, so a
 * cross-reference to «المادة 12-1» inside article 66 stays text.
 */
function splitBisArticles(number, content, keyword, marginal) {
  const heading = new RegExp(
    `(?:^|\\n)[ \\t]*${keyword}\\s*(\\d{1,4}[ \\t]*-[ \\t]*\\d{1,3})(?=[\\s\\n])`,
    "gu",
  );
  const cuts = [];

  for (const match of content.matchAll(heading)) {
    const [base, suffix] = match[1].split("-").map((part) => part.trim());
    const noise = splitMarginalNumber(base, String(number), marginal);
    if (noise === null) continue;

    cuts.push({
      start: match.index + match[0].indexOf(keyword),
      bodyStart: match.index + match[0].length,
      label: `${number}-${suffix}`,
    });
  }

  if (cuts.length === 0) return [{ number, content }];

  const articles = [{ number, content: content.slice(0, cuts[0].start).trim() }];
  for (let i = 0; i < cuts.length; i++) {
    const end = i + 1 < cuts.length ? cuts[i + 1].start : content.length;
    articles.push({ number: cuts[i].label, content: content.slice(cuts[i].bodyStart, end).trim() });
  }

  return articles.filter((article) => article.content.length > 0);
}

export function report(law, articles) {
  // Coverage is measured against the numbered sequence of the code. Bis
  // articles are extra text, not a step in that sequence, so they are counted
  // as found without moving what the code is expected to contain.
  const numbers = articles
    .map((article) => article.number)
    .filter((number) => /^\d+$/.test(String(number)))
    .map(Number);
  const highest = numbers.length ? numbers[numbers.length - 1] : 0;
  const expected = law.expectedArticles ?? highest;
  const present = new Set(numbers);
  const missing = [];
  for (let n = 1; n <= expected; n++) if (!present.has(n)) missing.push(n);

  const shortest = articles.reduce(
    (min, article) => Math.min(min, article.content.length),
    Number.POSITIVE_INFINITY,
  );

  return { found: numbers.length, total: articles.length, expected, highest, missing, shortest };
}

/**
 * A body that still contains another article's heading means the cut landed in
 * the wrong place, and the text of that article is now filed under a different
 * number. It is the most dangerous failure this pipeline can produce — a lawyer
 * would be shown real law under the wrong citation — so it blocks promotion
 * rather than being reported as a curiosity.
 *
 * It happens when the source PDF does not lay its articles out in reading
 * order, which the sequential walk cannot repair on its own.
 */
function misplacedHeadings(articles, keyword) {
  const problems = [];
  for (const article of articles) {
    const inner = new RegExp(`(?:^|\\n)[ \\t]*${keyword}\\s*(\\d{1,4})[ \\t]*(?:\\n|$)`, "gu");
    for (const match of article.content.matchAll(inner)) {
      problems.push(`article ${article.number} contains the heading of article ${match[1]}`);
    }
  }
  return problems;
}

/**
 * Detects known loss of Arabic character order before extracted text can be
 * written to the reviewable corpus. In the Ministry PDF used for the Family
 * Code, Poppler renders `الأسرة` as `األسرة`, for example. Article counts still
 * look perfect, so coverage alone cannot protect citation fidelity.
 */
export function extractionRisks(text) {
  const risks = [];
  // The corruption reorders the hamza of a definite article that opens a word:
  // `الأسرة` comes out as `األسرة`, `والإجراءات` as `واإلجراءات`. The same three
  // letters also appear where extraction merely lost a space — «استنادا إلى»
  // run together as «استناداإلى» — so the sequence only counts at the start of a
  // word or behind one of the letters that can prefix one.
  const reorderedDefiniteArticles = text.match(/(?:^|[\s\n]|[وفبكل])ا[أإآ]ل/gu)?.length ?? 0;
  const replacementCharacters = text.match(/�/gu)?.length ?? 0;

  if (reorderedDefiniteArticles > 0) {
    risks.push(`reordered Arabic definite articles: ${reorderedDefiniteArticles}`);
  }
  if (replacementCharacters > 0) {
    risks.push(`Unicode replacement characters: ${replacementCharacters}`);
  }

  return risks;
}

export function toMarkdown(law, articles) {
  const lines = [];
  for (const article of articles) {
    lines.push(`## ${law.articleKeyword} ${article.number}`);
    lines.push("");
    lines.push(article.content);
    lines.push("");
  }
  return `${lines.join("\n").trim()}\n`;
}

function manifestFor(law, source, fileName, extraction) {
  return {
    lawCode: law.code,
    sourceType: law.sourceType ?? "LEGISLATION",
    authorityLevel: law.authorityLevel ?? "LEGISLATION",
    language: "AR",
    sourceName: source.sourceName,
    sourceUrl: source.url,
    officialSource: source.officialSource === true,
    // Never OFFICIAL_VERIFIED from here. A script extracted this text; the
    // stronger claim belongs to a person who has read it against the source.
    verification: "IMPORTED_UNVERIFIED",
    ...(source.publicationDate ? { publicationDate: source.publicationDate } : {}),
    ...(source.effectiveFrom ? { effectiveFrom: source.effectiveFrom } : {}),
    version: source.version ?? 1,
    ...(source.versionLabel ? { versionLabel: source.versionLabel } : {}),
    ...(source.layout ? { wholeProvisions: true } : {}),
    isCurrent: source.isCurrent ?? true,
    documents: [
      {
        file: fileName,
        metadata: {
          extractedWith: "pdftotext -enc UTF-8 -nopgbrk",
          extractedArticles: extraction.found,
          sourceSha256: extraction.sha256,
          jurisdiction: "MA",
          sourceTitle: source.sourceTitle ?? source.file,
          retrievedAt: source.retrievedAt ?? new Date().toISOString(),
          ...(source.consolidationDate ? { consolidationDate: source.consolidationDate } : {}),
          currencyStatus: "unconfirmed",
          ...(source.amendmentReferences
            ? { amendmentReferences: source.amendmentReferences }
            : {}),
        },
      },
    ],
  };
}

async function processLaw(law, { write, promote }) {
  const results = [];

  for (const source of law.sources) {
    try {
      const cachePath = join(cacheRoot, law.code, source.file);
      const bytes = await download(source.url, cachePath);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (source.sha256 && source.sha256 !== sha256)
        throw new Error(
          "Official source checksum changed; review it as a new version before extraction",
        );

      const raw = source.layout
        ? ""
        : source.url.toLowerCase().endsWith(".pdf")
          ? pdfToText(cachePath)
          : bytes.toString("utf8");
      const text = normalise(raw);
      const extracted = source.layout
        ? segmentLayout(
            await extractLayout(cachePath, source.layout),
            law.articleKeyword,
            source.layout,
          )
        : segment(text, law.articleKeyword, law.expectedArticles);
      const omissions = source.omittedProvisions ?? [];
      const articles = extracted.filter(
        (article) => !(omissions.includes(String(article.number)) && !article.content),
      );
      const stats = { ...report(law, articles), sha256 };
      const risks = [
        ...extractionRisks(
          source.layout ? articles.map((article) => article.content).join("\n") : text,
        ),
        ...misplacedHeadings(articles, law.articleKeyword),
      ];
      const duplicates = articles
        .filter(
          (article, index) =>
            articles.findIndex((other) => String(other.number) === String(article.number)) !==
            index,
        )
        .map((article) => article.number);
      const empty = articles
        .filter((article) => !article.content.trim())
        .map((article) => article.number);
      const unexplainedMissing = stats.missing.filter(
        (number) => !omissions.includes(String(number)),
      );
      if (duplicates.length) risks.push(`duplicate provision numbers: ${duplicates.join(", ")}`);
      if (empty.length) risks.push(`empty provisions: ${empty.join(", ")}`);
      if (source.layout && unexplainedMissing.length)
        risks.push(`unexplained missing provisions: ${unexplainedMissing.join(", ")}`);
      if (source.provisionCount && articles.length !== source.provisionCount)
        risks.push(`expected ${source.provisionCount} provisions, found ${articles.length}`);
      const diagnostics = {
        lawCode: law.code,
        totalProvisions: articles.length,
        firstProvision: articles[0]?.number,
        lastProvision: articles.at(-1)?.number,
        duplicateProvisionNumbers: duplicates,
        emptyProvisions: empty,
        omittedProvisions: omissions,
        parsingFailures: risks,
        sourceMetadataComplete: Boolean(
          source.url && source.sourceName && source.versionLabel && sha256,
        ),
      };
      const serialize = () =>
        source.layout
          ? `${JSON.stringify({ articles: articles.map((article) => ({ articleNumber: String(article.number), articleTitle: `${law.articleKeyword} ${article.number}`, content: article.content, sectionPath: article.sectionPath, metadata: { pageStart: article.pageStart, pageEnd: article.pageEnd, provisionType: law.articleKeyword } })) }, null, 2)}\n`
          : toMarkdown(law, articles);

      const coverage = stats.expected > 0 ? stats.found / stats.expected : 0;
      const ok = coverage >= (law.minimumCoverage ?? 0.95) && risks.length === 0;

      let stagePath;
      if (write && articles.length > 0) {
        const outDir = join(stagingRoot, law.code);
        mkdirSync(outDir, { recursive: true });
        const fileName = source.outputFile ?? `${law.code.toLowerCase()}.md`;
        writeFileSync(join(outDir, fileName), serialize(), "utf8");
        writeFileSync(
          join(outDir, "manifest.candidate.json"),
          `${JSON.stringify(manifestFor(law, source, fileName, stats), null, 2)}\n`,
          "utf8",
        );
        writeFileSync(
          join(outDir, "review-report.json"),
          `${JSON.stringify({ coverage, risks, stats, diagnostics }, null, 2)}\n`,
          "utf8",
        );
        stagePath = join(outDir, fileName);
      }

      // Promotion is a separate, explicit act. `--promote` copies a candidate
      // into the corpus the assistant reads, and only one that reached its
      // coverage threshold with no detected extraction defect. The manifest it
      // writes still says IMPORTED_UNVERIFIED: passing these checks means the
      // extraction is structurally sound, not that a lawyer has read it against
      // the official text, and the interface must keep telling a reader which
      // of those two things is true.
      let promotedPath;
      if (promote && ok && articles.length > 0) {
        const outDir = join(dataRoot, "legislation", law.code);
        mkdirSync(outDir, { recursive: true });
        const fileName = source.outputFile ?? `${law.code.toLowerCase()}.md`;
        const destination = join(outDir, fileName);
        if (existsSync(destination) && readFileSync(destination, "utf8") !== serialize())
          throw new Error(
            "Canonical source already exists with different text; add a new version directory",
          );
        writeFileSync(destination, serialize(), "utf8");
        writeFileSync(
          join(outDir, "manifest.json"),
          `${JSON.stringify(manifestFor(law, source, fileName, stats), null, 2)}\n`,
          "utf8",
        );
        promotedPath = join(outDir, fileName);
        writeFileSync(
          join(outDir, "ingestion-report.json"),
          `${JSON.stringify(diagnostics, null, 2)}\n`,
          "utf8",
        );
      }

      results.push({ source, stats, coverage, risks, diagnostics, stagePath, promotedPath, ok });
    } catch (error) {
      results.push({
        source,
        error: error instanceof Error ? error.message : "unknown extraction error",
        ok: false,
      });
    }
  }

  return results;
}

export async function main() {
  const args = process.argv.slice(2);
  const write = !args.includes("--report");
  const promote = args.includes("--promote");
  const onlyIndex = args.indexOf("--law");
  const only = onlyIndex >= 0 ? args[onlyIndex + 1] : null;
  if (onlyIndex >= 0 && !only) throw new Error("--law requires a law code");

  const catalogue = JSON.parse(readFileSync(join(dataRoot, "sources.json"), "utf8"));
  const laws = catalogue.laws.filter((law) => !only || law.code === only);
  if (laws.length === 0) throw new Error(only ? `No source declared for ${only}` : "No sources");

  let failures = 0;

  for (const law of laws) {
    const results = await processLaw(law, { write, promote });
    for (const {
      source,
      stats,
      coverage,
      risks = [],
      stagePath,
      promotedPath,
      error,
      ok,
    } of results) {
      if (error || !stats || coverage === undefined) {
        failures++;
        console.log(`FAIL ${law.code.padEnd(10)} ${source.file}`);
        console.log(`     ${error ?? "unknown extraction error"}`);
        continue;
      }
      const pct = (coverage * 100).toFixed(1);
      console.log(
        `${ok ? "ok  " : "FAIL"} ${law.code.padEnd(10)} ${String(stats.found).padStart(4)}/${String(stats.expected).padEnd(4)} articles (${pct}%)  ${source.file}`,
      );
      if (stats.missing.length > 0) {
        const shown = stats.missing.slice(0, 20).join(", ");
        const rest = stats.missing.length > 20 ? `, … ${stats.missing.length - 20} more` : "";
        console.log(`     missing: ${shown}${rest}`);
      }
      for (const risk of risks) console.log(`     extraction risk: ${risk}`);
      if (stagePath) console.log(`     review candidate: ${relative(repoRoot, stagePath)}`);
      if (promotedPath) console.log(`     promoted: ${relative(repoRoot, promotedPath)}`);
      if (!ok) {
        failures++;
        console.log("     not promotable: extraction did not pass every safety check");
      }
    }
  }

  if (failures > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
