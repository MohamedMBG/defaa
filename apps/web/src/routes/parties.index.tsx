import { createFileRoute, Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  Loader2,
  Plus,
  Search,
  User,
  Users,
} from "lucide-react";
import { useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { NewPartyDialog } from "@/components/new-party-dialog";
import { PartyTypeBadge } from "@/components/party-type-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { PARTY_PAGE_SIZE_DEFAULT, listParties, type PartySummary } from "@/lib/api/parties";
import { ApiError } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { PARTY_TYPE_FILTERS, identifierFor } from "@/lib/party-labels";
import { can } from "@/lib/session";
import type { PartyType } from "@dossier-calm/contracts";

export const Route = createFileRoute("/parties/")({
  head: () => ({
    meta: [
      { title: "الأطراف — موكل" },
      {
        name: "description",
        content: "إدارة الأشخاص والجهات المرتبطة بملفات المكتب.",
      },
      { property: "og:title", content: "الأطراف — موكل" },
      { property: "og:description", content: "إدارة الأشخاص والجهات المرتبطة بملفات المكتب." },
    ],
  }),
  component: PartiesPage,
});

function PartyRow({ party }: { party: PartySummary }) {
  const identifier = identifierFor(party);
  return (
    <tr className="group hover:bg-accent/50">
      <td className="px-4 py-3">
        <Link to="/parties/$id" params={{ id: party.id }} className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy/8 text-navy">
            {party.type === "PERSON" ? (
              <User className="h-4 w-4" />
            ) : (
              <Building2 className="h-4 w-4" />
            )}
          </span>
          <span className="font-medium text-foreground hover:underline">{party.displayName}</span>
        </Link>
      </td>
      <td className="hidden px-4 py-3 md:table-cell">
        <PartyTypeBadge type={party.type} />
      </td>
      {/* Latin identifiers stay LTR inside the RTL layout. */}
      <td className="hidden px-4 py-3 text-start text-muted-foreground lg:table-cell" dir="ltr">
        {identifier ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className="hidden px-4 py-3 text-start text-muted-foreground lg:table-cell" dir="ltr">
        {party.phone ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        <ChevronRight className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5" />
      </td>
    </tr>
  );
}

export function PartiesPage() {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [type, setType] = useState<PartyType | null>(null);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(search);
  const trimmedSearch = debouncedSearch.trim();
  const canView = can("party.view");
  const canManage = can("party.manage");
  const pageSize = PARTY_PAGE_SIZE_DEFAULT;

  // Server-side search, filter, and pagination — the browser never holds the
  // cabinet's whole party table.
  const queryParams = {
    search: trimmedSearch === "" ? undefined : trimmedSearch,
    type: type ?? undefined,
    page,
    pageSize,
  };

  const query = useQuery({
    queryKey: ["parties", "list", queryParams] as const,
    queryFn: ({ signal }) => listParties(queryParams, signal),
    enabled: canView,
    placeholderData: keepPreviousData,
  });

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("parties.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  const isSearching = trimmedSearch !== "" || type !== null;
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;
  const isInitialLoading = query.isPending;
  const isRefetching = query.isFetching && !query.isPending;
  const authorizationDenied =
    query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED";

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("parties.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("parties.subtitle")}</p>
          </div>
          {canManage && (
            <Button
              onClick={() => setCreateOpen(true)}
              className="bg-teal text-teal-foreground hover:bg-teal/90"
            >
              <Plus className="me-2 h-4 w-4" /> {t("parties.add")}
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
              placeholder={t("parties.search")}
              className="h-10 ps-10 bg-card"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1">
            {PARTY_TYPE_FILTERS.map((filter) => (
              <button
                key={filter.labelKey}
                onClick={() => {
                  setType(filter.value);
                  setPage(1);
                }}
                className={
                  "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                  (type === filter.value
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
              {t("parties.count", { shown: items.length, total })}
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
                <th className="px-4 py-3 text-start font-medium">{t("parties.col.name")}</th>
                <th className="hidden px-4 py-3 text-start font-medium md:table-cell">
                  {t("parties.col.type")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("parties.col.identifier")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("parties.col.phone")}
                </th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody
              className={"divide-y divide-border" + (isRefetching ? " opacity-60" : "")}
              aria-busy={isRefetching || isInitialLoading}
            >
              {isInitialLoading &&
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} data-testid="party-row-skeleton">
                    <td className="px-4 py-3" colSpan={5}>
                      <Skeleton className="h-8 w-full" />
                    </td>
                  </tr>
                ))}

              {!isInitialLoading && query.isError && (
                <tr>
                  <td colSpan={5} className="px-4 py-16 text-center">
                    <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
                    <div className="mt-3 text-sm font-medium text-foreground">
                      {authorizationDenied
                        ? t("api.error.authorizationDenied")
                        : t("parties.error.load")}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => query.refetch()}
                    >
                      {t("parties.retry")}
                    </Button>
                  </td>
                </tr>
              )}

              {!isInitialLoading &&
                !query.isError &&
                items.map((party) => <PartyRow key={party.id} party={party} />)}

              {!isInitialLoading && !query.isError && items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-16 text-center">
                    <Users className="mx-auto h-8 w-8 text-muted-foreground" />
                    {isSearching ? (
                      <div className="mt-3 text-sm text-muted-foreground">
                        {t("parties.empty.search")}
                      </div>
                    ) : (
                      <>
                        <div className="mt-3 text-sm font-medium text-foreground">
                          {t("parties.empty.title")}
                        </div>
                        <div className="mt-1 text-sm text-muted-foreground">
                          {t("parties.empty.desc")}
                        </div>
                      </>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {query.isSuccess && pages > 1 && (
          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {t("parties.page", { page, pages })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || isRefetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("parties.prev")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pages || isRefetching}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("parties.next")}
              </Button>
            </div>
          </div>
        )}
      </div>
      {canManage && <NewPartyDialog open={createOpen} onOpenChange={setCreateOpen} />}
    </AppLayout>
  );
}
