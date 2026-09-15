import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** A source-specific layout profile is explicit data, never guessed from counts. */
export async function extractLayout(pdfPath, profile) {
  const prepared = JSON.parse(
    execFileSync(
      process.env.LEGAL_PYTHON ?? (process.platform === "win32" ? "py" : "python3"),
      [fileURLToPath(new URL("./legal-pdf-layout.py", import.meta.url)), pdfPath, "--prepare"],
      { maxBuffer: 32 * 1024 * 1024 },
    ).toString("utf8"),
  );
  const loading = getDocument({
    data: new Uint8Array(Buffer.from(prepared.pdf, "base64")),
    useSystemFonts: true,
  });
  const pdf = await loading.promise;
  const pages = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent({ disableNormalization: true });
    const lines = new Map();
    for (const item of content.items) {
      if (
        !item.str?.trim() ||
        item.height < profile.minimumFontSize ||
        item.transform[5] < profile.footerHeight
      )
        continue;
      const y = Math.round(item.transform[5] * 10) / 10;
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push(item);
    }
    pages.push({
      page: number,
      lines: [...lines.entries()]
        .sort(([a], [b]) => b - a)
        .map(([y, items]) => {
          // PDF.js keeps Arabic spans in logical order and numeric spans in LTR.
          // Content order is retained inside a baseline, including split digit runs.
          // A digit run split into multiple spans still reads left to right.
          for (let start = 0; start < items.length; start++) {
            if (!/^[\d.-]+$/.test(items[start].str)) continue;
            let end = start + 1;
            while (end < items.length && /^[\d.-]+$/.test(items[end].str)) end++;
            items.splice(
              start,
              end - start,
              ...items.slice(start, end).sort((a, b) => a.transform[4] - b.transform[4]),
            );
            start = end - 1;
          }
          let text = "";
          for (const [index, item] of items.entries()) {
            const previous = items[index - 1];
            const gap = previous
              ? Math.max(
                  previous.transform[4] - item.transform[4] - item.width,
                  item.transform[4] - previous.transform[4] - previous.width,
                )
              : 0;
            text += (previous && gap > 1.5 ? " " : "") + item.str;
          }
          text = [...text].map((char) => prepared.replacements[char] ?? char).join("");
          return {
            text: text.normalize("NFKC").trim(),
            y,
            size: Math.max(...items.map((item) => item.height)),
            bold: items.some((item) =>
              /Bold/i.test(content.styles[item.fontName]?.fontFamily ?? ""),
            ),
          };
        }),
    });
  }
  await loading.destroy();
  return pages;
}

export function segmentLayout(pages, keyword, profile) {
  const articles = [];
  const heading = new RegExp(`^${keyword}\\s*(\\d+(?:\\s*[-.]\\s*\\d+)*(?:\\s+مكرر)?)$`, "u");
  let current;
  let sections = [];
  let sectionSize;
  for (const page of pages) {
    if (page.page < profile.firstPage || page.page > profile.lastPage) continue;
    for (const line of page.lines) {
      const match = heading.exec(line.text);
      if (match) {
        sectionSize = undefined;
        current = {
          number: match[1].replace(/\s*([.-])\s*/g, "$1"),
          content: "",
          sectionPath: [...sections],
          pageStart: page.page,
          pageEnd: page.page,
        };
        articles.push(current);
      } else if (
        line.size >= profile.sectionFontSize &&
        /^(الكتاب|القسم|الباب|الفرع)/u.test(line.text)
      ) {
        sections = [line.text];
        sectionSize = line.size;
        current = undefined;
      } else if (sectionSize === line.size) {
        sections[sections.length - 1] += ` ${line.text}`;
      } else if (current) {
        sectionSize = undefined;
        current.content += `${current.content ? "\n" : ""}${line.text}`;
        current.pageEnd = page.page;
      }
    }
  }
  return articles;
}
