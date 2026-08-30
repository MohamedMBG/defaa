import {
  TASK_PAGE_SIZE_DEFAULT,
  taskPrioritySchema,
  taskStatusSchema,
  type TaskCancel,
  type TaskComplete,
  type TaskCreate,
  type TaskPriority,
  type TaskReopen,
  type TaskStatus,
  type TaskUpdate,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

const taskSummarySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  priority: taskPrioritySchema,
  dueAt: z.coerce.date(),
  status: taskStatusSchema,
  assignedMembershipId: z.string().uuid().nullable(),
  completedAt: z.coerce.date().nullable(),
  cancelledAt: z.coerce.date().nullable(),
  cancelReason: z.string().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type TaskSummary = z.infer<typeof taskSummarySchema>;

const taskPageSchema = z.object({
  items: z.array(taskSummarySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});

export type TaskPage = z.infer<typeof taskPageSchema>;

export interface TaskListParams {
  from?: Date;
  to?: Date;
  dossierId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignedMembershipId?: string;
  onlyOverdue?: boolean;
  page: number;
  pageSize: number;
}

function buildQuery(params: TaskListParams): string {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from.toISOString());
  if (params.to) query.set("to", params.to.toISOString());
  if (params.dossierId) query.set("dossierId", params.dossierId);
  if (params.status) query.set("status", params.status);
  if (params.priority) query.set("priority", params.priority);
  if (params.assignedMembershipId) {
    query.set("assignedMembershipId", params.assignedMembershipId);
  }
  if (params.onlyOverdue) query.set("onlyOverdue", "true");
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));
  return query.toString();
}

function serialize<T extends Record<string, unknown>>(input: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

export async function listTasks(params: TaskListParams, signal?: AbortSignal): Promise<TaskPage> {
  return taskPageSchema.parse(await apiClient.get<unknown>(`/tasks?${buildQuery(params)}`, signal));
}

export async function listDossierTasks(
  dossierId: string,
  params: Omit<TaskListParams, "dossierId">,
  signal?: AbortSignal,
): Promise<TaskPage> {
  return taskPageSchema.parse(
    await apiClient.get<unknown>(`/dossiers/${dossierId}/tasks?${buildQuery(params)}`, signal),
  );
}

export async function getTask(id: string, signal?: AbortSignal): Promise<TaskSummary> {
  return taskSummarySchema.parse(await apiClient.get<unknown>(`/tasks/${id}`, signal));
}

export type TaskCreateInput = TaskCreate & { dossierId: string };

export async function createTask(input: TaskCreateInput): Promise<TaskSummary> {
  return taskSummarySchema.parse(await apiClient.post<unknown>("/tasks", serialize(input)));
}

export async function updateTask(id: string, input: TaskUpdate): Promise<TaskSummary> {
  return taskSummarySchema.parse(await apiClient.patch<unknown>(`/tasks/${id}`, serialize(input)));
}

export async function completeTask(id: string, input: TaskComplete = {}): Promise<TaskSummary> {
  return taskSummarySchema.parse(
    await apiClient.post<unknown>(`/tasks/${id}/complete`, serialize(input)),
  );
}

export async function cancelTask(id: string, input: TaskCancel): Promise<TaskSummary> {
  return taskSummarySchema.parse(
    await apiClient.post<unknown>(`/tasks/${id}/cancel`, serialize(input)),
  );
}

export async function reopenTask(id: string, input: TaskReopen): Promise<TaskSummary> {
  return taskSummarySchema.parse(
    await apiClient.post<unknown>(`/tasks/${id}/reopen`, serialize(input)),
  );
}

export { TASK_PAGE_SIZE_DEFAULT };
