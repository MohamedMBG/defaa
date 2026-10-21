import { isEntityPartyType } from "@defaa/contracts";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  Loader2,
  Pencil,
  Search,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";

import { AppLayout } from "@/components/app-layout";
import { ClientEditDialog } from "@/components/client-edit-dialog";
import { NewClientDialog } from "@/components/new-client-dialog";
import { PartyTypeBadge } from "@/components/party-type-badge";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { CLIENT_PAGE_SIZE_DEFAULT, listClients, type ClientSummary } from "@/lib/api/clients";
import { ApiError } from "@/lib/api/errors";
import {
  CLIENT_STATUS_FILTERS,
  clientStatusKey,
  clientStatusTone,
  type ClientStatus,
} from "@/lib/client-labels";
import { useI18n, uiLocale } from "@/lib/i18n";
import { can } from "@/lib/session";

export const Route = createFileRoute("/clients/")({
  head: () => ({
    meta: [
      { title: "الموكلون — دفاع" },
      {
        name: "description",
        content: "إدارة موكلي المكتب وبياناتهم، أشخاصاً ذاتيين واعتباريين.",
      },
      { property: "og:title", content: "الموكلون — دفاع" },
      { property: "og:description", content: "إدارة موكلي المكتب وبياناتهم." },
    ],
  }),
  component: ClientsIndexRoute,
});

/**
 * `/clients` is no longer a sidebar section: clients are listed on «الموكلون
 * والأطراف» (`/parties?filter=clients`), so old links and bookmarks land there.
 *
 * The one exception is a member who may see clients but not the party register
 * (the finance preset holds `client.view` without `party.view`). `GET /parties`
 * would refuse them, so they keep this clients-only list rather than a dead end.
 */
export function ClientsIndexRoute() {
  if (can("party.view")) return <Navigate to="/parties" search={{ filter: "clients" }} replace />;
  return <ClientsPage />;
}

type TFn = ReturnType<typeof useI18n>["t"];

function ClientRow({ client, t }: { client: ClientSummary; t: TFn }) {
  return (
    <tr className="group hover:bg-accent/50">
      <td className="px-4 py-3">
        <Link
          to="/clients/$id"
          params={{ id: client.id }}
          aria-label={t("clients.open", { name: client.displayName })}
          className="flex items-center gap-3"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy/8 text-navy">
            {isEntityPartyType(client.partyType) ? (
              <Building2 className="h-4 w-4" />
            ) : (
              <User className="h-4 w-4" />
            )}
          </span>
          <span className="font-medium text-foreground group-hover:underline">
            {client.displayName}
          </span>
        </Link>
      </td>
      <td className="px-4 py-3">
        <PartyTypeBadge type={client.partyType} />
      </td>
      <td className="px-4 py-3 text-muted-foreground" dir="ltr">
        {client.reference ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        {client.clientSince ? (
          client.clientSince.toLocaleDateString(uiLocale)
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-4 py-3">
        <StatusChip tone={clientStatusTone(client.status)}>
          {t(clientStatusKey(client.status))}
        </StatusChip>
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        <div className="flex items-center justify-end gap-1">
          <ClientEditAction client={client} t={t} />
          <ChevronRight className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5" />
        </div>
      </td>
    </tr>
  );
}

/**
 * Edits a client straight from the list, without opening the card. Shown to a
 * member who may change either half of the client — the relationship
 * (`client.update`) or the identity (`party.manage`); the dialog offers only the
 * half the member holds, and the API enforces both regardless.
 */
function ClientEditAction({ client, t }: { client: ClientSummary; t: TFn }) {
  const [open, setOpen] = useState(false);
  if (!can("client.update") && !can("party.manage")) return null;

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          // The name cell is the link to the card; editing must not navigate.
          event.stopPropagation();
          event.preventDefault();
          setOpen(true);
        }}
        aria-label={t("client.edit.action.row", { name: client.displayName })}
        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Pencil className="h-4 w-4" aria-hidden />
      </button>
      <ClientEditDialog client={client} open={open} onOpenChange={setOpen} />
    </>
  );
}

export function ClientsPage() {
  const { t } = useI18n();
  const canView = can("client.view");
  const canCreate = can("client.create") && (can("party.manage") || can("party.view"));
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ClientStatus | null>(null);
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(search);
  const trimmedSearch = debouncedSearch.trim();
  const pageSize = CLIENT_PAGE_SIZE_DEFAULT;

  // Server-side filtering and pagination: every parameter that changes what the
  // server returns is part of the query key, so a distinct request is cached
  // (and re-fetched) per combination rather than filtered in the browser.
  const queryParams = {
    search: trimmedSearch === "" ? undefined : trimmedSearch,
    status: status ?? undefined,
    // Archived clients are hidden from the default view; the "archived" filter
    // both selects the status and asks the server to include archived rows.
    includeArchived: status === "ARCHIVED",
    page,
    pageSize,
  };

  const query = useQuery({
    queryKey: ["clients", "list", queryParams] as const,
    queryFn: ({ signal }) => listClients(queryParams, signal),
    enabled: canView,
    placeholderData: keepPreviousData,
  });

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("clients.unauthorized")}</p>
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
              {t("clients.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("clients.subtitle")}</p>
          </div>
          {canCreate && (
            <Button
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              onClick={() => setCreateOpen(true)}
            >
              <UserPlus className="me-2 h-4 w-4" aria-hidden /> {t("new.client")}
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
              placeholder={t("clients.search")}
              className="h-10 ps-10 bg-card"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1">
            {CLIENT_STATUS_FILTERS.map((filter) => (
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
              {t("clients.count", { shown: items.length, total })}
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
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.name")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.type")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.reference")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.since")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.status")}</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody
              className={"divide-y divide-border" + (isRefetching ? " opacity-60" : "")}
              aria-busy={isRefetching || isInitialLoading}
            >
              {isInitialLoading &&
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} data-testid="client-row-skeleton">
                    <td className="px-4 py-3" colSpan={6}>
                      <Skeleton className="h-8 w-full" />
                    </td>
                  </tr>
                ))}

              {!isInitialLoading && query.isError && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center">
                    <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
                    <div className="mt-3 text-sm font-medium text-foreground">
                      {authorizationDenied
                        ? t("api.error.authorizationDenied")
                        : t("clients.error.load")}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => query.refetch()}
                    >
                      {t("clients.retry")}
                    </Button>
                  </td>
                </tr>
              )}

              {!isInitialLoading &&
                !query.isError &&
                items.map((c) => <ClientRow key={c.id} client={c} t={t} />)}

              {!isInitialLoading && !query.isError && items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center">
                    <Users className="mx-auto h-8 w-8 text-muted-foreground" />
                    <div className="mt-3 text-sm text-muted-foreground">
                      {isSearching ? t("clients.empty.search") : t("clients.empty")}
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
              {t("clients.page", { page, pages })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || isRefetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("clients.prev")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= pages || isRefetching}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("clients.next")}
              </Button>
            </div>
          </div>
        )}
      </div>
      {canCreate && <NewClientDialog open={createOpen} onOpenChange={setCreateOpen} />}
    </AppLayout>
  );
}
