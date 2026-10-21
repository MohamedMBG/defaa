import type { PartyRole } from "@defaa/contracts";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import type { CasePartyValues } from "@/lib/case-party-values";
import { PARTY_ROLE_OPTIONS, partyRoleKey } from "@/lib/party-labels";

/**
 * The case-specific half of a party link: the legal role, whether the firm
 * represents this party in this file, and notes. Shared by the "link existing
 * party", "add new party", and "edit role" flows so the three can never drift.
 *
 * It deliberately contains no identity field. Changing a phone number is a party
 * edit; changing مدعى عليه to مستأنف عليه is this form.
 */

export function CasePartyFields({
  values,
  onChange,
}: {
  values: CasePartyValues;
  onChange: (values: CasePartyValues) => void;
}) {
  const { t } = useI18n();
  const set = <K extends keyof CasePartyValues>(key: K, value: CasePartyValues[K]) =>
    onChange({ ...values, [key]: value });

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="case-party-role" required>
          {t("caseParties.field.role")}
        </Label>
        <Select value={values.role} onValueChange={(v) => set("role", v as PartyRole)}>
          <SelectTrigger id="case-party-role" aria-required="true">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PARTY_ROLE_OPTIONS.map((role) => (
              <SelectItem key={role} value={role}>
                {t(partyRoleKey(role))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {values.role === "OTHER" && (
        <div className="space-y-1.5">
          <Label htmlFor="case-party-role-label">{t("caseParties.field.roleLabel")}</Label>
          <Input
            id="case-party-role-label"
            value={values.roleLabel}
            onChange={(e) => set("roleLabel", e.target.value)}
          />
        </div>
      )}

      {/*
        موكل المكتب is chosen by the lawyer, never inferred: the firm acts for the
        plaintiff in one matter and the defendant in the next.
      */}
      <div className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
        <div className="min-w-0">
          <Label htmlFor="case-party-firm-client" className="text-sm font-medium">
            {t("caseParties.field.firmClient")}
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("caseParties.field.firmClientHint")}
          </p>
        </div>
        <Switch
          id="case-party-firm-client"
          checked={values.isFirmClient}
          onCheckedChange={(checked) => set("isFirmClient", checked)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="case-party-notes">{t("caseParties.field.notes")}</Label>
        <Textarea
          id="case-party-notes"
          rows={2}
          value={values.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </div>
    </div>
  );
}
