import { dossierCreateSchema, type DossierCreate, type PartyRole } from "@defaa/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Users, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { IntakePartyPicker } from "@/components/intake-party-picker";
import { PartyTypeBadge } from "@/components/party-type-badge";
import { StatusChip } from "@/components/status-chip";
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
import { DateTimeInput } from "@/components/date-time-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createDossier, type DossierSummary } from "@/lib/api/dossiers";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { PARTY_ROLE_OPTIONS, partyRoleKey } from "@/lib/party-labels";
import { can } from "@/lib/session";
import {
  DOSSIER_CATEGORIES,
  DOSSIER_STAGES,
  dossierCategoryKey,
  dossierStageKey,
  dossierStatusKey,
  type DossierCategory,
  type DossierStage,
} from "@/lib/dossier-labels";
import {
  CREATABLE_DOSSIER_STATUSES,
  MAX_INTAKE_OTHER_PARTIES,
  addIntakeParty,
  emptyDossierIntakeValues,
  intakeFieldFor,
  removeIntakeParty,
  toDossierCreateInput,
  updateIntakeParty,
  type CreatableDossierStatus,
  type DossierIntakeValues,
  type IntakeParty,
} from "@/lib/dossier-intake-values";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Field-level reasons `POST /dossiers` gives about the intake parties
 * (`errors[].messageKey`). Only these are rendered as their own words; any
 * other key falls back to the generic validation message, so an unknown
 * server key never prints its identifier on screen.
 */
const INTAKE_FIELD_MESSAGE_KEYS: ReadonlySet<string> = new Set([
  "dossier.error.partyNotFound",
  "dossier.error.duplicateParty",
  "dossier.error.clientArchived",
]);

/**
 * Opens a dossier together with everyone it is about.
 *
 * Two panels side by side, so the whole intake fits a laptop screen without
 * scrolling: «الأطراف» (rendered on the right in RTL, filled first) and
 * «معلومات الملف». The lawyer adds the client and the other side from one
 * search box, then marks which row is الموكل — the firm's client is a choice
 * made on a person already on the list, never a separate form.
 *
 * The payload is validated with `dossierCreateSchema` from
 * `@defaa/contracts` BEFORE it is sent, so the same rules the API
 * enforces produce the field messages here. That is a convenience, not the
 * authority: the API parses the body again, checks `client.create` and
 * `party.manage` for anything new, and writes the whole intake atomically.
 */
