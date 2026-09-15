import { normalizeArabicDigits, normalizeArticleNumber } from "./arabic-text.js";

/**
 * Splitting a legal document into retrievable passages.
 *
 * Article boundaries, not character counts. A Moroccan code is already divided
 * into the units lawyers cite, and a fixed-size window cuts across them —
 * producing passages that begin mid-sentence in one article and end mid-rule in
 * the next, which is both unquotable and uncitable. Sliding-window chunking is
 * a reasonable default for prose; for legislation it destroys the one structure
 * that matters.
 *
 * An article longer than one passage is subdivided at paragraph boundaries and
 * every part keeps the full article metadata, so a citation still resolves to
 * «الفصل 230» whichever part matched.
 */

/** Passages above this are subdivided. Comfortably inside every model context. */
const MAX_CHUNK_CHARS = 1600;
/** A trailing fragment shorter than this is folded back into the previous part. */
const MIN_TAIL_CHARS = 200;

export interface ParsedArticle {
  articleNumber: string;
  /** Normalized form used as the natural key. */
  articleKey: string;
  articleTitle?: string;
  content: string;
  /** Book/part/chapter headings above this article, outermost first. */
  sectionPath: string[];
  metadata?: Record<string, string | number | boolean>;
}

export interface ParsedChunk extends ParsedArticle {
  chunkIndex: number;
  chunkCount: number;
}

/**
 * An article heading. Matches «الفصل 230», «المادة 49», «Article 230», with or
 * without a Markdown heading prefix, bold markers, or a trailing title after a
 * dash or colon.
 *
 * `الفصل` is deliberately also a section word in some Moroccan codes
 * («الفصل الأول» = chapter one). The number capture is what disambiguates:
 * a chapter is named with an ordinal word, an article with a digit.
 */
