import {
  dossierAssignmentCreateSchema,
  dossierCreateSchema,
  dossierListQuerySchema,
  dossierUpdateSchema,
  type DossierValidationIssue,
} from "@defaa/contracts";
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
import { DossierAssignmentService, type AssignmentSummary } from "./assignment.service.js";
import {
  DossierService,
  type DossierContext,
  type DossierPage,
  type DossierSummary,
} from "./dossier.service.js";

/**
 * REST surface for الملفات, matching the existing controller conventions: the
 * guard checks the functional permission, the controller parses the body with a
 * contracts schema, and the service owns tenancy and dossier authorization.
 *
 * Nothing here trusts a client-supplied cabinet: it comes from the session. The
 * functional permission alone never grants access to a particular file — the
 * service resolves that separately — and a file the caller may not reach is
 * always reported as missing, because a 403 would confirm it exists.
 */

function validationFailed(
  requestId: string,
  issues: DossierValidationIssue[],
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

function referenceConflict(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Reference already used",
    detail: "Another dossier in this cabinet already uses this internal reference.",
    requestId,
  });
}

/**
 * Marking a dossier confidential would lock the caller out unless they hold an
 * effective ALLOW, and the service will not silently overwrite an access
 * decision someone made about them. A stable conflict code lets the client
 * explain what to fix (ADR 0011).
 */
function restrictionBlocked(
  requestId: string,
  reason: "EXPLICIT_DENY" | "INEFFECTIVE_RULE",
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Restriction would remove your own access",
    detail:
      reason === "EXPLICIT_DENY"
        ? "An explicit DENY rule on this dossier names your membership. Marking the dossier confidential would lock you out, and the deny is not overwritten automatically. Have the deny revoked first."
        : "Your access rule on this dossier is not an ALLOW in effect right now. Marking the dossier confidential would lock you out. Amend that rule first.",
    requestId,
  });
}

/**
 * A dossier is opened for a client, so the create payload names one. An id that
 * resolves to nothing inside this cabinet is the caller's mistake about their
 * own data, not a disclosure: the tenant transaction cannot see another
 * cabinet's clients, so this answer is identical whether or not the id exists
 * elsewhere.
 */
function clientNotFound(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Unknown client",
    detail: "No client in this cabinet matches the client named in this dossier.",
    requestId,
    errors: [
      {
        field: "client.clientId",
        code: "CLIENT_NOT_FOUND",
        messageKey: "dossier.error.clientNotFound",
      },
    ],
  });
}

function clientArchived(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Client is archived",
    detail: "An archived client cannot open a new dossier. Restore the client first.",
    requestId,
    errors: [
      {
        field: "client.clientId",
        code: "CLIENT_ARCHIVED",
        messageKey: "dossier.error.clientArchived",
      },
    ],
  });
}

/**
 * A party named by id at intake is not a live party of this cabinet. Like
 * `clientNotFound`, this is the caller's mistake about their own data and
 * discloses nothing: the tenant transaction cannot see another cabinet's
 * parties, so a foreign id and an unknown one get the same answer.
 */
function partyNotFound(requestId: string, field: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Unknown party",
    detail: "No party in this cabinet matches a party named in this dossier.",
    requestId,
    errors: [{ field, code: "PARTY_NOT_FOUND", messageKey: "dossier.error.partyNotFound" }],
  });
}

/** A further party at intake is the same person as the client. */
function duplicateParty(requestId: string, field: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Party named twice",
    detail: "This party is already the client named in this dossier.",
    requestId,
    errors: [{ field, code: "DUPLICATE_PARTY", messageKey: "dossier.error.duplicateParty" }],
  });
}

function intakeDenied(requestId: string): ProblemDetailsException {
  // The caller's own permissions measured against their own payload, so the
  // refusal discloses nothing about stored records beyond what they named.
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Access denied",
    detail:
      "Creating a party, registering a client, or naming further parties while opening a dossier requires an additional permission.",
    requestId,
  });
}

function assignmentDenied(requestId: string): ProblemDetailsException {
  // The caller's own permission, so refusing it discloses nothing about the
  // dossier. The route guard normally answers first; this covers the service
  // being reached another way.
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Access denied",
    detail: "Assigning members to a dossier requires an additional permission.",
    requestId,
  });
}

function restrictionDenied(requestId: string): ProblemDetailsException {
  // Not a disclosure: the caller supplied the confidentiality flag themselves,
  // so refusing it reveals nothing they did not already send.
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Access denied",
    detail: "Changing the confidentiality of a dossier requires an additional permission.",
    requestId,
  });
}

@Controller("dossiers")
export class DossierController {
  constructor(
    private readonly dossiers: DossierService,
    private readonly assignments: DossierAssignmentService,
  ) {}

