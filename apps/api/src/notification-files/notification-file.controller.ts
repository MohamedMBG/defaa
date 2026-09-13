import {
  notificationFileCreateSchema,
  notificationFileListQuerySchema,
  notificationFileUpdateSchema,
  notificationStepUpdateSchema,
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
import {
  NotificationFileService,
  type NotificationFileContext,
} from "./notification-file.service.js";
import { AuditService } from "../audit/audit.service.js";
import { renderWorkflowPdf, renderWorkflowWord } from "../workflow-export.js";

@Controller("notification-files")
export class NotificationFileController {
  constructor(
    private readonly files: NotificationFileService,
    private readonly audit: AuditService,
  ) {}

  private context(request: TenantRequest): NotificationFileContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get()
  @RequirePermission("notification_file.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = notificationFileListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return this.files.list(this.context(request), parsed.data);
  }

  @Get(":id")
  @RequirePermission("notification_file.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string) {
    const file = await this.files.findById(this.context(request), id);
    if (!file) throw notFound(resolveRequestId(request));
    return file;
  }

  @Get(":id/pdf")
  @RequirePermission("notification_file.view")
  async downloadPdf(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ) {
    const context = this.context(request);
    const file = await this.files.findById(context, id);
    if (!file) throw notFound(resolveRequestId(request));
    const bytes = await renderWorkflowPdf({
      title: "ملف التبليغ",
      clientName: file.clientName,
      otherPartyLabel: "الطرف المراد تبليغه",
      otherPartyName: file.partyToNotifyName,
      court: file.court,
      subject: file.subject,
      referenceLabel: "المعرف",
      reference: file.id,
      dateLabel: "تاريخ الإنشاء",
      date: new Date(),
      steps: file.steps,
    });
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "notification_file.exported_pdf",
      requestId: context.requestId,
      metadata: { notificationFileId: id, dossierId: file.dossierId },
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
  @RequirePermission("notification_file.view")
  async downloadWord(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ) {
    const context = this.context(request);
    const file = await this.files.findById(context, id);
    if (!file) throw notFound(resolveRequestId(request));
    const bytes = renderWorkflowWord({
      title: "ملف التبليغ",
      clientName: file.clientName,
      otherPartyLabel: "الطرف المراد تبليغه",
      otherPartyName: file.partyToNotifyName,
      court: file.court,
      subject: file.subject,
      referenceLabel: "المعرف",
      reference: file.id,
      dateLabel: "تاريخ الإنشاء",
      date: new Date(),
      steps: file.steps,
    });
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "notification_file.exported_word",
      requestId: context.requestId,
      metadata: { notificationFileId: id, dossierId: file.dossierId },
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
  @RequirePermission("notification_file.manage")
  async create(@Req() request: TenantRequest, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = notificationFileCreateSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return outcome(await this.files.create(this.context(request), parsed.data), requestId);
  }

  @Patch(":id")
  @RequirePermission("notification_file.manage")
  async update(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = notificationFileUpdateSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    return outcome(await this.files.update(this.context(request), id, parsed.data), requestId);
  }

  @Patch(":id/steps/:stepId")
  @RequirePermission("notification_file.manage")
  @HttpCode(200)
  async updateStep(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("stepId") stepId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);
    const parsed = notificationStepUpdateSchema.safeParse(body);
    if (!parsed.success) throw invalid(requestId, parsed.error.issues);
    const result = await this.files.updateStep(this.context(request), id, stepId, parsed.data);
    if (result.status === "NOT_FOUND") throw notFound(requestId);
    return result;
  }

  @Post(":id/attachments/:documentId")
  @RequirePermission("notification_file.manage")
  @HttpCode(201)
  async attachDocument(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Param("documentId") documentId: string,
  ) {
    const result = await this.files.attachDocument(this.context(request), id, documentId);
    if (result.status === "NOT_FOUND") throw notFound(resolveRequestId(request));
    if (result.status === "CONFLICT")
      throw new ProblemDetailsException({
        status: 409,
        code: "CONFLICT",
        title: "Document already attached",
        detail: "The document is already attached to this file.",
        requestId: resolveRequestId(request),
      });
    return { status: "OK" };
  }

  @Delete(":id/attachments/:documentId")
  @RequirePermission("notification_file.manage")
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

function outcome(
  result: Awaited<ReturnType<NotificationFileService["create"]>>,
  requestId: string,
) {
  if (result.status === "OK") return result.file;
  if (result.status === "INVALID_STATUS") {
    throw new ProblemDetailsException({
      status: 409,
      code: "CONFLICT",
      title: "Invalid status transition",
      detail: `The notification file is currently ${result.current}.`,
      requestId,
    });
  }
  if (result.status === "INVALID_REFERENCE") {
    throw new ProblemDetailsException({
      status: 422,
      code: "VALIDATION_FAILED",
      title: "Invalid reference",
      detail: "One or more linked records are not valid for this dossier.",
      requestId,
    });
  }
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
