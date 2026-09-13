import {
  DOCUMENT_MAX_SIZE_BYTES,
  DOCUMENT_MAX_SIZE_MB,
  documentListQuerySchema,
  documentRenameSchema,
  documentStatusUpdateSchema,
  documentUploadSchema,
  type DocumentValidationIssue,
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
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";

import { RequirePermission } from "../permissions.guard.js";
import { ProblemDetailsException } from "../problem-details.js";
import { resolveRequestId, type TenantRequest } from "../request-context.js";
import { resolveContentType } from "./content-type.js";
import {
  DocumentService,
  type DocumentContext,
  type DocumentPage,
  type DocumentSummary,
} from "./document.service.js";

/** What multer hands back for the single `file` part. */
interface MultipartFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

function validationFailed(
  requestId: string,
  issues: DocumentValidationIssue[],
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

function invalidFile(
  requestId: string,
  code: string,
  messageKey: string,
  detail: string,
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 422,
    code: "VALIDATION_FAILED",
    title: "Validation failed",
    detail,
    requestId,
    errors: [{ field: "file", code, messageKey }],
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

function internalNotPermitted(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 403,
    code: "AUTHORIZATION_DENIED",
    title: "Authorization denied",
    detail: "Marking a document internal requires document.view_internal.",
    requestId,
    errors: [
      {
        field: "isInternal",
        code: "PERMISSION_REQUIRED",
        messageKey: "document.error.internalNotPermitted",
      },
    ],
  });
}

/**
 * Object storage is optional configuration, so an unconfigured deployment must
 * say so plainly rather than fail deep inside the S3 client with a stack trace
 * that reads like a bug in the application.
 */
function storageUnavailable(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 503,
    code: "SERVICE_UNAVAILABLE",
    title: "Document storage unavailable",
    detail:
      "Object storage is not configured. Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.",
    requestId,
  });
}

function malwareUnavailable(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 503,
    code: "SERVICE_UNAVAILABLE",
    title: "Document security scanner unavailable",
    detail: "The malware scanner is unavailable. The document was not stored.",
    requestId,
  });
}

function invalidTransition(requestId: string): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Invalid document transition",
    detail: "The document is not in the state required for this action.",
    requestId,
  });
}

@Controller()
export class DocumentController {
  constructor(private readonly documents: DocumentService) {}

  private context(request: TenantRequest): DocumentContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("documents")
  @RequirePermission("document.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<DocumentPage> {
    const parsed = documentListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(resolveRequestId(request), parsed.error.issues);
    return this.documents.list(this.context(request), parsed.data);
  }

  @Get("documents/:id")
  @RequirePermission("document.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string): Promise<DocumentSummary> {
    const document = await this.documents.findById(this.context(request), id);
    if (!document) throw notFound(resolveRequestId(request));
    return document;
  }

