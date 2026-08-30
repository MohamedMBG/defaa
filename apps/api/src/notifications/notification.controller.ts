import { notificationListQuerySchema, notificationReadSchema } from "@dossier-calm/contracts";
import { Body, Controller, Get, HttpCode, Param, Patch, Query, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { NotificationService } from "./notification.service.js";

@Controller("notifications")
@RequirePermission("team.view")
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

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
  async list(@Req() request: TenantRequest, @Query() query: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = notificationListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return this.notifications.list(this.context(request), parsed.data);
  }

  @Patch(":id")
  @HttpCode(204)
  async markRead(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = notificationReadSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    await this.notifications.markRead(this.context(request), id, parsed.data.read);
  }
}

function invalid(
  requestId: string,
  issues: Array<{ path: PropertyKey[] }>,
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
