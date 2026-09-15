import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/**
 * Reads the text back out of a rendered PDF, for tests.
 *
 * PDF.js applies the Unicode bidirectional algorithm to the glyph run it finds
 * on the page, so what comes out is what a READER reads — not what was handed
 * to the renderer. That is the point: it is the only check that proves the
 * Arabic on the page is the Arabic that was asked for, digits and all.
 *
 * Test-only. Never imported by the server.
 */
export async function extractPdfLines(bytes: Buffer): Promise<string[][]> {
  const pdf = await getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
  }).promise;

  const pages: string[][] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent({ disableNormalization: true });

    const baselines = new Map<number, Array<{ x: number; str: string }>>();
    for (const item of content.items) {
      if (!("str" in item) || item.str.length === 0) continue;
      const y = Math.round(item.transform[5] * 2) / 2;
      const row = baselines.get(y) ?? [];
      row.push({ x: item.transform[4], str: item.str });
      baselines.set(y, row);
    }

    pages.push(
      [...baselines.entries()]
        .sort(([a], [b]) => b - a)
        // Within one baseline the right-most span comes first: the line is
        // right-to-left, and a span's transform carries its left edge.
        .map(([, row]) =>
          row
            .sort((a, b) => b.x - a.x)
            .map((entry) => entry.str)
            .join(""),
        )
        .map((linetext) => linetext.trim())
        .filter((linetext) => linetext.length > 0),
    );
  }
  return pages;
}
