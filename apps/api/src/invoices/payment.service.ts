import { type AuthzSubject, type PaymentCreate, type InvoiceSummary } from "@defaa/contracts";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../audit/audit.service.js";
import { DossierAccessResolver } from "../parties/dossier-access.resolver.js";
import { PrismaService } from "../prisma.service.js";

/**
 * دفعات — payments against an invoice, gated like the invoice itself: the
 * functional permission on the route, then access to the invoice's DOSSIER
 * through {@link DossierAccessResolver}. A payment on a file the caller may not
 * open cannot be recorded or listed, and the refusal is indistinguishable from
 * a nonexistent invoice.
 */

export interface PaymentContext {
  cabinetId: string;
  actorUserId: string;
  actorMembershipId: string;
  actorSubject: AuthzSubject;
  requestId: string;
}

export interface PaymentRecord {
  id: string;
  amount: number;
  method: string;
  paidAt: Date;
  reference?: string;
  notes?: string;
  createdAt: Date;
  createdBy?: string;
}

export type RecordPaymentOutcome =
  | { status: "OK"; invoice: InvoiceSummary }
  | { status: "INVOICE_NOT_FOUND" }
  | { status: "PAYMENT_EXCEEDS_BALANCE" };

const INVOICE_SELECT = {
  id: true,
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

function calculatePaidAmount(payments: Array<{ amount: Prisma.Decimal }>): number {
  return payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
}

function toInvoiceSummary(invoice: InvoiceWithPayments): InvoiceSummary {
  const amount = Number(invoice.amount);
  const vatAmount = invoice.vatEnabled ? Math.round(amount * 0.2 * 100) / 100 : 0;
  const totalAmount = amount + vatAmount;
  const paidAmount = calculatePaidAmount(invoice.payments);
  const remainingBalance = totalAmount - paidAmount;

  return {
    id: invoice.id,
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

/**
 * Determine new invoice status based on payment.
 */
function calculateInvoiceStatus(paidAmount: number, invoiceAmount: number): "PAID" | "PARTIAL" {
  return paidAmount >= invoiceAmount ? "PAID" : "PARTIAL";
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly dossierAccess: DossierAccessResolver,
  ) {}

  async recordPayment(
    context: PaymentContext,
    invoiceId: string,
    input: PaymentCreate,
  ): Promise<RecordPaymentOutcome> {
    const created = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      // Get invoice and current payments to check balance
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId },
        select: {
          id: true,
          dossierId: true,
          amount: true,
          vatEnabled: true,
          status: true,
          payments: { select: { amount: true } },
        },
      });

      if (!invoice) return { status: "INVOICE_NOT_FOUND" } as const;
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        invoice.dossierId,
      );
      if (!canAccess) return { status: "INVOICE_NOT_FOUND" } as const;

      const invoiceAmount = Number(invoice.amount);
      const vatAmount = invoice.vatEnabled ? Math.round(invoiceAmount * 0.2 * 100) / 100 : 0;
      const invoiceTotal = invoiceAmount + vatAmount;
      const paidAmount = calculatePaidAmount(invoice.payments);
      const remainingBalance = invoiceTotal - paidAmount;

      if (input.amount > remainingBalance) {
        return { status: "PAYMENT_EXCEEDS_BALANCE" } as const;
      }

      // Record payment
      const payment = await tx.payment.create({
        data: {
          cabinetId: context.cabinetId,
          invoiceId,
          amount: new Prisma.Decimal(input.amount),
          method: input.method,
          paidAt: input.paidAt,
          reference: input.reference,
          notes: input.notes,
          createdBy: context.actorUserId,
          updatedBy: context.actorUserId,
        },
        select: { id: true },
      });

      // Update invoice status based on new total
      const newPaidAmount = paidAmount + input.amount;
      const newStatus = calculateInvoiceStatus(newPaidAmount, invoiceTotal);

      const updatedInvoice = await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          status: newStatus,
          updatedBy: context.actorUserId,
        },
        select: INVOICE_SELECT,
      });

      await this.audit.record({
        cabinetId: context.cabinetId,
        actorUserId: context.actorUserId,
        action: "payment.create",
        metadata: {
          paymentId: payment.id,
          invoiceId,
          amount: input.amount,
          method: input.method,
        },
        requestId: context.requestId,
      });

      return {
        status: "OK",
        invoice: toInvoiceSummary(updatedInvoice),
      } as const;
    });

    return created;
  }

  /**
   * The payments of one invoice, or null when the invoice is missing, in
   * another cabinet, or on a dossier the caller may not open — the controller
   * turns every one of those into the same 404.
   */
  async getInvoicePayments(
    context: PaymentContext,
    invoiceId: string,
  ): Promise<PaymentRecord[] | null> {
    const payments = await this.prisma.withTenant(context.cabinetId, async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId },
        select: { dossierId: true },
      });
      if (!invoice) return null;
      const canAccess = await this.dossierAccess.canAccess(
        tx,
        context.actorSubject,
        context.actorMembershipId,
        invoice.dossierId,
      );
      if (!canAccess) return null;

      return tx.payment.findMany({
        where: { invoiceId },
        select: {
          id: true,
          amount: true,
          method: true,
          paidAt: true,
          reference: true,
          notes: true,
          createdAt: true,
          createdBy: true,
        },
        orderBy: { paidAt: "desc" },
      });
    });
    if (!payments) return null;

    return payments.map((payment) => ({
      id: payment.id,
      amount: Number(payment.amount),
      method: payment.method,
      paidAt: payment.paidAt,
      reference: payment.reference ?? undefined,
      notes: payment.notes ?? undefined,
      createdAt: payment.createdAt,
      createdBy: payment.createdBy ?? undefined,
    }));
  }
}
