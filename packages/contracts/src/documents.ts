import { z } from "zod";

/**
 * الوثيقة — a file stored against one dossier.
 *
 * The wire contract deliberately carries no storage key. Where an object lives
 * is a server concern: the API assigns the key from the cabinet and dossier ids
 * and hands back an id, so a caller can neither choose a location nor read one
 * belonging to another tenant by guessing a path.
 */

export const DOCUMENT_SOURCES = ["CABINET", "ADVERSE", "COURT", "CLIENT", "INTERNAL"] as const;
export const documentSourceSchema = z.enum(DOCUMENT_SOURCES);
export type DocumentSource = z.infer<typeof documentSourceSchema>;

export const DOCUMENT_STATUSES = ["DRAFT", "REVIEWED", "APPROVED", "SUBMITTED"] as const;
export const documentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

export type DocumentValidationIssue = z.ZodIssue;

/**
 * Accepted upload types, matched against the sniffed content type rather than
 * the filename extension. Deliberately narrow: a law firm exchanges pleadings,
 * scans, and photographs, and every additional type is another parser exposed
 * to a file that arrived from an opposing party.
 */
export const DOCUMENT_ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
] as const;

export type DocumentContentType = (typeof DOCUMENT_ALLOWED_CONTENT_TYPES)[number];

export function isAllowedDocumentContentType(value: string): value is DocumentContentType {
  return (DOCUMENT_ALLOWED_CONTENT_TYPES as readonly string[]).includes(value);
}

export const DOCUMENT_MAX_SIZE_MB = 20;
export const DOCUMENT_MAX_SIZE_BYTES = DOCUMENT_MAX_SIZE_MB * 1024 * 1024;

/**
 * The fields that travel beside the file itself in the multipart body. The file
 * part supplies its own name, type, and length, so none of those may be
 * declared here — a caller must not be able to claim a size or a type the bytes
 * contradict.
 */
export const documentUploadSchema = z
  .object({
    /** Defaults server-side to the uploaded filename when omitted. */
    name: z.string().trim().min(1).max(300).optional(),
    source: documentSourceSchema.default("CABINET"),
    /** Cabinet-internal working material; reading it needs `document.view_internal`. */
    isInternal: z.coerce.boolean().default(false),
    /** Explicitly creates a new version of an existing document. */
    previousDocumentId: z.string().uuid().optional(),
  })
  .strict();

export type DocumentUpload = z.infer<typeof documentUploadSchema>;

export const documentStatusUpdateSchema = z
  .object({
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export type DocumentStatusUpdate = z.infer<typeof documentStatusUpdateSchema>;

export const documentRenameSchema = z
  .object({
    name: z.string().trim().min(1).max(300).optional(),
    source: documentSourceSchema.optional(),
    isInternal: z.coerce.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one document field must be updated.",
  });

export type DocumentRename = z.infer<typeof documentRenameSchema>;

export const DOCUMENT_PAGE_SIZE_DEFAULT = 25;
export const DOCUMENT_PAGE_SIZE_MAX = 100;

export const documentListQuerySchema = z
  .object({
    dossierId: z.string().uuid().optional(),
    source: documentSourceSchema.optional(),
    /** Matched against the display name and the dossier's internal reference. */
    search: z.string().trim().min(1).max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(DOCUMENT_PAGE_SIZE_MAX)
      .default(DOCUMENT_PAGE_SIZE_DEFAULT),
  })
  .strict();

export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;
