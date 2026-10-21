import {
  invoiceCancelSchema,
  invoiceCreateSchema,
  invoiceIssueSchema,
  invoiceListQuerySchema,
  invoiceUpdateSchema,
  paymentCreateSchema,
  type PaymentValidationIssue,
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
import { InvoiceService, type InvoiceContext, type InvoicePage } from "./invoice.service.js";
import { PaymentService, type PaymentContext, type PaymentRecord } from "./payment.service.js";
import { renderInvoicePdf } from "./invoice-pdf.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validationFailed(
  requestId: string,
  issues: PaymentValidationIssue[],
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

function invalidField(
  requestId: string,
  field: string,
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
    errors: [{ field, code, messageKey }],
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

function conflict(
  requestId: string,
  code: string,
  messageKey: string,
  detail: string,
): ProblemDetailsException {
  return new ProblemDetailsException({
    status: 409,
    code: "CONFLICT",
    title: "Conflict",
    detail,
    requestId,
    errors: [{ field: "invoice", code, messageKey }],
  });
}

@Controller()
export class InvoiceController {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly payments: PaymentService,
  ) {}

  private invoiceContext(request: TenantRequest): InvoiceContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  private paymentContext(request: TenantRequest): PaymentContext {
    return {
      cabinetId: request.cabinetId as string,
      actorUserId: request.userId as string,
      actorMembershipId: request.membershipId as string,
      actorSubject: request.authzSubject!,
      requestId: resolveRequestId(request),
    };
  }

  @Get("invoices")
  @RequirePermission("invoice.view")
  async list(@Req() request: TenantRequest, @Query() query: unknown): Promise<InvoicePage> {
    const requestId = resolveRequestId(request);
    const parsed = invoiceListQuerySchema.safeParse(query ?? {});
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    return this.invoices.list(this.invoiceContext(request), parsed.data);
  }

  @Get("invoices/:id")
  @RequirePermission("invoice.view")
  async findOne(@Req() request: TenantRequest, @Param("id") id: string) {
    const requestId = resolveRequestId(request);
    if (!UUID_PATTERN.test(id)) throw notFound(requestId);
    const invoice = await this.invoices.findById(this.invoiceContext(request), id);
    if (!invoice) throw notFound(requestId);
    return invoice;
  }

  @Get("invoices/:id/pdf")
  @RequirePermission("invoice.view")
  async downloadPdf(
    @Req() request: TenantRequest,
    @Param("id") id: string,
    @Res() response: Response,
  ): Promise<void> {
    const requestId = resolveRequestId(request);
    if (!UUID_PATTERN.test(id)) throw notFound(requestId);
    const invoice = await this.invoices.download(this.invoiceContext(request), id);
    if (!invoice) throw notFound(requestId);
    const bytes = renderInvoicePdf(invoice);
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Length", String(bytes.byteLength));
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(`${invoice.invoiceNumber}.pdf`)}`,
    );
    response.end(bytes);
  }

  @Post("dossiers/:dossierId/invoices")
  @RequirePermission("invoice.manage")
  @HttpCode(201)
  async create(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);

    if (!UUID_PATTERN.test(dossierId)) {
      throw invalidField(
        requestId,
        "dossierId",
        "INVALID",
        "validation.invalid",
        "Invalid dossier ID.",
      );
    }

    const parsed = invoiceCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.invoices.create(
      this.invoiceContext(request),
      dossierId,
      parsed.data,
    );

    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "DOSSIER_ARCHIVED") {
      throw conflict(
        requestId,
        "DOSSIER_ARCHIVED",
        "invoice.error.dossierArchived",
        "Cannot create invoices for an archived dossier.",
      );
    }
    if (outcome.status === "CONFLICT") {
      throw conflict(
        requestId,
        "DUPLICATE_INVOICE_NUMBER",
        "invoice.error.duplicateNumber",
        "Invoice number already exists in this cabinet.",
      );
    }

    return outcome.invoice;
  }

  @Patch("invoices/:id")
  @RequirePermission("invoice.manage")
  async update(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    if (!UUID_PATTERN.test(id)) throw notFound(requestId);
    const parsed = invoiceUpdateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.invoices.update(this.invoiceContext(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "CONFLICT") {
      throw conflict(
        requestId,
        "DUPLICATE_INVOICE_NUMBER",
        "invoice.error.duplicateNumber",
        "Invoice number already exists in this cabinet.",
      );
    }

    return outcome.invoice;
  }

  @Post("invoices/:id/issue")
  @RequirePermission("invoice.manage")
  async issue(@Req() request: TenantRequest, @Param("id") id: string) {
    const requestId = resolveRequestId(request);
    if (!UUID_PATTERN.test(id)) throw notFound(requestId);
    const outcome = await this.invoices.issue(this.invoiceContext(request), id);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    return outcome.invoice;
  }

  @Post("invoices/:id/cancel")
  @RequirePermission("invoice.manage")
  async cancel(@Req() request: TenantRequest, @Param("id") id: string, @Body() body: unknown) {
    const requestId = resolveRequestId(request);
    if (!UUID_PATTERN.test(id)) throw notFound(requestId);
    const parsed = invoiceCancelSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.invoices.cancel(this.invoiceContext(request), id, parsed.data);
    if (outcome.status === "NOT_FOUND") throw notFound(requestId);
    return outcome.invoice;
  }

  @Get("dossiers/:dossierId/invoices")
  @RequirePermission("invoice.view")
  async listForDossier(
    @Req() request: TenantRequest,
    @Param("dossierId") dossierId: string,
    @Query() query: unknown,
  ): Promise<InvoicePage> {
    const requestId = resolveRequestId(request);

    if (!UUID_PATTERN.test(dossierId)) {
      throw invalidField(
        requestId,
        "dossierId",
        "INVALID",
        "validation.invalid",
        "Invalid dossier ID.",
      );
    }

    const queryObject = query && typeof query === "object" ? query : {};
    const parsed = invoiceListQuerySchema.safeParse({ ...queryObject, dossierId });
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    // A file the caller may not open answers exactly as a nonexistent one.
    const outcome = await this.invoices.listForDossier(
      this.invoiceContext(request),
      dossierId,
      parsed.data,
    );
    if (outcome.status === "DOSSIER_NOT_FOUND") throw notFound(requestId);
    return outcome.page;
  }

  @Post("invoices/:invoiceId/payments")
  @RequirePermission("invoice.manage")
  @HttpCode(201)
  async recordPayment(
    @Req() request: TenantRequest,
    @Param("invoiceId") invoiceId: string,
    @Body() body: unknown,
  ) {
    const requestId = resolveRequestId(request);

    if (!UUID_PATTERN.test(invoiceId)) {
      throw invalidField(
        requestId,
        "invoiceId",
        "INVALID",
        "validation.invalid",
        "Invalid invoice ID.",
      );
    }

    const parsed = paymentCreateSchema.safeParse(body);
    if (!parsed.success) throw validationFailed(requestId, parsed.error.issues);

    const outcome = await this.payments.recordPayment(
      this.paymentContext(request),
      invoiceId,
      parsed.data,
    );

    if (outcome.status === "INVOICE_NOT_FOUND") throw notFound(requestId);
    if (outcome.status === "PAYMENT_EXCEEDS_BALANCE") {
      throw invalidField(
        requestId,
        "amount",
        "EXCEEDS_BALANCE",
        "invoice.error.paymentExceedsBalance",
        "Payment amount cannot exceed the remaining balance.",
      );
    }

    return outcome.invoice;
  }

  @Get("invoices/:invoiceId/payments")
  @RequirePermission("invoice.view")
  async getPayments(
    @Req() request: TenantRequest,
    @Param("invoiceId") invoiceId: string,
  ): Promise<PaymentRecord[]> {
    const requestId = resolveRequestId(request);

    if (!UUID_PATTERN.test(invoiceId)) {
      throw invalidField(
        requestId,
        "invoiceId",
        "INVALID",
        "validation.invalid",
        "Invalid invoice ID.",
      );
    }

    // Missing, cross-cabinet, and denied-dossier invoices are all null here.
    const payments = await this.payments.getInvoicePayments(
      this.paymentContext(request),
      invoiceId,
    );
    if (!payments) throw notFound(requestId);
    return payments;
  }
}
