import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n, uiLocale } from "@/lib/i18n";
import { clients as seed, type Client } from "@/lib/mock-data";
import { useMemo, useState } from "react";
import { Search, Plus, Building2, User, Mail, Phone, ChevronRight } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/clients/")({
  head: () => ({
    meta: [
      { title: "الموكلون — مكتب الفجر" },
      {
        name: "description",
        content: "إدارة موكلي المكتب وبياناتهم، أشخاصاً ذاتيين واعتباريين.",
      },
      { property: "og:title", content: "الموكلون — مكتب الفجر" },
      { property: "og:description", content: "إدارة موكلي المكتب وبياناتهم." },
    ],
  }),
  component: ClientsPage,
});

function ClientsPage() {
  const { t } = useI18n();
  const [list, setList] = useState<Client[]>(seed);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);

  const [form, setForm] = useState({
    name: "",
    type: "individual" as Client["type"],
    phone: "",
    email: "",
    language: "ar" as Client["language"],
  });

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(s) ||
        c.email.toLowerCase().includes(s) ||
        c.phone.toLowerCase().includes(s),
    );
  }, [list, q]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const newC: Client = {
      id: "c" + (list.length + 1),
      name: form.name.trim(),
      type: form.type,
      phone: form.phone,
      email: form.email,
      dossierCount: 0,
      balanceMAD: 0,
      status: "active",
      language: form.language,
    };
    setList((prev) => [newC, ...prev]);
    setForm({ name: "", type: "individual", phone: "", email: "", language: "ar" });
    setOpen(false);
    toast.success(t("clients.toast.created"));
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("clients.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("clients.subtitle")}</p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button className="bg-gold text-gold-foreground hover:bg-gold/90">
                <Plus className="me-2 h-4 w-4" /> {t("clients.add")}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>{t("clients.dialog.title")}</DialogTitle>
                <DialogDescription>{t("clients.dialog.desc")}</DialogDescription>
              </DialogHeader>
              <form onSubmit={submit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="cname">{t("clients.field.name")} *</Label>
                  <Input
                    id="cname"
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>{t("clients.field.type")}</Label>
                    <Select
                      value={form.type}
                      onValueChange={(v) => setForm((f) => ({ ...f, type: v as Client["type"] }))}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="individual">{t("clients.type.individual")}</SelectItem>
                        <SelectItem value="organization">
                          {t("clients.type.organization")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("clients.field.language")}</Label>
                    <Select
                      value={form.language}
                      onValueChange={(v) =>
                        setForm((f) => ({ ...f, language: v as Client["language"] }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ar">{t("clients.lang.ar")}</SelectItem>
                        <SelectItem value="fr">{t("clients.lang.fr")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cphone">{t("clients.field.phone")}</Label>
                    <Input
                      id="cphone"
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cemail">{t("clients.field.email")}</Label>
                    <Input
                      id="cemail"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                    />
                  </div>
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

        <div className="mt-6 flex items-center gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("clients.search")}
              className="h-10 ps-10 bg-card"
            />
          </div>
          <span className="text-xs text-muted-foreground">
            {t("clients.count", { shown: filtered.length, total: list.length })}
          </span>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.name")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.type")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.contact")}</th>
                <th className="px-4 py-3 text-end font-medium">{t("clients.col.dossiers")}</th>
                <th className="px-4 py-3 text-end font-medium">{t("clients.col.balance")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("clients.col.status")}</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((c) => (
                <tr key={c.id} className="group hover:bg-accent/50">
                  <td className="px-4 py-3">
                    <Link
                      to="/clients/$id"
                      params={{ id: c.id }}
                      aria-label={t("clients.open", { name: c.name })}
                      className="flex items-center gap-3"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy/8 text-navy">
                        {c.type === "organization" ? (
                          <Building2 className="h-4 w-4" />
                        ) : (
                          <User className="h-4 w-4" />
                        )}
                      </span>
                      <span className="font-medium text-foreground group-hover:underline">
                        {c.name}
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {c.type === "organization"
                      ? t("clients.type.organization")
                      : t("clients.type.individual")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="h-3 w-3" />
                        {c.phone}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="h-3 w-3" />
                        {c.email}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-end tabular-nums">{c.dossierCount}</td>
                  <td className="px-4 py-3 text-end tabular-nums text-foreground">
                    {c.balanceMAD > 0 ? (
                      `${c.balanceMAD.toLocaleString(uiLocale)} MAD`
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusChip tone={c.status === "active" ? "success" : "neutral"}>
                      {c.status === "active" ? t("status.active") : t("status.inactive")}
                    </StatusChip>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    <ChevronRight className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5" />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    {t("clients.empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