const ARTICLE_HEADING =
  /^\s*(?:#{1,6}\s*)?(?:\*\*\s*)?(?:الفصل|المادة|Article|ARTICLE|Art\.?)\s*(\d{1,4}(?:\s*[-/.]\s*\d{1,3})*(?:\s+(?:مكرر|ثانيا|ثالثا|رابعا|خامسا))?)\s*(?:\*\*)?\s*(?:[-–—:.)]\s*(.+?))?\s*(?:\*\*)?\s*$/u;

/** Structural headings that group articles: book, part, chapter, section. */
const SECTION_HEADING =
  /^\s*(?:#{1,6}\s*)?(?:\*\*\s*)?((?:الكتاب|القسم|الباب|الفرع|الجزء|الفصل)\s+(?:الأول|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|[^\d\n]{1,60}))\s*(?:\*\*)?\s*$/u;

/**
 * Splits Markdown or plain text into articles.
 *
 * Text before the first article heading is preamble — a title page, a
 * publication note — and is discarded rather than attached to article one,
 * where it would be quoted as part of the law.
 */
export function parseArticlesFromText(text: string): ParsedArticle[] {
  const lines = normalizeArabicDigits(text.replace(/\r\n?/gu, "\n")).split("\n");
  const articles: ParsedArticle[] = [];

  let sectionPath: string[] = [];
  let current: { article: ParsedArticle; body: string[] } | undefined;

  const flush = (): void => {
    if (!current) return;
    const content = current.body.join("\n").trim();
    if (content) articles.push({ ...current.article, content });
    current = undefined;
  };

  for (const line of lines) {
    const articleMatch = ARTICLE_HEADING.exec(line);
    if (articleMatch) {
      flush();
      const number = articleMatch[1]!.replace(/\s+/gu, " ").trim();
      const title = articleMatch[2]?.trim();
      current = {
        article: {
          articleNumber: number,
          articleKey: normalizeArticleNumber(number),
          ...(title ? { articleTitle: title } : {}),
          content: "",
          sectionPath: [...sectionPath],
        },
        body: [],
      };
      continue;
    }

    const sectionMatch = SECTION_HEADING.exec(line);
    if (sectionMatch && !current) {
      // Section headings only reset the path between articles. One appearing
      // inside an article body is part of that article's text.
      sectionPath = [...sectionPath.slice(0, depthOf(line)), sectionMatch[1]!.trim()];
      continue;
    }

    if (current) current.body.push(line);
  }

  flush();
  return articles;
}

/** Markdown heading depth, used to nest section paths. Untagged lines sit at the root. */
function depthOf(line: string): number {
  const hashes = /^\s*(#{1,6})\s/u.exec(line);
  return hashes ? hashes[1]!.length - 1 : 0;
}

/** One article per entry, already structured. Used for JSON sources. */
export interface StructuredArticleInput {
  articleNumber: string;
  articleTitle?: string;
  content: string;
  sectionPath?: string[];
  metadata?: Record<string, string | number | boolean>;
}

export function parseArticlesFromStructured(
  entries: readonly StructuredArticleInput[],
): ParsedArticle[] {
  return entries
    .filter((entry) => entry.content.trim().length > 0)
    .map((entry) => {
      const number = normalizeArabicDigits(entry.articleNumber).trim();
      return {
        articleNumber: number,
        articleKey: normalizeArticleNumber(number),
        ...(entry.articleTitle ? { articleTitle: entry.articleTitle } : {}),
        content: entry.content.trim(),
        sectionPath: entry.sectionPath ?? [],
        ...(entry.metadata ? { metadata: entry.metadata } : {}),
      };
    });
}

/**
 * Subdivides an over-long article at paragraph boundaries, falling back to
 * sentence boundaries and, only for a single unbroken paragraph longer than the
 * limit, to a hard cut. Every part carries the same article identity.
 */
export function chunkArticle(article: ParsedArticle): ParsedChunk[] {
  if (article.content.length <= MAX_CHUNK_CHARS) {
    return [{ ...article, chunkIndex: 0, chunkCount: 1 }];
  }

  const parts = packSegments(splitIntoSegments(article.content));
  return parts.map((content, index) => ({
    ...article,
    content,
    chunkIndex: index,
    chunkCount: parts.length,
  }));
}

function splitIntoSegments(content: string): string[] {
  const paragraphs = content
    .split(/\n\s*\n/u)
    .map((part) => part.trim())
    .filter(Boolean);

  return paragraphs.flatMap((paragraph) =>
    paragraph.length <= MAX_CHUNK_CHARS ? [paragraph] : splitSentences(paragraph),
  );
}

function splitSentences(paragraph: string): string[] {
  // Arabic full stop and semicolon, keeping the terminator with its sentence.
  const sentences = paragraph.match(/[^.؛]+[.؛]?/gu)?.map((part) => part.trim()) ?? [paragraph];
  return sentences.flatMap((sentence) =>
    sentence.length <= MAX_CHUNK_CHARS ? [sentence] : hardCut(sentence),
  );
}

function hardCut(value: string): string[] {
  const parts: string[] = [];
  for (let offset = 0; offset < value.length; offset += MAX_CHUNK_CHARS) {
    parts.push(value.slice(offset, offset + MAX_CHUNK_CHARS));
  }
  return parts;
}

function packSegments(segments: readonly string[]): string[] {
  const parts: string[] = [];
  let buffer = "";

  for (const segment of segments) {
    const candidate = buffer ? `${buffer}\n\n${segment}` : segment;
    if (candidate.length > MAX_CHUNK_CHARS && buffer) {
      parts.push(buffer);
      buffer = segment;
    } else {
      buffer = candidate;
    }
  }

  if (buffer) parts.push(buffer);

  // A stub left at the end reads as a truncated article; fold it back.
  if (parts.length > 1 && parts[parts.length - 1]!.length < MIN_TAIL_CHARS) {
    const tail = parts.pop()!;
    parts[parts.length - 1] = `${parts[parts.length - 1]}\n\n${tail}`;
  }

  return parts;
}
