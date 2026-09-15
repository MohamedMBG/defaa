import {
  proceduralDocumentCategorySchema,
  proceduralDocumentGenerateSchema,
  proceduralDocumentListQuerySchema,
  proceduralDocumentPrepareSchema,
  proceduralDocumentUpdateSchema,
  type ProceduralDocumentPreparation,
  type ValidationIssue,
} from "@defaa/contracts";
import {
  Body,
  Controller,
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
  ProceduralDocumentService,
  type ProceduralContextInput,
} from "./procedural-document.service.js";

function validationFailed(requestId: string, issues: ValidationIssue[]): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail: "One or more fields are invalid.",
    requestId,
    errors: issues.map((issue) => ({
      field: issue.field ?? "",
      code: issue.code,
      messageKey: "validation.invalid",
    })),
  });
}

function invalidInput(requestId: string, issues: readonly { path: PropertyKey[]; code: string }[]) {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail: "One or more fields are invalid.",
    requestId,
    errors: issues.map((issue) => ({
      field: issue.path.map(String).join("."),
      code: issue.code,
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

function conflict(requestId: string, detail: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Conflict",
    detail,
    requestId,
  });
}

@Controller("procedural-documents")
export class ProceduralDocumentController {
  constructor(private readonly documents: ProceduralDocumentService) {}

  private context(request: TenantRequest): ProceduralContextInput {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("templates")
  @RequirePermission("procedural_document.view")
  async listTemplates(@Req() request: TenantRequest, @Query("category") category?: string) {
    const requestId = resolveRequestId(request);
    const parsed = category ? proceduralDocumentCategorySchema.safeParse(category) : null;
    if (parsed && !parsed.success) throw invalidInput(requestId, parsed.error.issues);
    return this.documents.listTemplates(this.context(request), parsed?.data);
  }

  @Post("prepare")
  @RequirePermission("procedural_document.view")
  @HttpCode(200)
  async prepare(@Req() request: TenantRequest, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = proceduralDocumentPrepareSchema.safeParse(body);
    if (!parsed.success) throw invalidInput(requestId, parsed.error.issues);
    const result = await this.documents.prepare(this.context(request), parsed.data);
    if (result.status === "NOT_FOUND") throw notFound(requestId);
    if (result.status === "UNKNOWN_TEMPLATE") throw notFound(requestId);
    return result.preparation;
  }

  @Get()
  @RequirePermission("procedural_document.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = proceduralDocumentListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw invalidInput(requestId, parsed.error.issues);
    return this.documents.list(this.context(request), parsed.data);
  }

  @Get(":id")
  @RequirePermission("procedural_document.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string) {
    const result = await this.documents.findById(this.context(request), id);
    if (!result) throw notFound(resolveRequestId(request));
    return result;
  }

  @Post()
  @RequirePermission("procedural_document.create")
  async generate(@Req() request: TenantRequest, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = proceduralDocumentGenerateSchema.safeParse(body);
    if (!parsed.success) throw invalidInput(requestId, parsed.error.issues);
    const result = await this.documents.generate(this.context(request), parsed.data);
    if (result.status === "NOT_FOUND" || result.status === "UNKNOWN_TEMPLATE")
      throw notFound(requestId);
    if (result.status === "BLOCKED")
      throw validationFailed(requestId, preparationIssues(result.preparation));
    if (result.status === "UNACKNOWLEDGED_WARNINGS") {
      throw conflict(requestId, "The request contains warnings that require confirmation.");
    }
    return result;
  }

  @Patch(":id")
  @RequirePermission("procedural_document.update")
  async update(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    const parsed = proceduralDocumentUpdateSchema.safeParse(body);
    if (!parsed.success) throw invalidInput(requestId, parsed.error.issues);
    const result = await this.documents.update(this.context(request), id, parsed.data);
    if (result.status === "NOT_FOUND") throw notFound(requestId);
    if (result.status === "INVALID_STATUS") {
      throw conflict(requestId, "Only a draft procedural document can be edited.");
    }
    return result.document;
  }

  @Post(":id/approve")
  @RequirePermission("procedural_document.finalize")
  @HttpCode(200)
  async approve(@Req() request: TenantRequest, @Param("id") id: string) {
    const requestId = resolveRequestId(request);
    const result = await this.documents.approve(this.context(request), id);
    if (result.status === "NOT_FOUND") throw notFound(requestId);
    if (result.status === "INVALID_STATUS") {
      throw conflict(requestId, "Only a draft procedural document can be approved.");
    }
    return result.document;
  }

  @Get(":id/pdf")
  @RequirePermission("procedural_document.export")
  async downloadPdf(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const rendered = await this.documents.renderPdf(this.context(request), id);
    if (!rendered) throw notFound(resolveRequestId(request));
    const filename = downloadFilename(rendered.row.titleAr, id, "pdf", rendered.row.sourceSnapshot);
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Length", String(rendered.bytes.byteLength));
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader(
      "Content-Disposition",
      contentDisposition(filename, "procedural-document.pdf"),
    );
    response.end(rendered.bytes);
  }

  @Get(":id/docx")
  @RequirePermission("procedural_document.export")
  async downloadDocx(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const rendered = await this.documents.renderDocx(this.context(request), id);
    if (!rendered) throw notFound(resolveRequestId(request));
    const filename = downloadFilename(
      rendered.row.titleAr,
      id,
      "docx",
      rendered.row.sourceSnapshot,
    );
    response.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    response.setHeader("Content-Length", String(rendered.bytes.byteLength));
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader(
      "Content-Disposition",
      contentDisposition(filename, "procedural-document.docx"),
    );
    response.end(rendered.bytes);
  }
}

function preparationIssues(preparation: ProceduralDocumentPreparation): ValidationIssue[] {
  return preparation.perParty.flatMap((entry) => entry.issues);
}

function downloadFilename(
  title: string,
  id: string,
  extension: string,
  snapshot?: unknown,
): string {
  const safeTitle = title
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} _-]/gu, " ")
    .trim()
    .replace(/[ _]+/gu, "-")
    .replace(/-+/gu, "-")
    .slice(0, 80);
  const reference = snapshotReference(snapshot);
  const safeReference = reference
    ?.normalize("NFKC")
    .replace(/[^\p{L}\p{N} _-]/gu, "-")
    .trim()
    .replace(/[ _]+/gu, "-")
    .replace(/-+/gu, "-")
    .slice(0, 60);
  return `${safeTitle || "وثيقة-إجرائية"}-${safeReference || id.slice(0, 8)}.${extension}`;
}

function snapshotReference(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null;
  const fields = (snapshot as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return null;
  for (const key of ["dossierCourtReference", "dossierInternalReference"]) {
    for (const candidate of fields) {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
      const field = candidate as { key?: unknown; value?: unknown };
      if (field.key !== key || typeof field.value !== "string") continue;
      const value = field.value.trim();
      if (value) return value;
    }
  }
  return null;
}

function contentDisposition(filename: string, fallback: string): string {
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
