"""Extract official PDF body lines without footnotes or broken lam-alef ordering.

Requires PyMuPDF. Source bytes are never modified on disk. Repair only the
ToUnicode representation of multi-character glyphs before bidi processing;
never repair legal wording with lexical replacement or generated text.
"""

import json
import base64
import re
import sys
import unicodedata

import pymupdf


def preserve_ligatures(document):
    # Temporary single RTL code points preserve glyph atomicity through bidi.
    # Expanded back to the exact original Unicode sequence after extraction.
    replacements = {}
    markers = {}
    for xref in range(1, document.xref_length()):
        if not document.xref_is_stream(xref):
            continue
        stream = document.xref_stream(xref)
        if b"begincmap" not in stream:
            continue
        cmap = stream.decode("ascii")

        # Expand sequential ranges first: consecutive Unicode destinations
        # are not consecutive presentation forms (isolated/final alternate).
        def expand(match):
            first, last, target = match.groups()
            if len(target) <= 4:
                return match.group(0)
            values = [f"<{int(target, 16) + offset:0{len(target)}X}>" for offset in range(int(last, 16) - int(first, 16) + 1)]
            return f"<{first}> <{last}> [{' '.join(values)}]"

        cmap = re.sub(r"^<([0-9A-F]+)>[ \t]+<([0-9A-F]+)>[ \t]+<([0-9A-F]{8,})>$", expand, cmap, flags=re.MULTILINE)
        def replace(match):
            original = match.group(1)
            if original not in markers:
                marker = chr(0x0750 + len(markers))
                if ord(marker) > 0x077F:
                    raise ValueError("Too many multi-codepoint glyphs for the reviewed extraction profile")
                markers[original] = marker
                replacements[marker] = bytes.fromhex(original).decode("utf-16-be")
            return f"<{ord(markers[original]):04X}>"
        cmap = re.sub(r"<([0-9A-F]{8,})>", replace, cmap)
        document.update_stream(xref, cmap.encode("ascii"))
    return replacements


def extract(path, minimum_font_size=15, footer_top=780):
    document = pymupdf.open(path)
    repairs = preserve_ligatures(document)
    pages = []
    for page in document:
        lines = {}
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    if span["size"] < minimum_font_size or span["origin"][1] > footer_top or not span["text"].strip():
                        continue
                    y = round(span["origin"][1], 1)
                    lines.setdefault(y, []).append(span)
        output = []
        for y, spans in sorted(lines.items()):
            spans.sort(key=lambda span: span["bbox"][0], reverse=True)
            text = ""
            previous = None
            for span in spans:
                gap = previous["bbox"][0] - span["bbox"][2] if previous else 0
                # Preserve words split across PDF spans without inventing spaces.
                text += (" " if previous and gap > 1.5 else "") + span["text"]
                previous = span
            text = unicodedata.normalize("NFKC", text).strip()
            output.append({"text": text, "y": y, "size": max(span["size"] for span in spans)})
        pages.append({"page": page.number + 1, "lines": output})
    return {"pages": pages, "ligatureMappingsPreserved": repairs}


if __name__ == "__main__":
    if "--prepare" in sys.argv:
        document = pymupdf.open(sys.argv[1])
        replacements = preserve_ligatures(document)
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps({"pdf": base64.b64encode(document.tobytes()).decode("ascii"), "replacements": replacements}))
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps(extract(sys.argv[1]), ensure_ascii=False))
