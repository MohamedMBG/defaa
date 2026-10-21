import { clientCreateSchema, type ClientCreate } from "@defaa/contracts";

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
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Statuses a new client may carry. ARCHIVED is `DELETE /clients/:id`, never a form value. */
export const CREATABLE_CLIENT_STATUSES = ["PROSPECT", "ACTIVE", "INACTIVE"] as const;
type CreatableStatus = (typeof CREATABLE_CLIENT_STATUSES)[number];

/** The representation relationship (ADR 0013) as form state — never the identity. */
export interface ClientRelationshipValues {
  reference: string;
  status: CreatableStatus;
  clientSince: string;
  notes: string;
}

export const emptyClientRelationship: ClientRelationshipValues = {
  reference: "",
  status: "ACTIVE",
  clientSince: "",
  notes: "",
};

export type ClientRelationshipErrors = Partial<Record<keyof ClientRelationshipValues, string>>;

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * Validates the relationship with the exact schema the API parses with. The
 * party id is a placeholder when the identity does not exist yet: checking the
 * rest first means a bad reference never leaves an orphan identity behind.
 */
export function validateClientRelationship(
  values: ClientRelationshipValues,
  partyId = "00000000-0000-4000-8000-000000000000",
): { input: Omit<ClientCreate, "partyId"> | null; errors: ClientRelationshipErrors } {
  const parsed = clientCreateSchema.safeParse({
    partyId,
    reference: optional(values.reference),
    status: values.status,
    clientSince: values.clientSince === "" ? undefined : new Date(values.clientSince),
    notes: optional(values.notes),
  });
  if (parsed.success) {
    const { partyId: _partyId, ...input } = parsed.data;
    void _partyId;
    return { input, errors: {} };
  }
  const errors: ClientRelationshipErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as keyof ClientRelationshipValues | undefined;
    if (field && field in values && !errors[field]) errors[field] = issue.message;
  }
  return { input: null, errors };
}

function Field({
  id,
  label,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * رقم الموكل، الحالة، موكل منذ، ملاحظات — the relationship half of a client,
 * shared by the unified create dialog and «تسجيل كموكل». None of these is
 * required by `clientCreateSchema`, so none carries the red asterisk.
 */
export function ClientRelationshipFields({
  values,
  errors,
  onChange,
}: {
  values: ClientRelationshipValues;
  errors: ClientRelationshipErrors;
  onChange: (values: ClientRelationshipValues) => void;
}) {
  const { t } = useI18n();
  const set = <K extends keyof ClientRelationshipValues>(
    key: K,
    value: ClientRelationshipValues[K],
  ) => onChange({ ...values, [key]: value });

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      <Field id="client-reference" label={t("client.field.reference")} error={errors.reference}>
        <Input
          id="client-reference"
          dir="ltr"
          className="text-start"
          value={values.reference}
          aria-invalid={Boolean(errors.reference)}
          onChange={(event) => set("reference", event.target.value)}
        />
      </Field>
      <Field id="client-status" label={t("clients.col.status")}>
        <Select
          value={values.status}
          onValueChange={(value) => set("status", value as CreatableStatus)}
        >
          <SelectTrigger id="client-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CREATABLE_CLIENT_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {t(`client.status.${status}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field
        id="client-since"
        label={t("client.field.since")}
        error={errors.clientSince}
        className="sm:col-span-2"
      >
        <DateTimeInput
          id="client-since"
          type="date"
          value={values.clientSince}
          onChange={(value) => set("clientSince", value)}
        />
      </Field>
      <Field
        id="client-notes"
        label={t("client.field.notes")}
        error={errors.notes}
        className="sm:col-span-2"
      >
        <Textarea
          id="client-notes"
          rows={3}
          value={values.notes}
          onChange={(event) => set("notes", event.target.value)}
        />
      </Field>
    </div>
  );
}
