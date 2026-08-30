import {
  taskCancelSchema,
  taskCompleteSchema,
  taskCreateSchema,
  taskListQuerySchema,
  taskReopenSchema,
  taskUpdateSchema,
  type TaskValidationIssue,
} from "@dossier-calm/contracts";
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { TaskService, type TaskContext, type TaskPage, type TaskSummary } from "./task.service.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validationFailed(
  requestId: string,
  issues: TaskValidationIssue[],
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail: "One or more fields are invalid.",
    requestId,
    errors: issues.map((issue) => ({
      field: issue.path.join("."),
      code: "INVALID",
      messageKey: "validation.invalid",
    })),
  });
}

function invalidField(
  requestId: string,
  field: string,
  errorCode: string,
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail: "One or more fields are invalid.",
    requestId,
    errors: [{ field, code: errorCode, messageKey: "validation.invalid" }],
  });
}

function notFound(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 404,
    code: "RESOURCE_NOT_FOUND",
    title: "Not found",
    detail: "The requested resource was not found.",
    requestId,
  });
}

function conflict(
  requestId: string,
  code: string,
  messageKey: string,
  detail: string,
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Task lifecycle conflict",
    detail,
    requestId,
    errors: [{ field: "status", code, messageKey }],
  });
}

function assigneeNotFound(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail: "The assignee must be an active membership of this cabinet.",
    requestId,
    errors: [
      {
        field: "assignedMembershipId",
        code: "MEMBERSHIP_NOT_ACTIVE",
        messageKey: "task.error.assigneeNotActive",
      },
    ],
  });
}

function splitDossierId(body: unknown): { dossierId: unknown; rest: unknown } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { dossierId: undefined, rest: body };
  }
  const { dossierId, ...rest } = body as Record<string, unknown>;
  return { dossierId, rest };
}

@Controller()
export class TaskController {
  constructor(private readonly tasks: TaskService) {}

  private context(request: TenantRequest): TaskContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("tasks")
  @RequirePermission("task.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<TaskPage> {
    const parsed = taskListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(resolveRequestId(request), parsed.error.issues);
    return this.tasks.list(this.context(request), parsed.data);
  }

  @Get("tasks/:id")
  @RequirePermission("task.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<TaskSummary> {
    const task = await this.tasks.findById(this.context(request), id);
    if (!task) throw notFound(resolveRequestId(request));
    return task;
  }

  @Post("tasks")
  @RequirePermission("task.manage")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown): Promise<TaskSummary> {
    const requestId = resolveRequestId(request);
    const { dossierId, rest } = splitDossierId(body);
    if (typeof dossierId !== "string" || !UUID_PATTERN.test(dossierId)) {
      throw invalidField(requestId, "dossierId", "INVALID");
    }
    const parsed = taskCreateSchema.safeParse(rest);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.tasks.create(this.context(request), dossierId, parsed.data);
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ASSIGNEE_NOT_FOUND") {
      throw assigneeNotFound(requestId);
    }
    return outcome.task;
  }

  @Patch("tasks/:id")
  @RequirePermission("task.manage")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<TaskSummary> {
    const requestId = resolveRequestId(request);
    const parsed = taskUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.tasks.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ASSIGNEE_NOT_FOUND") {
      throw assigneeNotFound(requestId);
    }
    if (outcome.status === "ALREADY_SETTLED") {
      throw conflict(
        requestId,
        "TASK_ALREADY_SETTLED",
        "task.error.alreadySettled",
        "A completed or cancelled task cannot be edited.",
      );
    }
    return outcome.task;
  }

  @Post("tasks/:id/complete")
  @RequirePermission("task.complete")
  async complete(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<TaskSummary> {
    const requestId = resolveRequestId(request);
    const parsed = taskCompleteSchema.safeParse(body ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.tasks.complete(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") {
      throw conflict(
        requestId,
        "TASK_ALREADY_SETTLED",
        "task.error.alreadySettled",
        "This task has already been settled.",
      );
    }
    return outcome.task;
  }

  @Post("tasks/:id/cancel")
  @RequirePermission("task.manage")
  async cancel(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<TaskSummary> {
    const requestId = resolveRequestId(request);
    const parsed = taskCancelSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.tasks.cancel(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") {
      throw conflict(
        requestId,
        "TASK_ALREADY_SETTLED",
        "task.error.alreadySettled",
        "This task has already been settled.",
      );
    }
    return outcome.task;
  }

  @Post("tasks/:id/reopen")
  @RequirePermission("task.manage")
  async reopen(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<TaskSummary> {
    const requestId = resolveRequestId(request);
    const parsed = taskReopenSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.tasks.reopen(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "NOT_COMPLETED") {
      throw conflict(
        requestId,
        "TASK_NOT_COMPLETED",
        "task.error.notCompleted",
        "Only a completed task can be reopened.",
      );
    }
    return outcome.task;
  }

  @Get("dossiers/:dossierId/tasks")
  @RequirePermission("task.view")
  async listForDossier(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Query() query: unknown,
  ): Promise<TaskPage> {
    const requestId = resolveRequestId(request);
    const parsed = taskListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.tasks.listForDossier(this.context(request), dossierId, parsed.data);
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    return outcome.page;
  }
}
