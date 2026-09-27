import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Link as LinkIcon, Loader2, PenLine, Unlink } from "lucide-react";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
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
import { Skeleton } from "@/components/ui/skeleton";
import { CasePartyRoleBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { CasePartyFields } from "@/components/case-party-fields";
import { LinkPartyDialog } from "@/components/link-party-dialog";
import {
  listDossierParties,
  unlinkDossierParty,
  updateDossierParty,
  type DossierCaseParty,
} from "@/lib/api/parties";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { toCasePartyInput, type CasePartyValues } from "@/lib/case-party-values";

function EditCasePartyDialog({
  dossierId,
  party,
  open,
  onOpenChange,
}: {
  dossierId: string;
  party: DossierCaseParty;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<CasePartyValues>({
    role: party.role,
    roleLabel: party.roleLabel ?? "",
    isFirmClient: party.isFirmClient,
    notes: party.notes ?? "",
  });

  const mutation = useMutation({
    mutationFn: () => updateDossierParty(dossierId, party.id, toCasePartyInput(values)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["dossiers", "parties", dossierId] });
      toast.success(t("caseParties.toast.updated"));
      onOpenChange(false);
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !mutation.isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("caseParties.dialog.edit")}</DialogTitle>
          <DialogDescription>{t("caseParties.dialog.editDesc")}</DialogDescription>
        </DialogHeader>

        <CasePartyFields values={values} onChange={setValues} />

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            {t("common.cancel")}
          </Button>
          <Button
            className="bg-teal text-teal-foreground hover:bg-teal/90"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UnlinkCasePartyDialog({
  dossierId,
  party,
  open,
  onOpenChange,
}: {
  dossierId: string;
  party: DossierCaseParty;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => unlinkDossierParty(dossierId, party.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["dossiers", "parties", dossierId] });
      toast.success(t("caseParties.toast.removed"));
      onOpenChange(false);
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !mutation.isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("caseParties.remove.title")}</DialogTitle>
          <DialogDescription>{t("caseParties.remove.desc")}</DialogDescription>
        </DialogHeader>

        <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground">
          {party.displayName}
        </p>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            {t("common.cancel")}
          </Button>
          <Button
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t("caseParties.remove.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * الأطراف inside one file: the people and organizations the firm's client is in
 * dispute — or in a matter — with. `GET /dossiers/:dossierId/parties` already
 * returns only the caller's accessible set with the identity flattened onto the
 * link (`displayName`/`type`), so nothing here re-derives access or joins a
 * separate party fetch.
 *
 * THE FIRM'S OWN CLIENT IS NOT LISTED HERE. Rows flagged `isFirmClient` — موكل
 * المكتب, the single source of truth (ADR 0009) — belong to
 * `DossierClientPanel` above. Client and party are different business concepts,
 * so they get different sections rather than one list distinguished by a badge:
 * a lawyer must see من نمثل and من هم الأطراف as two answers, not one table to
 * scan.
 */
export function CasePartiesPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const canView = can("party.view");
  const canManage = can("party.manage");
  const [linkOpen, setLinkOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<DossierCaseParty | null>(null);
  const [unlinkingParty, setUnlinkingParty] = useState<DossierCaseParty | null>(null);

  // Shared cache key with DossierClientPanel: both sections read one request.
  const query = useQuery({
    queryKey: ["dossiers", "parties", dossierId] as const,
    queryFn: ({ signal }) => listDossierParties(dossierId, signal),
    enabled: canView,
  });

  const parties = (query.data ?? []).filter((link) => !link.isFirmClient);

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("caseParties.title")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("caseParties.hint")}</p>
        </div>
        {canManage && (
          <Button
            size="sm"
            onClick={() => setLinkOpen(true)}
            className="bg-teal text-teal-foreground hover:bg-teal/90"
          >
            <LinkIcon className="me-1.5 h-4 w-4" /> {t("caseParties.add")}
          </Button>
        )}
      </div>

      {!canView && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("caseParties.unauthorized")}
        </p>
      )}

      {canView && query.isPending && (
        <div className="space-y-3 p-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}

      {canView && query.isError && (
        <div className="px-4 py-10 text-center">
          <AlertTriangle className="mx-auto h-6 w-6 text-destructive" />
          <p className="mt-3 text-sm text-foreground">
            {query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED"
              ? t("caseParties.unauthorized")
              : t("caseParties.error.load")}
          </p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => query.refetch()}>
            {t("parties.retry")}
          </Button>
        </div>
      )}

      {canView && query.isSuccess && parties.length === 0 && (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {t("caseParties.empty")}
        </p>
      )}

      {canView && query.isSuccess && parties.length > 0 && (
        <ul className="divide-y divide-border">
          {parties.map((link) => (
            <li
              key={link.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <Link
                  to="/parties/$id"
                  params={{ id: link.partyId }}
                  className="truncate text-sm font-medium text-foreground hover:underline"
                >
                  {link.displayName}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <PartyTypeBadge type={link.type} />
                  <CasePartyRoleBadge role={link.role} roleLabel={link.roleLabel ?? undefined} />
                </div>
              </div>
              {canManage && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditingParty(link)}
                    aria-label={t("caseParties.dialog.edit")}
                    title={t("caseParties.dialog.edit")}
                    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <PenLine className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnlinkingParty(link)}
                    aria-label={t("caseParties.remove")}
                    title={t("caseParties.remove")}
                    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <Unlink className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <>
          <LinkPartyDialog dossierId={dossierId} open={linkOpen} onOpenChange={setLinkOpen} />
          {editingParty && (
            <EditCasePartyDialog
              dossierId={dossierId}
              party={editingParty}
              open={Boolean(editingParty)}
              onOpenChange={(open) => !open && setEditingParty(null)}
            />
          )}
          {unlinkingParty && (
            <UnlinkCasePartyDialog
              dossierId={dossierId}
              party={unlinkingParty}
              open={Boolean(unlinkingParty)}
              onOpenChange={(open) => !open && setUnlinkingParty(null)}
            />
          )}
        </>
      )}
    </section>
  );
}
