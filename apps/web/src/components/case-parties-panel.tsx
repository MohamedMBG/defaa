import { PARTY_PAGE_SIZE_DEFAULT } from "@dossier-calm/contracts";
import { Link } from "@tanstack/react-router";
import { Building2, Pencil, Plus, Trash2, User } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { CasePartyFields } from "@/components/case-party-fields";
import { FormActions, PartyForm } from "@/components/party-form";
import { CasePartyRoleBadge, FirmClientBadge, PartyTypeBadge } from "@/components/party-type-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  emptyCasePartyValues,
  toCasePartyInput,
  type CasePartyValues,
} from "@/lib/case-party-values";
import { useI18n } from "@/lib/i18n";
import {
  emptyPartyForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";
import { identifierFor } from "@/lib/party-labels";
import {
  casePartiesForDossier,
  createParty,
  linkPartyToDossier,
  listParties,
  unlinkPartyFromDossier,
  updateCaseParty,
  type CasePartyView,
} from "@/lib/party-store";
import { can } from "@/lib/session";
import type { Party } from "@/lib/mock-data";

/**
 * الأطراف inside one file: who is involved, in what legal capacity, and which of
 * them the firm represents.
 *
 * Two ways in — pick a party the cabinet already knows, or record a new one and
 * link it in the same pass — because forcing a lawyer to create a party, leave,
 * search for it, and come back is the kind of friction that gets a system
 * abandoned.
 */

/** Compact identity line used in the picker so similar records stay tellable apart. */
function PartyIdentityLine({ party }: { party: Party }) {
  const identifier = identifierFor(party);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy/8 text-navy">
        {party.type === "PERSON" ? <User className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}
      </div>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-foreground">{party.displayName}</div>
        <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          <PartyTypeBadge type={party.type} />
          {identifier && <span dir="ltr">{identifier}</span>}
          {party.phone && <span dir="ltr">{party.phone}</span>}
        </div>
      </div>
    </div>
  );
}

/** Search-and-select over the cabinet's parties, paginated and debounced. */
function PartyPicker({ onPick }: { onPick: (party: Party) => void }) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search);

  // Server-side search and a bounded page — never the whole parties table.
  const page = useMemo(
    () =>
      listParties({
        search: debounced.trim() === "" ? undefined : debounced,
        page: 1,
        pageSize: PARTY_PAGE_SIZE_DEFAULT,
      }),
    [debounced],
  );

  return (
    <div className="space-y-3">
      <Input
        autoFocus
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t("caseParties.picker.search")}
      />
      <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {page.items.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            {t("caseParties.picker.empty")}
          </p>
        )}
        {page.items.map((party) => (
          <button
            key={party.id}
            type="button"
            onClick={() => onPick(party)}
            className="flex w-full items-center px-3 py-2.5 text-start transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
          >
            <PartyIdentityLine party={party} />
          </button>
        ))}
      </div>
    </div>
  );
}

type Flow =
  | { kind: "closed" }
  | { kind: "pick" }
  | { kind: "pick-role"; party: Party }
  | { kind: "new-party" }
  | { kind: "new-role"; party: Party }
  | { kind: "edit-link"; link: CasePartyView }
  | { kind: "remove"; link: CasePartyView };

