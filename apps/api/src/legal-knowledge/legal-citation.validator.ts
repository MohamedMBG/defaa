import {
  legalSourceHandle,
  parseLegalSourceHandle,
  type GroqLegalAnswer,
  type LegalCitation,
} from "@defaa/contracts";

import type { RerankedChunk } from "./legal-reranker.js";

/**
 * Citation validation — the boundary that makes a hallucinated source
 * impossible rather than unlikely.
 *
 * The model never sees a law name it could copy, an article number it could
 * adapt, or a URL it could complete. Each passage it receives is labelled
 * `SOURCE_1`, `SOURCE_2`, … and those handles are the only thing it is
 * permitted to cite. A handle is meaningless on its own, so there is no way to
 * produce a valid-looking citation except by using a passage that was actually
 * supplied: an invented `SOURCE_999` resolves to nothing and is dropped here,
 * and every field a lawyer reads on a citation card is copied from the database
 * row after the model has finished.
 *
 * This is why the answer contract keeps citations as structured data instead of
 * markup inside the prose. Metadata parsed back out of generated text is
 * metadata the model could have written.
 */

/** How much of a passage the model sees. Long enough to reason over one article. */
const MAX_PASSAGE_CHARS = 1800;
/** How much of a passage a citation card shows. */
const MAX_EXCERPT_CHARS = 600;

export interface CitationValidation {
  citations: LegalCitation[];
  /** Handles the model produced that matched no supplied passage. */
  rejectedHandles: string[];
  /** Answer text with valid handles rewritten as [1], [2]… and invalid ones removed. */
  answer: string;
}

/**
 * Renders the passages for the prompt.
 *
 * Field order and labelling matter: the model is told what each passage is —
 * enacted text or commentary, in force or superseded — so it can qualify its
 * answer, but it is given no identifier other than the handle.
 */
export function buildSourceBlock(passages: readonly RerankedChunk[]): string {
  return passages
    .map((entry, index) => {
      const chunk = entry.chunk;
      const lines = [
        `[${legalSourceHandle(index)}]`,
        `النوع: ${sourceTypeLabel(chunk.sourceType)}`,
        `القانون: ${chunk.lawNameAr}`,
        ...(chunk.articleNumber ? [`رقم النص: ${chunk.articleNumber}`] : []),
        ...(chunk.articleTitle ? [`العنوان: ${chunk.articleTitle}`] : []),
        `الحالة: ${chunk.metadata?.currencyStatus === "unconfirmed" ? "نسخة مصدر مؤرخة؛ شمول التعديلات اللاحقة غير مؤكد" : chunk.isCurrent ? "ساري" : "منسوخ أو معدَّل"}`,
        ...(chunk.versionLabel ? [`نسخة المصدر: ${chunk.versionLabel}`] : []),
        ...(chunk.effectiveFrom
          ? [`سريان المفعول من: ${chunk.effectiveFrom.toISOString().slice(0, 10)}`]
          : []),
        ...(chunk.effectiveUntil
          ? [`إلى غاية: ${chunk.effectiveUntil.toISOString().slice(0, 10)}`]
          : []),
        `التوثيق: ${verificationLabel(chunk.verification, chunk.officialSource)}`,
        `النص: ${truncate(chunk.content, MAX_PASSAGE_CHARS)}`,
      ];
      return lines.join("\n");
    })
    .join("\n\n---\n\n");
}

/**
 * Resolves the model's cited handles against the passages it was given.
 *
 * Order of appearance in the model's own citation list decides the marker
 * numbers, so `[1]` is the first source the answer relies on rather than the
 * first the retriever happened to rank.
 */
export function validateCitations(
  modelAnswer: GroqLegalAnswer,
  passages: readonly RerankedChunk[],
): CitationValidation {
  const rejectedHandles: string[] = [];
  const markerByIndex = new Map<number, number>();
  const citations: LegalCitation[] = [];

  for (const citation of modelAnswer.citations) {
    const index = parseLegalSourceHandle(citation.sourceId);
    const passage = index === undefined ? undefined : passages[index];

    if (index === undefined || !passage) {
      rejectedHandles.push(citation.sourceId);
      continue;
    }
    if (markerByIndex.has(index)) continue;

    const marker = citations.length + 1;
    markerByIndex.set(index, marker);
    citations.push(toCitation(passage, marker));
  }

  return {
    citations,
    rejectedHandles,
    answer: rewriteHandles(modelAnswer.answer, markerByIndex),
  };
}

