import { z } from "zod";

export const NOTIFICATION_TYPES = ["DEADLINE", "ASSIGNMENT", "SYSTEM"] as const;
export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export type NotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationListQuerySchema = z
  .object({
    unreadOnly: z.coerce.boolean().default(false),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(25),
  })
  .strict();
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationReadSchema = z.object({ read: z.boolean().default(true) }).strict();
export type NotificationRead = z.infer<typeof notificationReadSchema>;

export const dossierNoteCreateSchema = z
  .object({
    text: z.string().trim().min(1).max(2000),
  })
  .strict();
export type DossierNoteCreate = z.infer<typeof dossierNoteCreateSchema>;
