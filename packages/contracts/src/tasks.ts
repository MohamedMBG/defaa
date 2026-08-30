import { z } from "zod";

/**
 * المهمة — an actionable unit of work on one dossier.
 *
 * Tasks are cabinet-owned and dossier-scoped. Lifecycle fields are intentionally
 * absent from ordinary updates: completion, cancellation, and reopening each
 * have one audited writer. This prevents a checkbox or mass-assignment payload
 * from silently rewriting responsibility history.
 */

export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

export const TASK_STATUSES = ["PENDING", "COMPLETED", "CANCELLED"] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export type TaskValidationIssue = z.ZodIssue;

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();
const nullableText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
const requiredReason = z.string().trim().min(3).max(500);

export const taskCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    description: optionalText(2000),
    priority: taskPrioritySchema.default("MEDIUM"),
    dueAt: z.coerce.date(),
    assignedMembershipId: z.string().uuid().optional(),
  })
  .strict();

export type TaskCreate = z.infer<typeof taskCreateSchema>;

export const taskUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(300).optional(),
    description: nullableText(2000),
    priority: taskPrioritySchema.optional(),
    dueAt: z.coerce.date().optional(),
    /** Explicit null returns responsibility to the dossier team. */
    assignedMembershipId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one task field must be updated.",
  });

export type TaskUpdate = z.infer<typeof taskUpdateSchema>;

export const taskCompleteSchema = z.object({ note: optionalText(500) }).strict();
export type TaskComplete = z.infer<typeof taskCompleteSchema>;

export const taskCancelSchema = z.object({ reason: requiredReason }).strict();
export type TaskCancel = z.infer<typeof taskCancelSchema>;

export const taskReopenSchema = z.object({ reason: requiredReason }).strict();
export type TaskReopen = z.infer<typeof taskReopenSchema>;

export const TASK_PAGE_SIZE_DEFAULT = 25;
export const TASK_PAGE_SIZE_MAX = 100;

export const taskListQuerySchema = z
  .object({
    /** Inclusive lower bound and exclusive upper bound on dueAt. */
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    dossierId: z.string().uuid().optional(),
    status: taskStatusSchema.optional(),
    priority: taskPrioritySchema.optional(),
    assignedMembershipId: z.string().uuid().optional(),
    onlyOverdue: z.coerce.boolean().default(false),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(TASK_PAGE_SIZE_MAX)
      .default(TASK_PAGE_SIZE_DEFAULT),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.to < value.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["to"],
        message: "The end of the range cannot fall before its start.",
      });
    }
    if (value.onlyOverdue && value.status !== undefined && value.status !== "PENDING") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["onlyOverdue"],
        message: "Only a pending task can be overdue.",
      });
    }
  });

export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

export interface TaskTiming {
  status: TaskStatus;
  dueAt: Date;
}

export const TASK_URGENCIES = ["OVERDUE", "DUE_TODAY", "UPCOMING", "SETTLED"] as const;
export type TaskUrgency = (typeof TASK_URGENCIES)[number];

function calendarDay(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

export function taskUrgency(
  task: TaskTiming,
  now: Date,
  timeZone = "Africa/Casablanca",
): TaskUrgency {
  if (task.status !== "PENDING") return "SETTLED";
  if (task.dueAt.getTime() < now.getTime()) return "OVERDUE";
  if (calendarDay(task.dueAt, timeZone) === calendarDay(now, timeZone)) return "DUE_TODAY";
  return "UPCOMING";
}
