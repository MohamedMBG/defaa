import {
  hearingCreateSchema,
  hearingListQuerySchema,
  hearingResultSchema,
  hearingUpdateSchema,
  type HearingValidationIssue,
} from "@dossier-calm/contracts";
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import {
  HearingService,
  type HearingContext,
  type HearingPage,
  type HearingResultRecorded,
  type HearingSummary,
} from "./hearing.service.js";

/**
 * REST surface for الجلسات, matching the existing controller conventions: the
 * guard checks the functional permission, the controller parses the body with a
 * contracts schema, and the service owns tenancy and dossier authorization.
 *
 * Three permissions, deliberately distinct:
 *
 * - `hearing.view` — read the calendar and one file's sittings;
 * - `hearing.manage` — keep the diary: schedule a sitting, correct its details;
 * - `hearing.record_result` — state what the court did. A different act from
 *   scheduling, so `LEGAL_ASSISTANT` holds the second and not the third.
 *
 * Holding any of them is never access to a particular file: the service resolves
 * that separately, and a file the caller may not open is always reported as
 * missing, because a 403 would confirm it exists.
 */

/** Mirrors `z.string().uuid()` without pulling zod into the API package. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validationFailed(
  requestId: string,
  issues: HearingValidationIssue[],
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
 * A settled sitting is terminal. The top-level `code` stays `CONFLICT`, the
 * vocabulary every client already maps; the stable discriminator the web app
 * needs to choose its Arabic message rides in `errors[0].code`.
 */
function alreadySettled(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Hearing already settled",
    detail:
      "This hearing already carries an outcome. Recording a second one would overwrite what the court did.",
    requestId,
    errors: [
      {
        field: "status",
        code: "HEARING_ALREADY_SETTLED",
        messageKey: "hearing.error.alreadySettled",
      },
    ],
  });
}

/**
 * `dossierId` travels in the create body, but `hearingCreateSchema` is
 * `.strict()` and deliberately declares no dossier of its own — the schema is
 * shared with a dossier-scoped surface. It is therefore split off and validated
 * here, and the remaining fields are parsed by the contract, so the body still
 * cannot mass-assign a cabinet, a status, or a result.
 */
function splitDossierId(body: unknown): { dossierId: unknown; rest: unknown } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { dossierId: undefined, rest: body };
  }
  const { dossierId, ...rest } = body as Record<string, unknown>;
  return { dossierId, rest };
}

@Controller()
export class HearingController {
  constructor(private readonly hearings: HearingService) {}

  private context(request: TenantRequest): HearingContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("hearings")
  @RequirePermission("hearing.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<HearingPage> {
    const requestId = resolveRequestId(request);
    const parsed = hearingListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    return this.hearings.list(this.context(request), parsed.data);
  }

  @Get("hearings/:id")
  @RequirePermission("hearing.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<HearingSummary> {
    const hearing = await this.hearings.findById(this.context(request), id);
    if (!hearing) throw notFound(resolveRequestId(request));
    return hearing;
  }

  @Post("hearings")
  @RequirePermission("hearing.manage")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown): Promise<HearingSummary> {
    const requestId = resolveRequestId(request);
    const { dossierId, rest } = splitDossierId(body);
    if (typeof dossierId !== "string" || !UUID_PATTERN.test(dossierId)) {
      throw invalidField(
        requestId,
        "dossierId",
        "INVALID",
        "validation.invalid",
        "A hearing must name the dossier it belongs to.",
      );
    }

    const parsed = hearingCreateSchema.safeParse(rest);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.hearings.create(this.context(request), dossierId, parsed.data);
    // An unreachable dossier, one in another cabinet, and one that never existed
    // are the same 404: none of them may be confirmed to the caller.
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    return outcome.hearing;
  }

  @Patch("hearings/:id")
  @RequirePermission("hearing.manage")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<HearingSummary> {
    const requestId = resolveRequestId(request);
    const parsed = hearingUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.hearings.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    if (outcome.status === "PURPOSE_LABEL_NOT_ALLOWED") {
      throw invalidField(
        requestId,
        "purposeLabel",
        "PURPOSE_LABEL_NOT_ALLOWED",
        "hearing.error.purposeLabelNotAllowed",
        "A free-text purpose label is only allowed with purpose OTHER.",
      );
    }
    return outcome.hearing;
  }

  /**
   * The post-hearing workflow (AGENTS.md §4). One confirmed step settles the
   * sitting, schedules the follow-up when the outcome produced a new date, links
   * the two, and updates the file's next legal action — atomically.
   *
   * Guarded by `hearing.record_result`, not `hearing.manage`: putting a date in
   * the calendar and stating what a court decided are different acts.
   */
  @Post("hearings/:id/result")
  @RequirePermission("hearing.record_result")
  async recordResult(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<HearingResultRecorded> {
    const requestId = resolveRequestId(request);
    const parsed = hearingResultSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.hearings.recordResult(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "ALREADY_SETTLED") throw alreadySettled(requestId);
    return { hearing: outcome.hearing, followUpHearing: outcome.followUpHearing };
  }

  @Get("dossiers/:dossierId/hearings")
  @RequirePermission("hearing.view")
  async listForDossier(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Query() query: unknown,
  ): Promise<HearingPage> {
    const requestId = resolveRequestId(request);
    const parsed = hearingListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.hearings.listForDossier(
      this.context(request),
      dossierId,
      parsed.data,
    );
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    return outcome.page;
  }
}
