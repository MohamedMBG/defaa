import {
  isEntityPartyType,
  partyCreateSchema,
  type PartyCreate,
  type PartyType,
} from "@dossier-calm/contracts";

/**
 * Pure form state for a party identity, kept out of the component so validation
 * is testable without a DOM.
 *
 * Validation is `partyCreateSchema` from `@dossier-calm/contracts` — the exact
 * schema the API parses with — so the client cannot drift into accepting a
 * record the server would reject.
 */

export type PartyFormValues = {
  type: PartyType;
  displayName: string;
  nationalId: string;
  registrationNumber: string;
  iceNumber: string;
  legalRepresentative: string;
  phone: string;
  email: string;
  addressLine: string;
  city: string;
  notes: string;
};

export const emptyPartyForm: PartyFormValues = {
  type: "PERSON",
  displayName: "",
  nationalId: "",
  registrationNumber: "",
  iceNumber: "",
  legalRepresentative: "",
  phone: "",
  email: "",
  addressLine: "",
  city: "",
  notes: "",
};

/**
 * Drops blanks so an untouched optional field is absent rather than an empty
 * string, and filters identifiers by type: a company has no CIN and a person no
 * RC/ICE, which the API rejects outright.
 */
export function toPartyInput(values: PartyFormValues): unknown {
  const entity = isEntityPartyType(values.type);
  const trimmed = (value: string) => (value.trim() === "" ? undefined : value.trim());

  return {
    type: values.type,
    displayName: values.displayName.trim(),
    nationalId: entity ? undefined : trimmed(values.nationalId),
    registrationNumber: entity ? trimmed(values.registrationNumber) : undefined,
    iceNumber: entity ? trimmed(values.iceNumber) : undefined,
    legalRepresentative: entity ? trimmed(values.legalRepresentative) : undefined,
    phone: trimmed(values.phone),
    email: trimmed(values.email),
    addressLine: trimmed(values.addressLine),
    city: trimmed(values.city),
    notes: trimmed(values.notes),
  };
}

export function partyToForm(
  party: Partial<Record<keyof PartyFormValues, string | null>> & { type: PartyType },
): PartyFormValues {
  return {
    ...emptyPartyForm,
    ...Object.fromEntries(Object.entries(party).map(([key, value]) => [key, value ?? ""])),
    type: party.type,
  } as PartyFormValues;
}

/** Field-keyed validation messages, resolved from the shared schema. */
export type PartyFormErrors = Partial<Record<keyof PartyFormValues, string>>;

export function validatePartyForm(values: PartyFormValues): {
  input: PartyCreate | null;
  errors: PartyFormErrors;
} {
  const parsed = partyCreateSchema.safeParse(toPartyInput(values));
  if (parsed.success) return { input: parsed.data, errors: {} };

  const errors: PartyFormErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as keyof PartyFormValues | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return { input: null, errors };
}
