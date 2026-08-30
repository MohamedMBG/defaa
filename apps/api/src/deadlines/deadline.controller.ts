import {
  deadlineCancelSchema,
  deadlineCompleteSchema,
  deadlineCreateSchema,
  deadlineListQuerySchema,
  deadlineRescheduleSchema,
  deadlineUpdateSchema,
  type DeadlineValidationIssue,
} from "@dossier-calm/contracts";
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import {
  DeadlineService,
  type DeadlineContext,
  type DeadlinePage,
  type DeadlineSummary,
} from "./deadline.service.js";

/**
 * REST surface for الآجال, matching the existing controller conventions: the
 * guard checks the functional permission, the controller parses the body with a
 * contracts schema, and the service owns tenancy and dossier authorization.
 *
 * The lifecycle transitions are separate endpoints on purpose (AGENTS.md §2). A
 * deadline stays active until a person completes it, cancels it with a reason,
 * or formally reschedules it, and `PATCH` can reach none of those — nor `dueAt`,
 * nor the verification pair. There is no `deadline.complete` permission in the
 * vocabulary: completing, cancelling, and rescheduling are all `deadline.manage`,
 * while verification is the separately held `deadline.verify`, because the point
 * of verifying a critical date is that a SECOND member looked at it.
 *
 * Holding any of them is never access to a particular file: the service resolves
 * that separately, and a file the caller may not open is always reported as
 * missing, because a 403 would confirm it exists.
 */

/** Mirrors `z.string().uuid()` without pulling zod into the API package. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validationFailed(
  requestId: string,
  issues: DeadlineValidationIssue[],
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
  code: string,
  messageKey: string,
  detail: string,
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail,
    requestId,
    errors: [{ field, code, messageKey }],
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

/**
 * A settled deadline is terminal. The top-level `code` stays `CONFLICT`, the
 * vocabulary every client already maps; the stable discriminator the web app
 * needs to choose its Arabic message rides in `errors[0].code`.
 */
function alreadySettled(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Deadline already settled",
    detail:
      "This deadline has already been completed or cancelled. A settled deadline is not completed, cancelled, rescheduled, or verified again.",
    requestId,
    errors: [
      {
        field: "status",
        code: "DEADLINE_ALREADY_SETTLED",
        messageKey: "deadline.error.alreadySettled",
      },
    ],
  });
}

function alreadyVerified(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Deadline already verified",
    detail:
      "This deadline has already been verified. A second verification would overwrite the record of who checked the date.",
    requestId,
    errors: [
      {
        field: "verifiedAt",
        code: "DEADLINE_ALREADY_VERIFIED",
        messageKey: "deadline.error.alreadyVerified",
      },
    ],
  });
}

function responsibleNotFound(requestId: string): ProblemDetailsException {
  // Not a disclosure: the caller supplied the membership id themselves, and the
  // answer is scoped to their own cabinet's roster.
  return invalidField(
    requestId,
    "responsibleMembershipId",
    "MEMBERSHIP_NOT_ACTIVE",
    "deadline.error.responsibleNotActive",
    "The responsible member must be an active membership of this cabinet.",
  );
}

/**
 * `dossierId` travels in the create body, but `deadlineCreateSchema` is
 * `.strict()` and deliberately declares no dossier of its own — the schema is
 * shared with a dossier-scoped surface. It is therefore split off and validated
 * here, and the remaining fields are parsed by the contract, so the body still
 * cannot mass-assign a cabinet, a status, or a verification field.
 */
function splitDossierId(body: unknown): { dossierId: unknown; rest: unknown } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { dossierId: undefined, rest: body };
  }
  const { dossierId, ...rest } = body as Record<string, unknown>;
  return { dossierId, rest };
}

@Controller()
export class DeadlineController {
  constructor(private readonly deadlines: DeadlineService) {}

