import { clientDossierLinkSchema, type PartyRole } from "@defaa/contracts";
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
import { Textarea } from "@/components/ui/textarea";
import { attachClientDossier } from "@/lib/api/clients";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { PARTY_ROLE_OPTIONS, partyRoleKey } from "@/lib/party-labels";

/** Empty optional text is absent, not an empty string — the schema rejects `""`. */
function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * ربط الموكل بملف — records that the firm acts for this client in one dossier.
 *
 * The write lands on `CaseParty.isFirmClient` (ADR 0009), which is why a legal
 * role is required rather than a bare attachment: the client is the مدعي or the
 * مدعى عليه in the matter, and the file's party list has to say which. This is
 * the client-side mirror of `LinkPartyDialog`, whose whole purpose is the
 * opposite — linking a party that is NOT the firm's client.
 *
 * The dossier picker lists only files the caller can reach; an inaccessible one
 * is simply absent, and a 404 on submit is treated as the conflict it usually
 * is (the client already acts there, or is archived) rather than surfaced as a
 * distinguishing "no such file".
 */
export function AttachDossierDialog({
  clientId,
  open,
  onOpenChange,
}: {
  clientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const [dossierId, setDossierId] = useState("");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<PartyRole>("DEFENDANT");
  const [roleLabel, setRoleLabel] = useState("");
  const [notes, setNotes] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const dossierQuery = useQuery({
    queryKey: ["dossiers", "client-attach", search] as const,
    queryFn: ({ signal }) =>
      listDossiers(
        {
          ...(search ? { search } : {}),
          page: 1,
          pageSize: DOSSIER_PAGE_SIZE_DEFAULT,
        },
        signal,
      ),
    enabled: open,
  });

  const close = () => {
    onOpenChange(false);
    setDossierId("");
    setSearch("");
    setRole("DEFENDANT");
    setRoleLabel("");
    setNotes("");
    setFieldErrors({});
  };

  const mutation = useMutation({
    mutationFn: () =>
      attachClientDossier(clientId, {
        dossierId,
        role,
        // A free-text label is only valid with role OTHER — the API rejects it otherwise.
        roleLabel: role === "OTHER" ? optional(roleLabel) : undefined,
        notes: optional(notes),
      }),
    onSuccess: async (linked) => {
      // The link flips an `isFirmClient` flag that both the client card and the
      // dossier's party list read, so both trees are invalidated.
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      await queryClient.invalidateQueries({ queryKey: ["dossiers"] });
      toast.success(t("client.dossier.attached", { ref: linked.internalReference }));
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT") {
        setFieldErrors({ dossierId: t("client.dossier.error.conflict") });
        return;
      }
      if (error instanceof ApiError && error.code === "RESOURCE_NOT_FOUND") {
        // An unreachable dossier and an already-linked one are indistinguishable
        // by design; the picker only offers reachable files, so treat it as the
        // conflict it almost always is rather than a bare "not found".
        setFieldErrors({ dossierId: t("client.dossier.error.conflict") });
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

    if (!dossierId) {
      setFieldErrors({ dossierId: t("api.error.validation") });
      return;
    }

    const parsed = clientDossierLinkSchema.safeParse({
      dossierId,
      role,
      roleLabel: role === "OTHER" ? optional(roleLabel) : undefined,
      notes: optional(notes),
    });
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
    mutation.mutate();
  };

  const options = dossierQuery.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("client.dossier.attach.title")}</DialogTitle>
          <DialogDescription>{t("client.dossier.attach.desc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <Field id="attach-search" label={t("client.dossier.picker.search")}>
            <Input
              id="attach-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("dossiers.search")}
            />
          </Field>

          <Field
            id="attach-dossier"
            label={t("client.dossier.field.dossier")}
            error={fieldErrors.dossierId}
            required
          >
            <Select value={dossierId} onValueChange={setDossierId}>
              <SelectTrigger
                id="attach-dossier"
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.dossierId)}
              >
                <SelectValue placeholder={t("client.dossier.picker.placeholder")} />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.internalReference} — {option.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {dossierQuery.isSuccess && options.length === 0 && (
              <p className="text-xs text-muted-foreground">{t("client.dossier.picker.empty")}</p>
            )}
          </Field>

          <Field
            id="attach-role"
            label={t("client.dossier.field.role")}
            error={fieldErrors.role}
            required
          >
            <Select value={role} onValueChange={(value) => setRole(value as PartyRole)}>
              <SelectTrigger id="attach-role" aria-required="true">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PARTY_ROLE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(partyRoleKey(option))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {role === "OTHER" && (
            <Field
              id="attach-role-label"
              label={t("client.dossier.field.roleLabel")}
              error={fieldErrors.roleLabel}
            >
              <Input
                id="attach-role-label"
                value={roleLabel}
                onChange={(event) => setRoleLabel(event.target.value)}
                aria-invalid={Boolean(fieldErrors.roleLabel)}
              />
            </Field>
          )}

          <Field
            id="attach-notes"
            label={t("client.dossier.field.notes")}
            error={fieldErrors.notes}
          >
            <Textarea
              id="attach-notes"
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              className="bg-teal text-teal-foreground hover:bg-teal/90"
              disabled={mutation.isPending}
            >
              {t("client.dossier.attach.submit")}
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
  required,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  /** Mirrors `clientDossierLinkSchema`: the counterpart and the role are required. */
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
