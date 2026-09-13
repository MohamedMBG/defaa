import {
  DOCUMENT_ALLOWED_CONTENT_TYPES,
  DOCUMENT_MAX_SIZE_BYTES,
  DOCUMENT_MAX_SIZE_MB,
  DOCUMENT_PAGE_SIZE_DEFAULT,
  documentSourceSchema,
  documentStatusSchema,
  isAllowedDocumentContentType,
  type DocumentSource,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

/**
 * Response shape for the document endpoints, validated against the
 * `DocumentSummary` the API actually returns. There is deliberately no storage
 * key here: the server owns where an object lives, and the browser only ever
 * addresses a document by id.
 */
const documentSummarySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  name: z.string(),
  source: documentSourceSchema,
  status: documentStatusSchema,
  contentType: z.string(),
  sizeBytes: z.number().int().positive(),
  checksumSha256: z.string(),
  isInternal: z.boolean(),
  uploadedAt: z.coerce.date(),
  uploadedBy: z.string().uuid().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type DocumentSummary = z.infer<typeof documentSummarySchema>;

const documentPageSchema = z.object({
  items: z.array(documentSummarySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});

export type DocumentPage = z.infer<typeof documentPageSchema>;

export interface DocumentListParams {
  dossierId?: string;
  source?: DocumentSource;
  search?: string;
  page: number;
  pageSize: number;
}

function buildQuery(params: DocumentListParams): string {
  const query = new URLSearchParams();
  if (params.dossierId) query.set("dossierId", params.dossierId);
  if (params.source) query.set("source", params.source);
  if (params.search) query.set("search", params.search);
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

/** Server-side filtered, paginated document list. Never fetches then filters client-side. */
export async function listDocuments(
  params: DocumentListParams,
  signal?: AbortSignal,
): Promise<DocumentPage> {
  const body = await apiClient.get<unknown>(`/documents?${buildQuery(params)}`, signal);
  return documentPageSchema.parse(body);
}

export interface DocumentUploadInput {
  dossierId: string;
  file: File;
  /** Defaults server-side to the file's own name when omitted. */
  name?: string;
  source: DocumentSource;
  isInternal?: boolean;
  previousDocumentId?: string;
}

/**
 * Uploads a file against one dossier.
 *
 * Throws `ApiError` with `code: "VALIDATION_FAILED"` (422) when the bytes are
 * not an accepted type or exceed the size cap — the API sniffs the content
 * type rather than trusting the browser's, so a renamed file is refused there
 * even though `documentFileError` accepted it here.
 * `"AUTHORIZATION_DENIED"` (403) covers marking a document internal without
 * `document.view_internal`, and `"SERVICE_UNAVAILABLE"` (503) means the
 * deployment has no object storage configured.
 */
export async function uploadDocument(input: DocumentUploadInput): Promise<DocumentSummary> {
  const form = new FormData();
  form.append("file", input.file);
  if (input.name) form.append("name", input.name);
  if (input.previousDocumentId) form.append("previousDocumentId", input.previousDocumentId);
  form.append("source", input.source);
  form.append("isInternal", String(input.isInternal ?? false));

  const body = await apiClient.postForm<unknown>(`/dossiers/${input.dossierId}/documents`, form);
  return documentSummarySchema.parse(body);
}

/** Renames a document or reclassifies its source. The stored file is untouched. */
export async function updateDocument(
  id: string,
  update: { name?: string; source?: DocumentSource; isInternal?: boolean },
): Promise<DocumentSummary> {
  const body = await apiClient.patch<unknown>(`/documents/${id}`, update);
  return documentSummarySchema.parse(body);
}

export async function reviewDocument(id: string, note?: string): Promise<DocumentSummary> {
  const body = await apiClient.post<unknown>(`/documents/${id}/review`, note ? { note } : {});
  return documentSummarySchema.parse(body);
}

export async function approveDocument(id: string, note?: string): Promise<DocumentSummary> {
  const body = await apiClient.post<unknown>(`/documents/${id}/approve`, note ? { note } : {});
  return documentSummarySchema.parse(body);
}

export async function submitDocument(id: string, note?: string): Promise<DocumentSummary> {
  const body = await apiClient.post<unknown>(`/documents/${id}/submit`, note ? { note } : {});
  return documentSummarySchema.parse(body);
}

/**
 * Hides a document. Soft, like archiving a dossier: the row and the stored file
 * both survive, because a firm may still have to produce the filing. Answers
 * 204 with no body.
 */
export async function removeDocument(id: string): Promise<void> {
  await apiClient.delete<void>(`/documents/${id}`);
}

/**
 * Where the browser fetches a document's bytes.
 *
 * A plain URL rather than a fetch: the response carries
 * `Content-Disposition: attachment`, so letting the browser navigate to it
 * gives a real download with a progress indicator and no copy of the file in
 * JavaScript memory. Reading it still needs `document.download`, enforced
 * server-side on this route.
 */
export function documentContentUrl(id: string): string {
  return `/api/v1/documents/${id}/content`;
}

/**
 * Client-side pre-check, mirroring what the API enforces. This exists to give
 * an answer before a 20 MB upload crosses the wire, not to decide anything —
 * the server re-checks the real bytes and is the only authority.
 */
export function documentFileError(file: File): "TYPE" | "SIZE" | null {
  if (!isAllowedDocumentContentType(file.type)) return "TYPE";
  if (file.size > DOCUMENT_MAX_SIZE_BYTES) return "SIZE";
  return null;
}

export {
  DOCUMENT_ALLOWED_CONTENT_TYPES,
  DOCUMENT_MAX_SIZE_MB,
  DOCUMENT_PAGE_SIZE_DEFAULT,
  type DocumentSource,
};
