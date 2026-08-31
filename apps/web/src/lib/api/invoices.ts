import {
  type InvoiceCreate,
  type InvoiceListQuery,
  type InvoiceUpdate,
  type InvoiceCancel,
  type PaymentCreate,
  invoiceStatusSchema,
} from "@dossier-calm/contracts";
import { z } from "zod";

import { apiClient } from "./client";

const invoiceSummarySchema = z.object({
  id: z.string().uuid(),
  dossierId: z.string().uuid().optional(),
  invoiceNumber: z.string(),
  amount: z.number(),
  vatEnabled: z.boolean(),
  vatAmount: z.number(),
  totalAmount: z.number(),
  paidAmount: z.number(),
  remainingBalance: z.number(),
  status: invoiceStatusSchema,
  issuedAt: z.coerce.date().optional(),
  notes: z.string().optional(),
});

export type InvoiceSummary = z.infer<typeof invoiceSummarySchema>;

const invoicePageSchema = z.object({
  items: z.array(invoiceSummarySchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export type InvoicePage = z.infer<typeof invoicePageSchema>;

const paymentRecordSchema = z.object({
  id: z.string().uuid(),
  amount: z.number(),
  method: z.string(),
  paidAt: z.coerce.date(),
  reference: z.string().optional(),
  notes: z.string().optional(),
  createdAt: z.coerce.date(),
  createdBy: z.string().optional(),
});

export type PaymentRecord = z.infer<typeof paymentRecordSchema>;

export const INVOICE_PAGE_SIZE_DEFAULT = 25;

export async function createInvoice(
  dossierId: string,
  input: InvoiceCreate,
  signal?: AbortSignal,
): Promise<InvoiceSummary> {
  const response = await apiClient.post(`/dossiers/${dossierId}/invoices`, input, { signal });
  return invoiceSummarySchema.parse(response);
}

export async function updateInvoice(
  invoiceId: string,
  input: InvoiceUpdate,
  signal?: AbortSignal,
): Promise<InvoiceSummary> {
  const response = await apiClient.patch(`/invoices/${invoiceId}`, input, { signal });
  return invoiceSummarySchema.parse(response);
}

export async function issueInvoice(
  invoiceId: string,
  signal?: AbortSignal,
): Promise<InvoiceSummary> {
  const response = await apiClient.post(`/invoices/${invoiceId}/issue`, {}, { signal });
  return invoiceSummarySchema.parse(response);
}

export async function cancelInvoice(
  invoiceId: string,
  input: InvoiceCancel,
  signal?: AbortSignal,
): Promise<InvoiceSummary> {
  const response = await apiClient.post(`/invoices/${invoiceId}/cancel`, input, { signal });
  return invoiceSummarySchema.parse(response);
}

export async function recordPayment(
  invoiceId: string,
  input: PaymentCreate,
  signal?: AbortSignal,
): Promise<InvoiceSummary> {
  const response = await apiClient.post(`/invoices/${invoiceId}/payments`, input, { signal });
  return invoiceSummarySchema.parse(response);
}

export async function getInvoicePayments(
  invoiceId: string,
  signal?: AbortSignal,
): Promise<PaymentRecord[]> {
  const response = await apiClient.get(`/invoices/${invoiceId}/payments`, { signal });
  return z.array(paymentRecordSchema).parse(response);
}

export async function findInvoice(
  invoiceId: string,
  signal?: AbortSignal,
): Promise<InvoiceSummary> {
  const response = await apiClient.get(`/invoices/${invoiceId}`, { signal });
  return invoiceSummarySchema.parse(response);
}

export function downloadInvoicePdf(invoiceId: string): Promise<Blob> {
  return apiClient.getBlob(`/invoices/${invoiceId}/pdf`);
}

export async function listInvoices(
  params: InvoiceListQuery,
  signal?: AbortSignal,
): Promise<InvoicePage> {
  const query = new URLSearchParams();
  if (params.dossierId) query.set("dossierId", params.dossierId);
  if (params.status) query.set("status", params.status);
  if (params.from) query.set("from", params.from.toISOString());
  if (params.to) query.set("to", params.to.toISOString());
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));

  const response = await apiClient.get(`/invoices?${query.toString()}`, { signal });
  return invoicePageSchema.parse(response);
}

export async function listDossierInvoices(
  dossierId: string,
  params: Omit<InvoiceListQuery, "dossierId">,
  signal?: AbortSignal,
): Promise<InvoicePage> {
  const query = new URLSearchParams();
  if (params.status) query.set("status", params.status);
  if (params.from) query.set("from", params.from.toISOString());
  if (params.to) query.set("to", params.to.toISOString());
  query.set("page", String(params.page));
  query.set("pageSize", String(params.pageSize));

  const response = await apiClient.get(`/dossiers/${dossierId}/invoices?${query.toString()}`, {
    signal,
  });
  return invoicePageSchema.parse(response);
}
