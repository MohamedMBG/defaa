import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, ChevronRight, FolderOpen, Loader2, Lock, Plus, Search } from "lucide-react";

import { AppLayout } from "@/components/app-layout";
import { DossierArchiveAction } from "@/components/dossier-archive-action";
import { DossierEditAction } from "@/components/dossier-edit-dialog";
import { NewDossierDialog } from "@/components/new-dossier-dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/status-chip";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers, type DossierSummary } from "@/lib/api/dossiers";
import { ApiError } from "@/lib/api/errors";
import {
  DOSSIER_STATUS_FILTERS,
  dossierCategoryKey,
  dossierStageKey,
  dossierStatusKey,
  dossierStatusTone,
  type DossierStatus,
} from "@/lib/dossier-labels";
import { useI18n, uiLocale } from "@/lib/i18n";
import { can } from "@/lib/session";

export const Route = createFileRoute("/dossiers/")({
  head: () => ({
    meta: [
      { title: "الملفات — دفاع" },
      {
        name: "description",
        content: "إدارة ومتابعة ملفات المكتب: مدنية، تجارية، جنائية وقضايا الأسرة.",
      },
      { property: "og:title", content: "الملفات — دفاع" },
      { property: "og:description", content: "ابحث عن ملف واعرضه في نقرة واحدة." },
    ],
  }),
  component: DossiersPage,
});

type TFn = ReturnType<typeof useI18n>["t"];

