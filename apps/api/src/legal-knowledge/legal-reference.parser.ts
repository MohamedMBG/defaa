import type { LegalReference } from "@defaa/contracts";

import { normalizeArabicDigits, normalizeArticleNumber, normalizeLawName } from "./arabic-text.js";

/**
 * Detects explicit legal references in a question, before any semantic search
 * runs.
 *
 * Deterministic by design. When a lawyer writes «الفصل 230 من قانون الالتزامات
 * والعقود» they are naming one row, and which row that is must not depend on an
 * embedding, a similarity threshold, or a model's recall. A parser that answers
 * this from the text itself is both cheaper and — more importantly —
 * reproducible: the same question resolves to the same article every time.
 *
 * A language model may still help interpret an ambiguous question elsewhere in
 * the pipeline. It never resolves a citation.
 *
 * Moroccan drafting uses two words for what English calls an article. The Code
 * of Obligations and Contracts is divided into فصول («الفصل 230»); most later
 * codes use مواد («المادة 49»). Both are matched here against the same stored
 * `articleNumber`, because the distinction is a drafting convention rather than
 * a difference in what is being pointed at.
 */

/** Resolves a law as written into a canonical catalog entry. */
export interface LawAliasResolver {
  /** `name` is raw user wording; the resolver normalizes it. */
  resolve(name: string): { code: string; nameAr: string } | undefined;
}

/**
 * Article number as printed: digits, optionally with a sub-number
 * («12-3», «12.3»), optionally followed by the Arabic ordinal suffixes used for
 * articles inserted by amendment («230 مكرر»).
 */
const ARTICLE_NUMBER = String.raw`\d+(?:\s*[-/]\s*\d+|\.\d+)*(?:\s+(?:مكرر|ثانيا|ثالثا|رابعا|خامسا))?(?!\d)`;

const ARABIC_ARTICLE = new RegExp(
  String.raw`(?:الفصول|الفصل|فصل|المواد|المادة|مادة)\s*(?:رقم\s*)?(${ARTICLE_NUMBER})`,
  "gu",
);

const LATIN_ARTICLE = new RegExp(String.raw`\b(?:articles?|arts?\.?)\s*(${ARTICLE_NUMBER})`, "giu");

/**
 * A law identified by its enacting number rather than its title, e.g.
 * «القانون رقم 58.25». Common in Moroccan practice for recent legislation that
 * has no settled short title yet.
 */
const LAW_NUMBER = /(?:القانون|قانون|ظهير|مرسوم)\s*(?:رقم\s*)?(\d{1,3}\s*[.-]\s*\d{1,3})/gu;

/**
 * A law named by title with no article attached — «ما تقوله مدونة الأسرة عن…».
 * Matched last, and only where no article reference already covered the span.
 */
const LAW_TITLE = /(?:قانون|مدونة|مدونه|ظهير|مرسوم)\s+[^\s،.؛؟]+(?:\s+[^\s،.؛؟]+){0,4}/gu;

/** Connectors that sit between an article number and the law it belongs to. */
const LAW_CONNECTOR = /^(?:من|في|ضمن|de|du|of)\s+/iu;

/** How many words after an article number may still be part of the law's name. */
const MAX_LAW_WORDS = 6;

export function createLawAliasResolver(
  entries: ReadonlyArray<{ code: string; nameAr: string; aliases: readonly string[] }>,
): LawAliasResolver {
  const index = new Map<string, { code: string; nameAr: string }>();

  for (const entry of entries) {
    for (const alias of [entry.code, entry.nameAr, ...entry.aliases]) {
      const key = normalizeLawName(alias);
      if (!key) continue;
      const existing = index.get(key);
      // An alias that designates two laws is not an alias. Failing here makes
      // that a catalog error rather than a silent mis-citation at query time.
      if (existing && existing.code !== entry.code) {
        throw new Error(
          `Ambiguous legal alias "${alias}": claimed by both ${existing.code} and ${entry.code}`,
        );
      }
      index.set(key, { code: entry.code, nameAr: entry.nameAr });
    }
  }

  return {
    resolve(name: string) {
      const key = normalizeLawName(name);
      return key ? index.get(key) : undefined;
    },
  };
}

