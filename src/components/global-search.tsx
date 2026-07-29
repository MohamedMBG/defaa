import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Building2, User, Folder, Lock } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { clients, dossiers } from "@/lib/mock-data";

/**
 * Global search over local demo data (clients + dossiers). Opens with the top-bar
 * field or the Cmd/Ctrl+K shortcut. Selecting a result navigates to its record.
 * Frontend-only: this searches local mock data, not a backend index.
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
    >
      <CommandInput value={query} onValueChange={setQuery} placeholder={t("search.placeholder")} />
      <CommandList>
        <CommandEmpty>{query ? t("search.empty", { q: query }) : t("search.hint")}</CommandEmpty>

        <CommandGroup heading={t("search.group.clients")}>
          {clients.map((c) => (
            <CommandItem
              key={c.id}
              value={`client ${c.name} ${c.email} ${c.phone}`}
              onSelect={() => go("/clients")}
            >
              {c.type === "organization" ? (
                <Building2 className="me-2 h-4 w-4 text-muted-foreground" />
              ) : (
                <User className="me-2 h-4 w-4 text-muted-foreground" />
              )}
              <span className="truncate">{c.name}</span>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandGroup heading={t("search.group.dossiers")}>
          {dossiers.map((d) => (
            <CommandItem
              key={d.id}
              value={`dossier ${d.ref} ${d.title} ${d.parties} ${d.court} ${d.clientName}`}
              onSelect={() => go("/dossiers/$id", { id: d.id })}
            >
              {d.confidential ? (
                <Lock className="me-2 h-4 w-4 text-warning" />
              ) : (
                <Folder className="me-2 h-4 w-4 text-muted-foreground" />
              )}
              <span className="truncate font-mono text-xs">{d.ref}</span>
              <span className="ms-2 truncate text-muted-foreground">{d.title}</span>
            </CommandItem>
          ))}
        </CommandGroup>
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
