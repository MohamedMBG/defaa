import { z } from "zod";

export const NOTIFICATION_FILE_TYPES = [
  "JUDICIAL",
  "EXTRAJUDICIAL",
  "FORMAL_NOTICE",
  "OTHER",
] as const;
export const notificationFileTypeSchema = z.enum(NOTIFICATION_FILE_TYPES);
export type NotificationFileType = z.infer<typeof notificationFileTypeSchema>;

export const NOTIFICATION_FILE_STATUSES = [
  "DRAFT",
  "PREPARED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export const notificationFileStatusSchema = z.enum(NOTIFICATION_FILE_STATUSES);
export type NotificationFileStatus = z.infer<typeof notificationFileStatusSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);

export const notificationStepCreateSchema = z
  .object({
    label: text(300),
    dueAt: z.coerce.date().optional(),
  })
  .strict();
export type NotificationStepCreate = z.infer<typeof notificationStepCreateSchema>;

export const notificationFileCreateSchema = z
  .object({
    dossierId: z.string().uuid(),
    clientId: z.string().uuid(),
    partyToNotifyId: z.string().uuid(),
    address: text(1000),
    type: notificationFileTypeSchema,
    subject: text(500),
    court: text(300),
    templateText: z.string().trim().max(100_000).optional(),
    notes: z.string().trim().max(10_000).optional(),
    responsibleMembershipId: z.string().uuid().optional(),
    steps: z.array(notificationStepCreateSchema).max(50).default([]),
  })
  .strict();
export type NotificationFileCreate = z.infer<typeof notificationFileCreateSchema>;

export const notificationFileUpdateSchema = z
  .object({
    address: text(1000).optional(),
    type: notificationFileTypeSchema.optional(),
    subject: text(500).optional(),
    court: text(300).optional(),
    templateText: z.string().trim().max(100_000).nullable().optional(),
    notes: z.string().trim().max(10_000).nullable().optional(),
    responsibleMembershipId: z.string().uuid().nullable().optional(),
    status: notificationFileStatusSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one notification file field must be updated.",
  });
export type NotificationFileUpdate = z.infer<typeof notificationFileUpdateSchema>;

export const notificationFileListQuerySchema = z
  .object({
    dossierId: z.string().uuid().optional(),
    status: notificationFileStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type NotificationFileListQuery = z.infer<typeof notificationFileListQuerySchema>;

export const notificationStepUpdateSchema = z
  .object({
    label: text(300).optional(),
    dueAt: z.coerce.date().nullable().optional(),
    status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]).optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one notification step field must be updated.",
  });
export type NotificationStepUpdate = z.infer<typeof notificationStepUpdateSchema>;
