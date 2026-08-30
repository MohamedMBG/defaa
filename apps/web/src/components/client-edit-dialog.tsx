import { clientUpdateSchema, type ClientUpdate } from "@dossier-calm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import { updateClient, type ClientDetail } from "@/lib/api/clients";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";

/**
 * Statuses a client may be moved between. This is deliberately the writable set,
 * not `CLIENT_STATUSES`: ARCHIVED is stamped with `archivedAt` under a database
 * CHECK constraint and is only reachable through `DELETE /clients/:id`, so it is
 * never an option here. Choosing ACTIVE on an archived client is exactly the
 * restore path the API allows.
 */
const WRITABLE_STATUSES = ["PROSPECT", "ACTIVE", "INACTIVE"] as const;
type WritableStatus = (typeof WRITABLE_STATUSES)[number];

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function writableStatus(status: ClientDetail["status"]): WritableStatus {
  return status === "ARCHIVED" ? "ACTIVE" : status;
}

function dateInput(value: Date | null): string {
  // `<input type="date">` wants a yyyy-mm-dd string; a null since-date is empty.
  return value ? value.toISOString().slice(0, 10) : "";
}

/**
 * تعديل بيانات الموكل — edits the representation RELATIONSHIP: the cabinet's own
 * reference, the relationship status, since-when, and relationship notes.
 *
 * It never touches the party's identity. Name, CIN, RC, ICE, phone, and address
 * live on the party and are corrected there (ADR 0013), which is why the client
 * card links out to the party rather than duplicating those fields into a second
 * form that could drift. A blank reference or note is left unchanged rather than
 * cleared: the update schema has no null, so the only way to erase one is to
 * replace it.
 */
export function ClientEditDialog({
  client,
  open,
  onOpenChange,
}: {
  client: ClientDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const [reference, setReference] = useState(client.reference ?? "");
  const [status, setStatus] = useState<WritableStatus>(writableStatus(client.status));
  const [clientSince, setClientSince] = useState(dateInput(client.clientSince));
  const [notes, setNotes] = useState(client.notes ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Reset the form to the stored values whenever the dialog is (re)opened, so a
  // cancelled edit never leaves stale input behind for the next open.
  const reset = () => {
    setReference(client.reference ?? "");
    setStatus(writableStatus(client.status));
    setClientSince(dateInput(client.clientSince));
    setNotes(client.notes ?? "");
    setFieldErrors({});
  };

  const close = () => {
    onOpenChange(false);
    reset();
  };

  const mutation = useMutation({
    mutationFn: (update: ClientUpdate) => updateClient(client.id, update),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      toast.success(t("client.edit.saved", { name: updated.displayName }));
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT") {
        setFieldErrors({ reference: t("client.error.referenceTaken") });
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

    // Status always goes; the schema requires at least one field, and an empty
    // reference/notes/since is left unchanged rather than sent as a blank.
    const update = {
      status,
      reference: optional(reference),
      clientSince: clientSince === "" ? undefined : new Date(clientSince),
      notes: optional(notes),
    };

    const parsed = clientUpdateSchema.safeParse(update);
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
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("client.edit.title")}</DialogTitle>
          <DialogDescription>{t("client.edit.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="reference" label={t("client.field.reference")} error={fieldErrors.reference}>
              <Input
                id="reference"
                dir="ltr"
                className="text-start"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                aria-invalid={Boolean(fieldErrors.reference)}
              />
            </Field>
            <Field id="status" label={t("clients.col.status")}>
              <Select value={status} onValueChange={(value) => setStatus(value as WritableStatus)}>
                <SelectTrigger id="status">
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
          </div>

          <Field id="clientSince" label={t("client.field.since")} error={fieldErrors.clientSince}>
            <Input
              id="clientSince"
              type="date"
              value={clientSince}
              onChange={(event) => setClientSince(event.target.value)}
            />
          </Field>

          <Field id="notes" label={t("client.field.notes")} error={fieldErrors.notes}>
            <Textarea
              id="notes"
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>

          {client.status === "ARCHIVED" && (
            <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              {t("client.edit.restoreHint")}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-navy text-navy-foreground hover:bg-navy/90"
              disabled={mutation.isPending}
            >
              {t("common.save")}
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
