import type { ClientCreate, PartyCreate } from "@defaa/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  ClientRelationshipFields,
  emptyClientRelationship,
  validateClientRelationship,
  type ClientRelationshipErrors,
  type ClientRelationshipValues,
} from "@/components/client-relationship-fields";
import { FormActions, PartyForm } from "@/components/party-form";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/api/clients";
import { createParty, type PartySummary } from "@/lib/api/parties";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import {
  emptyPartyForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";
import { can } from "@/lib/session";
import { cn } from "@/lib/utils";

/**
 * إضافة موكل أو طرف — the one create flow behind «الموكلون والأطراف».
 *
 * The screen is shared; the records are not (ADR 0013). A party is an identity
 * (`POST /parties`) and a client is a representation relationship pointing at
 * one (`POST /clients`). Ticking «موكل لدى المكتب» reveals the relationship
 * fields and turns the save into those two writes, identity first.
 *
 * They are not atomic and the dialog does not pretend they are. If the client
 * write fails after the identity was created, the identity survives — it is
 * correct and reusable — the dialog stays open and says so, the identity fields
 * lock, and the retry registers the client only, never a second identity.
 *
 * The checkbox is offered only with `client.create`; the API enforces both
 * permissions regardless.
 */
export function NewPartyDialog({
  open,
  onOpenChange,
  defaultClient = false,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens with «موكل لدى المكتب» ticked — the "new client" entry points. */
  defaultClient?: boolean;
  onCreated?: (party: PartySummary) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canRegisterClient = can("client.create");
  const initialClient = defaultClient && canRegisterClient;

  const [values, setValues] = useState<PartyFormValues>(emptyPartyForm);
  const [errors, setErrors] = useState<PartyFormErrors>({});
  const [isClient, setIsClient] = useState(initialClient);
  const [relationship, setRelationship] =
    useState<ClientRelationshipValues>(emptyClientRelationship);
  const [relationshipErrors, setRelationshipErrors] = useState<ClientRelationshipErrors>({});
  /** The identity already written by an earlier attempt whose client write failed. */
  const [savedParty, setSavedParty] = useState<PartySummary | null>(null);
  const [pending, setPending] = useState(false);

  // Each opening starts from the entry point's default: «إضافة موكل» ticks the box,
  // «إضافة طرف» leaves it clear.
  useEffect(() => {
    if (open) setIsClient(initialClient);
  }, [open, initialClient]);

  const showClient = isClient && canRegisterClient;

  const reset = () => {
    setValues(emptyPartyForm);
    setErrors({});
    setIsClient(initialClient);
    setRelationship(emptyClientRelationship);
    setRelationshipErrors({});
    setSavedParty(null);
  };

  const close = () => {
    onOpenChange(false);
    reset();
  };

  const finish = async (party: PartySummary, registered: boolean) => {
    // The list shows both the identity and its client chip, so both families
    // refresh after any write.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["parties"] }),
      queryClient.invalidateQueries({ queryKey: ["clients"] }),
    ]);
    toast.success(
      registered ? t("client.new.created", { name: party.displayName }) : t("party.toast.created"),
    );
    onCreated?.(party);
    close();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;

    // 1. Validate everything before writing anything.
    let identity: PartyCreate | null = null;
    if (!savedParty) {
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
      identity = validated.input;
    }
    let clientInput: Omit<ClientCreate, "partyId"> | null = null;
    if (showClient) {
      const validated = validateClientRelationship(relationship);
      if (!validated.input) {
        setRelationshipErrors(
          Object.fromEntries(
            Object.keys(validated.errors).map((field) => [field, t("api.error.validation")]),
          ),
        );
        return;
      }
      clientInput = validated.input;
    }
    setErrors({});
    setRelationshipErrors({});
    setPending(true);

    try {
      // 2. The identity, unless an earlier attempt already recorded it.
      let party = savedParty;
      if (!party && identity) {
        try {
          party = await createParty(identity);
        } catch (error) {
          if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
            setErrors(
              Object.fromEntries(
                error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
              ) as PartyFormErrors,
            );
            return;
          }
          toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "party.error.save"));
          return;
        }
      }
      if (!party) return;

      // 3. Then the relationship, when asked for.
      if (clientInput) {
        try {
          await createClient({ ...clientInput, partyId: party.id });
        } catch (error) {
          setSavedParty(party);
          await queryClient.invalidateQueries({ queryKey: ["parties"] });
          if (error instanceof ApiError && error.code === "CONFLICT") {
            // Either the reference is taken or this identity is already a
            // client; the field code says which.
            if (error.fieldErrors[0]?.field === "partyId") {
              toast.error(t("client.error.alreadyClient"));
            } else {
              setRelationshipErrors({ reference: t("client.error.referenceTaken") });
            }
            return;
          }
          if (error instanceof ApiError && error.code === "VALIDATION_FAILED") {
            setRelationshipErrors(
              Object.fromEntries(
                error.fieldErrors.map((issue) => [issue.field, t("api.error.validation")]),
              ),
            );
            return;
          }
          toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
          return;
        }
      }

      await finish(party, Boolean(clientInput));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : !pending && close())}>
      {/* Identity only, the dialog stays compact. With the relationship it widens
          into two side-by-side panels — identity first, the right pane in RTL —
          so the whole form still fits a laptop screen without scrolling. */}
      <DialogContent
        className={cn(
          "max-h-[calc(100dvh-2rem)] overflow-y-auto",
          showClient ? "sm:max-w-4xl lg:max-w-5xl" : "sm:max-w-2xl",
        )}
      >
        <DialogHeader>
          <DialogTitle>{t("directory.dialog.title")}</DialogTitle>
          <DialogDescription>{t("directory.dialog.desc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {canRegisterClient && (
            <div className="flex items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
              <Checkbox
                id="party-is-client"
                checked={isClient}
                disabled={pending}
                onCheckedChange={(checked) => setIsClient(checked === true)}
                aria-describedby="party-is-client-hint"
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <Label htmlFor="party-is-client" className="cursor-pointer">
                  {t("directory.dialog.isClient")}
                </Label>
                <p id="party-is-client-hint" className="text-xs text-muted-foreground">
                  {t("directory.dialog.isClientHint")}
                </p>
              </div>
            </div>
          )}

          {savedParty && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              {t("directory.dialog.clientFailed")}
            </p>
          )}

          {showClient ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
              {/* A recorded identity is locked: the retry only adds the client. */}
              <fieldset
                disabled={Boolean(savedParty) || pending}
                className="min-w-0 space-y-3 rounded-lg border border-border p-4"
              >
                <legend className="px-1 text-sm font-semibold text-foreground">
                  {t("client.new.panel.identity")}
                </legend>
                <PartyForm values={values} errors={errors} onChange={setValues} wide />
              </fieldset>
              <fieldset
                disabled={pending}
                className="min-w-0 space-y-3 rounded-lg border border-border p-4"
              >
                <legend className="px-1 text-sm font-semibold text-foreground">
                  {t("client.new.panel.relationship")}
                </legend>
                <ClientRelationshipFields
                  values={relationship}
                  errors={relationshipErrors}
                  onChange={setRelationship}
                />
              </fieldset>
            </div>
          ) : (
            <fieldset disabled={Boolean(savedParty) || pending} className="min-w-0">
              <PartyForm values={values} errors={errors} onChange={setValues} />
            </fieldset>
          )}

          <DialogFooter>
            <FormActions onCancel={close} submitting={pending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