  /**
   * Streams a document's bytes back.
   *
   * `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` are
   * both required, not cosmetic: files here arrive from opposing parties and
   * clients, and rendering one inline would run it in the application's own
   * origin.
   */
  @Get("documents/:id/content")
  @RequirePermission("document.download")
  async download(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const requestId = resolveRequestId(request);
    if (!this.documents.storageEnabled) throw storageUnavailable(requestId);

    const content = await this.documents.download(this.context(request), id);
    if (!content) throw notFound(requestId);

    response.setHeader("Content-Type", content.document.contentType);
    response.setHeader("Content-Length", String(content.bytes.byteLength));
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(content.document.name)}`,
    );
    response.end(content.bytes);
  }

  @Get("dossiers/:dossierId/documents")
  @RequirePermission("document.view")
  async listForDossier(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Query() query: unknown,
  ): Promise<DocumentPage> {
    const requestId = resolveRequestId(request);
    const parsed = documentListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.documents.listForDossier(
      this.context(request),
      dossierId,
      parsed.data,
    );
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    return outcome.page;
  }

  @Post("dossiers/:dossierId/documents")
  @RequirePermission("document.upload")
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor("file", {
      // In memory, deliberately: a temp file on the API host would be a second
      // copy of client material outside the storage the retention policy covers.
      limits: { fileSize: DOCUMENT_MAX_SIZE_BYTES, files: 1 },
    }),
  )
  async upload(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Body() body: unknown,
    @UploadedFile() file: MultipartFile | undefined,
  ): Promise<DocumentSummary> {
    const requestId = resolveRequestId(request);
    if (!this.documents.storageEnabled) throw storageUnavailable(requestId);

    if (!file || file.buffer.byteLength === 0) {
      throw invalidFile(
        requestId,
        "REQUIRED",
        "document.error.fileRequired",
        "A file is required.",
      );
    }
    if (file.buffer.byteLength > DOCUMENT_MAX_SIZE_BYTES) {
      throw invalidFile(
        requestId,
        "TOO_LARGE",
        "document.error.fileTooLarge",
        `A document may not exceed ${DOCUMENT_MAX_SIZE_MB} MB.`,
      );
    }

    const contentType = resolveContentType(file.buffer, file.mimetype);
    if (!contentType) {
      throw invalidFile(
        requestId,
        "UNSUPPORTED_TYPE",
        "document.error.fileType",
        "Only PDF, Word, JPEG, and PNG documents are accepted.",
      );
    }

    const parsed = documentUploadSchema.safeParse(body ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.documents.upload(this.context(request), dossierId, parsed.data, {
      originalName: file.originalname,
      contentType,
      bytes: file.buffer,
    });
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "INTERNAL_NOT_PERMITTED") throw internalNotPermitted(requestId);
    if (outcome.status === "MALWARE_DETECTED") {
      throw invalidFile(
        requestId,
        "MALWARE_DETECTED",
        "document.error.malware",
        "The document was rejected by the malware scanner.",
      );
    }
    if (outcome.status === "SCANNER_UNAVAILABLE") throw malwareUnavailable(requestId);
    return outcome.document;
  }

  @Patch("documents/:id")
  @RequirePermission("document.upload")
  async update(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Body() body: unknown,
  ): Promise<DocumentSummary> {
    const requestId = resolveRequestId(request);
    const parsed = documentRenameSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.documents.update(this.context(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "INTERNAL_NOT_PERMITTED") throw internalNotPermitted(requestId);
    return outcome.document;
  }

  @Post("documents/:id/review")
  @RequirePermission("document.review")
  async review(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.transition(request, id, body, "REVIEWED", "document.review");
  }

  @Post("documents/:id/approve")
  @RequirePermission("document.approve")
  async approve(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.transition(request, id, body, "APPROVED", "document.approve");
  }

  @Post("documents/:id/submit")
  @RequirePermission("document.submit")
  async submit(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.transition(request, id, body, "SUBMITTED", "document.submit");
  }

  private async transition(
    request: TenantRequest,
    id: string,
    body: unknown,
    next: "REVIEWED" | "APPROVED" | "SUBMITTED",
    permission: "document.review" | "document.approve" | "document.submit",
  ): Promise<DocumentSummary> {
    const requestId = resolveRequestId(request);
    const parsed = documentStatusUpdateSchema.safeParse(body ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);
    const outcome = await this.documents.transition(
      this.context(request),
      id,
      next,
      permission,
      parsed.data,
    );
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "INVALID_TRANSITION") throw invalidTransition(requestId);
    return outcome.document;
  }

  /**
   * Hides a document. Soft, like archiving a dossier: the row and the stored
   * object both survive, because a firm may still have to produce the filing.
   * Idempotent — removing an already-removed document answers 404, since it is
   * no longer visible to the caller.
   */
  @Delete("documents/:id")
  @RequirePermission("document.upload")
  @HttpCode(204)
  async remove(@Req() request: TenantRequest, @Param("id") id: string): Promise<void> {
    const outcome = await this.documents.remove(this.context(request), id);
    if (outcome.status === "NOT_FOUND") throw notFound(resolveRequestId(request));
  }
}
