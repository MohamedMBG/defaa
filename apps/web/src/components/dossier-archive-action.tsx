import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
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
import { archiveDossier, type DossierSummary } from "@/lib/api/dossiers";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * Removes a dossier from the working list.
 *
 * The API offers no hard delete and must not: a firm is required to keep the
 * file, so `DELETE /dossiers/:id` archives it — the dossier, its parties, its
 * hearings and its access rules all survive, and the row simply leaves the
 * default list. The copy says exactly that rather than promising an erasure the
 * system will not perform.
 *
 * Rendered only for a caller holding `dossier.archive`, and only while the
 * dossier is not already archived.
 */
export function DossierArchiveAction({
  dossier,
  onArchived,
  variant = "icon",
}: {
  dossier: Pick<DossierSummary, "id" | "internalReference" | "title" | "status">;
  /** Runs after the list caches have been invalidated — e.g. to leave a detail page. */
  onArchived?: () => void;
  /** `icon` for a table row, `button` for a page header. */
  variant?: "icon" | "button";
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const mutation = useMutation({
    mutationFn: () => archiveDossier(dossier.id),
    onSuccess: async () => {
      // Archiving changes which dossiers appear on every cached page, and the
      // dashboard counts them too, so both list keys are invalidated rather
      // than one page patched.
      await queryClient.invalidateQueries({ queryKey: ["dossiers"] });
      toast.success(t("dossier.archive.success", { ref: dossier.internalReference }));
      setOpen(false);
      onArchived?.();
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  if (!can("dossier.archive") || dossier.status === "ARCHIVED") return null;

  return (
    <>
      {variant === "icon" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("dossier.archive.action.row", { ref: dossier.internalReference })}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <Button variant="outline" onClick={() => setOpen(true)}>
          <Trash2 className="me-2 h-4 w-4" aria-hidden />
          {t("dossier.archive.action")}
        </Button>
      )}

      <Dialog open={open} onOpenChange={(next) => !mutation.isPending && setOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("dossier.archive.title")}</DialogTitle>
            <DialogDescription>{t("dossier.archive.description")}</DialogDescription>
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
              {t("dossier.archive.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
