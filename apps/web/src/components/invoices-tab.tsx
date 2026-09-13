import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Plus, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { InvoiceDialog } from "@/components/invoice-dialog";
import { RecordPaymentDialog } from "@/components/record-payment-dialog";
import { downloadInvoicePdf, listDossierInvoices, type InvoiceSummary } from "@/lib/api/invoices";
import { INVOICE_PAGE_SIZE_DEFAULT } from "@/lib/api/invoices";
import { useI18n } from "@/lib/i18n";
import { ApiError } from "@/lib/api/errors";
import { toast } from "sonner";

interface InvoicesTabProps {
  dossierId: string;
}

const statusColors: Record<string, string> = {
  DRAFT: "bg-gray-100 text-gray-800",
  ISSUED: "bg-blue-100 text-blue-800",
  PARTIAL: "bg-yellow-100 text-yellow-800",
  PAID: "bg-green-100 text-green-800",
  OVERDUE: "bg-red-100 text-red-800",
  CANCELLED: "bg-gray-200 text-gray-600",
};

export function InvoicesTab({ dossierId }: InvoicesTabProps) {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [editInvoice, setEditInvoice] = useState<InvoiceSummary | undefined>();
  const [editOpen, setEditOpen] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceSummary | undefined>();
  const [paymentOpen, setPaymentOpen] = useState(false);

  const invoices = useQuery({
    queryKey: ["invoices", dossierId] as const,
    queryFn: ({ signal }) =>
      listDossierInvoices(dossierId, { page: 1, pageSize: INVOICE_PAGE_SIZE_DEFAULT }, signal),
    staleTime: 30_000,
  });

  const handleEdit = (invoice: InvoiceSummary) => {
    setEditInvoice(invoice);
    setEditOpen(true);
  };

  const handleRecordPayment = (invoice: InvoiceSummary) => {
    setPaymentInvoice(invoice);
    setPaymentOpen(true);
  };

  const handleDownload = async (invoice: InvoiceSummary) => {
    try {
      const blob = await downloadInvoicePdf(invoice.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${invoice.invoiceNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      // Keep export failures local to the action; the invoice list remains usable.
      toast.error(t("finance.downloadPdfError"));
    }
  };

  if (invoices.isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (invoices.isError) {
    const message =
      invoices.error instanceof ApiError && invoices.error.status === 403
        ? "ليست لديك صلاحية الاطلاع على فواتير هذا الملف."
        : invoices.error instanceof ApiError && invoices.error.status === 401
          ? "انتهت جلسة الدخول. أعد تحميل الصفحة وتسجيل الدخول."
          : "تعذر تحميل الفواتير. تحقق من اتصال الخادم وحاول مجدداً.";
    return (
      <div className="space-y-3 py-8 text-center text-destructive">
        <p>{message}</p>
        <Button variant="outline" size="sm" onClick={() => void invoices.refetch()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  const items = invoices.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">{t("dossier.tab.finance")}</h3>
        <Button onClick={() => setCreateOpen(true)} size="sm">
          <Plus className="w-4 h-4 mr-2" />
          {t("finance.createInvoice")}
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">{t("finance.noInvoices")}</div>
      ) : (
        <div className="border rounded-lg overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("finance.invoiceNumber")}</TableHead>
                <TableHead>{t("finance.amount")}</TableHead>
                <TableHead>{t("finance.total")}</TableHead>
                <TableHead>{t("finance.paid")}</TableHead>
                <TableHead>{t("finance.remaining")}</TableHead>
                <TableHead>{t("finance.status")}</TableHead>
                <TableHead className="text-right">{t("finance.actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell className="font-mono">{invoice.invoiceNumber || "—"}</TableCell>
                  <TableCell>{invoice.amount.toFixed(2)}</TableCell>
                  <TableCell>{invoice.totalAmount.toFixed(2)}</TableCell>
                  <TableCell>{invoice.paidAmount.toFixed(2)}</TableCell>
                  <TableCell className="font-semibold">
                    {invoice.remainingBalance.toFixed(2)}
                  </TableCell>
                  <TableCell>
                    <Badge className={statusColors[invoice.status]}>
                      {t(`finance.invoice.status.${invoice.status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      {invoice.status === "DRAFT" && (
                        <Button variant="ghost" size="sm" onClick={() => handleEdit(invoice)}>
                          {t("finance.edit")}
                        </Button>
                      )}
                      {invoice.remainingBalance > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRecordPayment(invoice)}
                        >
                          {t("finance.recordPayment")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDownload(invoice)}
                      >
                        {t("finance.downloadPdf")}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <InvoiceDialog open={createOpen} onOpenChange={setCreateOpen} dossierId={dossierId} />

      {editInvoice && (
        <InvoiceDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          dossierId={dossierId}
          invoice={editInvoice}
        />
      )}

      {paymentInvoice && (
        <RecordPaymentDialog
          open={paymentOpen}
          onOpenChange={setPaymentOpen}
          invoice={paymentInvoice}
          dossierId={dossierId}
        />
      )}
    </div>
  );
}
