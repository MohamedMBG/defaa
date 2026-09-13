import {
  enforcementFileCreateSchema,
  enforcementFileListQuerySchema,
  enforcementFileUpdateSchema,
  enforcementStepUpdateSchema,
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
  Res,
} from "@nestjs/common";
import type { Response } from "express";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { EnforcementFileService, type EnforcementFileContext } from "./enforcement-file.service.js";
import { AuditService } from "../audit/audit.service.js";
import { renderWorkflowPdf, renderWorkflowWord } from "../workflow-export.js";

@Controller("enforcement-files")
export class EnforcementFileController {
  constructor(
    private readonly files: EnforcementFileService,
    private readonly audit: AuditService,
  ) {}
  private context(request: TenantRequest): EnforcementFileContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }
  @Get()
  @RequirePermission("enforcement.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = enforcementFileListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return this.files.list(this.context(request), parsed.data);
  }
  @Get(":id")
  @RequirePermission("enforcement.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string) {
    const file = await this.files.findById(this.context(request), id);
    if (!file) throw notFound(resolveRequestId(request));
    return file;
  }
  @Get(":id/pdf")
  @RequirePermission("enforcement.view")
  async downloadPdf(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ) {
    const context = this.context(request);
    const file = await this.files.findById(context, id);
    if (!file) throw notFound(resolveRequestId(request));
    const bytes = await renderWorkflowPdf({
      title: "ملف التنفيذ",
      clientName: file.clientName,
      otherPartyLabel: "المنفذ ضده",
      otherPartyName: file.debtorName,
      court: file.court,
      subject: file.subject,
      referenceLabel: "مرجع الحكم أو القرار",
      reference: file.judgmentReference,
      dateLabel: "تاريخ الحكم أو القرار",
      date: file.judgmentDate,
      amount: file.amountMad,
      steps: file.steps,
    });
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "enforcement_file.exported_pdf",
      requestId: context.requestId,
      metadata: { enforcementFileId: id, dossierId: file.dossierId },
    });
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${id}.pdf`)}`,
    );
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.end(bytes);
  }
  @Get(":id/word")
  @RequirePermission("enforcement.view")
  async downloadWord(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ) {
    const context = this.context(request);
    const file = await this.files.findById(context, id);
    if (!file) throw notFound(resolveRequestId(request));
    const bytes = renderWorkflowWord({
      title: "ملف التنفيذ",
      clientName: file.clientName,
      otherPartyLabel: "المنفذ ضده",
      otherPartyName: file.debtorName,
      court: file.court,
      subject: file.subject,
      referenceLabel: "مرجع الحكم أو القرار",
      reference: file.judgmentReference,
      dateLabel: "تاريخ الحكم أو القرار",
      date: file.judgmentDate,
      amount: file.amountMad,
      steps: file.steps,
    });
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "enforcement_file.exported_word",
      requestId: context.requestId,
      metadata: { enforcementFileId: id, dossierId: file.dossierId },
    });
    response.setHeader("Content-Type", "application/msword; charset=utf-8");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${id}.doc`)}`,
    );
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.end(bytes);
  }
  @Post()
  @RequirePermission("enforcement.manage")
  @HttpCode(201)
  async create(@Req() request: TenantRequest, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = enforcementFileCreateSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return outcome(await this.files.create(this.context(request), parsed.data), requestId);
  }
  @Patch(":id")
  @RequirePermission("enforcement.manage")
  async update(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = enforcementFileUpdateSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return outcome(await this.files.update(this.context(request), id, parsed.data), requestId);
  }
  @Patch(":id/steps/:stepId")
  @RequirePermission("enforcement.manage")
  async updateStep(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("stepId") stepId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);
    const parsed = enforcementStepUpdateSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    const result = await this.files.updateStep(this.context(request), id, stepId, parsed.data);
    if (result.status === "NOT_FOUND") throw notFound(requestId);
    return result;
  }
  @Post(":id/attachments/:documentId")
  @RequirePermission("enforcement.manage")
  @HttpCode(201)
  async attachDocument(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("documentId") documentId: string,
  ) {
    const requestId = resolveRequestId(request);
    const result = await this.files.attachDocument(this.context(request), id, documentId);
    if (result.status === "NOT_FOUND") throw notFound(requestId);
    if (result.status === "CONFLICT")
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Document already attached",
        detail: "The document is already attached to this file.",
        requestId,
      });
    return { status: "OK" };
  }
  @Delete(":id/attachments/:documentId")
  @RequirePermission("enforcement.manage")
  @HttpCode(204)
  async detachDocument(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("documentId") documentId: string,
  ) {
    const result = await this.files.detachDocument(this.context(request), id, documentId);
    if (result.status === "NOT_FOUND") throw notFound(resolveRequestId(request));
  }
}

function outcome(result: Awaited<ReturnType<EnforcementFileService["create"]>>, requestId: string) {
  if (result.status === "OK") return result.file;
  if (result.status === "INVALID_STATUS")
    throw new ProblemDetailsException({
      status: 409,
      code: "CONFLICT",
      title: "Invalid status transition",
      detail: "The enforcement file is not in the state required for this action.",
      requestId,
    });
  if (result.status === "INVALID_REFERENCE")
    throw new ProblemDetailsException({
      status: 422,
      code: "VALIDATION_FAILED",
      title: "Invalid reference",
      detail: "One or more linked records are not valid for this dossier.",
      requestId,
    });
  throw notFound(requestId);
}
function invalid(requestId: string, issues: Array<{ path: PropertyKey[] }>) {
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
function notFound(requestId: string) {
  return new ProblemDetailsException({
    status: 404,
    code: "RESOURCE_NOT_FOUND",
    title: "Not found",
    detail: "The requested resource was not found.",
    requestId,
  });
}