export function NewDossierDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (dossier: DossierSummary) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const partiesErrorId = useId();
  const [form, setForm] = useState<DossierIntakeValues>(emptyDossierIntakeValues);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // A member who can neither find nor record a person cannot name a client,
  // and a file without one cannot be opened.
  const canPickParties = can("client.view") || can("party.view") || can("party.manage");
  const canCreateClient = can("client.create");

  const excludedPartyIds = useMemo(
    () => new Set(form.parties.flatMap((party) => (party.partyId ? [party.partyId] : []))),
    [form.parties],
  );
  // Linking any party besides the client needs `party.manage` — the permission
  // behind the dossier's own party list — so without it the list holds only
  // الموكل. The client row is sent apart from `parties`, so otherwise the list
  // holds one more row than the API's cap on other parties.
  const canLinkOthers = can("party.manage");
  const othersBlocked = !canLinkOthers && form.parties.length >= 1;
  const capReached = form.parties.length > MAX_INTAKE_OTHER_PARTIES;
  const listFull = othersBlocked || capReached;

  const set = <K extends keyof DossierIntakeValues>(key: K, value: DossierIntakeValues[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  /** A party-related edit clears the party messages it may have answered. */
  const editParties = (update: (current: DossierIntakeValues) => DossierIntakeValues) => {
    setForm(update);
    setFieldErrors((current) => {
      const rest = { ...current };
      delete rest.parties;
      delete rest.client;
      return rest;
    });
  };

  const close = () => {
    onOpenChange(false);
    setForm(emptyDossierIntakeValues);
    setFieldErrors({});
  };

  const mutation = useMutation({
    mutationFn: (input: DossierCreate) => createDossier(input),
    onSuccess: (dossier) => {
      // A new party or client may have been recorded alongside the dossier.
      void queryClient.invalidateQueries({ queryKey: ["parties"] });
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
      void queryClient.invalidateQueries({ queryKey: ["dossiers"] });
      toast.success(t("dossier.new.created", { ref: dossier.internalReference }));
      onCreated(dossier);
      close();
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        (error.code === "CONFLICT" || error.code === "VALIDATION_FAILED")
      ) {
        const next: Record<string, string> = {};
        let named = false;
        for (const issue of error.fieldErrors) {
          const known = INTAKE_FIELD_MESSAGE_KEYS.has(issue.messageKey) ? issue.messageKey : null;
          if (!known && error.code === "CONFLICT") continue;
          named ||= Boolean(known);
          const field = intakeFieldFor(form, issue.field);
          // A party refusal (unknown, duplicated, archived client) lands on the
          // row the lawyer has to fix; when no row matches, it is still said.
          if (known && !field.startsWith("party:")) {
            toast.error(t(known));
            continue;
          }
          next[field] = t(known ?? "api.error.validation");
        }
        if (error.code === "CONFLICT" && !named) {
          // The cabinet already uses this file number. Same number in another
          // cabinet is fine, so the message says which field to change rather
          // than blaming the request.
          next.internalReference = t("dossier.error.referenceTaken");
        }
        setFieldErrors(next);
        return;
      }
      if (error instanceof ApiError && error.code === "RESOURCE_NOT_FOUND") {
        // A chosen party or client was archived or is out of reach since it was
        // picked. Which one is not disclosed — the API answers the same for both.
        setFieldErrors({ parties: t("dossier.new.error.partyNotFound") });
        return;
      }
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();

    // Named before the schema runs so the lawyer reads "add the parties" or
    // "mark the client", not a generic validation message on a field they
    // never saw.
    if (form.parties.length === 0) {
      setFieldErrors({ parties: t("dossier.new.error.partiesRequired") });
      return;
    }
    if (!form.clientKey) {
      setFieldErrors({ client: t("dossier.new.error.clientRequired") });
      return;
    }

    const parsed = dossierCreateSchema.safeParse(toDossierCreateInput(form));
    if (!parsed.success) {
      setFieldErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [
            intakeFieldFor(form, issue.path),
            t("api.error.validation"),
          ]),
        ),
      );
      return;
    }

    setFieldErrors({});
    mutation.mutate(parsed.data);
  };

  const partiesError = fieldErrors.parties ?? fieldErrors.client;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[94dvh] gap-3 overflow-y-auto p-5 sm:max-w-6xl">
        <DialogHeader className="space-y-1">
          <DialogTitle>{t("dossier.new.title")}</DialogTitle>
          <DialogDescription>{t("dossier.new.subtitle.parties")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,6fr)]">
            {/*
              First in the DOM, so it renders on the right in RTL and is filled
              first: the file exists because someone asked the firm to act.
            */}
            <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3">
              <legend className="px-1 text-sm font-semibold text-navy">
                {t("dossier.new.partiesSection")}
                <RequiredMark />
              </legend>
              <p className="text-xs text-muted-foreground">{t("dossier.new.partiesIntro")}</p>

              {canPickParties ? (
                <>
                  <IntakePartyPicker
                    enabled={open}
                    excludedPartyIds={excludedPartyIds}
                    disabled={listFull}
                    invalid={Boolean(partiesError)}
                    describedBy={partiesError ? partiesErrorId : undefined}
                    onAdd={(candidate) =>
                      editParties((current) =>
                        addIntakeParty(current, candidate, {
                          canMarkClient: canCreateClient,
                        }),
                      )
                    }
                  />
                  {listFull && (
                    <p className="text-xs text-muted-foreground">
                      {t(
                        othersBlocked
                          ? "dossier.new.picker.othersNotAllowed"
                          : "dossier.new.picker.full",
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p role="alert" className="text-sm text-destructive">
                  {t("dossier.new.error.noPartyAccess")}
                </p>
              )}

              <IntakePartyList
                values={form}
                fieldErrors={fieldErrors}
                canCreateClient={canCreateClient}
                onMarkClient={(key) => editParties((current) => ({ ...current, clientKey: key }))}
                onChange={(key, patch) =>
                  editParties((current) => updateIntakeParty(current, key, patch))
                }
                onRemove={(key) => editParties((current) => removeIntakeParty(current, key))}
              />

              {partiesError && (
                <p id={partiesErrorId} role="alert" className="text-xs text-destructive">
                  {partiesError}
                </p>
              )}
            </fieldset>

            <fieldset className="min-w-0 rounded-lg border border-border p-3">
              <legend className="px-1 text-sm font-semibold text-navy">
                {t("dossier.new.infoSection")}
              </legend>

              <div className="grid grid-cols-1 gap-x-3 gap-y-2.5 sm:grid-cols-2">
                <Field
                  id="title"
                  label={t("dossier.field.title")}
                  error={fieldErrors.title}
                  required
                  className="sm:col-span-2"
                >
                  <Input
                    id="title"
                    value={form.title}
                    onChange={(event) => set("title", event.target.value)}
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.title)}
                  />
                </Field>

                <Field
                  id="internalReference"
                  label={t("dossier.field.reference")}
                  error={fieldErrors.internalReference}
                >
                  <Input
                    id="internalReference"
                    dir="ltr"
                    value={form.internalReference}
                    onChange={(event) => set("internalReference", event.target.value)}
                    aria-invalid={Boolean(fieldErrors.internalReference)}
                  />
                </Field>

                <Field
                  id="courtReference"
                  label={t("dossier.field.courtReference")}
                  error={fieldErrors.courtReference}
                >
                  <Input
                    id="courtReference"
                    dir="ltr"
                    value={form.courtReference}
                    onChange={(event) => set("courtReference", event.target.value)}
                    aria-invalid={Boolean(fieldErrors.courtReference)}
                  />
                </Field>

                <Field id="category" label={t("dossier.field.category")}>
                  <Select
                    value={form.category}
                    onValueChange={(value) => set("category", value as DossierCategory)}
                  >
                    <SelectTrigger id="category" aria-label={t("dossier.field.category")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOSSIER_CATEGORIES.map((category) => (
                        <SelectItem key={category} value={category}>
                          {t(dossierCategoryKey(category))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field id="stage" label={t("dossier.field.stage")}>
                  <Select
                    value={form.stage}
                    onValueChange={(value) => set("stage", value as DossierStage)}
                  >
                    <SelectTrigger id="stage" aria-label={t("dossier.field.stage")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOSSIER_STAGES.map((stage) => (
                        <SelectItem key={stage} value={stage}>
                          {t(dossierStageKey(stage))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field id="status" label={t("dossier.field.status")}>
                  <Select
                    value={form.status}
                    onValueChange={(value) => set("status", value as CreatableDossierStatus)}
                  >
                    <SelectTrigger id="status" aria-label={t("dossier.field.status")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CREATABLE_DOSSIER_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {t(dossierStatusKey(status))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field
                  id="openedAt"
                  label={t("dossier.field.openedAt")}
                  error={fieldErrors.openedAt}
                >
                  <DateTimeInput
                    id="openedAt"
                    type="date"
                    value={form.openedAt}
                    onChange={(value) => set("openedAt", value)}
                  />
                </Field>

                <Field id="court" label={t("dossier.field.court")} error={fieldErrors.court}>
                  <Input
                    id="court"
                    value={form.court}
                    onChange={(event) => set("court", event.target.value)}
                  />
                </Field>

                <Field id="city" label={t("dossier.field.city")} error={fieldErrors.city}>
                  <Input
                    id="city"
                    value={form.city}
                    onChange={(event) => set("city", event.target.value)}
                  />
                </Field>
              </div>
            </fieldset>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              disabled={mutation.isPending}
            >
              {t("dossier.new.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The parties added so far, one compact row each. The «الموكل» radios form a
 * single group across rows: exactly one person on the list is the firm's
 * client. The list scrolls inside itself when long, so the dialog does not.
 */
function IntakePartyList({
  values,
  fieldErrors,
  canCreateClient,
  onMarkClient,
  onChange,
  onRemove,
}: {
  values: DossierIntakeValues;
  fieldErrors: Record<string, string>;
  canCreateClient: boolean;
  onMarkClient: (key: string) => void;
  onChange: (key: string, patch: Partial<Pick<IntakeParty, "role" | "roleLabel">>) => void;
  onRemove: (key: string) => void;
}) {
  const { t } = useI18n();
  const radioName = useId();

  if (values.parties.length === 0) {
    return (
      <div className="flex flex-1 items-center gap-2 rounded-md border border-dashed border-border px-3 py-4 text-xs text-muted-foreground">
        <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t("dossier.new.parties.empty")}</span>
      </div>
    );
  }

  return (
    <ul
      aria-label={t("dossier.new.partiesSection")}
      className="max-h-56 space-y-1.5 overflow-y-auto pe-0.5"
    >
      {values.parties.map((party) => {
        const isClient = party.key === values.clientKey;
        // Marking a party who is not yet a client records a new client, which
        // needs `client.create`; the API refuses it anyway, this just says so first.
        const canBeClient = Boolean(party.clientId) || canCreateClient;
        const rowError = Object.entries(fieldErrors).find(([field]) =>
          field.startsWith(`party:${party.key}:`),
        )?.[1];
        return (
          <li
            key={party.key}
            className={cn(
              "rounded-md border bg-background px-2.5 py-1.5 transition-colors",
              isClient ? "border-gold/60 bg-gold/5" : "border-border",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <label
                className={cn(
                  "flex shrink-0 items-center gap-1.5 text-xs font-medium",
                  canBeClient ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                  isClient ? "text-navy" : "text-muted-foreground",
                )}
                title={canBeClient ? undefined : t("dossier.new.party.clientNotAllowed")}
              >
                <input
                  type="radio"
                  name={radioName}
                  checked={isClient}
                  disabled={!canBeClient}
                  onChange={() => onMarkClient(party.key)}
                  aria-label={t("dossier.new.party.markClient", { name: party.displayName })}
                  className="h-4 w-4 cursor-pointer accent-teal disabled:cursor-not-allowed"
                />
                <span aria-hidden="true">{t("dossier.new.party.client")}</span>
              </label>

              <span className="min-w-0 flex-1 truncate text-sm font-medium text-navy">
                {party.displayName}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {party.clientId && (
                  <StatusChip tone="gold">{t("dossier.new.badge.client")}</StatusChip>
                )}
                {!party.partyId && (
                  <StatusChip tone="navy">{t("dossier.new.badge.new")}</StatusChip>
                )}
                <PartyTypeBadge type={party.type} />
              </span>

              <Select
                value={party.role}
                onValueChange={(value) => onChange(party.key, { role: value as PartyRole })}
              >
                <SelectTrigger
                  className="h-8 w-36 shrink-0"
                  aria-label={t("dossier.new.party.role", { name: party.displayName })}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PARTY_ROLE_OPTIONS.map((role) => (
                    <SelectItem key={role} value={role}>
                      {t(partyRoleKey(role))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {party.role === "OTHER" && (
                <Input
                  value={party.roleLabel}
                  onChange={(event) => onChange(party.key, { roleLabel: event.target.value })}
                  placeholder={t("dossier.new.party.roleLabel")}
                  aria-label={t("dossier.new.party.roleLabel")}
                  aria-invalid={Boolean(fieldErrors[`party:${party.key}:roleLabel`])}
                  className="h-8 w-32 shrink-0 sm:h-8"
                />
              )}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => onRemove(party.key)}
                aria-label={t("dossier.new.party.remove", { name: party.displayName })}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {rowError && (
              <p role="alert" className="mt-1 text-xs text-destructive">
                {rowError}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The red star of a mandatory group heading; assistive technology reads «إلزامي». */
function RequiredMark() {
  const { t } = useI18n();
  return (
    <>
      <span aria-hidden="true" className="ms-1 align-top text-base leading-none text-destructive">
        *
      </span>
      <span className="sr-only"> ({t("common.required")})</span>
    </>
  );
}

function Field({
  id,
  label,
  error,
  required = false,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label htmlFor={id} required={required} className="text-xs">
        {label}
      </Label>
      {children}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