/**
 * Rewrites every `SOURCE_n` the model left in its prose.
 *
 * A handle that resolved becomes its marker. One that did not is deleted
 * outright rather than left visible: an unresolvable reference in the middle of
 * a legal answer reads as a citation the interface failed to render, which is
 * worse than a sentence with no citation at all.
 */
function rewriteHandles(answer: string, markerByIndex: ReadonlyMap<number, number>): string {
  return (
    answer
      .replace(/\[?\bSOURCE_(\d{1,3})\b\]?/gu, (_match, digits: string) => {
        const marker = markerByIndex.get(Number(digits) - 1);
        return marker === undefined ? "" : `[${marker}]`;
      })
      // Punctuation left stranded by a removed handle.
      .replace(/\s+([،.؛:])/gu, "$1")
      .replace(/\(\s*\)/gu, "")
      .replace(/[ \t]{2,}/gu, " ")
      .replace(/\n{3,}/gu, "\n\n")
      .trim()
  );
}

export function toCitation(entry: RerankedChunk, marker: number): LegalCitation {
  const chunk = entry.chunk;
  return {
    id: chunk.id,
    marker,
    sourceType: chunk.sourceType,
    authorityLevel: chunk.authorityLevel,
    lawCode: chunk.lawCode,
    lawName: chunk.lawNameAr,
    ...(chunk.lawNameFr ? { lawNameFr: chunk.lawNameFr } : {}),
    ...(chunk.articleNumber ? { articleNumber: chunk.articleNumber } : {}),
    ...(chunk.articleTitle ? { articleTitle: chunk.articleTitle } : {}),
    excerpt: truncate(chunk.content, MAX_EXCERPT_CHARS),
    sourceName: chunk.sourceName,
    ...(chunk.sourceUrl ? { sourceUrl: chunk.sourceUrl } : {}),
    officialSource: chunk.officialSource,
    verification: chunk.verification,
    isCurrent: chunk.isCurrent,
    ...(chunk.effectiveFrom ? { effectiveFrom: isoDate(chunk.effectiveFrom) } : {}),
    ...(chunk.effectiveUntil ? { effectiveUntil: isoDate(chunk.effectiveUntil) } : {}),
    ...(chunk.publicationDate ? { publicationDate: isoDate(chunk.publicationDate) } : {}),
    version: chunk.version,
    ...(chunk.versionLabel ? { versionLabel: chunk.versionLabel } : {}),
    ...provenance(chunk.metadata),
    language: chunk.language,
    score: Number(entry.score.toFixed(4)),
  };
}

function provenance(metadata: LegalCitationMetadata | undefined): Partial<LegalCitation> {
  if (!metadata) return {};
  const fields: Partial<LegalCitation> = {};
  for (const key of ["sourceTitle", "consolidationDate", "retrievedAt", "sourceSha256"] as const) {
    if (typeof metadata[key] === "string") fields[key] = metadata[key];
  }
  for (const key of ["pageStart", "pageEnd"] as const) {
    if (typeof metadata[key] === "number" && Number.isInteger(metadata[key]) && metadata[key] > 0)
      fields[key] = metadata[key];
  }
  if (metadata.currencyStatus === "unconfirmed") fields.currencyStatus = "unconfirmed";
  return fields;
}

type LegalCitationMetadata = Record<string, unknown>;

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Truncates on a word boundary so a quoted passage never breaks mid-word. */
function truncate(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;

  const cut = trimmed.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function sourceTypeLabel(sourceType: LegalCitation["sourceType"]): string {
  switch (sourceType) {
    case "LEGISLATION":
      return "نص تشريعي";
    case "JURISPRUDENCE":
      return "اجتهاد قضائي";
    case "REGULATION":
      return "نص تنظيمي";
    case "DOCTRINE":
      return "شرح فقهي";
    case "PROCEDURE":
      return "مسطرة";
    case "TEMPLATE":
      return "نموذج";
  }
}

function verificationLabel(
  verification: LegalCitation["verification"],
  officialSource: boolean,
): string {
  if (verification === "TEST_FIXTURE") return "مادة اختبار غير رسمية";
  if (verification === "OFFICIAL_VERIFIED") return "نص رسمي متحقق منه";
  return officialSource ? "مستورد من مصدر رسمي وغير متحقق بعد" : "مستورد وغير متحقق";
}
