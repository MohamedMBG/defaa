import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { PartyUpdate } from "@dossier-calm/contracts";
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
import { updateParty, type PartyDetail } from "@/lib/api/parties";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import {
  partyToForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";

export function EditPartyDialog({
  party,
  open,
  onOpenChange,
}: {
  party: PartyDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<PartyFormValues>(() => partyToForm(party));
  const [errors, setErrors] = useState<PartyFormErrors>({});

  const close = () => {
    onOpenChange(false);
    setValues(partyToForm(party));
    setErrors({});
  };

  const mutation = useMutation({
    mutationFn: (input: PartyUpdate) => updateParty(party.id, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["parties"] });
      toast.success(t("party.toast.updated"));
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
      setErrors(
        Object.fromEntries(
          Object.keys(validated.errors).map((field) => [field, t("api.error.validation")]),
        ) as PartyFormErrors,
      );
      return;
    }

    const { type: _type, ...update } = validated.input;
    void _type;
    setErrors({});
    mutation.mutate(update);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("party.dialog.edit")}</DialogTitle>
          <DialogDescription>{t("party.dialog.editDesc")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <PartyForm values={values} errors={errors} onChange={setValues} lockType />
          <DialogFooter>
            <FormActions onCancel={close} submitting={mutation.isPending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
