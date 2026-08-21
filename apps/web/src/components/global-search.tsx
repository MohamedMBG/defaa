import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Building2, User, Folder, Lock, Loader2 } from "lucide-react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/lib/i18n";
import { listClients } from "@/lib/api/clients";
import { listDossiers } from "@/lib/api/dossiers";
import { can } from "@/lib/session";

/**
 * Global search, server-side against the live clients and dossiers APIs.
 * Opens with the top-bar field or the Cmd/Ctrl+K shortcut. A result is only
 * fetched while the dialog is open and the caller holds the matching view
 * permission — the same rule the clients and dossiers list pages enforce, so
 * this command palette cannot surface a record either page would refuse to
 * show.
 */
export function GlobalSearch({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const search = debouncedQuery.trim();
  const canViewClients = can("client.view");
  const canViewDossiers = can("dossier.view");

  const clientsQuery = useQuery({
    queryKey: ["search", "clients", search] as const,
    queryFn: ({ signal }) => listClients({ search, page: 1, pageSize: 8 }, signal),
    enabled: open && canViewClients && search !== "",
  });

  const dossiersQuery = useQuery({
    queryKey: ["search", "dossiers", search] as const,
    queryFn: ({ signal }) => listDossiers({ search, page: 1, pageSize: 8 }, signal),
    enabled: open && canViewDossiers && search !== "",
  });

  const clients = clientsQuery.data?.items ?? [];
  const dossiers = dossiersQuery.data?.items ?? [];
  const isLoading =
    (canViewClients && clientsQuery.isFetching) || (canViewDossiers && dossiersQuery.isFetching);

  const go = (to: string, params?: Record<string, string>) => {
    onOpenChange(false);
    setQuery("");
    navigate(params ? { to, params } : { to });
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("search.placeholder")}
      description={t("search.hint")}
      shouldFilter={false}
    >
      <CommandInput value={query} onValueChange={setQuery} placeholder={t("search.placeholder")} />
      <CommandList>
        {search === "" ? (
          <CommandEmpty>{t("search.hint")}</CommandEmpty>
        ) : isLoading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t("search.loading")}
          </div>
        ) : (
          <CommandEmpty>{t("search.empty", { q: search })}</CommandEmpty>
        )}

        {canViewClients && clients.length > 0 && (
          <CommandGroup heading={t("search.group.clients")}>
            {clients.map((c) => (
              <CommandItem key={c.id} value={c.id} onSelect={() => go("/clients")}>
                {c.partyType !== "PERSON" ? (
                  <Building2 className="me-2 h-4 w-4 text-muted-foreground" />
                ) : (
                  <User className="me-2 h-4 w-4 text-muted-foreground" />
                )}
                <span className="truncate">{c.displayName}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {canViewDossiers && dossiers.length > 0 && (
          <CommandGroup heading={t("search.group.dossiers")}>
            {dossiers.map((d) => (
              <CommandItem
                key={d.id}
                value={d.id}
                onSelect={() => go("/dossiers/$id", { id: d.id })}
              >
                {d.isRestricted ? (
                  <Lock className="me-2 h-4 w-4 text-warning" />
                ) : (
                  <Folder className="me-2 h-4 w-4 text-muted-foreground" />
                )}
                <span className="truncate font-mono text-xs">{d.internalReference}</span>
                <span className="ms-2 truncate text-muted-foreground">{d.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}

/** Binds Cmd/Ctrl+K to a setter that opens the global search dialog. */
export function useCommandK(setOpen: (v: boolean) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setOpen]);
}
