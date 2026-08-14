import { isEntityPartyType } from "@dossier-calm/contracts";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, Pencil, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppLayout } from "@/components/app-layout";
import { FormActions, PartyForm } from "@/components/party-form";
import { CasePartyRoleBadge, FirmClientBadge, PartyTypeBadge } from "@/components/party-type-badge";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import {
  partyToForm,
  validatePartyForm,
  type PartyFormErrors,
  type PartyFormValues,
} from "@/lib/party-form-values";
import { partyDetail, updateParty } from "@/lib/party-store";
import { can } from "@/lib/session";

export const Route = createFileRoute("/parties/$id")({
  head: ({ params }) => ({
    meta: [
      { title: `الطرف ${params.id} — مكتب الفجر` },
      { name: "description", content: "معلومات الطرف والملفات المرتبطة به." },
      { property: "og:title", content: "الطرف — مكتب الفجر" },
      { property: "og:description", content: "معلومات الطرف والملفات المرتبطة به." },
    ],
  }),
  component: PartyDetailPage,
});

/** One labelled value; omitted entirely when empty, never rendered as "—". */
function InfoRow({ label, value, ltr }: { label: string; value?: string; ltr?: boolean }) {
  if (!value) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
      <dt className="w-44 shrink-0 text-xs uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-foreground" {...(ltr ? { dir: "ltr" } : {})}>
        {value}
      </dd>
    </div>
  );
}

function PartyDetailPage() {
  const { t } = useI18n();
  const { id } = Route.useParams();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<PartyFormValues | null>(null);
  const [errors, setErrors] = useState<PartyFormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const canView = can("party.view");
  const canManage = can("party.manage");

  // Returns only the involvements this member is allowed to see; a file they
  // cannot open is absent rather than redacted.
  const detail = useMemo(
    () => partyDetail(id),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` forces a re-read after a local mutation.
    [id, version],
  );

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <Users className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("parties.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  if (!detail) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-muted-foreground">{t("party.notFound")}</p>
          <Link
            to="/parties"
            className="mt-4 inline-block text-sm font-medium text-gold underline-offset-4 hover:underline"
          >
            {t("party.back")}
          </Link>
        </div>
      </AppLayout>
    );
  }

  const { party, dossiers: related } = detail;
  const entity = isEntityPartyType(party.type);

  const openEdit = () => {
    setValues(
      partyToForm({
        type: party.type,
        displayName: party.displayName,
        nationalId: party.nationalId ?? "",
        registrationNumber: party.registrationNumber ?? "",
        iceNumber: party.iceNumber ?? "",
        legalRepresentative: party.legalRepresentative ?? "",
        phone: party.phone ?? "",
        email: party.email ?? "",
        addressLine: party.addressLine ?? "",
        city: party.city ?? "",
        notes: party.notes ?? "",
      }),
    );
    setErrors({});
    setEditing(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!values) return;
    const { input, errors: found } = validatePartyForm(values);
    setErrors(found);
    if (!input) return;

    setSubmitting(true);
    try {
      // Global identity only — a party's role in any file is untouched here.
      const { type: _type, ...identity } = input;
      updateParty(party.id, identity);
      setVersion((v) => v + 1);
      setEditing(false);
      setSubmitting(false);
      toast.success(t("party.toast.updated"));
    } catch {
      setSubmitting(false);
      toast.error(t("party.error.save"));
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1100px]">
        <Link
          to="/parties"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4 rtl-flip" /> {t("party.back")}
        </Link>

        <div className="mt-4 rounded-lg border border-border bg-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-display text-3xl text-foreground md:text-4xl">
                {party.displayName}
              </h1>
              <div className="mt-2">
                <PartyTypeBadge type={party.type} />
              </div>
            </div>
            {canManage && (
              <Button variant="outline" onClick={openEdit}>
                <Pencil className="me-2 h-4 w-4" /> {t("common.edit")}
              </Button>
            )}
          </div>
        </div>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("party.section.info")}
          </h2>
          <dl className="divide-y divide-border px-4 py-2">
            {/* Only the fields this party actually has — no wall of dashes. */}
            {!entity && (
              <InfoRow label={t("party.field.nationalId")} value={party.nationalId} ltr />
            )}
            {entity && (
              <>
                <InfoRow
                  label={t("party.field.registrationNumber")}
                  value={party.registrationNumber}
                  ltr
                />
                <InfoRow label={t("party.field.iceNumber")} value={party.iceNumber} ltr />
                <InfoRow
                  label={t("party.field.legalRepresentative")}
                  value={party.legalRepresentative}
                />
              </>
            )}
            <InfoRow label={t("party.field.phone")} value={party.phone} ltr />
            <InfoRow label={t("party.field.email")} value={party.email} ltr />
            <InfoRow label={t("party.field.addressLine")} value={party.addressLine} />
            <InfoRow label={t("party.field.city")} value={party.city} />
            <InfoRow label={t("party.field.notes")} value={party.notes} />
          </dl>
        </section>

        <section className="mt-6 rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("party.section.dossiers")}
          </h2>
          {related.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {t("party.noDossiers")}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {related.map(({ caseParty, dossier }) => (
                <li key={caseParty.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <Link to="/dossiers/$id" params={{ id: dossier.id }} className="min-w-0 flex-1">
                    <span className="font-mono text-xs font-semibold text-navy hover:underline">
                      {dossier.ref}
                    </span>
                    <div className="truncate text-sm text-foreground">{dossier.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{dossier.court}</div>
                  </Link>
                  <div className="flex flex-wrap items-center gap-2">
                    <CasePartyRoleBadge role={caseParty.role} roleLabel={caseParty.roleLabel} />
                    {caseParty.isFirmClient && <FirmClientBadge />}
                    <StatusChip tone="navy">{t(`stage.${dossier.stage}`)}</StatusChip>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          {values && (
            <form onSubmit={submit}>
              <DialogHeader>
                <DialogTitle>{t("party.dialog.edit")}</DialogTitle>
                <DialogDescription>{t("party.dialog.editDesc")}</DialogDescription>
              </DialogHeader>
              <div className="py-4">
                <PartyForm values={values} errors={errors} onChange={setValues} lockType />
              </div>
              <DialogFooter>
                <FormActions onCancel={() => setEditing(false)} submitting={submitting} />
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