  private context(request: TenantRequest): DossierContext {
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
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<DossierPage> {
    const requestId = resolveRequestId(request);
    const parsed = dossierListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    return this.dossiers.list(this.context(request), parsed.data);
  }

  @Get(":id")
  @RequirePermission("dossier.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<DossierSummary> {
    const dossier = await this.dossiers.findById(this.context(request), id);
    if (!dossier) throw notFound(resolveRequestId(request));
    return dossier;
  }

  @Post()
  @RequirePermission("dossier.create")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown): Promise<DossierSummary> {
    const requestId = resolveRequestId(request);
    const parsed = dossierCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.dossiers.create(this.context(request), parsed.data);
    if (outcome.status === "CONFLICT") throw referenceConflict(requestId);
    if (outcome.status === "RESTRICTION_DENIED") throw restrictionDenied(requestId);
    if (outcome.status === "CLIENT_NOT_FOUND") throw clientNotFound(requestId);
    if (outcome.status === "CLIENT_ARCHIVED") throw clientArchived(requestId);
    if (outcome.status === "PERMISSION_DENIED") throw intakeDenied(requestId);
    if (outcome.status === "PARTY_NOT_FOUND") throw partyNotFound(requestId, outcome.field);
    if (outcome.status === "DUPLICATE_PARTY") throw duplicateParty(requestId, outcome.field);
    return outcome.dossier;
  }

  @Patch(":id")
  @RequirePermission("dossier.update")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DossierSummary> {
    const requestId = resolveRequestId(request);
    const parsed = dossierUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.dossiers.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "CONFLICT") throw referenceConflict(requestId);
    if (outcome.status === "RESTRICTION_DENIED") throw restrictionDenied(requestId);
    if (outcome.status === "RESTRICTION_BLOCKED") {
      throw restrictionBlocked(requestId, outcome.reason);
    }
    return outcome.dossier;
  }

  /**
   * Archives the dossier. A law firm does not delete a file it is required to
   * keep, so this is a soft archive: the row, its parties, and its access rules
   * survive and the dossier drops out of the default list.
   */
  @Delete(":id")
  @RequirePermission("dossier.archive")
  @HttpCode(204)
  async archive(@Req() request: TenantRequest, @Param("id") id: string): Promise<void> {
    const outcome = await this.dossiers.archive(this.context(request), id);
    if (outcome.status === "NOT_FOUND") throw notFound(resolveRequestId(request));
  }

  @Get(":id/assignments")
  @RequirePermission("dossier.view")
  async listAssignments(
    @Req() request: TenantRequest,
    @Param("id") id: string,
  ): Promise<AssignmentSummary[]> {
    const outcome = await this.assignments.listForDossier(this.context(request), id);
    if (outcome.status !== "OK") throw notFound(resolveRequestId(request));
    return outcome.assignments;
  }

  /**
   * Assigns a colleague to this dossier.
   *
   * Guarded by its own `dossier.assign`, held by the OWNER, ADMINISTRATOR, and
   * LAWYER presets. Not `dossier.update`: an assistant who may edit a matter
   * must not thereby be able to hand a colleague access to it, and
   * LEGAL_ASSISTANT holds `dossier.update`. Not `team.manage_access` either:
   * staffing your own file is case management, and a lawyer holds no
   * `team.manage_*` permission. An assistant can still be granted
   * `dossier.assign` explicitly on their membership.
   *
   * The assignment does not grant any dossier action — it only satisfies
   * `isAssigned`. The assignee still needs their own functional permissions, and
   * `canAccessDossier` remains authoritative: an explicit DENY still wins, and a
   * restricted file still needs an explicit ALLOW.
   */
  @Post(":id/assignments")
  @RequirePermission("dossier.assign")
  @HttpCode(201)
  async assign(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<AssignmentSummary> {
    const requestId = resolveRequestId(request);
    const parsed = dossierAssignmentCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.assignments.assign(
      this.context(request),
      id,
      parsed.data.membershipId,
    );

    if (outcome.status === "CONFLICT") {
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Already assigned",
        detail: "This membership is already assigned to the dossier.",
        requestId,
      });
    }
    if (outcome.status === "PERMISSION_DENIED") throw assignmentDenied(requestId);
    // An inaccessible dossier and an unknown membership are both reported as
    // missing: neither may confirm what exists in this or another cabinet.
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.assignment;
  }

  @Delete(":id/assignments/:membershipId")
  @RequirePermission("dossier.assign")
  @HttpCode(204)
  async unassign(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
  ): Promise<void> {
    const requestId = resolveRequestId(request);
    const outcome = await this.assignments.unassign(this.context(request), id, membershipId);
    if (outcome.status === "PERMISSION_DENIED") throw assignmentDenied(requestId);
    if (outcome.status !== "OK") throw notFound(requestId);
  }
}
