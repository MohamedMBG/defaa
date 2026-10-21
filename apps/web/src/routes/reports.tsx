import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, BarChart3 } from "lucide-react";
import { Cell, Pie, PieChart } from "recharts";

import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { ChartContainer } from "@/components/ui/chart";
import { DateTimeInput } from "@/components/date-time-input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { getReportsOverview } from "@/lib/api/reports";
import { ApiError } from "@/lib/api/errors";
import { dossierCategoryKey } from "@/lib/dossier-labels";
import { useI18n, uiLocale } from "@/lib/i18n";
import { partyTypeKey } from "@/lib/party-labels";
import { can } from "@/lib/session";
import { useSession } from "@/hooks/use-session";

export const Route = createFileRoute("/reports")({ component: ReportsPage });

type BreakdownItem = { key: string; label: string; count: number };
const chartColors = ["var(--teal)", "var(--gold)", "var(--info)", "var(--navy)", "var(--success)"];

const formatCount = (count: number) => new Intl.NumberFormat(uiLocale).format(count);
const formatShare = (count: number, total: number) =>
  new Intl.NumberFormat(uiLocale, { style: "percent", maximumFractionDigits: 0 }).format(
    count / total,
  );

function leadingItem(items: BreakdownItem[]) {
  return items.reduce<BreakdownItem | null>(
    (leader, item) => (!leader || item.count > leader.count ? item : leader),
    null,
  );
}

function LeadingInsight({
  title,
  total,
  item,
}: {
  title: string;
  total: number;
  item: BreakdownItem | null;
}) {
  if (!item || total === 0) return null;

  return (
    <section
      aria-label={`${title}، ${item.label}`}
      className="rounded-lg border border-border bg-card p-4"
    >
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <p className="mt-2 break-words text-base font-semibold text-foreground">{item.label}</p>
      <p className="mt-1 text-sm tabular-nums text-muted-foreground">
        {formatCount(item.count)} · {formatShare(item.count, total)}
      </p>
    </section>
  );
}

