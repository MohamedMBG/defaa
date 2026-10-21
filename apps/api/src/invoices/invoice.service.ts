import {
  type AuthzSubject,
  type InvoiceCreate,
  type InvoiceListQuery,
  type InvoiceUpdate,
  type InvoiceCancel,
  type InvoiceSummary,
  hasPermission,
} from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";
import { type InvoicePdfData } from "./invoice-pdf.js";

/**
 * الأتعاب — invoices, tenant-scoped and gated per dossier.
 *
 * Two gates, always in this order (AGENTS.md §2):
 *
 * 1. the functional permission (`invoice.view` / `invoice.manage`), checked by
 *    the guard on the route;
 * 2. access to the invoice's DOSSIER, resolved here through
 *    {@link DossierAccessResolver}. An invoice belongs to exactly one file, so a
 *    file the caller may not open has no visible invoices: absent from every
 *    list, absent from `total`, and every by-id operation on one answers
 *    exactly as a nonexistent invoice does. An explicit deny wins over the
 *    role preset, an assignment, and the access mode, because that is what
 *    `canAccessDossier` decides.
 */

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

export type ListDossierInvoicesOutcome =
  | { status: "OK"; page: InvoicePage }
  | { status: "DOSSIER_NOT_FOUND" };

const INVOICE_SELECT = {
  id: true,
  dossierId: true,
  invoiceNumber: true,
  amount: true,
  vatEnabled: true,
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

function calculateVat(amount: number, vatEnabled: boolean): number {
  return vatEnabled ? Math.round(amount * 0.2 * 100) / 100 : 0;
}

function toInvoiceSummary(invoice: InvoiceWithPayments): InvoiceSummary {
  const amount = Number(invoice.amount);
  const vatAmount = calculateVat(amount, invoice.vatEnabled);
  const totalAmount = amount + vatAmount;
  const paidAmount = calculatePaidAmount(invoice.payments);
  const remainingBalance = totalAmount - paidAmount;

  return {
    id: invoice.id,
    dossierId: invoice.dossierId,
    invoiceNumber: invoice.invoiceNumber,
    amount,
    vatEnabled: invoice.vatEnabled,
    vatAmount,
    totalAmount,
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
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  /**
   * True when the invoice exists in the caller's cabinet AND sits on a dossier
   * they may open. Every by-id write asks this first, so a denied file's
   * invoice and a nonexistent invoice take the same path to the same 404.
   */
  private async canReachInvoice(
    tx: Prisma.TransactionClient,
    context: InvoiceContext,
    invoiceId: string,
  ): Promise<boolean> {
    const invoice = await tx.invoice.findFirst({
      where: { id: invoiceId },
      select: { dossierId: true },
    });
    if (!invoice) return false;
    return this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      invoice.dossierId,
    );
  }

  async create(
    context: InvoiceContext,
    dossierId: string,
    input: InvoiceCreate,
  ): Promise<CreateInvoiceOutcome> {
    try {
      const created = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        // Access first: a file the caller may not open must answer exactly as
        // a missing one, before its archived state can disclose that it exists.
        const canAccess = await this.dossierAccess.canAccess(
          tx,
          context.actorSubject,
          context.actorMembershipId,
          dossierId,
        );
        if (!canAccess) return { status: "DOSSIER_NOT_FOUND" } as const;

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
            vatEnabled: input.vatEnabled,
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
    if (input.vatEnabled !== undefined) updateData.vatEnabled = input.vatEnabled;
    if (input.issuedAt !== undefined) updateData.issuedAt = input.issuedAt;
    if (input.notes !== undefined) updateData.notes = input.notes;

    updateData.updatedBy = context.actorUserId;

    try {
      const invoice = await this.prisma.withTenant(context.cabinetId, async (tx) => {
        if (!(await this.canReachInvoice(tx, context, invoiceId))) return null;
        return tx.invoice.update({
          where: { id: invoiceId },
          data: updateData,
          select: INVOICE_SELECT,
        });
      });
      if (!invoice) return { status: "NOT_FOUND" };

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
        if (!(await this.canReachInvoice(tx, context, invoiceId))) return null;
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
      if (!invoice) return { status: "NOT_FOUND" };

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
        if (!(await this.canReachInvoice(tx, context, invoiceId))) return null;
        return tx.invoice.update({
          where: { id: invoiceId },
          data: {
            status: "CANCELLED",
            updatedBy: context.actorUserId,
          },
          select: INVOICE_SELECT,
        });
      });
      if (!invoice) return { status: "NOT_FOUND" };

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
      const found = await tx.invoice.findFirst({
        where: { id: invoiceId },
        select: INVOICE_SELECT,
      });
      if (!found) return null;
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        found.dossierId,
      );
      return canAccess ? found : null;
    });

    return invoice ? toInvoiceSummary(invoice) : null;
  }

  async download(context: InvoiceContext, invoiceId: string): Promise<InvoicePdfData | null> {
    const record = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId },
        select: {
          ...INVOICE_SELECT,
          cabinet: { select: { name: true } },
          dossier: {
            select: {
              caseParties: {
                where: { isFirmClient: true, deletedAt: null },
                take: 1,
                select: { party: { select: { displayName: true } } },
              },
            },
          },
        },
      });
      if (!invoice) return null;
      // An export is a disclosure like any read: a denied file's invoice is
      // missing here, and no download is audited for it.
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        invoice.dossierId,
      );
      return canAccess ? invoice : null;
    });
    if (!record) return null;

    // Users are global identities and have no cabinet RLS policy. Looking up
    // the authenticated actor inside `withTenant` runs it as `dossier_app`,
    // which correctly rejects that global-table access and used to turn every
    // PDF export into a 500 response.
    const lawyer = await this.prisma.user.findUnique({
      where: { id: context.actorUserId },
      select: { displayName: true },
    });
    const invoice = toInvoiceSummary(record);
    await this.audit.record({
      cabinetId: context.cabinetId,
      actorUserId: context.actorUserId,
      action: "invoice.download",
      metadata: { invoiceId },
      requestId: context.requestId,
    });
    return {
      ...invoice,
      businessName: record.cabinet.name,
      lawyerName: lawyer?.displayName ?? "-",
      clientName: record.dossier.caseParties[0]?.party.displayName ?? "-",
    };
  }

  /**
   * Paginated invoice list, narrowed to the files the caller may open BEFORE
   * the page is fetched, so `total` never counts an invoice on a denied file.
   * A `dossierId` filter naming a file the caller cannot open yields an empty
   * page, exactly as a filter naming a nonexistent file does.
   */
  async list(context: InvoiceContext, query: InvoiceListQuery): Promise<InvoicePage> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const dossierIds = query.dossierId
        ? await this.oneVisibleDossier(tx, context, query.dossierId)
        : await this.dossierAccess.accessibleDossierIdsForCabinet(
            tx,
            context.actorSubject,
            context.actorMembershipId,
          );
      return this.queryPage(tx, query, dossierIds);
    });
  }

  /**
   * The invoices of ONE dossier, for the file's المصاريف والأتعاب tab. The
   * caller named the file, so an unreachable one is reported as missing rather
   * than as an empty tab — the same answer a nonexistent file gets.
   */
  async listForDossier(
    context: InvoiceContext,
    dossierId: string,
    query: InvoiceListQuery,
  ): Promise<ListDossierInvoicesOutcome> {
    return this.prisma.withTenant(context.cabinetId, async (tx) => {
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        dossierId,
      );
      if (!canAccess) return { status: "DOSSIER_NOT_FOUND" } as const;
      return { status: "OK", page: await this.queryPage(tx, query, [dossierId]) } as const;
    });
  }

  private async oneVisibleDossier(
    tx: Prisma.TransactionClient,
    context: InvoiceContext,
    dossierId: string,
  ): Promise<string[]> {
    const canAccess = await this.dossierAccess.canAccess(
      tx,
      context.actorSubject,
      context.actorMembershipId,
      dossierId,
    );
    return canAccess ? [dossierId] : [];
  }

  private async queryPage(
    tx: Prisma.TransactionClient,
    query: InvoiceListQuery,
    dossierIds: readonly string[],
  ): Promise<InvoicePage> {
    if (dossierIds.length === 0) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }

    const filters: Prisma.InvoiceWhereInput[] = [{ dossierId: { in: [...dossierIds] } }];
    if (query.status) filters.push({ status: query.status });
    // Inclusive lower bound, exclusive upper bound, as the contract defines.
    if (query.from) filters.push({ issuedAt: { gte: query.from } });
    if (query.to) filters.push({ issuedAt: { lt: query.to } });
    const where: Prisma.InvoiceWhereInput = { AND: filters };

    const [total, invoices] = await Promise.all([
      tx.invoice.count({ where }),
      tx.invoice.findMany({
        where,
        select: INVOICE_SELECT,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ issuedAt: "desc" }, { id: "asc" }],
      }),
    ]);

    return {
      items: invoices.map(toInvoiceSummary),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
}
