import { z } from "zod";

export const ENFORCEMENT_FILE_STATUSES = [
  "DRAFT",
  "IN_PROGRESS",
  "SUSPENDED",
  "COMPLETED",
  "CANCELLED",
] as const;
export const enforcementFileStatusSchema = z.enum(ENFORCEMENT_FILE_STATUSES);
export type EnforcementFileStatus = z.infer<typeof enforcementFileStatusSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);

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
