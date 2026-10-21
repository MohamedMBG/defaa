import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Archive } from "lucide-react";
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
import { archiveClient, type ClientDetail } from "@/lib/api/clients";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

/**
 * Archives a client — the representation relationship, not the identity.
 *
 * The API offers no hard delete and must not: a firm keeps the record of whom it
 * represented, so `DELETE /clients/:id` is a soft archive. The client row, the
 * party, and every past `isFirmClient` flag survive; the client just leaves the
 * default list. The copy says exactly that rather than promising an erasure the
 * system will not perform, mirroring `DossierArchiveAction`.
 *
 * Rendered only for a caller holding `client.archive`, and only while the client
 * is not already archived — re-archiving is a no-op the API would accept but the
 * user should never be offered.
 */
export function ClientArchiveAction({
  client,
  onArchived,
}: {
  client: Pick<ClientDetail, "id" | "displayName" | "status">;
  /** Runs after the caches are invalidated — e.g. to leave the detail page. */
  onArchived?: () => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const mutation = useMutation({
    mutationFn: () => archiveClient(client.id),
    onSuccess: async () => {
      // Archiving changes which clients appear on every cached page, so the list
      // key is invalidated rather than one page patched. The parties list marks
      // who the cabinet represents, so it refreshes too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
        queryClient.invalidateQueries({ queryKey: ["parties"] }),
      ]);
      toast.success(t("client.archive.success", { name: client.displayName }));
      setOpen(false);
      onArchived?.();
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  if (!can("client.archive") || client.status === "ARCHIVED") return null;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Archive className="me-2 h-4 w-4" aria-hidden />
        {t("client.archive.action")}
      </Button>

      <Dialog open={open} onOpenChange={(next) => !mutation.isPending && setOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("client.archive.title")}</DialogTitle>
            <DialogDescription>{t("client.archive.description")}</DialogDescription>
          </DialogHeader>

          <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground">
            {client.displayName}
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
              {t("client.archive.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
