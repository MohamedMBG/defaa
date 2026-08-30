import {
  type AuthzSubject,
  type InvoiceCreate,
  type InvoiceListQuery,
  type InvoiceUpdate,
  type InvoiceCancel,
  type InvoiceSummary,
  hasPermission,
} from "@dossier-calm/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { PrismaService } from "../prisma.service.js";

export interface InvoiceContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface InvoicePage {
  items: InvoiceSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export type CreateInvoiceOutcome =
  | { status: "OK"; invoice: InvoiceSummary }
  | { status: "DOSSIER_NOT_FOUND" }
  | { status: "DOSSIER_ARCHIVED" }
  | { status: "CONFLICT" };

export type UpdateInvoiceOutcome =
  | { status: "OK"; invoice: InvoiceSummary }
  | { status: "NOT_FOUND" }
  | { status: "CONFLICT" };

export type IssueInvoiceOutcome =
  | { status: "OK"; invoice: InvoiceSummary }
  | { status: "NOT_FOUND" };

export type CancelInvoiceOutcome =
  | { status: "OK"; invoice: InvoiceSummary }
  | { status: "NOT_FOUND" };

const INVOICE_SELECT = {
  id: true,
  dossierId: true,
  invoiceNumber: true,
  amount: true,
  status: true,
  issuedAt: true,
  notes: true,
  payments: {
    select: {
      amount: true,
    },
  },
} satisfies Prisma.InvoiceSelect;
type InvoiceWithPayments = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_SELECT }>;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function calculatePaidAmount(payments: Array<{ amount: Prisma.Decimal }>): number {
  return payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
}

function toInvoiceSummary(invoice: InvoiceWithPayments): InvoiceSummary {
  const amount = Number(invoice.amount);
  const paidAmount = calculatePaidAmount(invoice.payments);
  const remainingBalance = amount - paidAmount;

  return {
    id: invoice.id,
    dossierId: invoice.dossierId,
    invoiceNumber: invoice.invoiceNumber,
    amount,
    paidAmount,
    remainingBalance,
    status: invoice.status,
    issuedAt: invoice.issuedAt ?? undefined,
    notes: invoice.notes ?? undefined,
  };
}

@Injectable()
export class InvoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(
    context: InvoiceContext,
    dossierId: string,
    input: InvoiceCreate,
  ): Promise<CreateInvoiceOutcome> {
    try {
      const created = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        // Check that the dossier exists and is not archived
        const dossier = await tx.dossier.findFirst({
          where: { id: dossierId },
          select: { archivedAt: true },
        });
        if (!dossier) return { status: "DOSSIER_NOT_FOUND" } as const;
        if (dossier.archivedAt) return { status: "DOSSIER_ARCHIVED" } as const;

        const cabinet = await tx.cabinet.update({
          where: { id: context.cabinetId },
          data: { invoiceNumberSequence: { increment: 1 } },
          select: { invoiceNumberSequence: true },
        });
        const year = (input.issuedAt ?? new Date()).getUTCFullYear();
        const invoiceNumber = `INV-${year}-${String(cabinet.invoiceNumberSequence).padStart(4, "0")}`;

        const invoice = await tx.invoice.create({
          data: {
            cabinetId: context.cabinetId,
            dossierId,
            invoiceNumber,
            amount: new Prisma.Decimal(input.amount),
            issuedAt: input.issuedAt,
            notes: input.notes,
            createdBy: context.actorUserId,
            updatedBy: context.actorUserId,
          },
          select: INVOICE_SELECT,
        });

        await this.audit.record({
          cabinetId: context.cabinetId,
          actorUserId: context.actorUserId,
          action: "invoice.create",
          metadata: {
            invoiceId: invoice.id,
            dossierId,
            amount: input.amount,
          },
          requestId: context.requestId,
        });

        return { status: "OK", invoice: toInvoiceSummary(invoice) } as const;
      });

      if (created.status !== "OK") return created;
      return created;
    } catch (error) {
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }
  }

  async update(
    context: InvoiceContext,
    invoiceId: string,
    input: InvoiceUpdate,
  ): Promise<UpdateInvoiceOutcome> {
    const updateData: Prisma.InvoiceUpdateInput = {};

    if (input.amount !== undefined) updateData.amount = new Prisma.Decimal(input.amount);
    if (input.issuedAt !== undefined) updateData.issuedAt = input.issuedAt;
    if (input.notes !== undefined) updateData.notes = input.notes;

    updateData.updatedBy = context.actorUserId;

    try {
      const invoice = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        return tx.invoice.update({
          where: { id: invoiceId },
          data: updateData,
          select: INVOICE_SELECT,
        });
      });

      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "invoice.update",
        metadata: { invoiceId },
        requestId: context.requestId,
      });

      return { status: "OK", invoice: toInvoiceSummary(invoice) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        return { status: "NOT_FOUND" };
      }
      if (isUniqueViolation(error)) return { status: "CONFLICT" };
      throw error;
    }
  }

  async issue(context: InvoiceContext, invoiceId: string): Promise<IssueInvoiceOutcome> {
    try {
      const invoice = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        return tx.invoice.update({
          where: { id: invoiceId },
          data: {
            status: "ISSUED",
            issuedAt: new Date(),
            updatedBy: context.actorUserId,
          },
          select: INVOICE_SELECT,
        });
      });

      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "invoice.issue",
        metadata: { invoiceId },
        requestId: context.requestId,
      });

      return { status: "OK", invoice: toInvoiceSummary(invoice) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        return { status: "NOT_FOUND" };
      }
      throw error;
    }
  }

  async cancel(
    context: InvoiceContext,
    invoiceId: string,
    input: InvoiceCancel,
  ): Promise<CancelInvoiceOutcome> {
    try {
      const invoice = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        return tx.invoice.update({
          where: { id: invoiceId },
          data: {
            status: "CANCELLED",
            updatedBy: context.actorUserId,
          },
          select: INVOICE_SELECT,
        });
      });

      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "invoice.cancel",
        metadata: { invoiceId, reason: input.reason },
        requestId: context.requestId,
      });

      return { status: "OK", invoice: toInvoiceSummary(invoice) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        return { status: "NOT_FOUND" };
      }
      throw error;
    }
  }

  async findById(context: InvoiceContext, invoiceId: string): Promise<InvoiceSummary | null> {
    const invoice = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      return tx.invoice.findFirst({
        where: { id: invoiceId },
        select: INVOICE_SELECT,
      });
    });

    return invoice ? toInvoiceSummary(invoice) : null;
  }

  async download(context: InvoiceContext, invoiceId: string): Promise<InvoiceSummary | null> {
    const invoice = await this.findById(context, invoiceId);
    if (!invoice) return null;
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "invoice.download",
      metadata: { invoiceId },
      requestId: context.requestId,
    });
    return invoice;
  }

  async list(context: InvoiceContext, query: InvoiceListQuery): Promise<InvoicePage> {
    const where: Prisma.InvoiceWhereInput = {};

    if (query.dossierId) where.dossierId = query.dossierId;
    if (query.status) where.status = query.status;

    if (query.from || query.to) {
      where.issuedAt = {};
      if (query.from) where.issuedAt = { gte: query.from };
      if (query.to) where.issuedAt = { ...(where.issuedAt as any), lt: query.to };
    }

    const [total, invoices] = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const count = await tx.invoice.count({ where });
      const items = await tx.invoice.findMany({
        where,
        select: INVOICE_SELECT,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: { issuedAt: "desc" },
      });
      return [count, items];
    });

    return {
      items: invoices.map(toInvoiceSummary),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
}
