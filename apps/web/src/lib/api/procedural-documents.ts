import type {
  ProceduralDocumentGenerate,
  ProceduralDocumentListQuery,
  ProceduralDocumentPreparation,
  ProceduralDocumentPrepare,
  ProceduralDocumentUpdate,
  ProceduralDocumentView,
  ProceduralTemplateView,
} from "@defaa/contracts";

import { apiClient } from "./client";

export interface ProceduralDocumentPage {
  items: ProceduralDocumentView[];
  total: number;
  page: number;
  pageSize: number;
}

export function listProceduralTemplates(signal?: AbortSignal): Promise<ProceduralTemplateView[]> {
  return apiClient.get<ProceduralTemplateView[]>("/procedural-documents/templates", signal);
}

export function prepareProceduralDocument(
  input: ProceduralDocumentPrepare,
  signal?: AbortSignal,
): Promise<ProceduralDocumentPreparation> {
  return apiClient.post<ProceduralDocumentPreparation>("/procedural-documents/prepare", input, {
    signal,
  });
}

export async function generateProceduralDocument(
  input: ProceduralDocumentGenerate,
): Promise<ProceduralDocumentView[]> {
  const response = await apiClient.post<{ documents: ProceduralDocumentView[] }>(
    "/procedural-documents",
    input,
  );
  return response.documents;
}

export async function listProceduralDocuments(
  query: ProceduralDocumentListQuery,
  signal?: AbortSignal,
): Promise<ProceduralDocumentPage> {
  const params = new URLSearchParams();
  if (query.dossierId) params.set("dossierId", query.dossierId);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  params.set("page", String(query.page));
  params.set("pageSize", String(query.pageSize));
  return apiClient.get<ProceduralDocumentPage>(
    `/procedural-documents?${params.toString()}`,
    signal,
  );
}

export function updateProceduralDocument(
  id: string,
  input: ProceduralDocumentUpdate,
): Promise<ProceduralDocumentView> {
  return apiClient.patch<ProceduralDocumentView>(`/procedural-documents/${id}`, input);
}

export function approveProceduralDocument(id: string): Promise<ProceduralDocumentView> {
  return apiClient.post<ProceduralDocumentView>(`/procedural-documents/${id}/approve`, {});
}

export function proceduralDocumentExportUrl(id: string, format: "pdf" | "docx"): string {
  return `/procedural-documents/${id}/${format}`;
}

export function downloadProceduralDocument(id: string, format: "pdf" | "docx"): Promise<Blob> {
  return apiClient.getBlob(proceduralDocumentExportUrl(id, format));
}
