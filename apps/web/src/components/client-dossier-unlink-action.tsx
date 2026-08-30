import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Unlink } from "lucide-react";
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
import { unlinkClientDossier, type ClientDossier } from "@/lib/api/clients";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * Clears the firm-client designation for this client in one dossier — the mirror
 * of `AttachDossierDialog`. Only the `isFirmClient` flag on the link is removed;
 * the dossier and the party survive, which is why the copy says "unlink", never
 * "delete". Rendered only for a caller holding `client.update`.
 */
export function ClientDossierUnlinkAction({
  clientId,
  dossier,
}: {
  clientId: string;
  dossier: Pick<ClientDossier, "dossierId" | "internalReference" | "title">;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const mutation = useMutation({
    mutationFn: () => unlinkClientDossier(clientId, dossier.dossierId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      await queryClient.invalidateQueries({ queryKey: ["dossiers"] });
      toast.success(t("client.dossier.unlinked", { ref: dossier.internalReference }));
      setOpen(false);
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  if (!can("client.update")) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("client.dossier.unlink.action", { ref: dossier.internalReference })}
        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Unlink className="h-4 w-4" aria-hidden />
      </button>

      <Dialog open={open} onOpenChange={(next) => !mutation.isPending && setOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("client.dossier.unlink.title")}</DialogTitle>
            <DialogDescription>{t("client.dossier.unlink.description")}</DialogDescription>
          </DialogHeader>

          <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground">
            <span className="font-mono text-xs font-semibold">{dossier.internalReference}</span>
            <span className="mx-2 text-muted-foreground">—</span>
            {dossier.title}
          </p>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={mutation.isPending}>
              {t("common.cancel")}
            </Button>
            <Button
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {t("client.dossier.unlink.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