/** A resolver that recognises nothing, for callers with no catalog loaded. */
export const EMPTY_LAW_ALIAS_RESOLVER: LawAliasResolver = { resolve: () => undefined };

/**
 * Extracts every explicit reference in `question`, in the order written.
 *
 * References are deduplicated on (law, article): repeating «الفصل 230» twice in
 * one question is emphasis, not two citations.
 */
export function parseLegalReferences(
  question: string,
  resolver: LawAliasResolver = EMPTY_LAW_ALIAS_RESOLVER,
): LegalReference[] {
  // Digits are unified first so «الفصل ٢٣٠» and «الفصل 230» take the same path.
  // Nothing else about the text is altered: offsets stay usable for reading the
  // law name that follows a match.
  const text = normalizeArabicDigits(question).normalize("NFKC");
  const references: LegalReference[] = [];
  const seen = new Set<string>();
  const consumed: Array<[number, number]> = [];

  const addReference = (reference: LegalReference): void => {
    const key = `${reference.referenceType}|${reference.lawCode ?? reference.law ?? ""}|${
      reference.articleNumber ?? ""
    }`;
    if (seen.has(key)) return;
    seen.add(key);
    references.push(reference);
  };

  for (const pattern of [ARABIC_ARTICLE, LATIN_ARTICLE]) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const rawNumber = match[1];
      if (!rawNumber) continue;

      const law = readLawAfter(text.slice(start + match[0].length), resolver);
      consumed.push([start, start + match[0].length + (law?.consumedLength ?? 0)]);

      addReference({
        referenceType: "article",
        articleNumber: normalizeArticleNumber(rawNumber),
        ...(/(?:المادة|مادة|المواد)/u.test(match[0])
          ? { provisionType: "مادة" as const }
          : /(?:الفصل|فصل|الفصول)/u.test(match[0])
            ? { provisionType: "فصل" as const }
            : {}),
        ...(law?.written ? { law: law.written } : {}),
        ...(law?.resolved ? { lawCode: law.resolved.code } : {}),
      });
    }
  }

  // Bare numbers are references only when adjacent to a catalog-resolved law.
  // Dates and amounts in semantic questions must not become article requests.
  for (const match of text.matchAll(new RegExp(ARTICLE_NUMBER, "gu"))) {
    const start = match.index;
    if (overlaps(consumed, start, start + match[0].length)) continue;
    const after = readLawAfter(text.slice(start + match[0].length), resolver);
    let law = after?.resolved ? { written: after.written, resolved: after.resolved } : undefined;
    if (!law) {
      const before = text.slice(0, start).trim().split(/\s+/u).slice(-MAX_LAW_WORDS);
      for (let offset = 0; offset < before.length; offset += 1) {
        const written = before.slice(offset).join(" ");
        const resolved = resolver.resolve(written);
        if (resolved) {
          law = { written, resolved };
          break;
        }
      }
    }
    if (!law) continue;
    consumed.push([start, start + match[0].length]);
    addReference({
      referenceType: "article",
      articleNumber: normalizeArticleNumber(match[0]),
      law: law.written,
      lawCode: law.resolved.code,
    });
  }

  LAW_NUMBER.lastIndex = 0;
  for (const match of text.matchAll(LAW_NUMBER)) {
    const start = match.index ?? 0;
    if (overlaps(consumed, start, start + match[0].length)) continue;
    consumed.push([start, start + match[0].length]);
    const written = match[0].replace(/\s+/gu, " ").trim();
    addReference({
      referenceType: "law",
      law: written,
      ...(resolver.resolve(written) ? { lawCode: resolver.resolve(written)!.code } : {}),
    });
  }

  LAW_TITLE.lastIndex = 0;
  for (const match of text.matchAll(LAW_TITLE)) {
    const start = match.index ?? 0;
    if (overlaps(consumed, start, start + match[0].length)) continue;

    const resolved = resolveLongestPrefix(match[0], resolver);
    if (!resolved) continue;
    consumed.push([start, start + resolved.written.length]);
    addReference({ referenceType: "law", law: resolved.written, lawCode: resolved.entry.code });
  }

  return references;
}

