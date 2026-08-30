import { isAllowedDocumentContentType, type DocumentContentType } from "@dossier-calm/contracts";

/**
 * Determines a document's type from its bytes rather than from what the
 * uploader claimed.
 *
 * The declared `Content-Type` of a multipart part and the filename extension
 * are both attacker-controlled, and a document that arrives from an opposing
 * party is exactly the case this application exists to handle. The magic
 * numbers below are the standard file signatures; anything unrecognised is
 * refused rather than guessed at.
 *
 * Two of the accepted formats are containers whose signature identifies the
 * container, not the document inside it: `.docx` is a ZIP archive and `.doc`
 * is an OLE compound file. For those the declared type is used to pick between
 * the members of that container family — it can narrow, but it can never
 * widen, because the signature must already match.
 */
export function sniffContentType(bytes: Buffer, declared: string): DocumentContentType | null {
  if (bytes.length < 8) return null;

  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") {
    return "application/pdf";
  }
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // ZIP local file header — the container .docx ships in.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    return declared === docx ? docx : null;
  }
  // OLE compound file header — legacy .doc.
  if (bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    return declared === "application/msword" ? "application/msword" : null;
  }

  return null;
}

/** Belt and braces: the sniffed type must also be one the contract accepts. */
export function resolveContentType(bytes: Buffer, declared: string): DocumentContentType | null {
  const sniffed = sniffContentType(bytes, declared);
  return sniffed && isAllowedDocumentContentType(sniffed) ? sniffed : null;
}
