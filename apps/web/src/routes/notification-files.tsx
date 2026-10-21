import { createFileRoute, Link } from "@tanstack/react-router";
import { FileText, RefreshCw } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createNotificationFile,
  listNotificationFiles,
  notificationFileExportUrl,
  updateNotificationFile,
  type NotificationFile,
} from "@/lib/api/notification-files";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { listDossierClients } from "@/lib/api/clients";
import { listDossierParties } from "@/lib/api/parties";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/notification-files")({
  head: () => ({ meta: [{ title: "التبليغ — دفاع" }] }),
  component: NotificationFilesPage,
});

function NotificationFilesPage() {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<NotificationFile | null>(null);
  const query = useQuery({
    queryKey: ["notification-files"],
    queryFn: ({ signal }) => listNotificationFiles(signal),
  });

  return (
    <AppLayout>
      <div className="app-page">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="eyebrow">{t("notificationFiles.eyebrow")}</p>
            <h1 className="page-title">{t("nav.notificationFiles")}</h1>
            <p className="page-subtitle">{t("notificationFiles.subtitle")}</p>
          </div>
          <Button
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className="ms-2 h-4 w-4" />
            {t("notificationFiles.refresh")}
          </Button>
          {can("notification_file.manage") && (
            <Button onClick={() => setCreateOpen(true)}>{t("notificationFiles.add")}</Button>
          )}
        </div>

        {query.isLoading ? (
          <div className="space-y-3 pt-8">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : query.isError ? (
          <div className="empty-state mt-8">{t("notificationFiles.loadingError")}</div>
        ) : query.data?.items.length === 0 ? (
          <div className="empty-state mt-8">
            <FileText className="mx-auto mb-3 h-8 w-8" />
            {t("notificationFiles.empty")}
          </div>
        ) : (
          <div className="mt-8 overflow-hidden rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-start">
                <tr>
                  <th className="px-4 py-3 text-start">{t("notificationFiles.subject")}</th>
                  <th className="px-4 py-3 text-start">{t("notificationFiles.client")}</th>
                  <th className="px-4 py-3 text-start">{t("notificationFiles.recipient")}</th>
                  <th className="px-4 py-3 text-start">{t("notificationFiles.status")}</th>
                  <th className="px-4 py-3 text-start">{t("notificationFiles.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {query.data?.items.map((file) => (
                  <tr key={file.id} className="border-b last:border-0 hover:bg-muted/20">
                    <td className="px-4 py-4">
                      <Link
                        className="font-medium text-primary hover:underline"
                        to="/dossiers/$id"
                        params={{ id: file.dossierId }}
                      >
                        {file.subject}
                      </Link>
                      <div className="text-xs text-muted-foreground">{file.court}</div>
                    </td>
                    <td className="px-4 py-4">{file.clientName}</td>
                    <td className="px-4 py-4">{file.partyToNotifyName}</td>
                    <td className="px-4 py-4">{t(`notificationFiles.status.${file.status}`)}</td>
                    <td className="flex gap-1 px-4 py-4">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(file)}>
                        {t("notificationFiles.edit")}
                      </Button>
                      <a
                        className="rounded-md px-2 py-1 text-xs text-primary hover:bg-muted"
                        href={notificationFileExportUrl(file.id, "pdf")}
                      >
                        {t("notificationFiles.pdf")}
                      </a>
                      <a
                        className="rounded-md px-2 py-1 text-xs text-primary hover:bg-muted"
                        href={notificationFileExportUrl(file.id, "word")}
                      >
                        {t("notificationFiles.word")}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <CreateNotificationFileDialog open={createOpen} onOpenChange={setCreateOpen} />
      <EditNotificationFileDialog
        key={editing?.id ?? "none"}
        file={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
    </AppLayout>
  );
}

function EditNotificationFileDialog({
  file,
  onOpenChange,
}: {
  file: NotificationFile | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState(file?.subject ?? "");
  const [court, setCourt] = useState(file?.court ?? "");
  const [address, setAddress] = useState(file?.address ?? "");
  const [status, setStatus] = useState(file?.status ?? "DRAFT");
  const mutation = useMutation({
    mutationFn: () =>
      updateNotificationFile(file!.id, {
        subject,
        court,
        address,
        ...(status === file!.status ? {} : { status }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notification-files"] });
      toast.success(t("notificationFiles.updated"));
      onOpenChange(false);
    },
    onError: () => toast.error(t("notificationFiles.updateError")),
  });
  if (!file) return null;
  return (
    <Dialog open={Boolean(file)} onOpenChange={onOpenChange}>
      <DialogContent dir="rtl">
        <DialogHeader>
          <DialogTitle>{t("notificationFiles.edit")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="edit-notification-subject">{t("notificationFiles.subject")}</Label>
            <Input
              id="edit-notification-subject"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-notification-court">{t("notificationFiles.court")}</Label>
            <Input
              id="edit-notification-court"
              value={court}
              onChange={(event) => setCourt(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-notification-address">{t("notificationFiles.address")}</Label>
            <Input
              id="edit-notification-address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-notification-status">{t("notificationFiles.status")}</Label>
            <select
              id="edit-notification-status"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
            >
              {nextStatuses(file.status).map((value) => (
                <option key={value} value={value}>
                  {t(`notificationFiles.status.${value}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("notificationFiles.cancel")}
          </Button>
          <Button
            disabled={mutation.isPending || !subject || !court || !address}
            onClick={() => mutation.mutate()}
          >
            {t("notificationFiles.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function nextStatuses(status: NotificationFile["status"]): NotificationFile["status"][] {
  if (status === "DRAFT") return ["DRAFT", "PREPARED", "CANCELLED"];
  if (status === "PREPARED") return ["PREPARED", "IN_PROGRESS", "CANCELLED"];
  if (status === "IN_PROGRESS") return ["IN_PROGRESS", "COMPLETED", "CANCELLED"];
  return [status];
}

function CreateNotificationFileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [dossierId, setDossierId] = useState("");
  const [partyToNotifyId, setPartyToNotifyId] = useState("");
  const [address, setAddress] = useState("");
  const [subject, setSubject] = useState("");
  const [court, setCourt] = useState("");
  const dossiersQuery = useQuery({
    queryKey: ["dossiers", "notification-file-targets"],
    queryFn: ({ signal }) => listDossiers({ page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT }, signal),
    enabled: open,
  });
  const clientsQuery = useQuery({
    queryKey: ["dossier-clients", dossierId],
    queryFn: ({ signal }) => listDossierClients(dossierId, signal),
    enabled: open && Boolean(dossierId),
  });
  const partiesQuery = useQuery({
    queryKey: ["dossier-parties", dossierId],
    queryFn: ({ signal }) => listDossierParties(dossierId, signal),
    enabled: open && Boolean(dossierId),
  });
  const mutation = useMutation({
    mutationFn: () =>
      createNotificationFile({
        dossierId,
        clientId: clientsQuery.data?.find((client) => client.clientId)?.clientId ?? "",
        partyToNotifyId,
        address,
        type: "JUDICIAL",
        subject,
        court,
        steps: [],
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notification-files"] });
      toast.success(t("notificationFiles.saved"));
      onOpenChange(false);
    },
    onError: () => toast.error(t("notificationFiles.saveError")),
  });
  const reset = (value: boolean) => {
    onOpenChange(value);
    if (!value) {
      setDossierId("");
      setPartyToNotifyId("");
      setAddress("");
      setSubject("");
      setCourt("");
    }
  };
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent dir="rtl" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("notificationFiles.add")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="notification-dossier" required>
              {t("notificationFiles.dossier")}
            </Label>
            <select
              id="notification-dossier"
              aria-required="true"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={dossierId}
              onChange={(event) => {
                setDossierId(event.target.value);
                setPartyToNotifyId("");
              }}
            >
              <option value="">{t("notificationFiles.chooseDossier")}</option>
              {dossiersQuery.data?.items.map((dossier) => (
                <option key={dossier.id} value={dossier.id}>
                  {dossier.internalReference} — {dossier.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="notification-client" required>
              {t("notificationFiles.client")}
            </Label>
            <select
              id="notification-client"
              disabled
              className="h-10 w-full rounded-md border bg-muted px-3 text-sm"
              value={clientsQuery.data?.find((client) => client.clientId)?.clientId ?? ""}
            >
              <option>
                {clientsQuery.data?.find((client) => client.clientId)?.displayName ??
                  t("notificationFiles.clientPending")}
              </option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="notification-recipient" required>
              {t("notificationFiles.recipient")}
            </Label>
            <select
              id="notification-recipient"
              aria-required="true"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={partyToNotifyId}
              onChange={(event) => setPartyToNotifyId(event.target.value)}
            >
              <option value="">{t("notificationFiles.chooseParty")}</option>
              {partiesQuery.data
                ?.filter((party) => !party.isFirmClient)
                .map((party) => (
                  <option key={party.partyId} value={party.partyId}>
                    {party.displayName}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="notification-subject" required>
              {t("notificationFiles.subject")}
            </Label>
            <Input
              id="notification-subject"
              aria-required="true"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notification-court" required>
              {t("notificationFiles.court")}
            </Label>
            <Input
              id="notification-court"
              aria-required="true"
              value={court}
              onChange={(event) => setCourt(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="notification-address" required>
              {t("notificationFiles.address")}
            </Label>
            <Input
              id="notification-address"
              aria-required="true"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => reset(false)}>
            {t("notificationFiles.cancel")}
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              !dossierId ||
              !partyToNotifyId ||
              !subject ||
              !court ||
              !address ||
              !clientsQuery.data?.some((client) => client.clientId)
            }
            onClick={() => mutation.mutate()}
          >
            {t("notificationFiles.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
