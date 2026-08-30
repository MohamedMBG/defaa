import { dossierCreateSchema, type DossierCreate, type PartyRole } from "@dossier-calm/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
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
import { CLIENT_PAGE_SIZE_DEFAULT, listClients } from "@/lib/api/clients";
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
  emptyDossierIntakeValues,
  toDossierCreateInput,
  type CreatableDossierStatus,
  type DossierIntakeValues,
} from "@/lib/dossier-intake-values";
import { useI18n } from "@/lib/i18n";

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
  const [form, setForm] = useState<DossierIntakeValues>(emptyDossierIntakeValues);
  const [clientSearch, setClientSearch] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const canViewClients = can("client.view");

  // Only the cabinet's own clients, never parties: a file is opened for someone
  // the firm represents. Archived clients are excluded by the endpoint's own
  // default, which matches the API's refusal to open a file for one.
  const clientsQuery = useQuery({
    queryKey: ["clients", "dossier-intake", clientSearch] as const,
    queryFn: ({ signal }) =>
      listClients(
        {
          ...(clientSearch ? { search: clientSearch } : {}),
          page: 1,
          pageSize: CLIENT_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: open && canViewClients,
  });

  const set = <K extends keyof DossierIntakeValues>(key: K, value: DossierIntakeValues[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const close = () => {
    onOpenChange(false);
    setForm(emptyDossierIntakeValues);
    setClientSearch("");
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

    // Named before the schema runs so the lawyer reads "choose a client", not a
    // generic validation message on a uuid field they never saw.
    if (!form.clientId) {
      setFieldErrors({ clientId: t("dossier.error.clientRequired") });
      return;
    }

    const parsed = dossierCreateSchema.safeParse(toDossierCreateInput(form));
    if (!parsed.success) {
      setFieldErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [fieldNameFor(issue.path), t("api.error.validation")]),
        ),
      );
      return;
    }

    setFieldErrors({});
    mutation.mutate(parsed.data);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("dossier.new.title")}</DialogTitle>
          <DialogDescription>{t("dossier.new.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {/*
            Step one: من نمثل؟ The client is asked for first and separately from
            the file's own fields, because the dossier exists only because a
            client asked the firm to act. الأطراف — the side the matter is
            against or with — are a different concept and are added from the file
            workspace once it exists.
          */}
          <fieldset className="space-y-4 rounded-md border border-border p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("dossier.new.clientSection")}
            </legend>
            <p className="text-xs text-muted-foreground">{t("dossier.new.clientHint")}</p>

            {!canViewClients ? (
              <p role="alert" className="text-sm text-destructive">
                {t("dossier.error.clientUnauthorized")}
              </p>
            ) : (
              <>
                <Field id="clientSearch" label={t("dossier.new.clientSearch")}>
                  <Input
                    id="clientSearch"
                    value={clientSearch}
                    onChange={(event) => setClientSearch(event.target.value)}
                    placeholder={t("clients.search")}
                  />
                </Field>

                <Field id="clientId" label={t("dossier.new.client")} error={fieldErrors.clientId}>
                  <Select value={form.clientId} onValueChange={(value) => set("clientId", value)}>
                    <SelectTrigger
                      id="clientId"
                      aria-label={t("dossier.new.client")}
                      aria-invalid={Boolean(fieldErrors.clientId)}
                    >
                      <SelectValue placeholder={t("dossier.new.client.placeholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(clientsQuery.data?.items ?? []).map((client) => (
                        <SelectItem key={client.id} value={client.id}>
                          {client.displayName}
                          {client.reference ? ` — ${client.reference}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {clientsQuery.isSuccess && clientsQuery.data.items.length === 0 && (
                    <p className="text-xs text-muted-foreground">{t("dossier.new.client.empty")}</p>
                  )}
                </Field>

                <Field id="clientRole" label={t("dossier.new.clientRole")} error={fieldErrors.role}>
                  <Select
                    value={form.clientRole}
                    onValueChange={(value) => set("clientRole", value as PartyRole)}
                  >
                    <SelectTrigger id="clientRole" aria-label={t("dossier.new.clientRole")}>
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
                  <p className="text-xs text-muted-foreground">{t("dossier.new.clientRoleHint")}</p>
                </Field>

                {form.clientRole === "OTHER" && (
                  <Field
                    id="clientRoleLabel"
                    label={t("caseParties.field.roleLabel")}
                    error={fieldErrors.roleLabel}
                  >
                    <Input
                      id="clientRoleLabel"
                      value={form.clientRoleLabel}
                      onChange={(event) => set("clientRoleLabel", event.target.value)}
                    />
                  </Field>
                )}
              </>
            )}

            <p className="text-xs text-muted-foreground">{t("dossier.new.partiesHint")}</p>
          </fieldset>

          <h3 className="pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("dossier.new.detailsSection")}
          </h3>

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
 * Maps a Zod issue path onto the input that owns it. The client block is nested
 * (`client.clientId`, `client.roleLabel`) while every dossier field is
 * top-level, so the last segment is the control the lawyer has to fix — a
 * message parked on "client" would point at nothing on screen.
 */
function fieldNameFor(path: PropertyKey[]): string {
  return String(path.at(-1) ?? "");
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
