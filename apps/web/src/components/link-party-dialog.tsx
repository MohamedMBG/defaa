import {
  casePartyCreateSchema,
  partyCreateSchema,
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import {
  createParty,
  linkDossierParty,
  listParties,
  PARTY_PAGE_SIZE_DEFAULT,
} from "@/lib/api/parties";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { PARTY_ROLE_OPTIONS, nameFieldKey, partyRoleKey, partyTypeKey } from "@/lib/party-labels";
import {
  emptyCasePartyValues,
  toCasePartyInput,
  type CasePartyValues,
} from "@/lib/case-party-values";

const PARTY_TYPES: readonly PartyType[] = [
  "PERSON",
  "COMPANY",
  "ORGANIZATION",
  "ADMINISTRATION",
  "OTHER",
];

/** Whether the identity being linked already exists in the cabinet. */
type IdentityMode = "existing" | "new";

interface PartyFormState {
  type: PartyType;
  displayName: string;
  nationalId: string;
  registrationNumber: string;
  iceNumber: string;
  phone: string;
}

const EMPTY_PARTY: PartyFormState = {
  type: "PERSON",
  displayName: "",
  nationalId: "",
  registrationNumber: "",
  iceNumber: "",
  phone: "",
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
 * ربط طرف بالملف — attaches a party (الطرف) to a dossier with a case-specific
 * legal role.
 *
 * IT NEVER CREATES A CLIENT. `isFirmClient` is forced to `false` here and is not
 * offered as a control: naming موكل المكتب is a representation decision made on
 * the client screens (`POST /clients/:id/dossiers`), while this dialog records
 * who the client's matter is against or with. Letting one form do both is
 * exactly the conflation the domain forbids — a party must never become a client
 * as a side effect of being linked to a file.
 *
 * Two writes at most, in a fixed order: the identity (`POST /parties`) when it
 * is new, then the involvement (`POST /dossiers/:id/parties`). If the link fails
 * after the party was created the identity survives — it is correct and
 * re-usable, so the retry picks it from the existing list rather than recording
 * the person twice (the `NewClientDialog` rule).
 */
export function LinkPartyDialog({
  dossierId,
  open,
  onOpenChange,
}: {
  dossierId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canViewParties = can("party.view");

  const [mode, setMode] = useState<IdentityMode>("existing");
  const [party, setParty] = useState<PartyFormState>(EMPTY_PARTY);
  const [partyId, setPartyId] = useState("");
  const [partySearch, setPartySearch] = useState("");
  // The firm-client flag is deliberately absent from the form; the value below
  // is what gets sent, and it is always false.
  const [involvement, setInvolvement] = useState<CasePartyValues>(emptyCasePartyValues);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const partyQuery = useQuery({
    queryKey: ["parties", "case-link", partySearch] as const,
    queryFn: ({ signal }) =>
      listParties(
        {
          ...(partySearch ? { search: partySearch } : {}),
          page: 1,
          pageSize: PARTY_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: open && mode === "existing" && canViewParties,
  });

  const close = () => {
    onOpenChange(false);
    setMode("existing");
    setParty(EMPTY_PARTY);
    setPartyId("");
    setPartySearch("");
    setInvolvement(emptyCasePartyValues);
    setFieldErrors({});
  };

  const mutation = useMutation({
    mutationFn: async (input: { party: PartyCreate | null; partyId: string }) => {
      const identityId = input.party ? (await createParty(input.party)).id : input.partyId;
      return linkDossierParty(dossierId, {
        ...toCasePartyInput(involvement),
        // Never negotiable from this screen: a party linked to a file is not
        // thereby the firm's client.
        isFirmClient: false,
        partyId: identityId,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["dossiers", "parties", dossierId] });
      await queryClient.invalidateQueries({ queryKey: ["parties"] });
      toast.success(t("caseParties.toast.linked"));
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
        setFieldErrors(
          Object.fromEntries(
            error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
          ),
        );
        return;
      }
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "caseParties.error.link"));
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();

    const link = { ...toCasePartyInput(involvement), isFirmClient: false };

    if (mode === "existing") {
      if (!partyId) {
        setFieldErrors({ partyId: t("caseParties.error.partyRequired") });
        return;
      }
      const parsed = casePartyCreateSchema.safeParse({ ...link, partyId });
      if (!parsed.success) {
        setFieldErrors(issuesToFields(parsed.error.issues, t("api.error.validation")));
        return;
      }
      setFieldErrors({});
      mutation.mutate({ party: null, partyId });
      return;
    }

    // Identifiers are validated against the party type server-side: a person has
    // no RC or ICE and a company has no CIN, so only the matching set is sent.
    const identity = {
      type: party.type,
      displayName: party.displayName.trim(),
      ...(isEntity(party.type)
        ? {
            registrationNumber: optional(party.registrationNumber),
            iceNumber: optional(party.iceNumber),
          }
        : { nationalId: optional(party.nationalId) }),
      phone: optional(party.phone),
    };

    const parsedParty = partyCreateSchema.safeParse(identity);
    if (!parsedParty.success) {
      setFieldErrors(issuesToFields(parsedParty.error.issues, t("api.error.validation")));
      return;
    }
    // The link is checked with a placeholder id: the real one only exists after
    // the party write, and validating the role first means a bad role never
    // creates an orphan identity.
    const parsedLink = casePartyCreateSchema.safeParse({
      ...link,
      partyId: "00000000-0000-4000-8000-000000000000",
    });
    if (!parsedLink.success) {
      setFieldErrors(issuesToFields(parsedLink.error.issues, t("api.error.validation")));
      return;
    }

    setFieldErrors({});
    mutation.mutate({ party: parsedParty.data, partyId: "" });
  };

  const options = partyQuery.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("caseParties.link.title")}</DialogTitle>
          <DialogDescription>{t("caseParties.link.desc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <Field id="party-identity-mode" label={t("caseParties.link.identity")}>
            <Select value={mode} onValueChange={(value) => setMode(value as IdentityMode)}>
              <SelectTrigger id="party-identity-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="existing">{t("caseParties.addExisting")}</SelectItem>
                <SelectItem value="new">{t("caseParties.addNew")}</SelectItem>
              </SelectContent>
            </Select>
          </Field>

          {mode === "existing" ? (
            <>
              <Field id="case-party-search" label={t("caseParties.picker.search")}>
                <Input
                  id="case-party-search"
                  value={partySearch}
                  onChange={(event) => setPartySearch(event.target.value)}
                  placeholder={t("parties.search")}
                />
              </Field>
              <Field
                id="case-party-id"
                label={t("caseParties.dialog.pick")}
                error={fieldErrors.partyId}
                required
              >
                <Select value={partyId} onValueChange={setPartyId}>
                  <SelectTrigger
                    id="case-party-id"
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.partyId)}
                  >
                    <SelectValue placeholder={t("client.new.party.placeholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.displayName} — {t(partyTypeKey(option.type))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {partyQuery.isSuccess && options.length === 0 && (
                  <p className="text-xs text-muted-foreground">{t("caseParties.picker.empty")}</p>
                )}
              </Field>
            </>
          ) : (
            <>
              <Field id="new-party-type" label={t("party.field.type")} required>
                <Select
                  value={party.type}
                  onValueChange={(value) =>
                    setParty((current) => ({ ...current, type: value as PartyType }))
                  }
                >
                  <SelectTrigger id="new-party-type" aria-required="true">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PARTY_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {t(partyTypeKey(type))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field
                id="new-party-name"
                label={t(nameFieldKey(party.type))}
                error={fieldErrors.displayName}
                required
              >
                <Input
                  id="new-party-name"
                  aria-required="true"
                  value={party.displayName}
                  onChange={(event) =>
                    setParty((current) => ({ ...current, displayName: event.target.value }))
                  }
                  aria-invalid={Boolean(fieldErrors.displayName)}
                />
              </Field>

              {isEntity(party.type) ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field
                    id="new-party-rc"
                    label={t("party.field.registrationNumber")}
                    error={fieldErrors.registrationNumber}
                  >
                    <Input
                      id="new-party-rc"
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
                    id="new-party-ice"
                    label={t("party.field.iceNumber")}
                    error={fieldErrors.iceNumber}
                  >
                    <Input
                      id="new-party-ice"
                      dir="ltr"
                      value={party.iceNumber}
                      onChange={(event) =>
                        setParty((current) => ({ ...current, iceNumber: event.target.value }))
                      }
                    />
                  </Field>
                </div>
              ) : (
                <Field
                  id="new-party-cin"
                  label={t("party.field.nationalId")}
                  error={fieldErrors.nationalId}
                >
                  <Input
                    id="new-party-cin"
                    dir="ltr"
                    value={party.nationalId}
                    onChange={(event) =>
                      setParty((current) => ({ ...current, nationalId: event.target.value }))
                    }
                  />
                </Field>
              )}

              <Field id="new-party-phone" label={t("party.field.phone")} error={fieldErrors.phone}>
                <Input
                  id="new-party-phone"
                  dir="ltr"
                  value={party.phone}
                  onChange={(event) =>
                    setParty((current) => ({ ...current, phone: event.target.value }))
                  }
                />
              </Field>
            </>
          )}

          <Field
            id="case-party-role"
            label={t("caseParties.field.role")}
            error={fieldErrors.role}
            required
          >
            <Select
              value={involvement.role}
              onValueChange={(value) =>
                setInvolvement((current) => ({
                  ...current,
                  role: value as CasePartyValues["role"],
                }))
              }
            >
              <SelectTrigger id="case-party-role" aria-required="true">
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
          </Field>

          {involvement.role === "OTHER" && (
            <Field
              id="case-party-role-label"
              label={t("caseParties.field.roleLabel")}
              error={fieldErrors.roleLabel}
            >
              <Input
                id="case-party-role-label"
                value={involvement.roleLabel}
                onChange={(event) =>
                  setInvolvement((current) => ({ ...current, roleLabel: event.target.value }))
                }
              />
            </Field>
          )}

          <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {t("caseParties.link.notClientHint")}
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              disabled={mutation.isPending}
            >
              {t("caseParties.link.submit")}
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
  children,
}: {
  id: string;
  label: string;
  error?: string;
  /** Mirrors the contract: only what `casePartyCreateSchema`/`partyCreateSchema` require. */
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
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
