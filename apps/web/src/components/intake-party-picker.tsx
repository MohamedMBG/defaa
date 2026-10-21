import type { PartyType } from "@defaa/contracts";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, UserPlus, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { PartyTypeBadge } from "@/components/party-type-badge";
import { StatusChip } from "@/components/status-chip";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { listClients } from "@/lib/api/clients";
import { listParties } from "@/lib/api/parties";
import type { IntakePartyCandidate } from "@/lib/dossier-intake-values";
import { useI18n } from "@/lib/i18n";
import { PARTY_TYPE_OPTIONS, partyTypeKey } from "@/lib/party-labels";
import { can } from "@/lib/session";
import { cn } from "@/lib/utils";

/** Results per source. The picker narrows by typing, it never pages. */
const PICKER_PAGE_SIZE = 8;

type PickerOption =
  | { id: string; kind: "existing"; candidate: IntakePartyCandidate; reference: string | null }
  | { id: string; kind: "new"; name: string };

/**
 * The one search box of the intake الأطراف panel.
 *
 * It searches the cabinet's clients and its party register together, because
 * the lawyer opening a file thinks "who is this about", not "which register is
 * this person in". Both lists are the API's own, server-filtered and
 * permission-gated: a member without `client.view` sees no clients here, one
 * without `party.view` no parties, and one without `party.manage` cannot offer
 * to record a new name. A result that is already a client carries the «موكل»
 * badge, merged by party id so one person is offered once.
 *
 * Choosing a result does not add it yet: it becomes the pending choice beside a
 * green «+». The two-step add is deliberate — a mis-click in a result list must
 * not silently put a stranger on a legal file.
 *
 * The list is a hand-rolled ARIA combobox rather than Radix Select/Popover so
 * it stays keyboard-driven (arrows, Enter, Escape) and testable from jsdom.
 */
