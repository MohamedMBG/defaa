import type { PartyRole, PartyType } from "@dossier-calm/contracts";

import { StatusChip } from "@/components/status-chip";
import { useI18n } from "@/lib/i18n";
import { partyRoleKey, partyTypeKey } from "@/lib/party-labels";

/**
 * Party vocabulary badges. Every label resolves through `party-labels`, so no
 * component switches on a raw backend code.
 */

/** The kind of legal person: شخص / شركة / مؤسسة / إدارة / جهة أخرى. */
export function PartyTypeBadge({ type }: { type: PartyType }) {
  const { t } = useI18n();
  return <StatusChip tone="neutral">{t(partyTypeKey(type))}</StatusChip>;
}

/** The party's legal role in ONE file — never a property of the party itself. */
export function CasePartyRoleBadge({ role, roleLabel }: { role: PartyRole; roleLabel?: string }) {
  const { t } = useI18n();
  // A free-text label is only meaningful with role OTHER, which the API enforces.
  const label = role === "OTHER" && roleLabel ? roleLabel : t(partyRoleKey(role));
  return <StatusChip tone="navy">{label}</StatusChip>;
}

/**
 * موكل المكتب — the firm represents this party in this file. It describes the
 * firm's relationship, not the file's status, so it uses the brand gold rather
 * than a success/warning tone.
 */
export function FirmClientBadge() {
  const { t } = useI18n();
  return <StatusChip tone="gold">{t("caseParties.firmClient")}</StatusChip>;
}
