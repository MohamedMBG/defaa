import { dossierUpdateSchema, type DossierUpdate } from "@defaa/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil } from "lucide-react";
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
import { updateDossier, type DossierSummary } from "@/lib/api/dossiers";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import {
  CREATABLE_DOSSIER_STATUSES,
  type CreatableDossierStatus,
} from "@/lib/dossier-intake-values";
import {
  DOSSIER_CATEGORIES,
  DOSSIER_STAGES,
  dossierCategoryKey,
  dossierStageKey,
  dossierStatusKey,
  type DossierCategory,
  type DossierStage,
} from "@/lib/dossier-labels";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/** The editable shape of a dossier, as plain form strings. */
export interface DossierEditValues {
  internalReference: string;
  courtReference: string;
  title: string;
  category: DossierCategory;
  stage: DossierStage;
  status: CreatableDossierStatus;
  court: string;
  city: string;
  chamber: string;
  /** yyyy-mm-dd, or empty. */
  openedAt: string;
  notes: string;
}

type EditableDossier = Pick<
  DossierSummary,
  | "id"
  | "internalReference"
  | "courtReference"
  | "title"
  | "category"
  | "stage"
  | "status"
  | "court"
  | "city"
  | "chamber"
  | "openedAt"
  | "notes"
>;

/** Text fields a lawyer may empty. The two required ones are never in this list. */
const CLEARABLE_TEXT = ["courtReference", "court", "city", "chamber", "notes"] as const;

function dateInput(value: Date | null): string {
  // `<input type="date">` wants yyyy-mm-dd; the stored value is a UTC midnight.
  return value ? value.toISOString().slice(0, 10) : "";
}

function writableStatus(status: DossierSummary["status"]): CreatableDossierStatus {
  // ARCHIVED is never edited here (the action is hidden), but the type needs a
  // writable value; ACTIVE is the status a restore would land on.
  return status === "ARCHIVED" ? "ACTIVE" : status;
}

export function dossierToEditValues(dossier: EditableDossier): DossierEditValues {
  return {
    internalReference: dossier.internalReference,
    courtReference: dossier.courtReference ?? "",
    title: dossier.title,
    category: dossier.category,
    stage: dossier.stage,
    status: writableStatus(dossier.status),
    court: dossier.court ?? "",
    city: dossier.city ?? "",
    chamber: dossier.chamber ?? "",
    openedAt: dateInput(dossier.openedAt),
    notes: dossier.notes ?? "",
  };
}

/**
 * The PATCH body for what the user actually changed — nothing else.
 *
 * Sending only the changed fields keeps the audit trail honest (an untouched
 * field is not "updated") and avoids overwriting a concurrent edit to a field
 * this user never looked at. A cleared optional field is sent as `null`, which
 * is how the update contract expresses "erase"; a blank required field is left
 * for validation to refuse. Returns an empty object when nothing changed —
 * `dossierUpdateSchema` rejects that, so the caller closes instead of sending.
 */
export function toDossierUpdate(
  original: EditableDossier,
  values: DossierEditValues,
): Record<string, unknown> {
  const before = dossierToEditValues(original);
  const update: Record<string, unknown> = {};

  for (const key of ["internalReference", "title"] as const) {
    const next = values[key].trim();
    if (next !== before[key].trim()) update[key] = next;
  }

  for (const key of CLEARABLE_TEXT) {
    const next = values[key].trim();
    if (next === before[key].trim()) continue;
    update[key] = next === "" ? null : next;
  }

  for (const key of ["category", "stage", "status"] as const) {
    if (values[key] !== before[key]) update[key] = values[key];
  }

  if (values.openedAt !== before.openedAt) {
    update.openedAt = values.openedAt === "" ? null : new Date(`${values.openedAt}T00:00:00.000Z`);
  }

  return update;
}

type FieldErrors = Partial<Record<keyof DossierEditValues, string>>;

/**
 * تعديل الملف — corrects a dossier's references and procedural information
 * (`PATCH /dossiers/:id`, permission `dossier.update`, enforced server-side).
 *
 * Laid out horizontally — a wide dialog with a three-column grid — so the whole
 * form fits a laptop screen without scrolling. The confidentiality flag and the
 * next legal action are deliberately not here: the first needs
 * `dossier.restrict`, the second has its own editor on the dossier overview.
 */
export function DossierEditDialog({
  dossier,
  open,
  onOpenChange,
}: {
  dossier: EditableDossier;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (update: DossierUpdate) => updateDossier(dossier.id, update),
    onSuccess: async (updated) => {
      // The detail key lives under ["dossiers"], and client cards list the
      // dossier's reference and title, so both families are refreshed.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dossiers"] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
      ]);
      toast.success(t("dossier.edit.saved", { ref: updated.internalReference }));
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !mutation.isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader className="sm:text-start">
          <DialogTitle>{t("dossier.edit.title")}</DialogTitle>
          <DialogDescription>{t("dossier.edit.subtitle")}</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every open starts from the stored values. */}
        <DossierEditForm
          dossier={dossier}
          pending={mutation.isPending}
          onCancel={() => onOpenChange(false)}
          onSubmit={(update, onError) => mutation.mutate(update, { onError })}
        />
      </DialogContent>
    </Dialog>
  );
}