  private context(request: TenantRequest): DeadlineContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("deadlines")
  @RequirePermission("deadline.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<DeadlinePage> {
    const requestId = resolveRequestId(request);
    const parsed = deadlineListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    return this.deadlines.list(this.context(request), parsed.data);
  }

  @Get("deadlines/:id")
  @RequirePermission("deadline.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<DeadlineSummary> {
    const deadline = await this.deadlines.findById(this.context(request), id);
    if (!deadline) throw notFound(resolveRequestId(request));
    return deadline;
  }

  @Post("deadlines")
  @RequirePermission("deadline.manage")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown): Promise<DeadlineSummary> {
    const requestId = resolveRequestId(request);
    const { dossierId, rest } = splitDossierId(body);
    if (typeof dossierId !== "string" || !UUID_PATTERN.test(dossierId)) {
      throw invalidField(
        requestId,
        "dossierId",
        "INVALID",
        "validation.invalid",
        "A deadline must name the dossier it belongs to.",
      );
    }

    const parsed = deadlineCreateSchema.safeParse(rest);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.deadlines.create(this.context(request), dossierId, parsed.data);
    // An unreachable dossier, one in another cabinet, and one that never existed
    // are the same 404: none of them may be confirmed to the caller.
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "RESPONSIBLE_NOT_FOUND") throw responsibleNotFound(requestId);
    return outcome.deadline;
  }

  @Patch("deadlines/:id")
  @RequirePermission("deadline.manage")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DeadlineSummary> {
    const requestId = resolveRequestId(request);
    const parsed = deadlineUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.deadlines.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    if (outcome.status === "RESPONSIBLE_NOT_FOUND") throw responsibleNotFound(requestId);
    return outcome.deadline;
  }

  /**
   * Marks the work done. Guarded by `deadline.manage`: there is no
   * `deadline.complete` in the permission vocabulary, and inventing one would
   * widen the model without a product decision behind it.
   */
  @Post("deadlines/:id/complete")
  @RequirePermission("deadline.manage")
  async complete(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DeadlineSummary> {
    const requestId = resolveRequestId(request);
    const parsed = deadlineCompleteSchema.safeParse(body ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.deadlines.complete(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    return outcome.deadline;
  }

  /** A deadline's only removal, and the reason for it is required. */
  @Post("deadlines/:id/cancel")
  @RequirePermission("deadline.manage")
  async cancel(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DeadlineSummary> {
    const requestId = resolveRequestId(request);
    const parsed = deadlineCancelSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.deadlines.cancel(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    return outcome.deadline;
  }

  /**
   * Moves the date. Its own endpoint rather than a field on `PATCH`, so the
   * previous value and the reason reach the audit history every time
   * (AGENTS.md §2).
   */
  @Post("deadlines/:id/reschedule")
  @RequirePermission("deadline.manage")
  async reschedule(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DeadlineSummary> {
    const requestId = resolveRequestId(request);
    const parsed = deadlineRescheduleSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.deadlines.reschedule(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    return outcome.deadline;
  }

  /**
   * Independent verification of a date against its source document. Takes no
   * body: the verifier and the instant are stamped server-side from the session
   * and the clock, and there is nothing else to say.
   */
  @Post("deadlines/:id/verify")
  @RequirePermission("deadline.verify")
  async verify(@Req() request: TenantRequest, @Param("id") id: string): Promise<DeadlineSummary> {
    const requestId = resolveRequestId(request);
    const outcome = await this.deadlines.verify(this.context(request), id);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    if (outcome.status === "ALREADY_VERIFIED") throw alreadyVerified(requestId);
    return outcome.deadline;
  }

  @Get("dossiers/:dossierId/deadlines")
  @RequirePermission("deadline.view")
  async listForDossier(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Query() query: unknown,
  ): Promise<DeadlinePage> {
    const requestId = resolveRequestId(request);
    const parsed = deadlineListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.deadlines.listForDossier(
      this.context(request),
      dossierId,
      parsed.data,
    );
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    return outcome.page;
  }
}
