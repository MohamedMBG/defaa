import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PartyCreate } from "@dossier-calm/contracts";
import { useState } from "react";
import { toast } from "sonner";

import { FormActions, PartyForm } from "@/components/party-form";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createParty } from "@/lib/api/parties";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import {
  emptyPartyForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";

/**
 * Creates a reusable party identity from the address book. Creating a party
 * never makes it the firm's client or attaches it to a dossier; those are
 * explicit, separately permissioned workflows.
 */
export function NewPartyDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<PartyFormValues>(emptyPartyForm);
  const [errors, setErrors] = useState<PartyFormErrors>({});

  const close = () => {
    onOpenChange(false);
    setValues(emptyPartyForm);
    setErrors({});
  };

  const mutation = useMutation({
    // Keep the transport function's one-argument API explicit; React Query also
    // supplies mutation context to its callback.
    mutationFn: (input: PartyCreate) => createParty(input),
    onSuccess: async () => {
      // The list and any address-book picker may hold the old page, so refresh
      // the whole party tree after a successful identity write.
      await queryClient.invalidateQueries({ queryKey: ["parties"] });
      toast.success(t("party.toast.created"));
      close();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
        setErrors(
          Object.fromEntries(
            error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
          ) as PartyFormErrors,
        );
        return;
      }
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "party.error.save"));
    },
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const validated = validatePartyForm(values);
    if (!validated.input) {
      // Zod's messages are implementation text. Only Arabic catalogue values
      // may reach the application UI.
      setErrors(
        Object.fromEntries(
          Object.keys(validated.errors).map((field) => [field, t("api.error.validation")]),
        ) as PartyFormErrors,
      );
      return;
    }

    setErrors({});
    mutation.mutate(validated.input);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("party.dialog.create")}</DialogTitle>
          <DialogDescription>{t("party.dialog.createDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <PartyForm values={values} errors={errors} onChange={setValues} />
          <DialogFooter>
            <FormActions onCancel={close} submitting={mutation.isPending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