export function CasePartiesPanel({ dossierRef }: { dossierRef: string }) {
  const { t } = useI18n();
  const [version, setVersion] = useState(0);
  const [flow, setFlow] = useState<Flow>({ kind: "closed" });
  const [caseValues, setCaseValues] = useState<CasePartyValues>(emptyCasePartyValues);
  const [partyValues, setPartyValues] = useState<PartyFormValues>(emptyPartyForm);
  const [partyErrors, setPartyErrors] = useState<PartyFormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  // The API gates writes on party.manage; the UI mirrors it so a member without
  // it is not offered an action the server would refuse.
  const canManage = can("party.manage");

  const links = useMemo(
    () => casePartiesForDossier(dossierRef),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` forces a re-read after a local mutation.
    [dossierRef, version],
  );

  const close = () => {
    setFlow({ kind: "closed" });
    setCaseValues(emptyCasePartyValues);
    setPartyValues(emptyPartyForm);
    setPartyErrors({});
    setSubmitting(false);
  };

  const refresh = () => setVersion((v) => v + 1);

  /** Links the chosen party, whether it was picked or just created. */
  const linkParty = (partyId: string, successKey: string) => {
    setSubmitting(true);
    try {
      linkPartyToDossier(dossierRef, { partyId, ...toCasePartyInput(caseValues) });
      refresh();
      close();
      toast.success(t(successKey));
    } catch {
      setSubmitting(false);
      toast.error(t("caseParties.error.link"));
    }
  };

  /** Creates the party, then continues straight to its role — one action. */
  const createAndContinue = (event: React.FormEvent) => {
    event.preventDefault();
    const { input, errors } = validatePartyForm(partyValues);
    setPartyErrors(errors);
    // A failed submission keeps the form open with the entered values intact.
    if (!input) return;

    try {
      const { party } = createParty(input);
      setFlow({ kind: "new-role", party });
    } catch {
      toast.error(t("party.error.save"));
    }
  };

  const saveLinkEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (flow.kind !== "edit-link") return;
    setSubmitting(true);
    try {
      updateCaseParty(flow.link.id, toCasePartyInput(caseValues));
      refresh();
      close();
      toast.success(t("caseParties.toast.updated"));
    } catch {
      setSubmitting(false);
      toast.error(t("caseParties.error.update"));
    }
  };

  const removeLink = () => {
    if (flow.kind !== "remove") return;
    try {
      unlinkPartyFromDossier(flow.link.id);
      refresh();
      close();
      toast.success(t("caseParties.toast.removed"));
    } catch {
      toast.error(t("caseParties.error.remove"));
    }
  };

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("caseParties.title")}
        </h3>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="bg-gold text-gold-foreground hover:bg-gold/90">
                <Plus className="me-1.5 h-4 w-4" /> {t("caseParties.add")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setFlow({ kind: "pick" })}>
                {t("caseParties.addExisting")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setFlow({ kind: "new-party" })}>
                {t("caseParties.addNew")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {links.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("caseParties.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {links.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link
                  to="/parties/$id"
                  params={{ id: link.party.id }}
                  className="truncate text-sm font-medium text-foreground hover:underline"
                >
                  {link.party.displayName}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <PartyTypeBadge type={link.party.type} />
                  <CasePartyRoleBadge role={link.role} roleLabel={link.roleLabel} />
                  {link.isFirmClient && <FirmClientBadge />}
                </div>
              </div>
              {link.party.phone && (
                <span className="hidden text-xs text-muted-foreground md:inline" dir="ltr">
                  {link.party.phone}
                </span>
              )}
              {canManage && (
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("caseParties.dialog.edit")}
                    onClick={() => {
                      setCaseValues({
                        role: link.role,
                        roleLabel: link.roleLabel ?? "",
                        isFirmClient: link.isFirmClient,
                        notes: link.notes ?? "",
                      });
                      setFlow({ kind: "edit-link", link });
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("caseParties.remove")}
                    onClick={() => setFlow({ kind: "remove", link })}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Pick an existing party, then set its role in this file. */}
      <Dialog open={flow.kind === "pick"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("caseParties.dialog.pick")}</DialogTitle>
            <DialogDescription>{t("caseParties.dialog.pickDesc")}</DialogDescription>
          </DialogHeader>
          <PartyPicker onPick={(party) => setFlow({ kind: "pick-role", party })} />
        </DialogContent>
      </Dialog>

      {/* Role step — shared by the picked-party and new-party flows. */}
      <Dialog
        open={flow.kind === "pick-role" || flow.kind === "new-role"}
        onOpenChange={(open) => !open && close()}
      >
        <DialogContent className="sm:max-w-lg">
          {(flow.kind === "pick-role" || flow.kind === "new-role") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                linkParty(
                  flow.party.id,
                  flow.kind === "new-role" ? "party.toast.created" : "caseParties.toast.linked",
                );
              }}
            >
              <DialogHeader>
                <DialogTitle>{t("caseParties.dialog.role")}</DialogTitle>
                <DialogDescription>
                  {t("caseParties.dialog.roleDesc", { name: flow.party.displayName })}
                </DialogDescription>
              </DialogHeader>
              <div className="py-4">
                <CasePartyFields values={caseValues} onChange={setCaseValues} />
              </div>
              <DialogFooter>
                <FormActions onCancel={close} submitting={submitting} />
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Record a new party without leaving the file. */}
      <Dialog open={flow.kind === "new-party"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <form onSubmit={createAndContinue}>
            <DialogHeader>
              <DialogTitle>{t("party.dialog.create")}</DialogTitle>
              <DialogDescription>{t("party.dialog.createDesc")}</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <PartyForm values={partyValues} errors={partyErrors} onChange={setPartyValues} />
            </div>
            <DialogFooter>
              <FormActions
                onCancel={close}
                submitting={submitting}
                submitLabel={t("common.next")}
              />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit the involvement only — never the party's identity. */}
      <Dialog open={flow.kind === "edit-link"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="sm:max-w-lg">
          {flow.kind === "edit-link" && (
            <form onSubmit={saveLinkEdit}>
              <DialogHeader>
                <DialogTitle>{t("caseParties.dialog.edit")}</DialogTitle>
                <DialogDescription>{t("caseParties.dialog.editDesc")}</DialogDescription>
              </DialogHeader>
              <div className="py-4">
                <CasePartyFields values={caseValues} onChange={setCaseValues} />
                <Link
                  to="/parties/$id"
                  params={{ id: flow.link.party.id }}
                  className="mt-3 inline-block text-xs font-medium text-gold underline-offset-4 hover:underline"
                >
                  {t("caseParties.editParty")}
                </Link>
              </div>
              <DialogFooter>
                <FormActions onCancel={close} submitting={submitting} />
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Unlink — explicitly not a deletion of the party record. */}
      <AlertDialog open={flow.kind === "remove"} onOpenChange={(open) => !open && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("caseParties.remove.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("caseParties.remove.desc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={removeLink}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t("caseParties.remove.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
