import { isEntityPartyType, type PartyType } from "@dossier-calm/contracts";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import type { PartyFormErrors, PartyFormValues } from "@/lib/party-form-values";
import { PARTY_TYPE_OPTIONS, nameFieldKey, partyTypeKey } from "@/lib/party-labels";

/**
 * The single party identity form, used for both creating and editing. Fields
 * adapt to the party type: a person is asked for a CIN, a legal entity for its
 * commercial registration, ICE, and legal representative. The API rejects the
 * wrong identifier for a type, so offering it would only invite a 422.
 *
 * Validation is `partyCreateSchema` from `@dossier-calm/contracts` — the exact
 * schema the API parses with, so the client cannot drift into accepting
 * something the server refuses.
 */

function Field({
  label,
  htmlFor,
  error,
  required,
  children,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>
        {label}
        {required && " *"}
      </Label>
      {children}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function PartyForm({
  values,
  errors,
  onChange,
  /** Editing keeps the stored type: changing it would strand the identifiers. */
  lockType = false,
}: {
  values: PartyFormValues;
  errors: PartyFormErrors;
  onChange: (values: PartyFormValues) => void;
  lockType?: boolean;
}) {
  const { t } = useI18n();
  const entity = useMemo(() => isEntityPartyType(values.type), [values.type]);
  const set = <K extends keyof PartyFormValues>(key: K, value: PartyFormValues[K]) =>
    onChange({ ...values, [key]: value });

  return (
    <div className="space-y-4">
      <Field label={t("party.field.type")} required>
        <Select
          value={values.type}
          disabled={lockType}
          onValueChange={(v) => set("type", v as PartyType)}
        >
          <SelectTrigger>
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
      </Field>

      <Field
        label={t(nameFieldKey(values.type))}
        htmlFor="party-name"
        error={errors.displayName}
        required
      >
        <Input
          id="party-name"
          value={values.displayName}
          onChange={(e) => set("displayName", e.target.value)}
        />
      </Field>

      {entity ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            label={t("party.field.registrationNumber")}
            htmlFor="party-rc"
            error={errors.registrationNumber}
          >
            <Input
              id="party-rc"
              value={values.registrationNumber}
              onChange={(e) => set("registrationNumber", e.target.value)}
            />
          </Field>
          <Field label={t("party.field.iceNumber")} htmlFor="party-ice" error={errors.iceNumber}>
            <Input
              id="party-ice"
              dir="ltr"
              className="text-start"
              value={values.iceNumber}
              onChange={(e) => set("iceNumber", e.target.value)}
            />
          </Field>
          <Field
            label={t("party.field.legalRepresentative")}
            htmlFor="party-rep"
            error={errors.legalRepresentative}
          >
            <Input
              id="party-rep"
              value={values.legalRepresentative}
              onChange={(e) => set("legalRepresentative", e.target.value)}
            />
          </Field>
        </div>
      ) : (
        <Field label={t("party.field.nationalId")} htmlFor="party-cin" error={errors.nationalId}>
          <Input
            id="party-cin"
            dir="ltr"
            className="text-start"
            value={values.nationalId}
            onChange={(e) => set("nationalId", e.target.value)}
          />
        </Field>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("party.field.phone")} htmlFor="party-phone" error={errors.phone}>
          <Input
            id="party-phone"
            type="tel"
            dir="ltr"
            className="text-start"
            value={values.phone}
            onChange={(e) => set("phone", e.target.value)}
          />
        </Field>
        <Field label={t("party.field.email")} htmlFor="party-email" error={errors.email}>
          <Input
            id="party-email"
            type="email"
            dir="ltr"
            className="text-start"
            value={values.email}
            onChange={(e) => set("email", e.target.value)}
          />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("party.field.addressLine")} htmlFor="party-address">
          <Input
            id="party-address"
            value={values.addressLine}
            onChange={(e) => set("addressLine", e.target.value)}
          />
        </Field>
        <Field label={t("party.field.city")} htmlFor="party-city">
          <Input
            id="party-city"
            value={values.city}
            onChange={(e) => set("city", e.target.value)}
          />
        </Field>
      </div>

      <Field label={t("party.field.notes")} htmlFor="party-notes">
        <Textarea
          id="party-notes"
          rows={3}
          value={values.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </Field>
    </div>
  );
}

/** Save/cancel pair shared by the party dialogs, with a busy state. */
export function FormActions({
  onCancel,
  submitting,
  submitLabel,
}: {
  onCancel: () => void;
  submitting: boolean;
  submitLabel?: string;
}) {
  const { t } = useI18n();
  const [label] = useState(submitLabel ?? t("common.save"));
  return (
    <>
      <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
        {t("common.cancel")}
      </Button>
      <Button
        type="submit"
        disabled={submitting}
        className="bg-navy text-navy-foreground hover:bg-navy/90"
      >
        {label}
      </Button>
    </>
  );
}
