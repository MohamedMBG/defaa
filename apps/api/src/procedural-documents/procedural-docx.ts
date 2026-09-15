import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  PageBorderDisplay,
  PageBorderOffsetFrom,
  PageBorderZOrder,
  PageNumber,
  Paragraph,
  Packer,
  TextRun,
} from "docx";

import type { ProceduralTemplate } from "./procedural-template.registry.js";

export interface ProceduralDocxInput {
  titleAr: string;
  bodyText: string;
  bannerAr: string;
  template: ProceduralTemplate | null;
}

const FONT = {
  ascii: "Times New Roman",
  eastAsia: "Times New Roman",
  hAnsi: "Times New Roman",
  cs: "Times New Roman",
} as const;

/**
 * Builds editable Word output from the already-rendered, version-frozen body.
 * No model, HTML template, or current template definition participates here;
 * a historical request therefore exports exactly the text it saved.
 */
export async function renderProceduralDocx(input: ProceduralDocxInput): Promise<Buffer> {
  const isRegistryCopy = input.template?.pdfLayout === "REGISTRY_COPY_REQUEST";
  const title = new Paragraph({
    alignment: AlignmentType.CENTER,
    bidirectional: true,
    keepLines: true,
    spacing: { after: 180 },
    children: [textRun(input.titleAr, { bold: true, size: 32 })],
  });
  const body = input.bodyText.split(/\n{2,}/u).flatMap((block, blockIndex, blocks) => {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.map((line, lineIndex) => {
      const style = isRegistryCopy
        ? copyLineStyle(line)
        : { align: AlignmentType.RIGHT, bold: false };
      const isSubject = line.startsWith("الموضوع:");
      return new Paragraph({
        alignment: style.align,
        bidirectional: true,
        keepLines: true,
        spacing: {
          after: lineIndex === lines.length - 1 && blockIndex < blocks.length - 1 ? 150 : 0,
        },
        children: textRunsForBidiLine(line, {
          bold: style.bold || isSubject,
          size: isSubject ? 32 : 28,
        }),
      });
    });
  });

  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        bidirectional: true,
        spacing: { before: 80 },
        children: [
          new TextRun({
            children: [
              ...(input.bannerAr.trim() ? [`${input.bannerAr.trim()}  ·  `] : []),
              "الصفحة ",
              PageNumber.CURRENT,
              " من ",
              PageNumber.TOTAL_PAGES,
            ],
            font: FONT,
            size: 18,
            color: "000000",
            rightToLeft: true,
          }),
        ],
      }),
    ],
  });

  const document = new Document({
    // Keep metadata generic: no party, cabinet, or dossier identity survives in
    // the file properties after a lawyer removes the visible text.
    title: "وثيقة إجرائية",
    creator: "DEFAA",
    sections: [
      {
        properties: {
          page: {
            // OOXML page dimensions are twips (1/1440 inch): A4 is
            // 11906 × 16838. Supplying CSS strings here produces a package
            // that some Word versions refuse to lay out.
            size: { width: 11906, height: 16838 },
            margin: {
              top: 1135,
              right: 1133,
              bottom: 567,
              left: 993,
              header: 708,
              footer: 534,
              gutter: 0,
            },
            ...(isRegistryCopy
              ? {
                  borders: {
                    pageBorders: {
                      display: PageBorderDisplay.ALL_PAGES,
                      offsetFrom: PageBorderOffsetFrom.PAGE,
                      zOrder: PageBorderZOrder.BACK,
                    },
                    pageBorderTop: {
                      style: BorderStyle.DOUBLE,
                      size: 4,
                      space: 24,
                      color: "000000",
                    },
                    pageBorderRight: {
                      style: BorderStyle.DOUBLE,
                      size: 4,
                      space: 24,
                      color: "000000",
                    },
                    pageBorderBottom: {
                      style: BorderStyle.DOUBLE,
                      size: 4,
                      space: 24,
                      color: "000000",
                    },
                    pageBorderLeft: {
                      style: BorderStyle.DOUBLE,
                      size: 4,
                      space: 24,
                      color: "000000",
                    },
                  },
                }
              : {}),
          },
        },
        footers: { default: footer },
        children: [title, ...body],
      },
    ],
  });

  return Packer.toBuffer(document);
}

function textRun(text: string, options: { bold: boolean; size: number }): TextRun {
  return new TextRun({
    text,
    font: FONT,
    size: options.size,
    bold: options.bold,
    boldComplexScript: options.bold,
    color: "000000",
    rightToLeft: true,
  });
}

/** Keep case numbers, dates, and Latin identifiers in an explicit LTR run. */
function textRunsForBidiLine(line: string, options: { bold: boolean; size: number }): TextRun[] {
  const parts = line.split(/(\d+(?:[./-]\d+)+|[A-Za-z][A-Za-z0-9._/@+-]*\d[A-Za-z0-9._/@+-]*)/gu);
  return parts
    .filter((part) => part.length > 0)
    .map((part) => {
      const ltr = /^\d+(?:[./-]\d+)+$/u.test(part) || /[A-Za-z]/u.test(part);
      return new TextRun({
        text: part,
        font: FONT,
        size: options.size,
        bold: options.bold,
        boldComplexScript: options.bold,
        color: "000000",
        rightToLeft: !ltr,
      });
    });
}

function copyLineStyle(line: string): {
  align: (typeof AlignmentType)[keyof typeof AlignmentType];
  bold: boolean;
} {
  if (
    line === "إلى جناب السيد:" ||
    line === "رئيس مصلحة كتابة الضبط" ||
    line.startsWith("لدى ") ||
    line === "سلام تام بوجود مولانا الإمام."
  ) {
    return { align: AlignmentType.CENTER, bold: false };
  }
  if (line.startsWith("الموضوع:")) return { align: AlignmentType.RIGHT, bold: true };
  if (line.startsWith("يشرفني أن ألتمس")) return { align: AlignmentType.RIGHT, bold: false };
  if (line === "إمضاء:") return { align: AlignmentType.CENTER, bold: false };
  return { align: AlignmentType.RIGHT, bold: false };
}
