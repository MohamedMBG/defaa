import {
  dossierAccessRuleCreateSchema,
  dossierAccessRuleListQuerySchema,
  dossierAccessRuleUpdateSchema,
  type DossierAccessRuleValidationIssue,
} from "@dossier-calm/contracts";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { DossierAccessRuleService, type AccessRuleSummary } from "./access-rule.service.js";
import type { DossierContext } from "./dossier.service.js";

/**
 * REST surface for per-dossier ALLOW/DENY rules, following the same conventions
 * as the sibling dossier routes: the guard checks the functional permission, the
 * controller parses the body with a contracts schema, and the service owns
 * tenancy, dossier access, and the write policy.
 *
 * Route shape matches `DossierController` (`@Controller("dossiers")` with `:id`
 * and a sub-resource segment), so `/dossiers/:id/access-rules` sits beside
 * `/dossiers/:id/assignments`.
 *
 * A dossier the caller cannot reach is always reported as missing. A policy
 * denial on a dossier they CAN reach is a `403` — at that point the caller has
 * already proved they may see the file, so the reason discloses nothing new.
 */

function validationFailed(
  requestId: string,
  issues: DossierAccessRuleValidationIssue[],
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

function notFound(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 404,
    code: "RESOURCE_NOT_FOUND",
    title: "Not found",
    detail: "The requested resource was not found.",
    requestId,
  });
}

function denied(requestId: string, detail: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Access denied",
    detail,
    requestId,
  });
}

/** Maps a contracts policy reason onto a stable, non-disclosing message. */
const DENY_DETAIL: Record<string, string> = {
  MEMBERSHIP_INACTIVE: "The active cabinet membership requirement is not satisfied.",
  MISSING_PERMISSION: "Managing dossier access rules requires an additional permission.",
  SELF_ACCESS_FORBIDDEN: "A member cannot write an access rule for their own membership.",
};

@Controller("dossiers")
export class DossierAccessRuleController {
  constructor(private readonly accessRules: DossierAccessRuleService) {}

  private context(request: TenantRequest): DossierContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  /**
   * Reading the rules on a file needs only `dossier.view`: knowing who may open
   * a matter you already work on is ordinary case awareness, and the rules name
   * memberships, never people's personal data.
   */
  @Get(":id/access-rules")
  @RequirePermission("dossier.view")
  async list(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Query() query: unknown,
  ): Promise<AccessRuleSummary[]> {
    const requestId = resolveRequestId(request);
    const parsed = dossierAccessRuleListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.accessRules.listForDossier(this.context(request), id, parsed.data);
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.rules;
  }

  /**
   * Writes need `dossier.manage_access` (OWNER, ADMINISTRATOR, LAWYER presets,
   * or an explicit membership grant). `team.manage_access` also satisfies the
   * service-side policy for cabinet administrators.
   *
   * One rule per (dossier, membership): a second create is `409 CONFLICT`, not
   * an overwrite. Use `PATCH` to change an existing decision.
   */
  @Post(":id/access-rules")
  @RequirePermission("dossier.manage_access")
  @HttpCode(201)
  async create(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<AccessRuleSummary> {
    const requestId = resolveRequestId(request);
    const parsed = dossierAccessRuleCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.accessRules.create(this.context(request), id, parsed.data);

    if (outcome.status === "DENIED") {
      throw denied(
        requestId,
        DENY_DETAIL[outcome.decision.reason] ?? DENY_DETAIL.MISSING_PERMISSION,
      );
    }
    if (outcome.status === "CONFLICT") {
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Rule already exists",
        detail: "This membership already has an access rule on the dossier. Update it instead.",
        requestId,
      });
    }
    // An unreachable dossier and an unknown membership are both reported as
    // missing: neither may confirm what exists in this or another cabinet.
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.rule;
  }

  @Patch(":id/access-rules/:ruleId")
  @RequirePermission("dossier.manage_access")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("ruleId") ruleId: string,
    @Body() body: unknown,
  ): Promise<AccessRuleSummary> {
    const requestId = resolveRequestId(request);
    const parsed = dossierAccessRuleUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.accessRules.update(this.context(request), id, ruleId, parsed.data);

    if (outcome.status === "DENIED") {
      throw denied(
        requestId,
        DENY_DETAIL[outcome.decision.reason] ?? DENY_DETAIL.MISSING_PERMISSION,
      );
    }
    if (outcome.status === "INVALID") throw validationFailed(requestId, outcome.issues);
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.rule;
  }

  /**
   * Revokes the rule. Hard delete: a soft-deleted ALLOW that still granted
   * access, or a DENY that kept blocking someone already cleared, would both be
   * security bugs. The audit trail carries the history.
   */
  @Delete(":id/access-rules/:ruleId")
  @RequirePermission("dossier.manage_access")
  @HttpCode(204)
  async revoke(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("ruleId") ruleId: string,
  ): Promise<void> {
    const requestId = resolveRequestId(request);
    const outcome = await this.accessRules.revoke(this.context(request), id, ruleId);

    if (outcome.status === "DENIED") {
      throw denied(
        requestId,
        DENY_DETAIL[outcome.decision.reason] ?? DENY_DETAIL.MISSING_PERMISSION,
      );
    }
    if (outcome.status !== "OK") throw notFound(requestId);
  }
}
