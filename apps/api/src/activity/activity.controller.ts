import { dossierNoteCreateSchema } from "@dossier-calm/contracts";
import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { ActivityService } from "./activity.service.js";

@Controller("dossiers/:dossierId/activity")
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  private context(request: TenantRequest) {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get()
  @RequirePermission("dossier.view")
  async list(@Req() request: TenantRequest, @Param("dossierId") dossierId: string) {
    const result = await this.activity.list(this.context(request), dossierId);
    if (!result) throw notFound(request);
    return result;
  }

  @Post("notes")
  @RequirePermission("dossier.update")
  async addNote(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);
    const parsed = dossierNoteCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ProblemDetailsException({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "Validation failed",
        detail: "The note is invalid.",
        requestId,
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          code: "INVALID",
          messageKey: "validation.invalid",
        })),
      });
    }
    const result = await this.activity.addNote(this.context(request), dossierId, parsed.data);
    if (!result) throw notFound(request);
    return result;
  }
}

function notFound(request: TenantRequest): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 404,
    code: "RESOURCE_NOT_FOUND",
    title: "Not found",
    detail: "The requested resource was not found.",
    requestId: resolveRequestId(request),
  });
}
