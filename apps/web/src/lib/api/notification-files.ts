import {
  notificationFileStatusSchema,
  notificationFileTypeSchema,
  type NotificationFileCreate,
  type NotificationFileUpdate,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

const stepSchema = z.object({
  id: z.string().uuid(),
  sequence: z.number().int(),
  label: z.string(),
  status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]),
  dueAt: z.coerce.date().nullable(),
  completedAt: z.coerce.date().nullable(),
  notes: z.string().nullable(),
});

const notificationFileSchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  clientId: z.string().uuid(),
  clientName: z.string(),
  partyToNotifyId: z.string().uuid(),
  partyToNotifyName: z.string(),
  address: z.string(),
  type: notificationFileTypeSchema,
  subject: z.string(),
  court: z.string(),
  templateText: z.string().nullable(),
  notes: z.string().nullable(),
  status: notificationFileStatusSchema,
  responsibleMembershipId: z.string().uuid().nullable(),
  responsibleName: z.string().nullable(),
  steps: z.array(stepSchema),
  attachments: z.array(z.object({ id: z.string().uuid(), documentId: z.string().uuid() })),
});

export type NotificationFile = z.infer<typeof notificationFileSchema>;

const pageSchema = z.object({
  items: z.array(notificationFileSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});

export async function listNotificationFiles(signal?: AbortSignal) {
  const body = await apiClient.get<unknown>("/notification-files?page=1&pageSize=50", signal);
  return pageSchema.parse(body);
}

export async function createNotificationFile(
  input: NotificationFileCreate,
): Promise<NotificationFile> {
  const body = await apiClient.post<unknown>("/notification-files", input);
  return notificationFileSchema.parse(body);
}

export async function updateNotificationFile(
  id: string,
  input: NotificationFileUpdate,
): Promise<NotificationFile> {
  const body = await apiClient.patch<unknown>(`/notification-files/${id}`, input);
  return notificationFileSchema.parse(body);
}

export async function attachNotificationDocument(
  fileId: string,
  documentId: string,
): Promise<void> {
  await apiClient.post(`/notification-files/${fileId}/attachments/${documentId}`, {});
}

export async function detachNotificationDocument(
  fileId: string,
  documentId: string,
): Promise<void> {
  await apiClient.delete(`/notification-files/${fileId}/attachments/${documentId}`);
}
export function notificationFileExportUrl(id: string, format: "pdf" | "word"): string {
  return `/api/v1/notification-files/${id}/${format}`;
}
