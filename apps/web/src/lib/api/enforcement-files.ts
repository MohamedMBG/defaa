import { enforcementFileStatusSchema, type EnforcementFileCreate } from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

const fileSchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  clientId: z.string().uuid(),
  debtorPartyId: z.string().uuid(),
  clientName: z.string(),
  debtorName: z.string(),
  enforcementNumber: z.string().nullable(),
  court: z.string(),
  judgmentReference: z.string(),
  judgmentDate: z.coerce.date(),
  subject: z.string(),
  amountMad: z.number().nullable(),
  responsibleMembershipId: z.string().uuid().nullable(),
  responsibleName: z.string().nullable(),
  status: enforcementFileStatusSchema,
  steps: z.array(
    z.object({
      id: z.string().uuid(),
      sequence: z.number(),
      label: z.string(),
      status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]),
      dueAt: z.coerce.date().nullable(),
      completedAt: z.coerce.date().nullable(),
      notes: z.string().nullable(),
    }),
  ),
  attachments: z.array(z.object({ id: z.string().uuid(), documentId: z.string().uuid() })),
});
export type EnforcementFile = z.infer<typeof fileSchema>;
const pageSchema = z.object({
  items: z.array(fileSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});
export async function listEnforcementFiles(signal?: AbortSignal) {
  return pageSchema.parse(
    await apiClient.get<unknown>("/enforcement-files?page=1&pageSize=50", signal),
  );
}
export async function createEnforcementFile(
  input: EnforcementFileCreate,
): Promise<EnforcementFile> {
  return fileSchema.parse(await apiClient.post<unknown>("/enforcement-files", input));
}
export async function attachEnforcementDocument(fileId: string, documentId: string): Promise<void> {
  await apiClient.post(`/enforcement-files/${fileId}/attachments/${documentId}`, {});
}
export async function detachEnforcementDocument(fileId: string, documentId: string): Promise<void> {
  await apiClient.delete(`/enforcement-files/${fileId}/attachments/${documentId}`);
}
export function enforcementFileExportUrl(id: string, format: "pdf" | "word"): string {
  return `/api/v1/enforcement-files/${id}/${format}`;
}
