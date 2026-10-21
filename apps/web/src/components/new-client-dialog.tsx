import {
  clientCreateSchema,
  partyCreateSchema,
  type ClientCreate,
  type PartyCreate,
  type PartyType,
} from "@defaa/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import { createClient, type ClientSummary } from "@/lib/api/clients";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { createParty, listParties, PARTY_PAGE_SIZE_DEFAULT } from "@/lib/api/parties";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

const PARTY_TYPES: readonly PartyType[] = [
  "PERSON",
  "COMPANY",
  "ORGANIZATION",
  "ADMINISTRATION",
  "OTHER",
];

/** Statuses a new client may carry. ARCHIVED is `DELETE /clients/:id`, never a form value. */
const CREATABLE_STATUSES = ["PROSPECT", "ACTIVE", "INACTIVE"] as const;
type CreatableStatus = (typeof CREATABLE_STATUSES)[number];

/**
 * Whether the identity behind the client already exists in the cabinet.
 *
 * A client is a representation relationship, not a person (ADR 0013), so
 * registering one always needs a party to point at. The same human is often
 * already recorded — as an opposing party in another matter, say — and creating
 * a second identity row for them would split their history in two.
 */
type IdentityMode = "new" | "existing";

interface PartyFormState {
  type: PartyType;
  displayName: string;
  nationalId: string;
  registrationNumber: string;
  iceNumber: string;
  legalRepresentative: string;
  phone: string;
  email: string;
  city: string;
}

interface ClientFormState {
  reference: string;
  status: CreatableStatus;
  clientSince: string;
  notes: string;
}

const EMPTY_PARTY: PartyFormState = {
  type: "PERSON",
  displayName: "",
  nationalId: "",
  registrationNumber: "",
  iceNumber: "",
  legalRepresentative: "",
  phone: "",
  email: "",
  city: "",
};

const EMPTY_CLIENT: ClientFormState = {
  reference: "",
  status: "ACTIVE",
  clientSince: "",
  notes: "",
};

/** Empty optional text is absent, not an empty string — the schemas reject `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function isEntity(type: PartyType): boolean {
  return type !== "PERSON";
}

/**
 * Registers a new client of the cabinet.
 *
 * Two writes, in a fixed order: the identity (`POST /parties`) and then the
 * representation relationship (`POST /clients`) pointing at it. They are
 * separate endpoints because they are separate facts — a party exists whether
 * or not the firm acts for them — and the split is what lets the same person be
 * this cabinet's client and another matter's opposing party without a duplicate
 * identity row. When the party already exists, only the second write happens.
 *
 * If the client write fails after the party was created, the party survives:
 * that is deliberate. The identity is correct and re-usable, so the retry picks
 * it from the existing-party list rather than recording the person twice.
 */
