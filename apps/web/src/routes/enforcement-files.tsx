import { createFileRoute, Link } from "@tanstack/react-router";
import { Gavel, RefreshCw } from "lucide-react";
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
import { DateTimeInput } from "@/components/date-time-input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createEnforcementFile,
  enforcementFileExportUrl,
  listEnforcementFiles,
} from "@/lib/api/enforcement-files";
import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { listDossierClients } from "@/lib/api/clients";
import { listDossierParties } from "@/lib/api/parties";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/enforcement-files")({
  head: () => ({ meta: [{ title: "التنفيذ — دفاع" }] }),
  component: EnforcementFilesPage,
});

function EnforcementFilesPage() {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const query = useQuery({
    queryKey: ["enforcement-files"],
    queryFn: ({ signal }) => listEnforcementFiles(signal),
  });
  return (
    <AppLayout>
      <div className="app-page">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="eyebrow">{t("enforcementFiles.eyebrow")}</p>
            <h1 className="page-title">{t("nav.enforcementFiles")}</h1>
            <p className="page-subtitle">{t("enforcementFiles.subtitle")}</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className="ms-2 h-4 w-4" />
              {t("enforcementFiles.refresh")}
            </Button>
            {can("enforcement.manage") && (
              <Button onClick={() => setCreateOpen(true)}>{t("enforcementFiles.add")}</Button>
            )}
          </div>
        </div>
        {query.isLoading ? (
          <div className="space-y-3 pt-8">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : query.isError ? (
          <div className="empty-state mt-8">{t("enforcementFiles.loadingError")}</div>
        ) : query.data?.items.length === 0 ? (
          <div className="empty-state mt-8">
            <Gavel className="mx-auto mb-3 h-8 w-8" />
            {t("enforcementFiles.empty")}
          </div>
        ) : (
          <div className="mt-8 overflow-hidden rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40">
                <tr>
                  <th className="px-4 py-3 text-start">{t("enforcementFiles.subject")}</th>
                  <th className="px-4 py-3 text-start">{t("enforcementFiles.client")}</th>
                  <th className="px-4 py-3 text-start">{t("enforcementFiles.debtor")}</th>
                  <th className="px-4 py-3 text-start">{t("enforcementFiles.status")}</th>
                  <th className="px-4 py-3 text-start">{t("enforcementFiles.actions")}</th>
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
                      <div className="text-xs text-muted-foreground">
                        {file.court} · {file.judgmentReference}
                      </div>
                    </td>
                    <td className="px-4 py-4">{file.clientName}</td>
                    <td className="px-4 py-4">{file.debtorName}</td>
                    <td className="px-4 py-4">{t(`enforcementFiles.status.${file.status}`)}</td>
                    <td className="flex gap-1 px-4 py-4">
                      <a
                        className="rounded-md px-2 py-1 text-xs text-primary hover:bg-muted"
                        href={enforcementFileExportUrl(file.id, "pdf")}
                      >
                        {t("enforcementFiles.pdf")}
                      </a>
                      <a
                        className="rounded-md px-2 py-1 text-xs text-primary hover:bg-muted"
                        href={enforcementFileExportUrl(file.id, "word")}
                      >
                        {t("enforcementFiles.word")}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <CreateEnforcementFileDialog open={createOpen} onOpenChange={setCreateOpen} />
    </AppLayout>
  );
}

function CreateEnforcementFileDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [dossierId, setDossierId] = useState("");
  const [debtorPartyId, setDebtorPartyId] = useState("");
  const [court, setCourt] = useState("");
  const [judgmentReference, setJudgmentReference] = useState("");
  const [judgmentDate, setJudgmentDate] = useState("");
  const [subject, setSubject] = useState("");
  const [amount, setAmount] = useState("");
  const dossiersQuery = useQuery({
    queryKey: ["dossiers", "enforcement-file-targets"],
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
      createEnforcementFile({
        dossierId,
        clientId: clientsQuery.data?.find((client) => client.clientId)?.clientId ?? "",
        debtorPartyId,
        court,
        judgmentReference,
        judgmentDate: new Date(`${judgmentDate}T00:00:00.000Z`),
        subject,
        ...(amount ? { amountMad: Number(amount) } : {}),
        steps: [],
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["enforcement-files"] });
      toast.success(t("enforcementFiles.saved"));
      onOpenChange(false);
    },
    onError: () => toast.error(t("enforcementFiles.saveError")),
  });
  const reset = (value: boolean) => {
    onOpenChange(value);
    if (!value) {
      setDossierId("");
      setDebtorPartyId("");
      setCourt("");
      setJudgmentReference("");
      setJudgmentDate("");
      setSubject("");
      setAmount("");
    }
  };
  const client = clientsQuery.data?.find((item) => item.clientId);
  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent dir="rtl" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("enforcementFiles.add")}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="enforcement-dossier" required>
              {t("enforcementFiles.dossier")}
            </Label>
            <select
              id="enforcement-dossier"
              aria-required="true"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={dossierId}
              onChange={(event) => {
                setDossierId(event.target.value);
                setDebtorPartyId("");
              }}
            >
              <option value="">{t("enforcementFiles.chooseDossier")}</option>
              {dossiersQuery.data?.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.internalReference} — {item.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="enforcement-client" required>
              {t("enforcementFiles.client")}
            </Label>
            <Input
              id="enforcement-client"
              aria-required="true"
              readOnly
              value={client?.displayName ?? t("enforcementFiles.clientPending")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="enforcement-debtor" required>
              {t("enforcementFiles.debtor")}
            </Label>
            <select
              id="enforcement-debtor"
              aria-required="true"
              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={debtorPartyId}
              onChange={(event) => setDebtorPartyId(event.target.value)}
            >
              <option value="">{t("enforcementFiles.chooseDebtor")}</option>
              {partiesQuery.data
                ?.filter((item) => !item.isFirmClient)
                .map((item) => (
                  <option key={item.partyId} value={item.partyId}>
                    {item.displayName}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="enforcement-subject" required>
              {t("enforcementFiles.subject")}
            </Label>
            <Input
              id="enforcement-subject"
              aria-required="true"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="enforcement-court" required>
              {t("enforcementFiles.court")}
            </Label>
            <Input
              id="enforcement-court"
              aria-required="true"
              value={court}
              onChange={(event) => setCourt(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="enforcement-reference" required>
              {t("enforcementFiles.judgmentReference")}
            </Label>
            <Input
              id="enforcement-reference"
              aria-required="true"
              value={judgmentReference}
              onChange={(event) => setJudgmentReference(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="enforcement-date" required>
              {t("enforcementFiles.judgmentDate")}
            </Label>
            <DateTimeInput
              id="enforcement-date"
              aria-required="true"
              type="date"
              value={judgmentDate}
              onChange={setJudgmentDate}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="enforcement-amount">{t("enforcementFiles.amount")}</Label>
            <Input
              id="enforcement-amount"
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => reset(false)}>
            {t("enforcementFiles.cancel")}
          </Button>
          <Button
            disabled={
              mutation.isPending ||
              !dossierId ||
              !client?.clientId ||
              !debtorPartyId ||
              !subject ||
              !court ||
              !judgmentReference ||
              !judgmentDate
            }
            onClick={() => mutation.mutate()}
          >
            {t("enforcementFiles.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