function DossierRow({ dossier, t }: { dossier: DossierSummary; t: TFn }) {
  return (
    <tr className="group cursor-pointer hover:bg-accent/50">
      <td className="px-4 py-3 align-top">
        <Link
          to="/dossiers/$id"
          params={{ id: dossier.id }}
          aria-label={t("dossiers.open", { ref: dossier.internalReference })}
          className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-navy hover:underline"
        >
          {dossier.isRestricted && (
            <Lock className="h-3 w-3 text-warning" aria-label={t("dossier.restricted")} />
          )}
          {dossier.internalReference}
        </Link>
      </td>
      <td className="px-4 py-3 align-top">
        <div className="font-medium text-foreground">{dossier.title}</div>
        {dossier.courtReference && (
          <div className="text-xs italic text-muted-foreground" dir="ltr">
            {dossier.courtReference}
          </div>
        )}
      </td>
      <td className="hidden px-4 py-3 align-top text-muted-foreground xl:table-cell">
        {dossier.court ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className="hidden px-4 py-3 align-top md:table-cell">
        <StatusChip tone="navy">{t(dossierCategoryKey(dossier.category))}</StatusChip>
      </td>
      <td className="hidden px-4 py-3 align-top lg:table-cell">
        <StatusChip tone="navy">{t(dossierStageKey(dossier.stage))}</StatusChip>
      </td>
      <td className="px-4 py-3 align-top">
        <StatusChip tone={dossierStatusTone(dossier.status)}>
          {t(dossierStatusKey(dossier.status))}
        </StatusChip>
      </td>
      <td className="px-4 py-3 align-top">
        {dossier.nextActionText ? (
          <>
            <div className="text-foreground">{dossier.nextActionText}</div>
            {dossier.nextActionAt && (
              <div className="text-xs text-muted-foreground">
                {dossier.nextActionAt.toLocaleDateString(uiLocale, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </div>
            )}
          </>
        ) : (
          <span className="text-xs text-muted-foreground">{t("dossiers.noNextAction")}</span>
        )}
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        <div className="flex items-center justify-end gap-1">
          <DossierEditAction dossier={dossier} />
          <DossierArchiveAction dossier={dossier} />
          <ChevronRight className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5" />
        </div>
      </td>
    </tr>
  );
}

export function DossiersPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canView = can("dossier.view");
  const canCreate = can("dossier.create");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<DossierStatus | null>(null);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(search);
  const trimmedSearch = debouncedSearch.trim();
  const pageSize = DOSSIER_PAGE_SIZE_DEFAULT;

  // Server-side filtering and pagination, mirroring the clients list: every
  // parameter that changes what the server returns is part of the query key.
  const queryParams = {
    search: trimmedSearch === "" ? undefined : trimmedSearch,
    status: status ?? undefined,
    includeArchived: status === "ARCHIVED",
    page,
    pageSize,
  };

  const query = useQuery({
    queryKey: ["dossiers", "list", queryParams] as const,
    queryFn: ({ signal }) => listDossiers(queryParams, signal),
    enabled: canView,
    placeholderData: keepPreviousData,
  });

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <FolderOpen className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("dossiers.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  const isSearching = trimmedSearch !== "" || status !== null;
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;
  const isInitialLoading = query.isPending;
  const isRefetching = query.isFetching && !query.isPending;
  const authorizationDenied =
    query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED";

  return (
    <AppLayout>
      <div className="app-page">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("dossiers.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("dossiers.subtitle")}</p>
          </div>
          {canCreate && (
            <Button
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="me-2 h-4 w-4" /> {t("dossier.new.action")}
            </Button>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t("dossiers.search")}
              className="h-10 ps-10 bg-card"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1">
            {DOSSIER_STATUS_FILTERS.map((filter) => (
              <button
                key={filter.labelKey}
                onClick={() => {
                  setStatus(filter.value);
                  setPage(1);
                }}
                className={
                  "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                  (status === filter.value
                    ? "bg-navy text-navy-foreground"
                    : "text-muted-foreground hover:text-foreground")
                }
              >
                {t(filter.labelKey)}
              </button>
            ))}
          </div>
          {query.isSuccess && (
            <span className="text-xs text-muted-foreground">
              {t("dossiers.count", { shown: items.length, total })}
            </span>
          )}
          {isRefetching && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
          )}
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.ref")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.title")}</th>
                <th className="hidden px-4 py-3 text-start font-medium xl:table-cell">
                  {t("dossiers.col.court")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium md:table-cell">
                  {t("dossiers.col.category")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("dossiers.col.stage")}
                </th>
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.status")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.next")}</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody
              className={"divide-y divide-border" + (isRefetching ? " opacity-60" : "")}
              aria-busy={isRefetching || isInitialLoading}
            >
              {isInitialLoading &&
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} data-testid="dossier-row-skeleton">
                    <td className="px-4 py-3" colSpan={8}>
                      <Skeleton className="h-8 w-full" />
                    </td>
                  </tr>
                ))}

              {!isInitialLoading && query.isError && (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
                    <div className="mt-3 text-sm font-medium text-foreground">
                      {authorizationDenied
                        ? t("api.error.authorizationDenied")
                        : t("dossiers.error.load")}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => query.refetch()}
                    >
                      {t("dossiers.retry")}
                    </Button>
                  </td>
                </tr>
              )}

              {!isInitialLoading &&
                !query.isError &&
                items.map((d) => <DossierRow key={d.id} dossier={d} t={t} />)}

              {!isInitialLoading && !query.isError && items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <FolderOpen className="mx-auto h-8 w-8 text-muted-foreground" />
                    <div className="mt-3 text-sm text-muted-foreground">
                      {isSearching ? t("dossiers.empty.search") : t("dossiers.empty")}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {query.isSuccess && pages > 1 && (
          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {t("dossiers.page", { page, pages })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || isRefetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("dossiers.prev")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pages || isRefetching}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("dossiers.next")}
              </Button>
            </div>
          </div>
        )}
      </div>

      <NewDossierDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(dossier) => {
          // Every cached page of the list is now stale — a new dossier can land
          // on any of them under the current sort — so the whole list key is
          // invalidated rather than one page patched.
          void queryClient.invalidateQueries({ queryKey: ["dossiers", "list"] });
          void navigate({ to: "/dossiers/$id", params: { id: dossier.id } });
        }}
      />
    </AppLayout>
  );
}
