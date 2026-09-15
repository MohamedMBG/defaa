import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";

import { prepareForPdf } from "./arabic-bidi.js";

/**
 * A4 rendering of a procedural request, right-to-left and in Arabic.
 *
 * Two things here are deliberate and load-bearing.
 *
 * THE FONT is the complete Amiri (OFL), shipped in `apps/api/assets/fonts`
 * rather than taken from `@fontsource/amiri`. The fontsource package splits
 * Amiri into per-script subsets, and its Arabic subset contains no Western
 * digits and no Latin punctuation: a document rendered with it loses every
 * amount, every date, and every file number to a missing glyph, silently. A
 * procedural request that prints «المبلغ: درهم» where the judgment awarded
 * 25.000,00 is worse than no document at all.
 *
 * THE TEXT is passed through `prepareForPdf`, which pre-reverses the
 * left-to-right runs so PDFKit's own reversal restores them. See
 * `arabic-bidi.ts` for why that is necessary.
 *
 * `features: []` is not a no-op. PDFKit only shapes a string in ONE run when a
 * features argument is present; without it, it splits the string at every space
 * and concatenates the per-word glyph arrays in logical order, which reverses
 * word order in Arabic and drops a space. Passing an empty feature list asks
 * for no extra OpenType features and takes the single-run path.
 */

const FONT_REGULAR = fileURLToPath(
  new URL("../../assets/fonts/Amiri-Regular.ttf", import.meta.url),
);
const FONT_BOLD = fileURLToPath(new URL("../../assets/fonts/Amiri-Bold.ttf", import.meta.url));

/** Rendering geometry, in PDF points. A4 is 595.28 × 841.89. */
const PAGE = {
  size: "A4" as const,
  marginTop: 58,
  marginBottom: 40,
  marginLeft: 50,
  marginRight: 57,
};
const CONTENT_WIDTH = 595.28 - PAGE.marginLeft - PAGE.marginRight;

export interface ProceduralPdfInput {
  /** The document's own title, printed as the heading. */
  titleAr: string;
  /**
   * The banner that states what this paper is. Printed on every page, because
   * a page separated from the first must still say it is not an official act.
   */
  bannerAr: string;
  /** The rendered body. Blank lines separate blocks; single newlines are lines. */
  bodyText: string;
  /** Footer identity: the practice and the dossier the request belongs to. */
  footerAr: string;
  /** A restrained layout that follows the traditional registry-copy request form. */
  layout?: "REGISTRY_COPY_REQUEST";
}

export function proceduralFontPaths(): { regular: string; bold: string } {
  return { regular: FONT_REGULAR, bold: FONT_BOLD };
}

/** Whether the embedded fonts are present. Checked at startup, not per request. */
export function proceduralFontsAvailable(): boolean {
  return existsSync(FONT_REGULAR) && existsSync(FONT_BOLD);
}

export async function renderProceduralPdf(input: ProceduralPdfInput): Promise<Buffer> {
  const document = new PDFDocument({
    size: PAGE.size,
    margins: {
      top: PAGE.marginTop,
      bottom: PAGE.marginBottom,
      left: PAGE.marginLeft,
      right: PAGE.marginRight,
    },
    autoFirstPage: false,
    // Pages are held open so the footer can state «الصفحة 2 من 5» — a total
    // that is not known until the body has been laid out.
    bufferPages: true,
    // The request carries no personal data in its metadata; the content is the
    // document, and a title that leaked a party name into file properties would
    // survive redaction of the body.
    info: { Title: "وثيقة إجرائية", Producer: "defaa" },
  });

  document.registerFont("ar", FONT_REGULAR);
  document.registerFont("ar-bold", FONT_BOLD);

  const chunks: Buffer[] = [];
  document.on("data", (chunk: Buffer) => chunks.push(chunk));

  // The banner and footer are drawn per page, so `pageAdded` owns them and no
  // page can exist without them.
  document.on("pageAdded", () => {
    if (input.layout === "REGISTRY_COPY_REQUEST") {
      drawRegistryFrame(document);
      document.x = PAGE.marginLeft;
      document.y = 58;
      return;
    }
    drawBanner(document, input.bannerAr);
    document.x = PAGE.marginLeft;
    document.y = PAGE.marginTop;
  });

  document.addPage();

  if (input.layout === "REGISTRY_COPY_REQUEST") {
    renderRegistryCopyRequest(document, input.titleAr, input.bodyText);
  } else {
    rtl(document, input.titleAr, { font: "ar-bold", size: 16, gap: 14, align: "center" });

    for (const paragraph of input.bodyText.split(/\n{2,}/u)) {
      const trimmed = paragraph.trim();
      if (trimmed.length === 0) continue;
      for (const singleLine of trimmed.split("\n")) {
        rtl(document, singleLine, { font: "ar", size: 11.5, gap: 1 });
      }
      document.y += 8;
    }
  }

  // Footers and page numbers are stamped after the body, when the page count is
  // final.
  if (input.layout === "REGISTRY_COPY_REQUEST") {
    stampRegistryFooters(document, input.bannerAr, document.bufferedPageRange());
  } else {
    stampFooters(document, input.footerAr, document.bufferedPageRange());
  }
  document.flushPages();

  document.end();
  await new Promise<void>((resolve, reject) => {
    document.once("end", resolve);
    document.once("error", reject);
  });
  return Buffer.concat(chunks);
}

type Doc = InstanceType<typeof PDFDocument>;