export function NewClientDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (client: ClientSummary) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canManageParties = can("party.manage");

  // Without `party.manage` a new identity cannot be recorded at all, so the
  // dialog opens on the only path that can succeed.
  const [mode, setMode] = useState<IdentityMode>(canManageParties ? "new" : "existing");
  const [party, setParty] = useState<PartyFormState>(EMPTY_PARTY);
  const [client, setClient] = useState<ClientFormState>(EMPTY_CLIENT);
  const [partyId, setPartyId] = useState("");
  const [partySearch, setPartySearch] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const partyQuery = useQuery({
    queryKey: ["parties", "client-identity", partySearch],
    queryFn: ({ signal }) =>
      listParties(
        {
          ...(partySearch ? { search: partySearch } : {}),
          page: 1,
          pageSize: PARTY_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: open && mode === "existing" && can("party.view"),
  });

  const close = () => {
    onOpenChange(false);
    setParty(EMPTY_PARTY);
    setClient(EMPTY_CLIENT);
    setPartyId("");
    setPartySearch("");
    setFieldErrors({});
    setMode(canManageParties ? "new" : "existing");
  };

  const mutation = useMutation({
    mutationFn: async (input: {
      party: PartyCreate | null;
      client: Omit<ClientCreate, "partyId">;
      partyId: string;
    }): Promise<ClientSummary> => {
      const identityId = input.party ? (await createParty(input.party)).id : input.partyId;
      return createClient({ ...input.client, partyId: identityId });
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      await queryClient.invalidateQueries({ queryKey: ["parties"] });
      toast.success(t("client.new.created", { name: created.displayName }));
      onCreated?.(created);
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT") {
        // Two conflicts reach here: the cabinet already uses this client
        // reference, or this party is already registered as a client. The
        // field-level code says which, so the message points at the input to
        // change rather than blaming the request as a whole.
        const field = error.fieldErrors[0]?.field;
        setFieldErrors(
          field === "partyId"
            ? { partyId: t("client.error.alreadyClient") }
            : { reference: t("client.error.referenceTaken") },
        );
        return;
      }
      if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
        setFieldErrors(
          Object.fromEntries(
            error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
          ),
        );
        return;
      }
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();

    const relationship = {
      reference: optional(client.reference),
      status: client.status,
      clientSince: client.clientSince === "" ? undefined : new Date(client.clientSince),
      notes: optional(client.notes),
    };

    if (mode === "existing") {
      if (!partyId) {
        setFieldErrors({ partyId: t("client.error.partyRequired") });
        return;
      }
      const parsed = clientCreateSchema.safeParse({ ...relationship, partyId });
      if (!parsed.success) {
        setFieldErrors(issuesToFields(parsed.error.issues, t("api.error.validation")));
        return;
      }
      setFieldErrors({});
      mutation.mutate({ party: null, client: relationship, partyId });
      return;
    }

    // Identifiers are validated against the party type server-side: a person has
    // no RC or ICE and a company has no CIN. The form only ever sends the set
    // that matches the chosen type, so the two never disagree.
    const identity = {
      type: party.type,
      displayName: party.displayName.trim(),
      ...(isEntity(party.type)
        ? {
            registrationNumber: optional(party.registrationNumber),
            iceNumber: optional(party.iceNumber),
            legalRepresentative: optional(party.legalRepresentative),
          }
        : { nationalId: optional(party.nationalId) }),
      phone: optional(party.phone),
      email: optional(party.email),
      city: optional(party.city),
    };

    const parsedParty = partyCreateSchema.safeParse(identity);
    if (!parsedParty.success) {
      setFieldErrors(issuesToFields(parsedParty.error.issues, t("api.error.validation")));
      return;
    }
    // The relationship is checked with a placeholder id: the real one only
    // exists after the party write, and validating the rest first means a bad
    // reference never creates an orphan identity.
    const parsedClient = clientCreateSchema.safeParse({
      ...relationship,
      partyId: "00000000-0000-4000-8000-000000000000",
    });
    if (!parsedClient.success) {
      setFieldErrors(issuesToFields(parsedClient.error.issues, t("api.error.validation")));
      return;
    }

    setFieldErrors({});
    mutation.mutate({ party: parsedParty.data, client: relationship, partyId: "" });
  };

  const parties = partyQuery.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      {/* Wide and two-paned so the whole form fits a laptop screen without
          scrolling: identity first (the right pane in RTL), the representation
          relationship beside it. The panes stack on narrow screens. */}
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("client.new.title")}</DialogTitle>
          <DialogDescription>{t("client.new.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
            <fieldset className="min-w-0 space-y-3 rounded-lg border border-border p-4">
              <legend className="px-1 text-sm font-semibold text-foreground">
                {t("client.new.panel.identity")}
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {canManageParties && (
                  <Field
                    id="identity-mode"
                    label={t("client.new.identity")}
                    className="sm:col-span-2"
                  >
                    <Select value={mode} onValueChange={(value) => setMode(value as IdentityMode)}>
                      <SelectTrigger id="identity-mode">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="new">{t("client.new.identity.new")}</SelectItem>
                        <SelectItem value="existing">
                          {t("client.new.identity.existing")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                )}

                {mode === "existing" ? (
                  <>
                    <Field
                      id="party-search"
                      label={t("client.new.searchParty")}
                      className="sm:col-span-2"
                    >
                      <Input
                        id="party-search"
                        value={partySearch}
                        onChange={(event) => setPartySearch(event.target.value)}
                        placeholder={t("parties.search")}
                      />
                    </Field>
                    <Field
                      id="partyId"
                      label={t("client.new.party")}
                      error={fieldErrors.partyId}
                      required
                      className="sm:col-span-2"
                    >
                      <Select value={partyId} onValueChange={setPartyId}>
                        <SelectTrigger
                          id="partyId"
                          aria-required="true"
                          aria-invalid={Boolean(fieldErrors.partyId)}
                        >
                          <SelectValue placeholder={t("client.new.party.placeholder")} />
                        </SelectTrigger>
                        <SelectContent>
                          {parties.map((option) => (
                            <SelectItem key={option.id} value={option.id}>
                              {option.displayName} — {t(`party.type.${option.type}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {partyQuery.isSuccess && parties.length === 0 && (
                        <p className="text-xs text-muted-foreground">
                          {t("client.new.party.empty")}
                        </p>
                      )}
                    </Field>
                  </>
                ) : (
                  <>
                    <Field id="party-type" label={t("party.field.type")} required>
                      <Select
                        value={party.type}
                        onValueChange={(value) =>
                          setParty((current) => ({ ...current, type: value as PartyType }))
                        }
                      >
                        <SelectTrigger id="party-type" aria-required="true">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PARTY_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>
                              {t(`party.type.${type}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field
                      id="displayName"
                      label={
                        isEntity(party.type)
                          ? t("party.field.entityName")
                          : t("party.field.displayName")
                      }
                      error={fieldErrors.displayName}
                      required
                    >
                      <Input
                        id="displayName"
                        aria-required="true"
                        value={party.displayName}
                        onChange={(event) =>
                          setParty((current) => ({ ...current, displayName: event.target.value }))
                        }
                        aria-invalid={Boolean(fieldErrors.displayName)}
                      />
                    </Field>

                    {/* Offered by type, because the API refuses the wrong one: a person
                  has no RC or ICE, an entity has no CIN. */}
                    {isEntity(party.type) ? (
                      <>
                        <Field
                          id="registrationNumber"
                          label={t("party.field.registrationNumber")}
                          error={fieldErrors.registrationNumber}
                        >
                          <Input
                            id="registrationNumber"
                            dir="ltr"
                            value={party.registrationNumber}
                            onChange={(event) =>
                              setParty((current) => ({
                                ...current,
                                registrationNumber: event.target.value,
                              }))
                            }
                          />
                        </Field>
                        <Field
                          id="iceNumber"
                          label={t("party.field.iceNumber")}
                          error={fieldErrors.iceNumber}
                        >
                          <Input
                            id="iceNumber"
                            dir="ltr"
                            value={party.iceNumber}
                            onChange={(event) =>
                              setParty((current) => ({ ...current, iceNumber: event.target.value }))
                            }
                          />
                        </Field>
                      </>
                    ) : (
                      <Field
                        id="nationalId"
                        label={t("party.field.nationalId")}
                        error={fieldErrors.nationalId}
                      >
                        <Input
                          id="nationalId"
                          dir="ltr"
                          value={party.nationalId}
                          onChange={(event) =>
                            setParty((current) => ({ ...current, nationalId: event.target.value }))
                          }
                        />
                      </Field>
                    )}

                    {isEntity(party.type) && (
                      <Field
                        id="legalRepresentative"
                        label={t("party.field.legalRepresentative")}
                        error={fieldErrors.legalRepresentative}
                      >
                        <Input
                          id="legalRepresentative"
                          value={party.legalRepresentative}
                          onChange={(event) =>
                            setParty((current) => ({
                              ...current,
                              legalRepresentative: event.target.value,
                            }))
                          }
                        />
                      </Field>
                    )}

                    <Field id="phone" label={t("party.field.phone")} error={fieldErrors.phone}>
                      <Input
                        id="phone"
                        dir="ltr"
                        value={party.phone}
                        onChange={(event) =>
                          setParty((current) => ({ ...current, phone: event.target.value }))
                        }
                      />
                    </Field>
                    <Field id="email" label={t("party.field.email")} error={fieldErrors.email}>
                      <Input
                        id="email"
                        dir="ltr"
                        type="email"
                        value={party.email}
                        onChange={(event) =>
                          setParty((current) => ({ ...current, email: event.target.value }))
                        }
                        aria-invalid={Boolean(fieldErrors.email)}
                      />
                    </Field>

                    <Field id="city" label={t("party.field.city")} error={fieldErrors.city}>
                      <Input
                        id="city"
                        value={party.city}
                        onChange={(event) =>
                          setParty((current) => ({ ...current, city: event.target.value }))
                        }
                      />
                    </Field>
                  </>
                )}
              </div>
            </fieldset>

            <fieldset className="min-w-0 space-y-3 rounded-lg border border-border p-4">
              <legend className="px-1 text-sm font-semibold text-foreground">
                {t("client.new.panel.relationship")}
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  id="reference"
                  label={t("client.field.reference")}
                  error={fieldErrors.reference}
                >
                  <Input
                    id="reference"
                    dir="ltr"
                    value={client.reference}
                    onChange={(event) =>
                      setClient((current) => ({ ...current, reference: event.target.value }))
                    }
                    aria-invalid={Boolean(fieldErrors.reference)}
                  />
                </Field>
                <Field id="status" label={t("clients.col.status")}>
                  <Select
                    value={client.status}
                    onValueChange={(value) =>
                      setClient((current) => ({ ...current, status: value as CreatableStatus }))
                    }
                  >
                    <SelectTrigger id="status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CREATABLE_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {t(`client.status.${status}`)}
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
                    id="clientSince"
                    type="date"
                    value={client.clientSince}
                    onChange={(value) =>
                      setClient((current) => ({ ...current, clientSince: value }))
                    }
                  />
                </Field>

                <Field
                  id="notes"
                  label={t("client.field.notes")}
                  error={fieldErrors.notes}
                  className="sm:col-span-2"
                >
                  <Textarea
                    id="notes"
                    rows={4}
                    value={client.notes}
                    onChange={(event) =>
                      setClient((current) => ({ ...current, notes: event.target.value }))
                    }
                  />
                </Field>
              </div>
            </fieldset>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              disabled={mutation.isPending}
            >
              {t("client.new.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function issuesToFields(
  issues: Array<{ path: PropertyKey[] }>,
  message: string,
): Record<string, string> {
  return Object.fromEntries(issues.map((issue) => [String(issue.path[0] ?? ""), message]));
}

function Field({
  id,
  label,
  error,
  required,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  /** Mirrors the contract: only what `partyCreateSchema`/`clientCreateSchema` require. */
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className ? `space-y-1.5 ${className}` : "space-y-1.5"}>
      <Label htmlFor={id} required={required}>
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
