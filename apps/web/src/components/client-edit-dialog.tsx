import {
  clientUpdateSchema,
  isEntityPartyType,
  type ClientUpdate,
  type PartyUpdate,
} from "@defaa/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { updateClient, type ClientSummary } from "@/lib/api/clients";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { getParty, updateParty, type PartyDetail } from "@/lib/api/parties";
import { useI18n } from "@/lib/i18n";
import {
  partyToForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";
import { nameFieldKey } from "@/lib/party-labels";
import { can } from "@/lib/session";

/**
 * Statuses a client may be moved between. This is deliberately the writable set,
 * not `CLIENT_STATUSES`: ARCHIVED is stamped with `archivedAt` under a database
 * CHECK constraint and is only reachable through `DELETE /clients/:id`, so it is
 * never an option here. Choosing ACTIVE on an archived client is exactly the
 * restore path the API allows.
 */
const WRITABLE_STATUSES = ["PROSPECT", "ACTIVE", "INACTIVE"] as const;
type WritableStatus = (typeof WRITABLE_STATUSES)[number];

/** Identity fields this dialog edits. Party notes stay on the party card. */
const IDENTITY_FIELDS = [
  "displayName",
  "nationalId",
  "registrationNumber",
  "iceNumber",
  "legalRepresentative",
  "phone",
  "email",
  "addressLine",
  "city",
] as const;
type IdentityField = (typeof IDENTITY_FIELDS)[number];

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function writableStatus(status: ClientSummary["status"]): WritableStatus {
  return status === "ARCHIVED" ? "ACTIVE" : status;
}

function dateInput(value: Date | null): string {
  // `<input type="date">` wants a yyyy-mm-dd string; a null since-date is empty.
  return value ? value.toISOString().slice(0, 10) : "";
}

/**
 * The identity fields the user actually changed, validated against the same
 * schema the API parses with. A cleared identifier is left as stored: the party
 * update contract has no null, so blanking a field cannot erase it — the same
 * rule the party card's own edit follows.
 */
export function toIdentityUpdate(
  party: Pick<PartyDetail, "type" | IdentityField>,
  values: PartyFormValues,
): { update: PartyUpdate | null; errors: PartyFormErrors } {
  const validated = validatePartyForm({ ...values, type: party.type });
  if (!validated.input) return { update: null, errors: validated.errors };

  const update: Partial<Record<IdentityField, string>> = {};
  for (const field of IDENTITY_FIELDS) {
    const next = validated.input[field];
    if (next !== undefined && next !== (party[field] ?? undefined)) update[field] = next;
  }
  return { update: Object.keys(update).length > 0 ? update : null, errors: {} };
}

/**
 * تعديل الموكل — one place to correct both halves of a client:
 *
 * - the IDENTITY (name, CIN/RC/ICE, contact), which lives on the party and is
 *   written through `PATCH /parties/:id` — offered only with `party.manage`;
 * - the RELATIONSHIP (the cabinet's reference, status, since-when, notes),
 *   written through `PATCH /clients/:id` — offered only with `client.update`.
 *
 * They are two resources, so they are two writes, identity first. They are not
 * atomic and the dialog does not pretend they are: if the relationship write
 * fails after the identity was saved, the dialog stays open, says so, and a
 * retry re-sends only what is still different. Both permissions are enforced by
 * the API; the panels are hidden only to avoid offering a dead end.
 *
 * Laid out horizontally — two side-by-side panels in a wide dialog — so it fits
 * a laptop screen without scrolling.
 */
export function ClientEditDialog({
  client,
  open,
  onOpenChange,
}: {
  client: ClientSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const canIdentity = can("party.manage");
  const canRelationship = can("client.update");
  const [pending, setPending] = useState(false);

  const partyQuery = useQuery({
    queryKey: ["parties", "detail", client.partyId] as const,
    queryFn: ({ signal }) => getParty(client.partyId, signal),
    enabled: open && canIdentity,
  });

  const both = canIdentity && canRelationship;

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent
        className={
          "max-h-[calc(100dvh-2rem)] overflow-y-auto " + (both ? "sm:max-w-4xl" : "sm:max-w-xl")
        }
      >
        <DialogHeader className="sm:text-start">
          <DialogTitle>{t("client.edit.title")}</DialogTitle>
          <DialogDescription>
            {canIdentity ? t("client.edit.fullSubtitle") : t("client.edit.subtitle")}
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every open starts from the stored values. */}
        <ClientEditForm
          client={client}
          canIdentity={canIdentity}
          canRelationship={canRelationship}
          party={partyQuery.data}
          partyLoading={canIdentity && partyQuery.isPending}
          partyFailed={canIdentity && partyQuery.isError}
          pending={pending}
          setPending={setPending}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ClientEditForm({
  client,
  canIdentity,
  canRelationship,
  party,
  partyLoading,
  partyFailed,
  pending,
  setPending,
  onDone,
}: {
  client: ClientSummary;
  canIdentity: boolean;
  canRelationship: boolean;
  party: PartyDetail | undefined;
  partyLoading: boolean;
  partyFailed: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  // Identity starts from the stored party once it has loaded; the draft only
  // exists after the user types, so a late-arriving party is never clobbered.
  const [identityDraft, setIdentityDraft] = useState<PartyFormValues | null>(null);
  const identity = identityDraft ?? (party ? partyToForm(party) : null);

  const [reference, setReference] = useState(client.reference ?? "");
  const [status, setStatus] = useState<WritableStatus>(writableStatus(client.status));
  const [clientSince, setClientSince] = useState(dateInput(client.clientSince));
  const [notes, setNotes] = useState(client.notes ?? "");

  const [identityErrors, setIdentityErrors] = useState<PartyFormErrors>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [partialSaved, setPartialSaved] = useState(false);

  const setIdentity = (key: keyof PartyFormValues, value: string) => {
    if (!identity) return;
    setIdentityDraft({ ...identity, [key]: value });
  };

  const showApiError = (
    error: unknown,
    setErrors: (errors: Record<string, string>) => void,
    conflict?: Record<string, string>,
  ) => {
    if (error instanceof ApiError && error.code === "CONFLICT" && conflict) {
      setErrors(conflict);
      return;
    }
    if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
      setErrors(
        Object.fromEntries(
          error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
        ),
      );
      return;
    }
    toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();

    // 1. Validate everything before writing anything.
    let identityUpdate: PartyUpdate | null = null;
    let nextIdentityErrors: PartyFormErrors = {};
    if (canIdentity && party && identity) {
      if (identity.displayName.trim() === "") {
        nextIdentityErrors = { displayName: t("validation.required") };
      } else {
        const result = toIdentityUpdate(party, identity);
        identityUpdate = result.update;
        nextIdentityErrors = Object.fromEntries(
          Object.keys(result.errors).map((field) => [field, t("api.error.validation")]),
        );
      }
    }

    let clientUpdate: ClientUpdate | null = null;
    let nextFieldErrors: Record<string, string> = {};
    if (canRelationship) {
      // Status always goes; the schema requires at least one field, and an empty
      // reference/notes/since is left unchanged rather than sent as a blank.
      const parsed = clientUpdateSchema.safeParse({
        status,
        reference: optional(reference),
        clientSince: clientSince === "" ? undefined : new Date(clientSince),
        notes: optional(notes),
      });
      if (parsed.success) {
        clientUpdate = parsed.data;
      } else {
        nextFieldErrors = Object.fromEntries(
          parsed.error.issues.map((issue) => [
            String(issue.path[0] ?? ""),
            t("api.error.validation"),
          ]),
        );
      }
    }

    setIdentityErrors(nextIdentityErrors);
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextIdentityErrors).length > 0 || Object.keys(nextFieldErrors).length > 0) {
      return;
    }
    if (!identityUpdate && !clientUpdate) {
      onDone();
      return;
    }

    setPending(true);
    setPartialSaved(false);
    let identitySaved = false;
    let savedName = client.displayName;
    try {
      // 2. Identity first.
      if (identityUpdate) {
        try {
          const saved = await updateParty(client.partyId, identityUpdate);
          savedName = saved.displayName;
          identitySaved = true;
        } catch (error) {
          showApiError(error, (errors) => setIdentityErrors(errors as PartyFormErrors));
          return;
        }
        // The client list shows the party's name, so both families refresh.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["parties"] }),
          queryClient.invalidateQueries({ queryKey: ["clients"] }),
        ]);
      }

      // 3. Then the relationship.
      if (clientUpdate) {
        try {
          const saved = await updateClient(client.id, clientUpdate);
          savedName = saved.displayName ?? savedName;
        } catch (error) {
          // Not atomic, and said so: the identity write already landed.
          if (identitySaved) setPartialSaved(true);
          showApiError(error, setFieldErrors, {
            reference: t("client.error.referenceTaken"),
          });
          return;
        }
        // «الموكلون والأطراف» shows the client's status beside the identity.
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["clients"] }),
          queryClient.invalidateQueries({ queryKey: ["parties"] }),
        ]);
      }

      toast.success(t("client.edit.saved", { name: savedName }));
      onDone();
    } finally {
      setPending(false);
    }
  };

  const entity = isEntityPartyType(client.partyType);
  const both = canIdentity && canRelationship;

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
      {partialSaved && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          {t("client.edit.partialSaved")}
        </p>
      )}

      <div className={"grid grid-cols-1 gap-6" + (both ? " sm:grid-cols-2" : "")}>
        {canIdentity && (
          <fieldset className="min-w-0 space-y-3">
            <legend className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("client.edit.section.identity")}
            </legend>
            {partyLoading && (
              <div className="space-y-3" data-testid="client-edit-identity-loading">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            )}
            {partyFailed && (
              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {t("client.edit.identityLoadError")}
              </p>
            )}
            {identity && (
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                <Field
                  id="displayName"
                  label={t(nameFieldKey(client.partyType))}
                  required
                  error={identityErrors.displayName}
                  className="sm:col-span-2"
                >
                  <Input
                    id="client-edit-displayName"
                    value={identity.displayName}
                    onChange={(event) => setIdentity("displayName", event.target.value)}
                    aria-required
                    aria-invalid={Boolean(identityErrors.displayName)}
                    aria-describedby={
                      identityErrors.displayName ? "client-edit-displayName-error" : undefined
                    }
                  />
                </Field>
                {entity ? (
                  <>
                    <IdentityInput
                      field="registrationNumber"
                      label={t("party.field.registrationNumber")}
                      ltr
                      value={identity.registrationNumber}
                      error={identityErrors.registrationNumber}
                      onChange={setIdentity}
                    />
                    <IdentityInput
                      field="iceNumber"
                      label={t("party.field.iceNumber")}
                      ltr
                      value={identity.iceNumber}
                      error={identityErrors.iceNumber}
                      onChange={setIdentity}
                    />
                    <IdentityInput
                      field="legalRepresentative"
                      label={t("party.field.legalRepresentative")}
                      value={identity.legalRepresentative}
                      error={identityErrors.legalRepresentative}
                      onChange={setIdentity}
                    />
                  </>
                ) : (
                  <IdentityInput
                    field="nationalId"
                    label={t("party.field.nationalId")}
                    ltr
                    value={identity.nationalId}
                    error={identityErrors.nationalId}
                    onChange={setIdentity}
                  />
                )}
                <IdentityInput
                  field="phone"
                  label={t("party.field.phone")}
                  type="tel"
                  ltr
                  value={identity.phone}
                  error={identityErrors.phone}
                  onChange={setIdentity}
                />
                <IdentityInput
                  field="email"
                  label={t("party.field.email")}
                  type="email"
                  ltr
                  value={identity.email}
                  error={identityErrors.email}
                  onChange={setIdentity}
                />
                <IdentityInput
                  field="city"
                  label={t("party.field.city")}
                  value={identity.city}
                  error={identityErrors.city}
                  onChange={setIdentity}
                />
                <IdentityInput
                  field="addressLine"
                  label={t("party.field.addressLine")}
                  value={identity.addressLine}
                  error={identityErrors.addressLine}
                  onChange={setIdentity}
                  className={entity ? undefined : "sm:col-span-2"}
                />
              </div>
            )}
          </fieldset>
        )}

        {canRelationship && (
          <fieldset className="min-w-0 space-y-3">
            {canIdentity && (
              <legend className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("client.edit.section.relationship")}
              </legend>
            )}
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              <Field
                id="reference"
                label={t("client.field.reference")}
                error={fieldErrors.reference}
              >
                <Input
                  id="client-edit-reference"
                  dir="ltr"
                  className="text-start"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  aria-invalid={Boolean(fieldErrors.reference)}
                  aria-describedby={
                    fieldErrors.reference ? "client-edit-reference-error" : undefined
                  }
                />
              </Field>
              <Field id="status" label={t("clients.col.status")} error={fieldErrors.status}>
                <Select
                  value={status}
                  onValueChange={(value) => setStatus(value as WritableStatus)}
                >
                  <SelectTrigger id="client-edit-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WRITABLE_STATUSES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {t(`client.status.${option}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                id="clientSince"
                label={t("client.field.since")}
                error={fieldErrors.clientSince}
              >
                <DateTimeInput
                  id="client-edit-clientSince"
                  type="date"
                  value={clientSince}
                  onChange={setClientSince}
                  aria-invalid={Boolean(fieldErrors.clientSince)}
                />
              </Field>
              <Field
                id="notes"
                label={t("client.field.notes")}
                error={fieldErrors.notes}
                className="sm:col-span-2"
              >
                <Textarea
                  id="client-edit-notes"
                  rows={3}
                  className="resize-none"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  aria-invalid={Boolean(fieldErrors.notes)}
                />
              </Field>
            </div>

            {client.status === "ARCHIVED" && (
              <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {t("client.edit.restoreHint")}
              </p>
            )}
          </fieldset>
        )}
      </div>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          className="bg-navy text-navy-foreground hover:bg-navy/90"
          disabled={pending || partyLoading}
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {t("common.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function IdentityInput({
  field,
  label,
  value,
  error,
  onChange,
  ltr,
  type,
  className,
}: {
  field: IdentityField;
  label: string;
  value: string;
  error?: string;
  onChange: (key: IdentityField, value: string) => void;
  ltr?: boolean;
  type?: string;
  className?: string;
}) {
  return (
    <Field id={field} label={label} error={error} className={className}>
      <Input
        id={`client-edit-${field}`}
        type={type}
        dir={ltr ? "ltr" : undefined}
        className={ltr ? "text-start" : undefined}
        value={value}
        onChange={(event) => onChange(field, event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `client-edit-${field}-error` : undefined}
      />
    </Field>
  );
}

function Field({
  id,
  label,
  required,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={"space-y-1.5" + (className ? ` ${className}` : "")}>
      <Label htmlFor={`client-edit-${id}`} required={required}>
        {label}
      </Label>
      {children}
      {error && (
        <p id={`client-edit-${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
