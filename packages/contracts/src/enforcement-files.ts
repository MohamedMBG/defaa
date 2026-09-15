import { z } from "zod";

/**
 * Lifecycle of ONE enforcement procedure (مسطرة التنفيذ).
 *
 * FILE_OPENED corresponds to المادة 480 من القانون رقم 58.25 — كتابة الضبط
 * registers the request and opens a file for it. Everything from FILE_OPENED
 * onward is written only from a recorded fact: generating طلب التنفيذ never
 * advances the procedure past REQUESTED, and nothing in this system ever writes
 * «تم التنفيذ» on its own.
 */
export const ENFORCEMENT_FILE_STATUSES = [
  "DRAFT",
  "REQUESTED",
  "FILE_OPENED",
  "IN_PROGRESS",
  "PARTIALLY_EXECUTED",
  "SUSPENDED",
  "FAILED",
  "COMPLETED",
  "CANCELLED",
] as const;
export const enforcementFileStatusSchema = z.enum(ENFORCEMENT_FILE_STATUSES);
export type EnforcementFileStatus = z.infer<typeof enforcementFileStatusSchema>;

export const ENFORCEMENT_FILE_STATUS_LABELS_AR: Record<EnforcementFileStatus, string> = {
  DRAFT: "مسودة",
  REQUESTED: "تم تقديم طلب التنفيذ",
  FILE_OPENED: "فُتح ملف التنفيذ",
  IN_PROGRESS: "التنفيذ جارٍ",
  PARTIALLY_EXECUTED: "تنفيذ جزئي",
  SUSPENDED: "التنفيذ موقوف",
  FAILED: "تعذر التنفيذ",
  COMPLETED: "تم التنفيذ",
  CANCELLED: "ملغى",
};

const text = (max: number) => z.string().trim().min(1).max(max);

const amountMad = z.number().nonnegative().finite();

/**
 * Record what an enforcement step actually produced.
 *
 * Amounts are entered, never derived: `recoveredAmountMad` is what the record
 * says was collected, and the remainder shown to the reader is
 * `claimed − recovered` over recorded numbers only. No interest is computed and
 * no missing figure is estimated.
 */
export const enforcementProgressRecordSchema = z
  .object({
    status: z
      .enum([
        "REQUESTED",
        "FILE_OPENED",
        "IN_PROGRESS",
        "PARTIALLY_EXECUTED",
        "SUSPENDED",
        "FAILED",
        "COMPLETED",
      ])
      .optional(),
    enforcementNumber: z.string().trim().max(100).optional(),
    executionCourt: text(300).optional(),
    assignedOfficerName: text(300).optional(),
    submittedAt: z.coerce.date().optional(),
    lastAction: text(500).optional(),
    lastActionAt: z.coerce.date().optional(),
    claimedAmountMad: amountMad.optional(),
    recoveredAmountMad: amountMad.optional(),
    completedAt: z.coerce.date().optional(),
    notes: z.string().trim().max(10_000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one enforcement progress field must be recorded.",
  })
  .refine((value) => value.status !== "COMPLETED" || value.completedAt !== undefined, {
    path: ["completedAt"],
    message: "Recording تم التنفيذ requires the date it was completed.",
  });
export type EnforcementProgressRecord = z.infer<typeof enforcementProgressRecordSchema>;

export const enforcementStepCreateSchema = z
  .object({
    label: text(300),
    dueAt: z.coerce.date().optional(),
  })
  .strict();
export type EnforcementStepCreate = z.infer<typeof enforcementStepCreateSchema>;

export const enforcementFileCreateSchema = z
  .object({
    dossierId: z.string().uuid(),
    clientId: z.string().uuid(),
    debtorPartyId: z.string().uuid(),
    enforcementNumber: z.string().trim().max(100).optional(),
    court: text(300),
    judgmentReference: text(200),
    judgmentDate: z.coerce.date(),
    subject: text(500),
    amountMad: z.number().nonnegative().finite().nullable().optional(),
    responsibleMembershipId: z.string().uuid().optional(),
    steps: z.array(enforcementStepCreateSchema).max(50).default([]),
  })
  .strict();
export type EnforcementFileCreate = z.infer<typeof enforcementFileCreateSchema>;

export const enforcementFileUpdateSchema = z
  .object({
    enforcementNumber: z.string().trim().max(100).nullable().optional(),
    court: text(300).optional(),
    judgmentReference: text(200).optional(),
    judgmentDate: z.coerce.date().optional(),
    subject: text(500).optional(),
    amountMad: z.number().nonnegative().finite().nullable().optional(),
    responsibleMembershipId: z.string().uuid().nullable().optional(),
    status: enforcementFileStatusSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one enforcement file field must be updated.",
  });
export type EnforcementFileUpdate = z.infer<typeof enforcementFileUpdateSchema>;

export const enforcementFileListQuerySchema = z
  .object({
    dossierId: z.string().uuid().optional(),
    status: enforcementFileStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type EnforcementFileListQuery = z.infer<typeof enforcementFileListQuerySchema>;

export const enforcementStepUpdateSchema = z
  .object({
    label: text(300).optional(),
    dueAt: z.coerce.date().nullable().optional(),
    status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]).optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one enforcement step field must be updated.",
  });
export type EnforcementStepUpdate = z.infer<typeof enforcementStepUpdateSchema>;