export function IntakePartyPicker({
  enabled,
  excludedPartyIds,
  disabled = false,
  invalid = false,
  describedBy,
  onAdd,
}: {
  /** Whether the searches may run (the dialog is open). */
  enabled: boolean;
  /** Identities already on the list — never offered again. */
  excludedPartyIds: ReadonlySet<string>;
  /** The list is full; nothing more can be added at intake. */
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onAdd: (candidate: IntakePartyCandidate) => void;
}) {
  const { t } = useI18n();
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const inputId = `${baseId}-input`;
  const inputRef = useRef<HTMLInputElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const refocusInput = useRef(false);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pending, setPending] = useState<IntakePartyCandidate | null>(null);
  const [newType, setNewType] = useState<PartyType>("PERSON");

  const canViewParties = can("party.view");
  const canViewClients = can("client.view");
  const canCreateParty = can("party.manage");

  const trimmed = query.trim();
  const search = useDebouncedValue(trimmed, 250);
  const searchEnabled = enabled && search !== "";

  const partiesQuery = useQuery({
    queryKey: ["parties", "dossier-intake", search] as const,
    queryFn: ({ signal }) => listParties({ search, page: 1, pageSize: PICKER_PAGE_SIZE }, signal),
    enabled: searchEnabled && canViewParties,
  });

  // Archived clients are excluded by the endpoint's own default, which matches
  // the API's refusal to open a file for one.
  const clientsQuery = useQuery({
    queryKey: ["clients", "dossier-intake", search] as const,
    queryFn: ({ signal }) => listClients({ search, page: 1, pageSize: PICKER_PAGE_SIZE }, signal),
    enabled: searchEnabled && canViewClients,
  });

  const options = useMemo<PickerOption[]>(() => {
    if (trimmed === "") return [];
    const merged = new Map<string, Extract<PickerOption, { kind: "existing" }>>();
    // Clients first: the person the firm already represents is the likeliest
    // answer, and the client id lets the payload name the existing client.
    for (const client of clientsQuery.data?.items ?? []) {
      merged.set(client.partyId, {
        id: `${baseId}-opt-${client.partyId}`,
        kind: "existing",
        candidate: {
          partyId: client.partyId,
          clientId: client.id,
          displayName: client.displayName,
          type: client.partyType,
        },
        reference: client.reference,
      });
    }
    for (const party of partiesQuery.data?.items ?? []) {
      if (merged.has(party.id)) continue;
      merged.set(party.id, {
        id: `${baseId}-opt-${party.id}`,
        kind: "existing",
        candidate: { partyId: party.id, displayName: party.displayName, type: party.type },
        reference: null,
      });
    }
    const existing: PickerOption[] = [...merged.values()].filter(
      (option) =>
        option.kind === "existing" && !excludedPartyIds.has(option.candidate.partyId ?? ""),
    );
    return canCreateParty
      ? [...existing, { id: `${baseId}-opt-new`, kind: "new", name: trimmed }]
      : existing;
  }, [trimmed, clientsQuery.data, partiesQuery.data, excludedPartyIds, canCreateParty, baseId]);

  const isSearching = trimmed !== search || partiesQuery.isFetching || clientsQuery.isFetching;
  const existingCount = options.filter((option) => option.kind === "existing").length;
  const showListbox = open && !pending && trimmed !== "";
  const active = options[Math.min(activeIndex, options.length - 1)];

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed]);

  // Keyboard flow: choosing a result moves focus to the «+» so Enter adds it;
  // adding or cancelling returns focus to the search box for the next name.
  useEffect(() => {
    if (pending) {
      addButtonRef.current?.focus();
    } else if (refocusInput.current) {
      refocusInput.current = false;
      inputRef.current?.focus();
    }
  }, [pending]);

  const choose = (option: PickerOption) => {
    setPending(
      option.kind === "existing" ? option.candidate : { displayName: option.name, type: newType },
    );
    setOpen(false);
  };

  const add = () => {
    if (!pending) return;
    // A new name takes the type chosen beside it; an existing identity keeps its own.
    onAdd(pending.partyId ? pending : { ...pending, type: newType });
    setPending(null);
    setQuery("");
    setNewType("PERSON");
    refocusInput.current = true;
  };

  const cancel = () => {
    setPending(null);
    refocusInput.current = true;
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, Math.max(options.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      // Enter in the search box chooses a result; it never submits the dossier.
      event.preventDefault();
      if (showListbox && active) choose(active);
    } else if (event.key === "Escape" && showListbox) {
      setOpen(false);
    }
  };

  if (pending) {
    const isNew = !pending.partyId;
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <div
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-success/60 bg-success/10 px-2.5 ring-2 ring-success/15"
            data-testid="intake-pending-choice"
          >
            <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            <span className="min-w-0 truncate text-sm font-medium text-navy">
              {pending.displayName}
            </span>
            {pending.clientId && (
              <StatusChip tone="gold" className="shrink-0">
                {t("dossier.new.badge.client")}
              </StatusChip>
            )}
            {isNew ? (
              <StatusChip tone="navy" className="shrink-0">
                {t("dossier.new.badge.new")}
              </StatusChip>
            ) : (
              <span className="shrink-0">
                <PartyTypeBadge type={pending.type} />
              </span>
            )}
            <button
              type="button"
              onClick={cancel}
              aria-label={t("dossier.new.picker.cancel")}
              className="ms-auto shrink-0 cursor-pointer rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {isNew && (
            <Select value={newType} onValueChange={(value) => setNewType(value as PartyType)}>
              <SelectTrigger className="w-32 shrink-0" aria-label={t("dossier.new.picker.newType")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PARTY_TYPE_OPTIONS.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(partyTypeKey(type))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <button
            ref={addButtonRef}
            type="button"
            onClick={add}
            aria-label={t("dossier.new.picker.add")}
            title={t("dossier.new.picker.add")}
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-success text-success-foreground shadow-md shadow-success/30 transition-transform hover:scale-105 hover:bg-success/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-50 motion-safe:duration-200 motion-reduce:transition-none"
          >
            <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </button>
        </div>
        <p className="text-xs text-success">{t("dossier.new.picker.pendingHint")}</p>
      </div>
    );
  }

  return (
    <div className="relative">
      <label htmlFor={inputId} className="sr-only">
        {t("dossier.new.picker.label")}
      </label>
      <Input
        ref={inputRef}
        id={inputId}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={showListbox}
        aria-controls={listboxId}
        aria-activedescendant={showListbox && active ? active.id : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        value={query}
        placeholder={t("dossier.new.picker.placeholder")}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />

      {showListbox && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={t("dossier.new.picker.results")}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {existingCount === 0 && isSearching && (
            <li role="presentation" className="px-2 py-1.5 text-xs text-muted-foreground">
              {t("dossier.new.picker.searching")}
            </li>
          )}
          {options.length === 0 && !isSearching && (
            <li role="presentation" className="px-2 py-1.5 text-xs text-muted-foreground">
              {t("dossier.new.picker.noResults")}
            </li>
          )}
          {options.map((option, index) => {
            const isActive = active?.id === option.id;
            return (
              <li
                key={option.id}
                id={option.id}
                role="option"
                aria-selected={isActive}
                // Keep focus in the search box so the blur does not close the
                // list before the click lands.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(option)}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm",
                  isActive && "bg-accent text-accent-foreground",
                  option.kind === "new" && "mt-0.5 border-t border-border/60 text-teal",
                )}
              >
                {option.kind === "existing" ? (
                  <>
                    <span className="min-w-0 truncate font-medium">
                      {option.candidate.displayName}
                    </span>
                    {option.candidate.clientId && (
                      <StatusChip tone="gold" className="shrink-0">
                        {t("dossier.new.badge.client")}
                      </StatusChip>
                    )}
                    <span className="shrink-0">
                      <PartyTypeBadge type={option.candidate.type} />
                    </span>
                    {option.reference && (
                      <span dir="ltr" className="ms-auto shrink-0 text-xs text-muted-foreground">
                        {option.reference}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 truncate font-medium">
                      {t("dossier.new.picker.createNew", { name: option.name })}
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
