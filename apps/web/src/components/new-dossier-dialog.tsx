import { dossierCreateSchema, type DossierCreate } from "@dossier-calm/contracts";
import { useMutation } from "@tanstack/react-query";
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
import { createDossier, type DossierSummary } from "@/lib/api/dossiers";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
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

/**
 * Statuses a new dossier may carry. ARCHIVED is absent because archiving is
 * `DELETE /dossiers/:id`, which stamps `archivedAt` in the same write so the
 * database CHECK constraint holds — `dossierWritableStatusSchema` says the same
 * thing server-side.
 */
const CREATABLE_STATUSES = ["DRAFT", "ACTIVE", "STAYED", "CLOSED"] as const;
type CreatableStatus = (typeof CREATABLE_STATUSES)[number];

interface FormState {
  internalReference: string;
  title: string;
  category: DossierCategory;
  stage: DossierStage;
  status: CreatableStatus;
  court: string;
  city: string;
  openedAt: string;
}

/** Mirrors `dossierCreateSchema`'s own defaults so the form opens where the API would land. */
const EMPTY_FORM: FormState = {
  internalReference: "",
  title: "",
  category: "OTHER",
  stage: "INTAKE",
  status: "DRAFT",
  court: "",
  city: "",
  openedAt: "",
};

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function toPayload(form: FormState): unknown {
  return {
    internalReference: form.internalReference.trim(),
    title: form.title.trim(),
    category: form.category,
    stage: form.stage,
    status: form.status,
    court: optional(form.court),
    city: optional(form.city),
    openedAt: form.openedAt === "" ? undefined : new Date(form.openedAt),
    // `isRestricted` is deliberately not offered here: setting it needs
    // `dossier.restrict`, and confidentiality is a decision about an existing
    // matter rather than a checkbox on the intake form (ADR 0011).
  };
}

/**
 * Creates a dossier — the first write path in the app.
 *
 * The payload is validated with `dossierCreateSchema` from
 * `@dossier-calm/contracts` BEFORE it is sent, so the same rules the API
 * enforces produce the field messages here (a next-action date without its
 * action, a reference longer than 64 characters). That is a convenience, not the
 * authority: the API parses the body again and its answer wins.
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
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const close = () => {
    onOpenChange(false);
    setForm(EMPTY_FORM);
    setFieldErrors({});
  };

  const mutation = useMutation({
    mutationFn: (input: DossierCreate) => createDossier(input),
    onSuccess: (dossier) => {
      toast.success(t("dossier.new.created", { ref: dossier.internalReference }));
      onCreated(dossier);
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT") {
        // The only conflict this form can provoke: the cabinet already uses this
        // file number. Same number in another cabinet is fine, so the message
        // says which field to change rather than blaming the request.
        setFieldErrors({ internalReference: t("dossier.error.referenceTaken") });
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

    const parsed = dossierCreateSchema.safeParse(toPayload(form));
    if (!parsed.success) {
      setFieldErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [
            String(issue.path[0] ?? ""),
            t("api.error.validation"),
          ]),
        ),
      );
      return;
    }

    setFieldErrors({});
    mutation.mutate(parsed.data);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("dossier.new.title")}</DialogTitle>
          <DialogDescription>{t("dossier.new.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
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

          <Field id="title" label={t("dossier.field.title")} error={fieldErrors.title}>
            <Input
              id="title"
              value={form.title}
              onChange={(event) => set("title", event.target.value)}
              aria-invalid={Boolean(fieldErrors.title)}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                onValueChange={(value) => set("status", value as CreatableStatus)}
              >
                <SelectTrigger id="status" aria-label={t("dossier.field.status")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CREATABLE_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {t(dossierStatusKey(status))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field id="openedAt" label={t("dossier.field.openedAt")} error={fieldErrors.openedAt}>
              <Input
                id="openedAt"
                type="date"
                value={form.openedAt}
                onChange={(event) => set("openedAt", event.target.value)}
              />
            </Field>

            <Field id="court" label={t("dossier.field.court")}>
              <Input
                id="court"
                value={form.court}
                onChange={(event) => set("court", event.target.value)}
              />
            </Field>

            <Field id="city" label={t("dossier.field.city")}>
              <Input
                id="city"
                value={form.city}
                onChange={(event) => set("city", event.target.value)}
              />
            </Field>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-gold text-gold-foreground hover:bg-gold/90"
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

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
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
