import { createFileRoute, Link, Navigate, useSearch } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  Search,
  User,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppLayout } from "@/components/app-layout";
import { ClientEditDialog } from "@/components/client-edit-dialog";
import { EditPartyDialog } from "@/components/edit-party-dialog";
import { NewPartyDialog } from "@/components/new-party-dialog";
import { PartyTypeBadge } from "@/components/party-type-badge";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { getClient } from "@/lib/api/clients";
import { PARTY_PAGE_SIZE_DEFAULT, listParties, type PartySummary } from "@/lib/api/parties";
import { ApiError } from "@/lib/api/errors";
import { clientStatusKey, clientStatusTone } from "@/lib/client-labels";
import { useI18n } from "@/lib/i18n";
import { PARTY_TYPE_FILTERS, identifierFor } from "@/lib/party-labels";
import { can } from "@/lib/session";
import { cn } from "@/lib/utils";
import type { PartyType } from "@defaa/contracts";

/**
 * Which slice of «الموكلون والأطراف» is shown: everyone, only the parties the
 * cabinet represents, or everyone else. Carried in the URL as `?filter=` so the
 * old `/clients` address can land on the clients slice.
 */
const PARTY_SCOPES = ["all", "clients", "others"] as const;
export type PartyScope = (typeof PARTY_SCOPES)[number];

function parseScope(value: unknown): PartyScope {
  return PARTY_SCOPES.includes(value as PartyScope) ? (value as PartyScope) : "all";
}

const SCOPE_FILTERS: readonly { value: PartyScope; labelKey: string }[] = [
  { value: "all", labelKey: "directory.filter.all" },
  { value: "clients", labelKey: "directory.filter.clients" },
  { value: "others", labelKey: "directory.filter.others" },
];

export const Route = createFileRoute("/parties/")({
  validateSearch: (search: Record<string, unknown>): { filter?: PartyScope } => {
    const filter = parseScope(search.filter);
    return filter === "all" ? {} : { filter };
  },
  head: () => ({
    meta: [
      { title: "الموكلون والأطراف — دفاع" },
      {
        name: "description",
        content: "موكلو المكتب والأشخاص والجهات المرتبطة بملفاته في سجل واحد.",
      },
      { property: "og:title", content: "الموكلون والأطراف — دفاع" },
      {
        property: "og:description",
        content: "موكلو المكتب والأشخاص والجهات المرتبطة بملفاته في سجل واحد.",
      },
    ],
  }),
  component: PartiesPage,
});

type TFn = ReturnType<typeof useI18n>["t"];

const ROW_ACTION_CLASS =
  "rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

/**
 * Edits a represented party in place with the client dialog, which corrects
 * both halves — identity (`party.manage`) and relationship (`client.update`).
 * The list carries only the client's id and status, so the full record is
 * fetched when the member asks to edit, never for every row.
 */
function ClientRowEdit({ clientId, name, t }: { clientId: string; name: string; t: TFn }) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: ["clients", "detail", clientId] as const,
    queryFn: ({ signal }) => getClient(clientId, signal),
    enabled: open,
  });

  useEffect(() => {
    if (open && query.isError) {
      toast.error(t("directory.edit.loadError"));
      setOpen(false);
    }
  }, [open, query.isError, t]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("directory.edit.row", { name })}
        className={ROW_ACTION_CLASS}
      >
        {open && query.isFetching ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Pencil className="h-4 w-4" aria-hidden />
        )}
      </button>
      {open && query.data && (
        <ClientEditDialog client={query.data} open={open} onOpenChange={setOpen} />
      )}
    </>
  );
}

function PartyRowEdit({ party, t }: { party: PartySummary; t: TFn }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("directory.edit.row", { name: party.displayName })}
        className={ROW_ACTION_CLASS}
      >
        <Pencil className="h-4 w-4" aria-hidden />
      </button>
      {open && <EditPartyDialog party={party} open={open} onOpenChange={setOpen} />}
    </>
  );
}

/**
 * The pencil offers the dialog matching what the row is: a client is edited as
 * a client (identity and relationship together), anyone else as a party. Shown
 * only when the member can change something; the API enforces it regardless.
 */
function RowEditAction({ party, t }: { party: PartySummary; t: TFn }) {
  if (party.client && (can("client.update") || can("party.manage"))) {
    return <ClientRowEdit clientId={party.client.id} name={party.displayName} t={t} />;
  }
  if (can("party.manage")) return <PartyRowEdit party={party} t={t} />;
  return null;
}

