import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { AppLayout } from "@/components/app-layout";
import { Badge } from "@/components/ui/badge";
import { can } from "@/lib/session";
import { listInvoices } from "@/lib/api/invoices";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/finances")({ component: FinancesPage });

const statusLabel: Record<string, string> = {
  DRAFT: "مسودة",
  ISSUED: "مستحقة",
  PARTIAL: "أداء جزئي",
  PAID: "مؤداة",
  OVERDUE: "متأخرة",
  CANCELLED: "ملغاة",
};

function money(amount: number) {
  return new Intl.NumberFormat("ar-MA", { style: "currency", currency: "MAD" }).format(amount);
}

function FinancesPage() {
  const { t } = useI18n();
  const allowed = can("invoice.view");
  const query = useQuery({
    queryKey: ["invoices", "all"],
    queryFn: () => listInvoices({ page: 1, pageSize: 100 }),
    enabled: allowed,
  });
  const invoices = query.data?.items ?? [];
  const totals = invoices.reduce(
    (sum, invoice) => ({
      due: sum.due + invoice.totalAmount,
      paid: sum.paid + invoice.paidAmount,
      remaining: sum.remaining + invoice.remainingBalance,
    }),
    { due: 0, paid: 0, remaining: 0 },
  );

  if (!allowed)
    return (
      <AppLayout>
        <div className="mx-auto max-w-3xl py-16 text-center text-muted-foreground">
          {t("finance.unauthorized")}
        </div>
      </AppLayout>
    );
  return (
    <AppLayout>
      <div className="mx-auto max-w-[1200px]">
        <h1 className="text-display text-4xl text-foreground">{t("finance.title")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("finance.subtitle")}</p>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {[
            ["finance.total", totals.due],
            ["finance.paid", totals.paid],
            ["finance.remaining", totals.remaining],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-lg border border-border bg-card p-5">
              <p className="text-sm text-muted-foreground">{t(label as string)}</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{money(value as number)}</p>
            </div>
          ))}
        </div>
        <div className="mt-6 overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-surface text-start text-muted-foreground">
                <th className="px-4 py-3 text-start">{t("finance.invoice")}</th>
                <th className="px-4 py-3 text-start">{t("finance.amount")}</th>
                <th className="px-4 py-3 text-start">{t("finance.total")}</th>
                <th className="px-4 py-3 text-start">{t("finance.paid")}</th>
                <th className="px-4 py-3 text-start">{t("finance.remaining")}</th>
                <th className="px-4 py-3 text-start">{t("finance.status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td className="px-4 py-3">
                    <Link
                      className="text-teal underline"
                      to="/dossiers/$id"
                      params={{ id: invoice.dossierId ?? "" }}
                    >
                      {invoice.invoiceNumber ?? "—"}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{money(invoice.amount)}</td>
                  <td className="px-4 py-3">{money(invoice.totalAmount)}</td>
                  <td className="px-4 py-3 text-success">{money(invoice.paidAmount)}</td>
                  <td className="px-4 py-3 font-semibold">{money(invoice.remainingBalance)}</td>
                  <td className="px-4 py-3">
                    <Badge>{statusLabel[invoice.status] ?? invoice.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!query.isPending && invoices.length === 0 && (
            <p className="p-10 text-center text-muted-foreground">{t("finance.empty")}</p>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