/** One right-aligned, right-to-left line or wrapped paragraph. */
function rtl(
  document: Doc,
  text: string,
  options: {
    font: string;
    size: number;
    gap: number;
    align?: "right" | "center" | "justify";
    indent?: number;
  },
): void {
  document.font(options.font).fontSize(options.size).fillColor("#111111");
  document.text(prepareForPdf(text), PAGE.marginLeft, document.y, {
    align: options.align ?? "right",
    width: CONTENT_WIDTH,
    ...(options.indent ? { indent: options.indent } : {}),
    features: [],
    lineGap: 2,
  });
  document.y += options.gap;
}

/** The spare, bordered one-page form used for requests to the court registry. */
function renderRegistryCopyRequest(document: Doc, titleAr: string, bodyText: string): void {
  rtl(document, titleAr, { font: "ar-bold", size: 16, gap: 15, align: "center" });

  for (const paragraph of bodyText.split(/\n{2,}/u)) {
    const lines = paragraph
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length === 0) continue;

    for (const line of lines) {
      const isSubject = line.startsWith("الموضوع:");
      const style = copyLineStyle(line);
      rtl(document, line, {
        font: isSubject ? "ar-bold" : "ar",
        size: isSubject ? 16 : 13,
        gap: 1,
        align: style.align,
      });
    }
    document.y += 8;
  }
}

function copyLineStyle(line: string): { align: "right" | "center" | "justify" } {
  if (
    line === "إلى جناب السيد:" ||
    line === "رئيس مصلحة كتابة الضبط" ||
    line.startsWith("لدى ") ||
    line === "سلام تام بوجود مولانا الإمام."
  ) {
    return { align: "center" };
  }
  // PDFKit's justification expands an Arabic line after the bidi preparation
  // step and can push the first glyph beyond the double frame. Right alignment
  // keeps the same formal paragraph while guaranteeing a printable wrap.
  if (line.startsWith("يشرفني أن ألتمس")) return { align: "right" };
  if (line === "إمضاء:") return { align: "center" };
  return { align: "right" };
}

/** Double rules inset from the paper edge, as in the provided Word form. */
function drawRegistryFrame(document: Doc): void {
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  document.save();
  for (const inset of [24, 28]) {
    document
      .rect(inset, inset, pageWidth - inset * 2, pageHeight - inset * 2)
      .lineWidth(0.45)
      .strokeColor("#404040")
      .stroke();
  }
  document.restore();
}

function drawBanner(document: Doc, bannerAr: string): void {
  const y = 28;
  document.save();
  document
    .font("ar")
    .fontSize(8.5)
    .fillColor("#6b6b6b")
    .text(prepareForPdf(bannerAr), PAGE.marginLeft, y, {
      align: "right",
      width: CONTENT_WIDTH,
      features: [],
      lineBreak: false,
    });
  document
    .moveTo(PAGE.marginLeft, y + 14)
    .lineTo(PAGE.marginLeft + CONTENT_WIDTH, y + 14)
    .lineWidth(0.5)
    .strokeColor("#c9c9c9")
    .stroke();
  document.restore();
}

function stampFooters(
  document: Doc,
  footerAr: string,
  range: { start: number; count: number },
): void {
  for (let index = 0; index < range.count; index += 1) {
    document.switchToPage(range.start + index);
    const y = 841.89 - PAGE.marginBottom + 24;
    // The footer sits BELOW the text margin, which is exactly where PDFKit
    // decides a page is full and starts another one. Opening the bottom margin
    // for the stamp is what keeps a footer from generating the page it would
    // then have to be stamped onto.
    document.page.margins.bottom = 0;
    document.save();
    document
      .moveTo(PAGE.marginLeft, y - 8)
      .lineTo(PAGE.marginLeft + CONTENT_WIDTH, y - 8)
      .lineWidth(0.5)
      .strokeColor("#c9c9c9")
      .stroke();
    document.font("ar").fontSize(8.5).fillColor("#6b6b6b");
    document.text(prepareForPdf(footerAr), PAGE.marginLeft, y, {
      align: "right",
      width: CONTENT_WIDTH,
      features: [],
      lineBreak: false,
    });
    // «الصفحة 2 من 5» — the page number is a left-to-right run inside an
    // Arabic line, which is exactly the case `prepareForPdf` exists for.
    document.text(prepareForPdf(`الصفحة ${index + 1} من ${range.count}`), PAGE.marginLeft, y, {
      align: "center",
      width: CONTENT_WIDTH,
      features: [],
      lineBreak: false,
    });
    document.restore();
  }
}

/** Draft identity stays visible without changing the traditional form's body. */
function stampRegistryFooters(
  document: Doc,
  bannerAr: string,
  range: { start: number; count: number },
): void {
  for (let index = 0; index < range.count; index += 1) {
    document.switchToPage(range.start + index);
    document.page.margins.bottom = 0;
    document.save();
    document.font("ar").fontSize(8).fillColor("#111111");
    if (bannerAr.trim().length > 0) {
      document.text(prepareForPdf(bannerAr), PAGE.marginLeft, 788, {
        align: "right",
        width: CONTENT_WIDTH,
        features: [],
        lineBreak: false,
      });
    }
    document.text(prepareForPdf(`الصفحة ${index + 1} من ${range.count}`), PAGE.marginLeft, 801, {
      align: "center",
      width: CONTENT_WIDTH,
      features: [],
      lineBreak: false,
    });
    document.restore();
  }
}
