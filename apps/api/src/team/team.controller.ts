import {
  customRoleCreateSchema,
  customRoleUpdateSchema,
  invitationCreateSchema,
  membershipAdminUpdateSchema,
} from "@dossier-calm/contracts";
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import {
  CustomRoleService,
  type CustomRoleContext,
  type CustomRoleOutcome,
  type CustomRoleSummary,
} from "./custom-role.service.js";
import { InvitationService, type InvitationSummary } from "./invitation.service.js";
import { TeamService, type MembershipSummary } from "./team.service.js";

@Controller("team")
export class TeamController {
  constructor(
    private readonly team: TeamService,
    private readonly invitations: InvitationService,
    private readonly customRoles: CustomRoleService,
  ) {}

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

  @Get("invitations")
  @RequirePermission("team.view")
  listInvitations(@Req() request: TenantRequest): Promise<InvitationSummary[]> {
    return this.invitations.listPending(request.cabinetId as string);
  }

  @Post("invitations")
  @RequirePermission("team.invite")
  @HttpCode(201)
  async invite(@Req() request: TenantRequest, @Body() body: unknown): Promise<InvitationSummary> {
    const requestId = resolveRequestId(request);

    const parsed = invitationCreateSchema.safeParse(body);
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

    const outcome = await this.invitations.create(
      {
        cabinetId: request.cabinetId as string,
        actorUserId: request.userId as string,
        actorSubject: request.authzSubject!,
        requestId,
      },
      parsed.data,
    );

    if (outcome.status === "CONFLICT") {
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Already invited",
        detail: "An invitation for this email already exists in the cabinet.",
        requestId,
      });
    }

    if (outcome.status === "DENIED") {
      throw new ProblemDetailsException({
        status: 403,
        code: "AUTHORIZATION_DENIED",
        title: "Access denied",
        detail: "Creating this invitation is not permitted.",
        requestId,
      });
    }

    return outcome.invitation;
  }

  @Post("invitations/:id/revoke")
  @RequirePermission("team.invite")
  async revokeInvitation(
    @Req() request: TenantRequest,
    @Param("id") id: string,
  ): Promise<InvitationSummary> {
    const requestId = resolveRequestId(request);

    const outcome = await this.invitations.revoke(
      {
        cabinetId: request.cabinetId as string,
        actorUserId: request.userId as string,
        actorSubject: request.authzSubject!,
        requestId,
      },
      id,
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

    return outcome.invitation;
  }

  @Get("custom-roles")
  @RequirePermission("team.view")
  listCustomRoles(@Req() request: TenantRequest): Promise<CustomRoleSummary[]> {
    return this.customRoles.list(request.cabinetId as string);
  }

  @Post("custom-roles")
  @RequirePermission("team.manage_roles")
  @HttpCode(201)
  async createCustomRole(
    @Req() request: TenantRequest,
    @Body() body: unknown,
  ): Promise<CustomRoleSummary> {
    const requestId = resolveRequestId(request);
    const parsed = customRoleCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(parsed.error.issues, requestId);

    const outcome = await this.customRoles.create(
      this.roleContext(request, requestId),
      parsed.data,
    );
    return this.unwrapCustomRole(outcome, requestId);
  }

  @Patch("custom-roles/:id")
  @RequirePermission("team.manage_roles")
  async updateCustomRole(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<CustomRoleSummary> {
    const requestId = resolveRequestId(request);
    const parsed = customRoleUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(parsed.error.issues, requestId);

    const outcome = await this.customRoles.update(
      this.roleContext(request, requestId),
      id,
      parsed.data,
    );
    return this.unwrapCustomRole(outcome, requestId);
  }

  @Delete("custom-roles/:id")
  @RequirePermission("team.manage_roles")
  @HttpCode(204)
  async deleteCustomRole(@Req() request: TenantRequest, @Param("id") id: string): Promise<void> {
    const requestId = resolveRequestId(request);
    const outcome = await this.customRoles.remove(this.roleContext(request, requestId), id);
    this.unwrapCustomRole(outcome, requestId);
  }

  private roleContext(request: TenantRequest, requestId: string): CustomRoleContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorSubject: request.authzSubject!,
      requestId,
    };
  }

  /**
   * Turns a service outcome into the HTTP answer. `RequirePermission` only
   * gates the route; the authoritative decision is `canManageCustomRole`, whose
   * refusal arrives here as DENIED and leaves as 403.
   */
  private unwrapCustomRole<T>(outcome: CustomRoleOutcome<T>, requestId: string): T {
    if (outcome.status === "NOT_FOUND") {
      throw new ProblemDetailsException({
        status: 404,
        code: "RESOURCE_NOT_FOUND",
        title: "Not found",
        detail: "The requested resource was not found.",
        requestId,
      });
    }

    if (outcome.status === "IN_USE") {
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Role in use",
        detail: "The role is still assigned to at least one member.",
        requestId,
      });
    }

    if (outcome.status === "CONFLICT") {
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Duplicate role",
        detail: "A role with this name already exists in the cabinet.",
        requestId,
      });
    }

    if (outcome.status === "DENIED") {
      throw new ProblemDetailsException({
        status: 403,
        code: "AUTHORIZATION_DENIED",
        title: "Access denied",
        detail: "Managing this role is not permitted.",
        requestId,
      });
    }

    return outcome.value;
  }
}

/**
 * A 422 built from Zod issues. Same body the membership and invitation routes
 * above produce inline; the custom-role routes share it rather than repeat it.
 */
function validationFailed(
  issues: { path: PropertyKey[] }[],
  requestId: string,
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
