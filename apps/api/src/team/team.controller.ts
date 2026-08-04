import { membershipAdminUpdateSchema } from "@dossier-calm/contracts";
import { Body, Controller, Get, Param, Patch, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { TeamService, type MembershipSummary } from "./team.service.js";

@Controller("team")
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get("memberships")
  @RequirePermission("team.view")
  list(@Req() request: TenantRequest): Promise<MembershipSummary[]> {
    return this.team.listMemberships(request.cabinetId as string);
  }

  @Patch("memberships/:id")
  @RequirePermission("team.view")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<MembershipSummary> {
    const requestId = resolveRequestId(request);

    const parsed = membershipAdminUpdateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ProblemDetailsException({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "Validation failed",
        detail: "One or more fields are invalid.",
        requestId,
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          code: "INVALID",
          messageKey: "validation.invalid",
        })),
      });
    }

    const outcome = await this.team.updateMembership(
      {
        cabinetId: request.cabinetId as string,
        actorMembershipId: request.membershipId as string,
        actorUserId: request.userId as string,
        actorSubject: request.authzSubject!,
        requestId,
      },
      id,
      parsed.data,
    );

    if (outcome.status === "NOT_FOUND") {
      throw new ProblemDetailsException({
        status: 404,
        code: "RESOURCE_NOT_FOUND",
        title: "Not found",
        detail: "The requested resource was not found.",
        requestId,
      });
    }

    if (outcome.status === "DENIED") {
      throw new ProblemDetailsException({
        status: 403,
        code: "AUTHORIZATION_DENIED",
        title: "Access denied",
        detail: "The membership update is not permitted.",
        requestId,
      });
    }

    return outcome.membership;
  }
}
