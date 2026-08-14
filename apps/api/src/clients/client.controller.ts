import {
  clientCreateSchema,
  clientDossierLinkSchema,
  clientListQuerySchema,
  clientUpdateSchema,
  type ClientValidationIssue,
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
import {
  ClientService,
  type ClientContext,
  type ClientDetail,
  type ClientDossierSummary,
  type ClientPage,
  type ClientSummary,
  type DossierClientSummary,
} from "./client.service.js";

/**
 * REST surface for الموكلون, matching the existing controller conventions: the
 * guard checks the functional permission, the controller parses the body with a
 * contracts schema, and the service owns tenancy and dossier authorization.
 *
 * Nothing here trusts a client-supplied cabinet: it comes from the session. The
 * functional permission alone never grants access to a particular dossier — the
 * service resolves that separately — and a dossier the caller may not reach is
 * always reported as missing, because a 403 would confirm it exists.
 *
 * The permissions are the ones the vocabulary already carries (`client.view`,
 * `client.create`, `client.update`, `client.archive`). No new permission was
 * invented for this model, and the preset grants are unchanged.
 */

function validationFailed(
  requestId: string,
  issues: ClientValidationIssue[],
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

function duplicateClient(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Party is already a client",
    detail: "This party is already registered as a client of this cabinet.",
    requestId,
  });
}

function referenceConflict(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Reference already used",
    detail: "Another client in this cabinet already uses this reference.",
    requestId,
  });
}

function duplicateDossierLink(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Already the firm's client in this dossier",
    detail: "This client is already recorded as the firm's client in this dossier.",
    requestId,
  });
}

function clientArchived(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Client is archived",
    detail: "An archived client cannot be linked to a dossier. Restore the client first.",
    requestId,
  });
}

function linkDenied(requestId: string): ProblemDetailsException {
  // The caller's own permission, so refusing it discloses nothing about the
  // client or the dossier. The route guard normally answers first; this covers
  // the service being reached another way.
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Access denied",
    detail: "Changing a client's dossiers requires an additional permission.",
    requestId,
  });
}

@Controller()
export class ClientController {
  constructor(private readonly clients: ClientService) {}

  private context(request: TenantRequest): ClientContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("clients")
  @RequirePermission("client.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<ClientPage> {
    const requestId = resolveRequestId(request);
    const parsed = clientListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    return this.clients.list(this.context(request), parsed.data);
  }

  @Get("clients/:id")
  @RequirePermission("client.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<ClientDetail> {
    const client = await this.clients.findById(this.context(request), id);
    if (!client) throw notFound(resolveRequestId(request));
    return client;
  }

  @Post("clients")
  @RequirePermission("client.create")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown): Promise<ClientSummary> {
    const requestId = resolveRequestId(request);
    const parsed = clientCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.clients.create(this.context(request), parsed.data);
    // A party in another cabinet and a party that does not exist are the same
    // 404: neither may confirm what another cabinet holds.
    if (outcome.status === "PARTY_NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "CONFLICT") throw duplicateClient(requestId);
    if (outcome.status === "REFERENCE_CONFLICT") throw referenceConflict(requestId);
    return outcome.client;
  }

  @Patch("clients/:id")
  @RequirePermission("client.update")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<ClientSummary> {
    const requestId = resolveRequestId(request);
    const parsed = clientUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.clients.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "REFERENCE_CONFLICT") throw referenceConflict(requestId);
    return outcome.client;
  }

  /**
   * Archives the client. A law firm keeps the record of who it represented, so
   * this is a soft archive: the row, the party, and every past `isFirmClient`
   * flag survive, and the client drops out of the default list.
   */
  @Delete("clients/:id")
  @RequirePermission("client.archive")
  @HttpCode(204)
  async archive(@Req() request: TenantRequest, @Param("id") id: string): Promise<void> {
    const outcome = await this.clients.archive(this.context(request), id);
    if (outcome.status === "NOT_FOUND") throw notFound(resolveRequestId(request));
  }

  @Get("clients/:id/dossiers")
  @RequirePermission("client.view")
  async listDossiers(
    @Req() request: TenantRequest,
    @Param("id") id: string,
  ): Promise<ClientDossierSummary[]> {
    const outcome = await this.clients.listDossiers(this.context(request), id);
    if (outcome.status !== "OK") throw notFound(resolveRequestId(request));
    return outcome.dossiers;
  }

  /**
   * Records that the firm acts for this client in one dossier.
   *
   * The write lands on `CaseParty.isFirmClient`, the single source of truth for
   * موكل المكتب (ADR 0009), which is why a legal role is required: a client is
   * the مدعي or the مدعى عليه in the matter, and the file's party list has to
   * say which.
   *
   * Guarded by `client.update` and additionally by access to the dossier itself
   * — holding the permission never opens a file the caller cannot reach.
   */
  @Post("clients/:id/dossiers")
  @RequirePermission("client.update")
  @HttpCode(201)
  async linkDossier(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<ClientDossierSummary> {
    const requestId = resolveRequestId(request);
    const parsed = clientDossierLinkSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.clients.linkDossier(this.context(request), id, parsed.data);
    if (outcome.status === "PERMISSION_DENIED") throw linkDenied(requestId);
    if (outcome.status === "CLIENT_ARCHIVED") throw clientArchived(requestId);
    if (outcome.status === "CONFLICT") throw duplicateDossierLink(requestId);
    // An unknown client and an unreachable dossier are the same 404.
    if (outcome.status !== "OK") throw notFound(requestId);
    return outcome.dossier;
  }

  @Delete("clients/:id/dossiers/:dossierId")
  @RequirePermission("client.update")
  @HttpCode(204)
  async unlinkDossier(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("dossierId") dossierId: string,
  ): Promise<void> {
    const requestId = resolveRequestId(request);
    const outcome = await this.clients.unlinkDossier(this.context(request), id, dossierId);
    if (outcome.status === "PERMISSION_DENIED") throw linkDenied(requestId);
    if (outcome.status !== "OK") throw notFound(requestId);
  }

  /**
   * The dossier workspace's client list. Needs `client.view` AND access to the
   * dossier, so an assistant who may see clients still cannot use this route to
   * learn who is in a file they may not open.
   */
  @Get("dossiers/:dossierId/clients")
  @RequirePermission("client.view")
  async listForDossier(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
  ): Promise<DossierClientSummary[]> {
    const outcome = await this.clients.listForDossier(this.context(request), dossierId);
    if (outcome.status !== "OK") throw notFound(resolveRequestId(request));
    return outcome.clients;
  }
}
