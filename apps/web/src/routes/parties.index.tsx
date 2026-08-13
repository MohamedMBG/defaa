import { PARTY_PAGE_SIZE_DEFAULT, type PartyType } from "@dossier-calm/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, ChevronRight, Plus, Search, User, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppLayout } from "@/components/app-layout";
import { FormActions, PartyForm } from "@/components/party-form";
import { PartyTypeBadge } from "@/components/party-type-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/lib/i18n";
import {
  emptyPartyForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";
import { PARTY_TYPE_FILTERS, identifierFor } from "@/lib/party-labels";
import { accessibleDossierCount, createParty, listParties } from "@/lib/party-store";
import { can } from "@/lib/session";

export const Route = createFileRoute("/parties/")({
  head: () => ({
    meta: [
      { title: "الأطراف — مكتب الفجر" },
      {
        name: "description",
        content: "إدارة الأشخاص والجهات المرتبطة بملفات المكتب.",
      },
      { property: "og:title", content: "الأطراف — مكتب الفجر" },
      { property: "og:description", content: "إدارة الأشخاص والجهات المرتبطة بملفات المكتب." },
    ],
  }),
  component: PartiesPage,
});

function PartiesPage() {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [type, setType] = useState<PartyType | null>(null);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<PartyFormValues>(emptyPartyForm);
  const [errors, setErrors] = useState<PartyFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [version, setVersion] = useState(0);

  const debouncedSearch = useDebouncedValue(search);
  const canView = can("party.view");
  const canManage = can("party.manage");

  // Server-side search, filter, and pagination — the browser never holds the
  // cabinet's whole party table.
  const result = useMemo(
    () =>
      listParties({
        search: debouncedSearch.trim() === "" ? undefined : debouncedSearch,
        type: type ?? undefined,
        page,
        pageSize: PARTY_PAGE_SIZE_DEFAULT,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` forces a re-read after a local mutation.
    [debouncedSearch, type, page, version],
  );

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const { input, errors: found } = validatePartyForm(values);
    setErrors(found);
    // The dialog stays open on a failed submission so nothing typed is lost.
    if (!input) return;

    setSubmitting(true);
    try {
      const { duplicates } = createParty(input);
      setVersion((v) => v + 1);
      setOpen(false);
      setValues(emptyPartyForm);
      setErrors({});
      setSubmitting(false);
      toast.success(t("party.toast.created"));
      // Advisory only — a possible duplicate never blocks recording a party.
      if (duplicates.length > 0) toast(t("party.duplicate.title"));
    } catch {
      setSubmitting(false);
      toast.error(t("party.error.save"));
    }
  };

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

  const isSearching = debouncedSearch.trim() !== "" || type !== null;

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
              onClick={() => setOpen(true)}
              className="bg-gold text-gold-foreground hover:bg-gold/90"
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
          <span className="text-xs text-muted-foreground">
            {t("parties.count", { shown: result.items.length, total: result.total })}
          </span>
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
                <th className="px-4 py-3 text-end font-medium">{t("parties.col.dossiers")}</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {result.items.map((party) => {
                const identifier = identifierFor(party);
                return (
                  <tr key={party.id} className="group hover:bg-accent/50">
                    <td className="px-4 py-3">
                      <Link
                        to="/parties/$id"
                        params={{ id: party.id }}
                        className="flex items-center gap-3"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy/8 text-navy">
                          {party.type === "PERSON" ? (
                            <User className="h-4 w-4" />
                          ) : (
                            <Building2 className="h-4 w-4" />
                          )}
                        </span>
                        <span className="font-medium text-foreground hover:underline">
                          {party.displayName}
                        </span>
                      </Link>
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      <PartyTypeBadge type={party.type} />
                    </td>
                    {/* Latin identifiers stay LTR inside the RTL layout. */}
                    <td
                      className="hidden px-4 py-3 text-start text-muted-foreground lg:table-cell"
                      dir="ltr"
                    >
                      {identifier ?? <span className="text-muted-foreground">—</span>}
                    </td>
                    <td
                      className="hidden px-4 py-3 text-start text-muted-foreground lg:table-cell"
                      dir="ltr"
                    >
                      {party.phone ?? <span className="text-muted-foreground">—</span>}
                    </td>
                    {/* Counts only the files this member may open (AGENTS.md §4). */}
                    <td className="px-4 py-3 text-end tabular-nums text-foreground">
                      {accessibleDossierCount(party.id)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      <ChevronRight className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5" />
                    </td>
                  </tr>
                );
              })}
              {result.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center">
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
                        {canManage && (
                          <Button
                            onClick={() => setOpen(true)}
                            className="mt-4 bg-gold text-gold-foreground hover:bg-gold/90"
                          >
                            <Plus className="me-2 h-4 w-4" /> {t("parties.add")}
                          </Button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {result.pages > 1 && (
          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {t("parties.page", { page: result.page, pages: result.pages })}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={result.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("parties.prev")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={result.page >= result.pages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("parties.next")}
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>{t("party.dialog.create")}</DialogTitle>
              <DialogDescription>{t("party.dialog.createDesc")}</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <PartyForm values={values} errors={errors} onChange={setValues} />
            </div>
            <DialogFooter>
              <FormActions onCancel={() => setOpen(false)} submitting={submitting} />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
