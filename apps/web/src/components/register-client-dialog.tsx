import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ClientCreate } from "@defaa/contracts";
import { useState } from "react";
import { toast } from "sonner";

import {
  ClientRelationshipFields,
  emptyClientRelationship,
  validateClientRelationship,
  type ClientRelationshipErrors,
  type ClientRelationshipValues,
} from "@/components/client-relationship-fields";
import { FormActions } from "@/components/party-form";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createClient, type ClientSummary } from "@/lib/api/clients";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";

/**
 * «تسجيل كموكل» — registers an EXISTING party as a client of the cabinet. Only
 * the relationship is written (`POST /clients`); the identity is already on
 * record and stays as it is, so the same person never gets a second row.
 */
export function RegisterClientDialog({
  party,
  open,
  onOpenChange,
  onRegistered,
}: {
  party: { id: string; displayName: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRegistered?: (client: ClientSummary) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<ClientRelationshipValues>(emptyClientRelationship);
  const [errors, setErrors] = useState<ClientRelationshipErrors>({});

  const close = () => {
    onOpenChange(false);
    setValues(emptyClientRelationship);
    setErrors({});
  };

  const mutation = useMutation({
    mutationFn: (input: ClientCreate) => createClient(input),
    onSuccess: async (created) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["parties"] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
      ]);
      toast.success(t("client.new.created", { name: created.displayName }));
      onRegistered?.(created);
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "CONFLICT") {
        if (error.fieldErrors[0]?.field === "partyId") {
          toast.error(t("client.error.alreadyClient"));
        } else {
          setErrors({ reference: t("client.error.referenceTaken") });
        }
        return;
      }
      if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
        setErrors(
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
    const validated = validateClientRelationship(values, party.id);
    if (!validated.input) {
      setErrors(
        Object.fromEntries(
          Object.keys(validated.errors).map((field) => [field, t("api.error.validation")]),
        ),
      );
      return;
    }
    setErrors({});
    mutation.mutate({ ...validated.input, partyId: party.id });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : !mutation.isPending && close())}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("directory.register.title")}</DialogTitle>
          <DialogDescription>
            {t("directory.register.desc", { name: party.displayName })}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <ClientRelationshipFields values={values} errors={errors} onChange={setValues} />
          <DialogFooter>
            <FormActions onCancel={close} submitting={mutation.isPending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
