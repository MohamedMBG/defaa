import {
  casePartyCreateSchema,
  casePartyUpdateSchema,
  partyCreateSchema,
  partyListQuerySchema,
  partyUpdateSchema,
  type PartyValidationIssue,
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
import { CasePartyService } from "./case-party.service.js";
import {
  PartyService,
  type CreatePartyOutcome,
  type PartyDetail,
  type PartyPage,
  type PartySummary,
} from "./party.service.js";

/**
 * REST surface for الأطراف, matching the existing controller conventions: the
 * guard checks the functional permission, the controller parses the body with a
 * contracts schema, and the service owns tenancy and dossier authorization.
 *
 * Nothing here trusts a client-supplied cabinet: it comes from the session.
 * Dossier-scoped routes take the dossier from the path, and the service verifies
 * the caller may reach it — the functional permission alone never grants access
 * to a particular file.
 */

function validationFailed(
  requestId: string,
  issues: PartyValidationIssue[],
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

function clientViewRequired(requestId: string): ProblemDetailsException {
  // The caller's own missing permission, so a 403 discloses nothing about any
  // party or client: the same answer whatever the cabinet holds.
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Access denied",
    detail: "Filtering parties by client relationship requires the client view permission.",
    requestId,
  });
}

@Controller()
export class PartyController {
  constructor(
    private readonly parties: PartyService,
    private readonly caseParties: CasePartyService,
  ) {}

  private context(request: TenantRequest) {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("parties")
  @RequirePermission("party.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<PartyPage> {
    const requestId = resolveRequestId(request);
    const parsed = partyListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.parties.list(this.context(request), parsed.data);
    if (outcome.status === "CLIENT_VIEW_REQUIRED") throw clientViewRequired(requestId);
    return outcome.page;
  }

  @Get("parties/:id")
  @RequirePermission("party.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<PartyDetail> {
    const party = await this.parties.findById(this.context(request), id);
    if (!party) throw notFound(resolveRequestId(request));
    return party;
  }

  @Post("parties")
  @RequirePermission("party.manage")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown): Promise<CreatePartyOutcome> {
    const requestId = resolveRequestId(request);
    const parsed = partyCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    return this.parties.create(this.context(request), parsed.data);
  }

  @Patch("parties/:id")
  @RequirePermission("party.manage")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<PartySummary> {
    const requestId = resolveRequestId(request);
    const parsed = partyUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.parties.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "INVALID") throw validationFailed(requestId, outcome.issues);
    return outcome.party;
  }

  @Delete("parties/:id")
  @RequirePermission("party.manage")
  @HttpCode(204)
  async archive(@Req() request: TenantRequest, @Param("id") id: string): Promise<void> {
    const outcome = await this.parties.archive(this.context(request), id);
    if (outcome.status === "NOT_FOUND") throw notFound(resolveRequestId(request));
  }

  @Get("dossiers/:dossierId/parties")
  @RequirePermission("party.view")
  async listForDossier(@Req() request: TenantRequest, @Param("dossierId") dossierId: string) {
    const outcome = await this.caseParties.listForDossier(this.context(request), dossierId);
    // An inaccessible dossier is reported as missing: a 403 would confirm it exists.
    if (outcome.status === "DOSSIER_NOT_ACCESSIBLE") throw notFound(resolveRequestId(request));
    return outcome.caseParties;
  }

  @Post("dossiers/:dossierId/parties")
  @RequirePermission("party.manage")
  @HttpCode(201)
  async link(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);
    const parsed = casePartyCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.caseParties.linkToDossier(
      this.context(request),
      dossierId,
      parsed.data,
    );
    // Both denials are non-disclosing: neither reveals whether the dossier or the
    // party exists in some other cabinet.
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.caseParty;
  }

  @Patch("dossiers/:dossierId/parties/:casePartyId")
  @RequirePermission("party.manage")
  async updateLink(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Param("casePartyId") casePartyId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);
    const parsed = casePartyUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.caseParties.updateLink(
      this.context(request),
      dossierId,
      casePartyId,
      parsed.data,
    );
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.caseParty;
  }

  @Delete("dossiers/:dossierId/parties/:casePartyId")
  @RequirePermission("party.manage")
  @HttpCode(204)
  async unlink(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Param("casePartyId") casePartyId: string,
  ): Promise<void> {
    const outcome = await this.caseParties.unlinkFromDossier(
      this.context(request),
      dossierId,
      casePartyId,
    );
    if (outcome.status !== "OK") throw notFound(resolveRequestId(request));
  }
}
