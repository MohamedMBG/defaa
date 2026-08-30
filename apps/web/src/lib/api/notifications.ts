import { z } from "zod";

import { apiClient } from "./client";

const notificationSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(["DEADLINE", "ASSIGNMENT", "SYSTEM"]),
  title: z.string(),
  body: z.string().nullable(),
  href: z.string().nullable(),
  readAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
});

const pageSchema = z.object({
  items: z.array(notificationSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type Notification = z.infer<typeof notificationSchema>;

export async function listNotifications(unreadOnly = false): Promise<z.infer<typeof pageSchema>> {
  const query = new URLSearchParams({ page: "1", pageSize: "25" });
  if (unreadOnly) query.set("unreadOnly", "true");
  return pageSchema.parse(await apiClient.get<unknown>(`/notifications?${query}`));
}

export async function setNotificationRead(id: string, read: boolean): Promise<void> {
  await apiClient.patch(`/notifications/${id}`, { read });
}