/**
 * Reads the law that follows an article number, whether it is introduced by a
 * connector («الفصل 230 من قانون الالتزامات والعقود») or written directly as an
 * abbreviation («الفصل 230 ق.ل.ع», «article 230 DOC»).
 *
 * Returns the wording the user actually used even when it resolves to nothing,
 * so an unrecognised law shows up in diagnostics instead of vanishing.
 */
function readLawAfter(
  tail: string,
  resolver: LawAliasResolver,
):
  | { written: string; consumedLength: number; resolved?: { code: string; nameAr: string } }
  | undefined {
  const leading = /^[\s,،]*/u.exec(tail)?.[0].length ?? 0;
  let rest = tail.slice(leading);
  let offset = leading;

  const connector = LAW_CONNECTOR.exec(rest);
  if (connector) {
    rest = rest.slice(connector[0].length);
    offset += connector[0].length;
  }

  const resolved = resolveLongestPrefix(rest, resolver);
  if (resolved) {
    return {
      written: resolved.written,
      consumedLength: offset + resolved.written.length,
      resolved: resolved.entry,
    };
  }

  // Nothing in the catalog matched. A connector is still evidence that the user
  // named a law, so their wording is preserved unresolved; without one, the
  // words after the number are ordinary prose and must not be read as a law.
  if (!connector) return undefined;

  const words = rest
    .split(/\s+/u)
    .slice(0, 3)
    .join(" ")
    .replace(/[.،؛؟]+$/u, "");
  return words ? { written: words, consumedLength: offset + words.length } : undefined;
}

/**
 * Longest-match alias lookup. Tries the first `MAX_LAW_WORDS` words, then
 * progressively fewer, so «قانون الالتزامات والعقود المغربي» resolves on its
 * three-word prefix rather than failing on the whole phrase, and so a longer
 * catalog title always wins over a shorter one it contains.
 */
function resolveLongestPrefix(
  value: string,
  resolver: LawAliasResolver,
): { written: string; entry: { code: string; nameAr: string } } | undefined {
  const words = value.split(/\s+/u).filter(Boolean).slice(0, MAX_LAW_WORDS);

  for (let count = words.length; count > 0; count -= 1) {
    const written = words
      .slice(0, count)
      .join(" ")
      .replace(/[\s،؛؟?!:,]+$/u, "");
    // A trailing full stop is sentence punctuation unless it is part of an
    // abbreviation such as ق.ل.ع, where removing it would change the alias.
    const candidate = /\.\s*$/u.test(written) ? written.replace(/\.\s*$/u, "") : written;
    const entry = resolver.resolve(candidate);
    if (entry) return { written: candidate, entry };
  }

  return undefined;
}

function overlaps(ranges: ReadonlyArray<[number, number]>, start: number, end: number): boolean {
  return ranges.some(([from, to]) => start < to && end > from);
}

/**
 * True when the question names one specific article, which is the signal that
 * an exact lookup must dominate the ranking rather than merely contribute to
 * it. Semantic similarity is a poor substitute for a citation the user already
 * gave: the most similar passage to «الفصل 230» is very often «الفصل 231».
 */
export function hasExactArticleReference(references: readonly LegalReference[]): boolean {
  return references.some(
    (reference) => reference.referenceType === "article" && Boolean(reference.articleNumber),
  );
}