function PartyRow({
  party,
  showRelationship,
  t,
}: {
  party: PartySummary;
  showRelationship: boolean;
  t: TFn;
}) {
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
      {showRelationship && (
        <td className="px-4 py-3">
          {party.client ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {/* The chip's words carry the status; colour only reinforces it. */}
              <StatusChip tone={clientStatusTone(party.client.status)}>
                {t("directory.clientChip", { status: t(clientStatusKey(party.client.status)) })}
              </StatusChip>
              <Link
                to="/clients/$id"
                params={{ id: party.client.id }}
                aria-label={t("directory.openClient.aria", { name: party.displayName })}
                className="text-xs font-medium text-teal underline-offset-4 hover:underline"
              >
                {t("directory.openClient")}
              </Link>
            </div>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>
      )}
      {/* Latin identifiers stay LTR inside the RTL layout. */}
      <td className="hidden px-4 py-3 text-start text-muted-foreground lg:table-cell" dir="ltr">
        {identifier ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className="hidden px-4 py-3 text-start text-muted-foreground lg:table-cell" dir="ltr">
        {party.phone ?? <span className="text-muted-foreground">—</span>}
      </td>
      <td className="hidden px-4 py-3 text-muted-foreground xl:table-cell">
        {party.city ?? <span>—</span>}
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        <div className="flex items-center justify-end gap-1">
          <RowEditAction party={party} t={t} />
          <ChevronRight
            className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </div>
      </td>
    </tr>
  );
}

function FilterGroup<T>({
  label,
  options,
  value,
  onChange,
  t,
}: {
  label: string;
  options: readonly { value: T; labelKey: string }[];
  value: T;
  onChange: (value: T) => void;
  t: TFn;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1"
    >
      {options.map((option) => (
        <button
          key={option.labelKey}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded px-3 py-1.5 text-xs font-medium transition-colors",
            value === option.value
              ? "bg-navy text-navy-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(option.labelKey)}
        </button>
      ))}
    </div>
  );
}

/**
 * «الموكلون والأطراف» — one screen over two records (ADR 0013). Every party
 * identity is listed; the ones the cabinet represents carry a «موكل» chip with
 * their client status and a link to the client card. Whether someone is a
 * client is client data: without `client.view` the API omits it, and neither
 * the chip column nor the clients/others filter is offered.
 */
export function PartiesPage() {
  const { t } = useI18n();
  const urlFilter = useSearch({
    strict: false,
    select: (search) => (search as { filter?: unknown }).filter,
  });
  const [search, setSearch] = useState("");
  const [type, setType] = useState<PartyType | null>(null);
  const [scope, setScope] = useState<PartyScope>(() => parseScope(urlFilter));
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  // A link to `?filter=` while the page is already open still selects it.
  useEffect(() => {
    setScope(parseScope(urlFilter));
    setPage(1);
  }, [urlFilter]);

  const debouncedSearch = useDebouncedValue(search);
  const trimmedSearch = debouncedSearch.trim();
  const canView = can("party.view");
  const canManage = can("party.manage");
  const canViewClients = can("client.view");
  const pageSize = PARTY_PAGE_SIZE_DEFAULT;
  const effectiveScope: PartyScope = canViewClients ? scope : "all";

  // Server-side search, filter, and pagination — the browser never holds the
  // cabinet's whole party table.
  const queryParams = {
    search: trimmedSearch === "" ? undefined : trimmedSearch,
    type: type ?? undefined,
    isClient: effectiveScope === "clients" ? true : effectiveScope === "others" ? false : undefined,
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
    // A member who may see clients but not the party register still has the
    // clients list; send them there instead of a dead end.
    if (canViewClients) return <Navigate to="/clients" replace />;
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("directory.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  const isSearching = trimmedSearch !== "" || type !== null || effectiveScope !== "all";
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : 1;
  const isInitialLoading = query.isPending;
  const isRefetching = query.isFetching && !query.isPending;
  const authorizationDenied =
    query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED";
  const columnCount = canViewClients ? 7 : 6;

  return (
    <AppLayout>
      <div className="app-page">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("directory.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("directory.subtitle")}</p>
          </div>
          {canManage && (
            <Button
              onClick={() => setCreateOpen(true)}
              className="bg-teal text-teal-foreground hover:bg-teal/90"
            >
              <Plus className="me-2 h-4 w-4" aria-hidden /> {t("directory.add")}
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
              aria-label={t("parties.search")}
              className="h-10 ps-10 bg-card"
            />
          </div>
          {canViewClients && (
            <FilterGroup
              label={t("directory.filter.label")}
              options={SCOPE_FILTERS}
              value={scope}
              onChange={(next) => {
                setScope(next);
                setPage(1);
              }}
              t={t}
            />
          )}
          <FilterGroup
            label={t("directory.typeFilter.label")}
            options={PARTY_TYPE_FILTERS}
            value={type}
            onChange={(next) => {
              setType(next);
              setPage(1);
            }}
            t={t}
          />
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
                {canViewClients && (
                  <th className="px-4 py-3 text-start font-medium">
                    {t("directory.col.relationship")}
                  </th>
                )}
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("parties.col.identifier")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("parties.col.phone")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium xl:table-cell">
                  {t("party.field.city")}
                </th>
                <th className="w-8">
                  <span className="sr-only">{t("parties.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody
              className={"divide-y divide-border" + (isRefetching ? " opacity-60" : "")}
              aria-busy={isRefetching || isInitialLoading}
            >
              {isInitialLoading &&
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={`skeleton-${i}`} data-testid="party-row-skeleton">
                    <td className="px-4 py-3" colSpan={columnCount}>
                      <Skeleton className="h-8 w-full" />
                    </td>
                  </tr>
                ))}

              {!isInitialLoading && query.isError && (
                <tr>
                  <td colSpan={columnCount} className="px-4 py-16 text-center">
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
                items.map((party) => (
                  <PartyRow key={party.id} party={party} showRelationship={canViewClients} t={t} />
                ))}

              {!isInitialLoading && !query.isError && items.length === 0 && (
                <tr>
                  <td colSpan={columnCount} className="px-4 py-16 text-center">
                    <Users className="mx-auto h-8 w-8 text-muted-foreground" />
                    {isSearching ? (
                      <div className="mt-3 text-sm text-muted-foreground">
                        {t("parties.empty.search")}
                      </div>
                    ) : (
                      <>
                        <div className="mt-3 text-sm font-medium text-foreground">
                          {t("directory.empty.title")}
                        </div>
                        <div className="mt-1 text-sm text-muted-foreground">
                          {t("directory.empty.desc")}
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
      {canManage && (
        <NewPartyDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          defaultClient={effectiveScope === "clients"}
        />
      )}
    </AppLayout>
  );
}
