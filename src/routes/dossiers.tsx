import { createFileRoute, Link } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Input } from "@/components/ui/input";
import { StatusChip } from "@/components/status-chip";
import { useI18n } from "@/lib/i18n";
import { dossiers, type DossierCategory } from "@/lib/mock-data";
import { useMemo, useState } from "react";
import { Search, Lock, ChevronRight, FolderOpen } from "lucide-react";

export const Route = createFileRoute("/dossiers")({
  head: () => ({
    meta: [
      { title: "Dossiers — Cabinet Al Fajr" },
      {
        name: "description",
        content:
          "Liste des dossiers civils, commerciaux, pénaux et familiaux suivis par le cabinet.",
      },
      { property: "og:title", content: "Dossiers — Cabinet Al Fajr" },
      { property: "og:description", content: "Recherchez et ouvrez un dossier en un clic." },
    ],
  }),
  component: DossiersPage,
});

const FILTERS: { key: DossierCategory | "all"; labelKey: string }[] = [
  { key: "all", labelKey: "dossiers.filter.all" },
  { key: "civil", labelKey: "dossiers.filter.civil" },
  { key: "commercial", labelKey: "dossiers.filter.commercial" },
  { key: "penal", labelKey: "dossiers.filter.penal" },
  { key: "family", labelKey: "dossiers.filter.family" },
];

function DossiersPage() {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<DossierCategory | "all">("all");

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return dossiers.filter((d) => {
      if (cat !== "all" && d.category !== cat) return false;
      if (!s) return true;
      return (
        d.ref.toLowerCase().includes(s) ||
        d.title.toLowerCase().includes(s) ||
        d.parties.toLowerCase().includes(s) ||
        d.court.toLowerCase().includes(s) ||
        d.clientName.toLowerCase().includes(s)
      );
    });
  }, [q, cat]);

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1400px]">
        <div>
          <h1 className="text-display text-3xl text-foreground md:text-4xl">
            {t("dossiers.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("dossiers.subtitle")}</p>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("dossiers.search")}
              className="h-10 ps-10 bg-card"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setCat(f.key)}
                className={
                  "rounded px-3 py-1.5 text-xs font-medium transition-colors " +
                  (cat === f.key
                    ? "bg-navy text-navy-foreground"
                    : "text-muted-foreground hover:text-foreground")
                }
              >
                {t(f.labelKey)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.ref")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.title")}</th>
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("dossiers.col.client")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium xl:table-cell">
                  {t("dossiers.col.court")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium md:table-cell">
                  {t("dossiers.col.stage")}
                </th>
                <th className="hidden px-4 py-3 text-start font-medium lg:table-cell">
                  {t("dossiers.col.responsible")}
                </th>
                <th className="px-4 py-3 text-start font-medium">{t("dossiers.col.next")}</th>
                <th className="w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((d) => (
                <tr key={d.id} className="group cursor-pointer hover:bg-accent/50">
                  <td className="px-4 py-3 align-top">
                    <Link
                      to="/dossiers/$id"
                      params={{ id: d.id }}
                      aria-label={t("dossiers.open", { ref: d.ref })}
                      className="inline-flex items-center gap-2 font-mono text-xs font-semibold text-navy hover:underline"
                    >
                      {d.confidential && (
                        <Lock
                          className="h-3 w-3 text-warning"
                          aria-label={t("dossier.confidential")}
                        />
                      )}
                      {d.ref}
                    </Link>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="font-medium text-foreground">{d.title}</div>
                    <div className="text-xs italic text-muted-foreground">{d.parties}</div>
                  </td>
                  <td className="hidden px-4 py-3 align-top text-muted-foreground lg:table-cell">
                    {d.clientName}
                  </td>
                  <td className="hidden px-4 py-3 align-top text-muted-foreground xl:table-cell">
                    {d.court}
                  </td>
                  <td className="hidden px-4 py-3 align-top md:table-cell">
                    <StatusChip tone="navy">{t(`stage.${d.stage}`)}</StatusChip>
                  </td>
                  <td className="hidden px-4 py-3 align-top text-muted-foreground lg:table-cell">
                    {d.responsible}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="text-foreground">{d.nextAction}</div>
                    <div
                      className={
                        "text-xs " +
                        (d.urgency === "high" ? "text-destructive" : "text-muted-foreground")
                      }
                    >
                      {new Date(d.nextDate).toLocaleDateString("fr-FR", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    <ChevronRight className="h-4 w-4 rtl-flip transition-transform group-hover:translate-x-0.5" />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <FolderOpen className="mx-auto h-8 w-8 text-muted-foreground" />
                    <div className="mt-3 text-sm text-muted-foreground">{t("dossiers.empty")}</div>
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
