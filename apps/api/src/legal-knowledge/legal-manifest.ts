import {
  legalAliasKindSchema,
  legalAuthorityLevelSchema,
  legalLanguageSchema,
  legalSourceTypeSchema,
  legalVerificationSchema,
} from "@defaa/contracts";
import { z } from "zod";

/**
 * The on-disk format of `legal-data/`.
 *
 * Provenance is mandatory, not decorative. Every passage the system can cite
 * has to name where it came from, whether that publisher is official, and
 * whether a person has checked the transcription against the source — because
 * the alternative is a corpus where verified law and someone's working copy are
 * indistinguishable once they are both rows in a table.
 *
 * A manifest describes documents; it never contains legal text itself. The text
 * lives in the files it points at, so a diff of the corpus shows what actually
 * changed in the law.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must be ISO (YYYY-MM-DD)");

export const legalCatalogEntrySchema = z
  .object({
    code: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]{1,31}$/, "A law code is upper-case ASCII, e.g. DOC or CPC"),
    nameAr: z.string().min(2),
    nameFr: z.string().min(2).optional(),
    sourceType: legalSourceTypeSchema.default("LEGISLATION"),
    authorityLevel: legalAuthorityLevelSchema.default("LEGISLATION"),
    /** False for a repealed code retained only as historical catalog metadata. */
    isActive: z.boolean().default(true),
    officialSourceName: z.string().min(2),
    officialSourceUrl: z.string().url().optional(),
    /** Dahir or law number of the enacting text. */
    officialReference: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    aliases: z
      .array(
        z.object({
          alias: z.string().min(1),
          kind: legalAliasKindSchema,
          language: legalLanguageSchema.default("AR"),
        }),
      )
      .default([]),
  })
  .strict();

export type LegalCatalogEntry = z.infer<typeof legalCatalogEntrySchema>;

export const legalCatalogSchema = z
  .object({
    $schema: z.string().optional(),
    codes: z.array(legalCatalogEntrySchema).min(1),
  })
  .strict();

export type LegalCatalog = z.infer<typeof legalCatalogSchema>;

/**
 * One source document inside a manifest. `file` is relative to the manifest, so
 * a manifest can never reach outside its own directory.
 */
export const legalDocumentEntrySchema = z
  .object({
    file: z
      .string()
      .min(1)
      .refine((value) => !value.includes("..") && !value.startsWith("/"), {
        message: "A document path must stay inside the manifest directory",
      }),
    /** Overrides the manifest default when one file covers a different range. */
    articleTitlePrefix: z.string().min(1).optional(),
    /** Free-form provenance: gazette issue, page range, transcription notes. */
    metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  })
  .strict();

export const legalManifestSchema = z
  .object({
    $schema: z.string().optional(),
    /** Must exist in catalog.json. */
    lawCode: z.string().min(1),
    sourceType: legalSourceTypeSchema.default("LEGISLATION"),
    authorityLevel: legalAuthorityLevelSchema.default("LEGISLATION"),
    language: legalLanguageSchema.default("AR"),
    /** The publisher of the text these files were transcribed from. */
    sourceName: z.string().min(2),
    sourceUrl: z.string().url().optional(),
    /**
     * True only for an official Moroccan publisher — the General Secretariat of
     * the Government, the Adala portal, the Official Bulletin, or the Cour de
     * cassation. It drives the "official source" badge a lawyer relies on, so
     * it is a claim about the publisher and not about the transcription.
     */
    officialSource: z.boolean().default(false),
    /**
     * Whether a person has checked this transcription against that source.
     * Defaults to unverified: an import is not a verification, and the default
     * must never be the stronger claim.
     */
    verification: legalVerificationSchema.default("IMPORTED_UNVERIFIED"),
    publicationDate: isoDate.optional(),
    effectiveFrom: isoDate.optional(),
    effectiveUntil: isoDate.optional(),
    /**
     * Version of this law's text. An amendment is imported as the next version
     * with its own effective dates; it never overwrites the previous one.
     */
    version: z.number().int().positive().default(1),
    versionLabel: z.string().min(1).optional(),
    /** Keep an independently quotable provision in one row (bounded at import). */
    wholeProvisions: z.boolean().default(false),
    /** False for a superseded text kept for historical questions. */
    isCurrent: z.boolean().default(true),
    documents: z.array(legalDocumentEntrySchema).min(1),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    if (
      manifest.effectiveFrom &&
      manifest.effectiveUntil &&
      manifest.effectiveUntil < manifest.effectiveFrom
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["effectiveUntil"],
        message: "effectiveUntil cannot precede effectiveFrom",
      });
    }

    // A text that stopped applying is not the current one. Letting both be true
    // would put a repealed article at the top of ordinary retrieval.
    if (manifest.isCurrent && manifest.effectiveUntil) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["isCurrent"],
        message: "A version with effectiveUntil set cannot also be the current one",
      });
    }
  });

export type LegalManifest = z.infer<typeof legalManifestSchema>;

/**
 * The structured-article file format, for material that is already parsed —
 * an export from a legal database, or a hand-built jurisprudence collection.
 * Preferred over PDF: the canonical stored representation should be text
 * somebody can read in a diff, not the output of a layout parser.
 */
export const legalStructuredFileSchema = z
  .object({
    articles: z
      .array(
        z.object({
          articleNumber: z.string().min(1),
          articleTitle: z.string().min(1).optional(),
          content: z.string().min(1),
          sectionPath: z.array(z.string().min(1)).optional(),
          metadata: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
        }),
      )
      .min(1),
  })
  .strict();

export type LegalStructuredFile = z.infer<typeof legalStructuredFileSchema>;
