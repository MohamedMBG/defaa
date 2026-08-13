import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusChip } from "@/components/status-chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { documents, dossiers, type DocSource } from "@/lib/mock-data";
import { useState } from "react";
import { FileText, Plus, Upload } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/documents")({
  head: () => ({
    meta: [
      { title: "الوثائق — مكتب الفجر" },
      {
        name: "description",
        content: "إدارة وثائق وملفات المكتب، مصنفة حسب الملف والمصدر.",
      },
      { property: "og:title", content: "الوثائق — مكتب الفجر" },
      { property: "og:description", content: "إدارة وثائق وملفات المكتب." },
    ],
  }),
  component: DocumentsPage,
});

const sourceTone: Record<DocSource, "navy" | "gold" | "warning" | "success" | "neutral"> = {
  cabinet: "navy",
  adverse: "warning",
  court: "gold",
  client: "success",
  internal: "neutral",
};

function DocumentsPage() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setOpen(false);
    toast.success(t("documents.toast.uploaded"));
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("documents.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("documents.subtitle")}</p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gold text-gold-foreground hover:bg-gold/90">
                <Plus className="me-2 h-4 w-4" /> {t("documents.upload")}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>{t("documents.dialog.title")}</DialogTitle>
                <DialogDescription>{t("documents.dialog.desc")}</DialogDescription>
              </DialogHeader>
              <form onSubmit={submit} className="space-y-4">
                <div className="rounded-md border-2 border-dashed border-border bg-surface px-4 py-8 text-center">
                  <Upload className="mx-auto h-6 w-6 text-muted-foreground" />
                  <div className="mt-2 text-sm text-foreground">
                    {t("documents.dialog.dropzone")}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t("documents.dialog.drophint")}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("documents.dialog.dossier")}</Label>
                  <Select defaultValue={dossiers[0].id}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {dossiers.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.ref} — {d.parties}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("documents.dialog.source")}</Label>
                  <Select defaultValue="cabinet">
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cabinet">{t("documents.source.cabinet")}</SelectItem>
                      <SelectItem value="adverse">{t("documents.source.adverse")}</SelectItem>
                      <SelectItem value="court">{t("documents.source.court")}</SelectItem>
                      <SelectItem value="client">{t("documents.source.client")}</SelectItem>
                      <SelectItem value="internal">{t("documents.source.internal")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("documents.dialog.name")}</Label>
                  <Input placeholder={t("documents.dialog.namePlaceholder")} />
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                    {t("common.cancel")}
                  </Button>
                  <Button type="submit" className="bg-navy text-navy-foreground hover:bg-navy/90">
                    {t("common.save")}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-start font-medium">{t("documents.col.name")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("documents.col.dossier")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("documents.col.source")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("documents.col.status")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("documents.col.date")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {documents.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    {t("documents.empty")}
                  </td>
                </tr>
              )}
              {documents.map((d) => (
                <tr key={d.id} className="hover:bg-accent/50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium text-foreground">{d.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-navy">{d.dossierRef}</td>
                  <td className="px-4 py-3">
                    <StatusChip tone={sourceTone[d.source]}>
                      {t("documents.source." + d.source)}
                    </StatusChip>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{d.version}</td>
                  <td className="px-4 py-3 text-muted-foreground">{d.uploadedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
