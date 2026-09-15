/**
 * The bidirectional reordering PDFKit does not do.
 *
 * PDFKit hands a string to fontkit, which shapes it and — for a right-to-left
 * script — emits the glyphs in reverse. That is the whole of its bidirectional
 * support: it reverses the RUN, without the Unicode bidirectional algorithm's
 * rule that a European number embedded in Arabic text keeps its own
 * left-to-right order. So «المادة 481» comes out of PDFKit as «184 المادة»,
 * and «25.000,00 درهم» as «00,000.52 درهم».
 *
 * That is not a cosmetic defect in a legal document. An amount, a file number,
 * a judgment number, and a date are the parts of a procedural request that
 * cannot be wrong, and a silently reversed digit run is wrong in a way that
 * reads as deliberate.
 *
 * The fix here is exact rather than clever: find the runs that must stay
 * left-to-right, reverse each of them in place BEFORE handing the string to
 * PDFKit, and let PDFKit's own reversal put them back the right way round. The
 * result is correct both on the page and in the text layer, which is why the
 * tests assert on text extracted from a rendered PDF rather than on the
 * transform alone.
 *
 * This module is pure and has no PDF dependency, so the rule it implements can
 * be tested on its own.
 */

/**
 * Characters that give a string its base direction. Arabic here means the
 * Arabic script blocks a Moroccan legal document actually uses: Arabic,
 * Arabic Supplement, Arabic Extended-A, and the presentation forms.
 */
const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/u;
const LATIN_LETTER = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/u;

/**
 * Which direction a string is laid out in — determined the same way fontkit
 * determines it, from the first character belonging to a strong script, so this
 * module and PDFKit never disagree about whether a reversal is coming.
 */
export function baseDirection(text: string): "rtl" | "ltr" {
  for (const character of text) {
    if (ARABIC.test(character)) return "rtl";
    if (LATIN_LETTER.test(character)) return "ltr";
  }
  return "ltr";
}

/** Digits and the separators that appear INSIDE a number, date, or reference. */
const LTR_CORE = /[0-9A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/u;
/**
 * Characters that join two left-to-right pieces into one run: the separators of
 * «2026/1201/123», «25.000,00», «58.25», «name@example.com», «12 Rue X».
 */
const LTR_JOINER = /[ \t.,/:\-+_@%#'&()[\]{}]/u;

/**
 * Brackets that must be drawn mirrored when they sit in right-to-left text.
 * PDFKit reverses their POSITION but not their GLYPH, so an opening bracket in
 * Arabic text would come out closing. Pre-swapping them means the reversal
 * lands on the right glyph.
 */
const MIRRORED: Readonly<Record<string, string>> = {
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "<": ">",
  ">": "<",
  "«": "»",
  "»": "«",
  "‹": "›",
  "›": "‹",
};

interface Run {
  start: number;
  end: number;
}

/**
 * The maximal left-to-right runs of a right-to-left string: each contains at
 * least one digit or Latin letter, and extends across the separators between
 * two such pieces but never ends on one. «رقم الملف 2026/1201/123 بتاريخ» has
 * exactly one run, «2026/1201/123».
 */
function ltrRuns(characters: readonly string[]): Run[] {
  const runs: Run[] = [];
  let index = 0;
  while (index < characters.length) {
    if (!LTR_CORE.test(characters[index]!)) {
      index += 1;
      continue;
    }
    const start = index;
    let end = index + 1;
    let cursor = end;
    while (cursor < characters.length) {
      const character = characters[cursor]!;
      if (LTR_CORE.test(character)) {
        cursor += 1;
        end = cursor;
        continue;
      }
      if (LTR_JOINER.test(character)) {
        cursor += 1;
        continue;
      }
      break;
    }
    runs.push({ start, end });
    index = end;
  }
  return runs;
}

/**
 * Prepares one line of Arabic text for PDFKit.
 *
 * Left-to-right runs are reversed so PDFKit's reversal restores them, and
 * brackets outside those runs are mirrored so they face the right way once
 * reversed. A string whose base direction is left-to-right is returned
 * unchanged — PDFKit will not reverse it, so there is nothing to undo.
 */
export function prepareForPdf(text: string): string {
  if (baseDirection(text) !== "rtl") return text;

  const characters = [...text];
  const runs = ltrRuns(characters);
  const inRun = new Array<boolean>(characters.length).fill(false);

  for (const run of runs) {
    for (let index = run.start; index < run.end; index += 1) inRun[index] = true;
    const slice = characters.slice(run.start, run.end).reverse();
    for (let offset = 0; offset < slice.length; offset += 1) {
      characters[run.start + offset] = slice[offset]!;
    }
  }

  for (let index = 0; index < characters.length; index += 1) {
    if (inRun[index]) continue;
    const mirrored = MIRRORED[characters[index]!];
    if (mirrored) characters[index] = mirrored;
  }

  return characters.join("");
}
