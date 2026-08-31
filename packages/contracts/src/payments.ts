import { z } from "zod";

/**
 * دفعة — payment management for per-dossier invoicing.
 *
 * A payment tracks funds received against an invoice. Each invoice may receive
 * multiple partial payments. The system tracks:
 * - Invoice: total amount due for a dossier
 * - Payments: individual received payments
 * - Balance: calculated as invoice amount minus sum of payments
 */

// --- Vocabularies -----------------------------------------------------------

/**
 * How payment was received. Closed enum with OTHER as escape hatch.
 */
export const PAYMENT_METHODS = [
  "BANK_TRANSFER",
  "CASH",
  "CHECK",
  "CREDIT_CARD",
  "MOBILE_PAYMENT",
  "OTHER",
] as const;

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

/**
 * Lifecycle of an invoice. Tracks from draft to paid or cancelled.
 */
export const INVOICE_STATUSES = [
  "DRAFT",
  "ISSUED",
  "PARTIAL",
  "PAID",
  "OVERDUE",
  "CANCELLED",
] as const;

export const invoiceStatusSchema = z.enum(INVOICE_STATUSES);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

/**
 * A validation issue in the shape controllers turn into problem-details errors.
 */
export type PaymentValidationIssue = z.ZodIssue;

// --- Invoice schemas -------------------------------------------------------

const amountSchema = z
  .number()
  .positive("Amount must be greater than zero.")
  .max(9999999.99, "Amount cannot exceed 9,999,999.99");

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();

const invoiceFields = {
  /** Total amount due for this invoice. */
  amount: amountSchema,
  /** Apply the fixed Moroccan VAT option of 20 percent. */
  vatEnabled: z.boolean().default(false),
  /** When the invoice was issued. */
  issuedAt: z.coerce.date().optional(),
  notes: optionalText(2000),
} as const;

/**
 * Creates an invoice against a dossier. The dossier comes from the route,
 * and the cabinet from the session.
 *
 * `status` defaults to DRAFT; new invoices are not issued until explicitly marked.
 */
export const invoiceCreateSchema = z.object(invoiceFields).strict();

export type InvoiceCreate = z.infer<typeof invoiceCreateSchema>;

/**
 * Updates invoice details (amount, dates, notes) for a draft invoice.
 * Issued invoices should be replaced, not edited.
 */
export const invoiceUpdateSchema = z
  .object({
    amount: amountSchema.optional(),
    vatEnabled: z.boolean().optional(),
    issuedAt: invoiceFields.issuedAt,
    notes: invoiceFields.notes,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one invoice field must be updated.",
  });

export type InvoiceUpdate = z.infer<typeof invoiceUpdateSchema>;

/**
 * Issues a draft invoice (marks it ISSUED). The service updates `issuedAt`
 * if not already set.
 */
export const invoiceIssueSchema = z.object({}).strict();

export type InvoiceIssue = z.infer<typeof invoiceIssueSchema>;

/**
 * Cancels an invoice. Cancelled invoices keep their history but are no longer
 * active. Payments against a cancelled invoice are retained.
 */
export const invoiceCancelSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export type InvoiceCancel = z.infer<typeof invoiceCancelSchema>;

// --- Payment schemas -------------------------------------------------------

const paymentFields = {
  /** Amount received in this payment. */
  amount: amountSchema,
  /** How payment was received. */
  method: paymentMethodSchema,
  /** When payment was received. */
  paidAt: z.coerce.date(),
  /** Optional reference (check number, transfer ID, receipt number, etc.). */
  reference: z.string().trim().min(1).max(100).optional(),
  notes: optionalText(500),
} as const;

/**
 * Records a payment against an invoice. Payments are immutable once created
 * (no edit, only soft-delete via cancellation if needed).
 */
export const paymentCreateSchema = z.object(paymentFields).strict();

export type PaymentCreate = z.infer<typeof paymentCreateSchema>;

export const INVOICE_PAGE_SIZE_DEFAULT = 25;
export const INVOICE_PAGE_SIZE_MAX = 100;

/**
 * Bounded search for invoices. Filters by status, date range, and dossier.
 */
export const invoiceListQuerySchema = z
  .object({
    /** Dossier to filter by. */
    dossierId: z.string().uuid().optional(),
    /** Invoice status filter. */
    status: invoiceStatusSchema.optional(),
    /** Inclusive lower bound on `issuedAt`. */
    from: z.coerce.date().optional(),
    /** Exclusive upper bound on `issuedAt`. */
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(INVOICE_PAGE_SIZE_MAX)
      .default(INVOICE_PAGE_SIZE_DEFAULT),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from && value.to && value.to < value.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["to"],
        message: "The end of the range cannot fall before its start.",
      });
    }
  });

export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

// --- Helper types -----------------------------------------------------------

/**
 * Summary of an invoice with calculated balance. Returned by read endpoints.
 */
export interface InvoiceSummary {
  id: string;
  dossierId?: string;
  invoiceNumber: string;
  amount: number;
  vatEnabled: boolean;
  vatAmount: number;
  totalAmount: number;
  paidAmount: number;
  remainingBalance: number;
  status: InvoiceStatus;
  issuedAt?: Date;
  notes?: string;
}