function DossierEditForm({
  dossier,
  pending,
  onCancel,
  onSubmit,
}: {
  dossier: EditableDossier;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (update: DossierUpdate, onError: (error: Error) => void) => void;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<DossierEditValues>(() => dossierToEditValues(dossier));
  const [errors, setErrors] = useState<FieldErrors>({});

  const set = <K extends keyof DossierEditValues>(key: K, value: DossierEditValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const handleError = (error: Error) => {
    if (error instanceof ApiError && error.code === "CONFLICT") {
      setErrors({ internalReference: t("dossier.error.referenceTaken") });
      return;
    }
    if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
      setErrors(
        Object.fromEntries(
          error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
        ) as FieldErrors,
      );
      return;
    }
    toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();

    const required: FieldErrors = {};
    if (values.internalReference.trim() === "") {
      required.internalReference = t("validation.required");
    }
    if (values.title.trim() === "") required.title = t("validation.required");
    if (Object.keys(required).length > 0) {
      setErrors(required);
      return;
    }

    const update = toDossierUpdate(dossier, values);
    if (Object.keys(update).length === 0) {
      // Nothing changed: there is nothing to record, and the schema would
      // refuse an empty update anyway.
      onCancel();
      return;
    }

    const parsed = dossierUpdateSchema.safeParse(update);
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [
            String(issue.path[0] ?? ""),
            t("api.error.validation"),
          ]),
        ) as FieldErrors,
      );
      return;
    }

    setErrors({});
    onSubmit(parsed.data, handleError);
  };

  const text = (key: keyof DossierEditValues, options: { ltr?: boolean; required?: boolean }) => (
    <Input
      id={`dossier-edit-${key}`}
      value={values[key]}
      dir={options.ltr ? "ltr" : undefined}
      className={options.ltr ? "text-start" : undefined}
      onChange={(event) => set(key, event.target.value as never)}
      aria-required={options.required || undefined}
      aria-invalid={Boolean(errors[key])}
      aria-describedby={errors[key] ? `dossier-edit-${key}-error` : undefined}
    />
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field
          id="internalReference"
          label={t("dossier.edit.field.internalReference")}
          required
          error={errors.internalReference}
        >
          {text("internalReference", { ltr: true, required: true })}
        </Field>
        <Field
          id="courtReference"
          label={t("dossier.edit.field.courtReference")}
          error={errors.courtReference}
        >
          {text("courtReference", { ltr: true })}
        </Field>
        <Field id="title" label={t("dossier.field.title")} required error={errors.title}>
          {text("title", { required: true })}
        </Field>

        <Field id="category" label={t("dossier.field.category")} error={errors.category}>
          <Select
            value={values.category}
            onValueChange={(value) => set("category", value as DossierCategory)}
          >
            <SelectTrigger id="dossier-edit-category">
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
        <Field id="stage" label={t("dossier.field.stage")} error={errors.stage}>
          <Select
            value={values.stage}
            onValueChange={(value) => set("stage", value as DossierStage)}
          >
            <SelectTrigger id="dossier-edit-stage">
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
        <Field id="status" label={t("dossier.field.status")} error={errors.status}>
          <Select
            value={values.status}
            onValueChange={(value) => set("status", value as CreatableDossierStatus)}
          >
            <SelectTrigger id="dossier-edit-status">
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

        <Field id="court" label={t("dossier.field.court")} error={errors.court}>
          {text("court", {})}
        </Field>
        <Field id="city" label={t("dossier.field.city")} error={errors.city}>
          {text("city", {})}
        </Field>
        <Field id="chamber" label={t("dossier.edit.field.chamber")} error={errors.chamber}>
          {text("chamber", {})}
        </Field>

        <Field id="openedAt" label={t("dossier.field.openedAt")} error={errors.openedAt}>
          <DateTimeInput
            id="dossier-edit-openedAt"
            type="date"
            value={values.openedAt}
            onChange={(value) => set("openedAt", value)}
            aria-invalid={Boolean(errors.openedAt)}
            aria-describedby={errors.openedAt ? "dossier-edit-openedAt-error" : undefined}
          />
        </Field>
        <Field
          id="notes"
          label={t("dossier.edit.field.notes")}
          error={errors.notes}
          className="sm:col-span-2"
        >
          <Textarea
            id="dossier-edit-notes"
            rows={2}
            className="min-h-[2.5rem] resize-none"
            value={values.notes}
            onChange={(event) => set("notes", event.target.value)}
            aria-invalid={Boolean(errors.notes)}
            aria-describedby={errors.notes ? "dossier-edit-notes-error" : undefined}
          />
        </Field>
      </div>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          className="bg-navy text-navy-foreground hover:bg-navy/90"
          disabled={pending}
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {t("common.save")}
        </Button>
      </DialogFooter>
    </form>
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
      <Label htmlFor={`dossier-edit-${id}`} required={required}>
        {label}
      </Label>
      {children}
      {error && (
        <p id={`dossier-edit-${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The «تعديل» trigger plus its dialog, mirroring `DossierArchiveAction`: an icon
 * for a table row, a button for the page header. Rendered only for a member
 * holding `dossier.update` and only while the dossier is not archived — the
 * server refuses the write either way; hiding it just avoids offering a dead end.
 */
export function DossierEditAction({
  dossier,
  variant = "icon",
}: {
  dossier: EditableDossier;
  variant?: "icon" | "button";
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  if (!can("dossier.update") || dossier.status === "ARCHIVED") return null;

  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          onClick={(event) => {
            // The row opens the dossier through its own link; editing from the
            // list must never also navigate.
            event.stopPropagation();
            event.preventDefault();
            setOpen(true);
          }}
          aria-label={t("dossier.edit.action.row", { ref: dossier.internalReference })}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <Pencil className="me-2 h-4 w-4" aria-hidden />
          {t("dossier.edit.action")}
        </Button>
      )}

      <DossierEditDialog dossier={dossier} open={open} onOpenChange={setOpen} />
    </>
  );
}