function BreakdownSection({
  title,
  total,
  totalLabel,
  items,
  emptyText,
  footnote,
  chart,
}: {
  title: string;
  total: number;
  totalLabel: string;
  items: BreakdownItem[];
  emptyText: string;
  footnote?: string;
  chart?: boolean;
}) {
  const max = Math.max(1, ...items.map(({ count }) => count));
  return (
    <section className="rounded-lg border border-border bg-card p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
        <p className="text-sm text-muted-foreground">
          {formatCount(total)} <span className="ms-1">{totalLabel}</span>
        </p>
      </div>
      {footnote && <p className="mb-4 text-xs text-muted-foreground">{footnote}</p>}
      {items.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <>
          {chart && (
            <ChartContainer
              config={{}}
              className="mx-auto mb-5 h-44 w-full max-w-64 aspect-auto"
              aria-hidden="true"
            >
              <PieChart>
                <Pie
                  data={items}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={50}
                  outerRadius={76}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {items.map((item, index) => (
                    <Cell key={item.key} fill={chartColors[index % chartColors.length]} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
          )}
          <ul className="space-y-4">
            {items.map(({ key, label, count }, index) => (
              <li key={key}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words text-foreground">{label}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-foreground">
                    {formatCount(count)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface" aria-hidden="true">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(count / max) * 100}%`,
                      backgroundColor: chart
                        ? chartColors[index % chartColors.length]
                        : "var(--teal)",
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function ReportsPage() {
  const { t } = useI18n();
  const { identity } = useSession();
  const allowed = can("report.view");
  const dossierAllowed = can("dossier.view");
  const clientAllowed = can("client.view");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const invalidPeriod = Boolean(from && to && from > to);
  const query = useQuery({
    queryKey: ["reports", "overview", identity?.membership.id, from, to],
    queryFn: ({ signal }) => getReportsOverview({ from, to }, signal),
    enabled: allowed && Boolean(identity?.membership.id) && !invalidPeriod,
  });

  if (!allowed) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-3xl py-16 text-center text-muted-foreground">
          {t("reports.unauthorized")}
        </div>
      </AppLayout>
    );
  }

  const dossiers = dossierAllowed ? query.data?.dossiers : null;
  const clients = clientAllowed ? query.data?.clients : null;
  const hasSections = Boolean(dossiers || clients);
  const categoryItems =
    dossiers?.byCategory.map(({ category, count }) => ({
      key: category,
      label: t(dossierCategoryKey(category)),
      count,
    })) ?? [];
  const cityItems =
    dossiers?.byCity.map(({ city, count }) => ({
      key: city ?? "__missing_city__",
      label: city ?? t("reports.dossiers.cityMissing"),
      count,
    })) ?? [];
  const clientTypeItems =
    clients?.byType.map(({ type, count }) => ({
      key: type,
      label: t(partyTypeKey(type)),
      count,
    })) ?? [];
  const categoryLeader = leadingItem(categoryItems);
  const cityLeader = leadingItem(cityItems);
  const clientTypeLeader = leadingItem(clientTypeItems);
  const hasInsights = Boolean(
    (dossiers?.total && (categoryLeader || cityLeader)) || (clients?.total && clientTypeLeader),
  );

  return (
    <AppLayout>
      <div className="app-page-content">
        <div className="flex items-start gap-3">
          <span className="mt-1 rounded-md bg-teal/10 p-2 text-teal" aria-hidden="true">
            <BarChart3 className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-display text-4xl text-foreground">{t("reports.title")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{t("reports.subtitle")}</p>
          </div>
        </div>

        <section
          className="mt-6 rounded-lg border border-border bg-card p-5"
          aria-label={t("reports.period.title")}
        >
          <h2 className="text-base font-semibold text-foreground">{t("reports.period.title")}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{t("reports.period.help")}</p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-40 flex-1 sm:max-w-56">
              <Label htmlFor="reports-from">{t("reports.period.from")}</Label>
              <DateTimeInput
                id="reports-from"
                type="date"
                value={from}
                onChange={setFrom}
                aria-invalid={invalidPeriod}
                className="mt-1"
              />
            </div>
            <div className="min-w-40 flex-1 sm:max-w-56">
              <Label htmlFor="reports-to">{t("reports.period.to")}</Label>
              <DateTimeInput
                id="reports-to"
                type="date"
                value={to}
                onChange={setTo}
                aria-invalid={invalidPeriod}
                className="mt-1"
              />
            </div>
            {(from || to) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFrom("");
                  setTo("");
                }}
              >
                {t("reports.period.clear")}
              </Button>
            )}
          </div>
          {invalidPeriod && (
            <p className="mt-2 text-sm text-destructive" role="alert">
              {t("reports.period.invalid")}
            </p>
          )}
        </section>

        {invalidPeriod ? null : query.isLoading ? (
          <div
            className="mt-6 grid gap-4 lg:grid-cols-2"
            role="status"
            aria-label={t("reports.loading")}
          >
            {[0, 1, 2].map((item) => (
              <div key={item} className="rounded-lg border border-border bg-card p-5">
                <Skeleton className="h-6 w-40" />
                <Skeleton className="mt-5 h-4 w-full" />
                <Skeleton className="mt-4 h-4 w-4/5" />
                <Skeleton className="mt-4 h-4 w-3/5" />
              </div>
            ))}
          </div>
        ) : query.error ? (
          <div
            className="mt-6 rounded-lg border border-border bg-card px-4 py-8 text-center"
            role="alert"
          >
            <AlertTriangle className="mx-auto h-6 w-6 text-destructive" aria-hidden="true" />
            <p className="mt-3 text-sm text-foreground">
              {query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED"
                ? t("api.error.authorizationDenied")
                : t("reports.error")}
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
              {t("reports.retry")}
            </Button>
          </div>
        ) : !hasSections ? (
          <p className="mt-6 rounded-lg border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            {t("reports.noSections")}
          </p>
        ) : (
          <>
            {hasInsights && (
              <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {dossiers && (
                  <>
                    <LeadingInsight
                      title={t("reports.dossiers.byCategory")}
                      total={dossiers.total}
                      item={categoryLeader}
                    />
                    <LeadingInsight
                      title={t("reports.dossiers.byCity")}
                      total={dossiers.total}
                      item={cityLeader}
                    />
                  </>
                )}
                {clients && (
                  <LeadingInsight
                    title={t("reports.clients.byType")}
                    total={clients.total}
                    item={clientTypeLeader}
                  />
                )}
              </div>
            )}
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {dossiers && (
                <>
                  <BreakdownSection
                    title={t("reports.dossiers.byCategory")}
                    total={dossiers.total}
                    totalLabel={t("reports.dossiers.total")}
                    items={categoryItems}
                    emptyText={t("reports.dossiers.empty")}
                    chart
                  />
                  <BreakdownSection
                    title={t("reports.dossiers.byCity")}
                    total={dossiers.total}
                    totalLabel={t("reports.dossiers.total")}
                    items={cityItems}
                    emptyText={t("reports.dossiers.empty")}
                    footnote={t("reports.dossiers.cityLimit", {
                      count: formatCount(dossiers.cityLimit),
                    })}
                  />
                </>
              )}
              {clients && (
                <BreakdownSection
                  title={t("reports.clients.byType")}
                  total={clients.total}
                  totalLabel={t("reports.clients.total")}
                  items={clientTypeItems}
                  emptyText={t("reports.clients.empty")}
                  chart
                />
              )}
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
