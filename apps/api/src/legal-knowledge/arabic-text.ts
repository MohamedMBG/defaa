/**
 * Arabic normalization for legal search.
 *
 * Two forms of every text exist in this system and they must never be
 * confused. The canonical form is what an official source printed and what a
 * lawyer quotes; it is stored untouched in `legal_chunks.content` and never
 * passes through anything here. The search form is lossy on purpose — it folds
 * away the spelling differences that separate «الالتزامات» from «الإلتزامات» —
 * and exists only so a query can find a passage.
 *
 * Everything below is conservative. It removes decoration (diacritics,
 * tatweel), unifies characters Moroccan legal writing already treats as
 * interchangeable, and normalizes digits and whitespace. It does not stem, does
 * not drop letters, and never attempts to correct the wording of a text.
 *
 * Character classes are written as \u escapes rather than literal marks: most
 * of them are invisible, and an editor that silently drops one would change
 * what the corpus matches without changing anything a reviewer can see.
 */

/** Arabic-Indic (U+0660–U+0669) and Extended/Persian (U+06F0–U+06F9) digits. */
const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EXTENDED_ARABIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/**
 * Harakat, tanwin, shadda, sukun, superscript alef, and the Quranic annotation
 * marks. None of them change which article a passage is, and Moroccan legal
 * texts are published both with and without them.
 */
const DIACRITICS = /[ً-ٰٟۖ-ۭ]/gu;

/** Tatweel/kashida — a typographic stretch with no phonetic or legal value. */
const TATWEEL = /ـ/gu;

/**
 * Punctuation, Arabic and Latin, including the bracket and quotation forms that
 * appear around article numbers. Replaced by a space rather than deleted, so
 * «الفصل230» and «الفصل 230» produce the same tokens.
 */
const PUNCTUATION = /[،؛؟٪-٭۔!-\/:-@[-`{-~«»‘’“”–—…]/gu;

/** Zero-width joiners, bidi controls, and the BOM, which survive PDF extraction. */
const INVISIBLE = /[​-‏‪-‮⁠-⁤﻿]/gu;

/**
 * Converts Arabic-Indic and Persian digits to Western ones.
 *
 * An article number is the one place where a wrong digit is a wrong law, so
 * this runs over references before they are matched and over text before it is
 * indexed: «الفصل ٢٣٠» and «الفصل 230» are the same article and must retrieve
 * the same row.
 */
export function normalizeArabicDigits(value: string): string {
  let result = "";
  for (const char of value) {
    const arabicIndex = ARABIC_INDIC_DIGITS.indexOf(char);
    if (arabicIndex >= 0) {
      result += String(arabicIndex);
      continue;
    }
    const extendedIndex = EXTENDED_ARABIC_DIGITS.indexOf(char);
    result += extendedIndex >= 0 ? String(extendedIndex) : char;
  }
  return result;
}

/**
 * The search-only form of an Arabic legal text.
 *
 * Deliberately NOT applied to anything a lawyer reads. Running it over
 * `content` would publish a text no official source ever printed, which is the
 * difference between a search index and a forged quotation.
 */
export function normalizeArabicForSearch(value: string): string {
  return (
    normalizeArabicDigits(value)
      // Canonical composition, which resolves the presentation forms (ﻻ, ﷲ,
      // ligatures) and full-width Latin that PDF extraction produces.
      .normalize("NFKC")
      .replace(INVISIBLE, "")
      .replace(DIACRITICS, "")
      .replace(TATWEEL, "")
      // Alef forms. Moroccan drafting is inconsistent about the hamza, and a
      // lawyer typing a query is more inconsistent still.
      .replace(/[آأإٱٲٳ]/gu, "ا")
      // Alef maqsura written for ya, and the reverse.
      .replace(/ى/gu, "ي")
      // Taa marbuta read as haa at the end of a word.
      .replace(/ة/gu, "ه")
      // Waw and ya carrying hamza, which vary with the same word's spelling.
      .replace(/ؤ/gu, "و")
      .replace(/ئ/gu, "ي")
      .replace(PUNCTUATION, " ")
      // Arabic script never runs into a digit inside one word, so a boundary
      // between them is a missing space — which PDF extraction produces
      // constantly. Splitting it is what makes «الفصل230» and «الفصل 230» the
      // same two tokens instead of one token that matches neither.
      .replace(/([؀-ۿ])(\d)/gu, "$1 $2")
      .replace(/(\d)([؀-ۿ])/gu, "$1 $2")
      .toLowerCase()
      .replace(/\s+/gu, " ")
      .trim()
  );
}

/**
 * Normalizes a law name or alias for catalog lookup. The same folding as the
 * text normalizer, plus removal of the leading nouns and connectors a person
 * adds or drops freely — «قانون الالتزامات والعقود» and «الالتزامات والعقود»
 * must resolve to the same law.
 */
export function normalizeLawName(value: string): string {
  return normalizeArabicForSearch(value)
    .replace(/^من\s+/u, "")
    .replace(/^(?:ال)?(?:قانون|مدونه|ظهير|ظهیر|مرسوم|نظام|code|loi)\s+/u, "")
    .trim();
}

/**
 * Normalizes an article number for the natural key and for exact lookup:
 * Western digits, a single hyphen as the only separator, and no leading zeros,
 * so «الفصل 007» and «الفصل 7» are the same article.
 */
export function normalizeArticleNumber(value: string): string {
  const cleaned = normalizeArabicDigits(value)
    .normalize("NFKC")
    .replace(/[\s._‐-―-]+/gu, "-")
    .replace(/[^0-9a-zء-ي-]/giu, "")
    .toLowerCase()
    .replace(/-+/gu, "-")
    .replace(/^-|-$/gu, "");

  // Leading zeros are stripped per hyphen-separated segment, so 12-03 becomes
  // 12-3 rather than collapsing into 123.
  return cleaned
    .split("-")
    .map((segment) => (/^\d+$/u.test(segment) ? String(Number(segment)) : segment))
    .join("-");
}

/**
 * Tokens used for lexical overlap scoring. Short function words carry no
 * discriminating power in a corpus where every document is legal Arabic, so
 * scoring drops them — the stored text keeps them.
 */
const SEARCH_STOP_WORDS = new Set([
  "من",
  "في",
  "علي",
  "الي",
  "عن",
  "مع",
  "هذا",
  "هذه",
  "ذلك",
  "التي",
  "الذي",
  "ما",
  "هل",
  "او",
  "ان",
  "انه",
  "كل",
  "بين",
  "عند",
  "قد",
  "لا",
  "هو",
  "هي",
  "به",
  "له",
  "كما",
  "de",
  "la",
  "le",
  "du",
  "des",
  "et",
  "en",
  "au",
  "the",
  "of",
  "in",
]);

export function searchTokens(value: string): string[] {
  return normalizeArabicForSearch(value)
    .split(" ")
    .filter((token) => token.length > 1 && !SEARCH_STOP_WORDS.has(token));
}

/**
 * Builds the `tsquery` input for a question. Terms are OR-ed: requiring every
 * word would return nothing for a natural-language legal question, and it is
 * the reranker, not the tokenizer, that decides which match counts as evidence.
 */
export function toTsQueryInput(question: string, maxTerms = 24): string {
  const unique = [...new Set(searchTokens(question))].slice(0, maxTerms);
  return unique.join(" | ");
}
