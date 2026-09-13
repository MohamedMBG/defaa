import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createDossierAccessRule,
  listDossierAccessRules,
  revokeDossierAccessRule,
  updateDossierAccessRule,
  type DossierAccessRuleSummary,
} from "@/lib/api/dossiers";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { listMemberships, type MembershipSummary } from "@/lib/api/team";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/hooks/use-session";
import type { DossierAccessEffect } from "@dossier-calm/contracts";

const rulesKey = (dossierId: string) => ["dossiers", dossierId, "access-rules"] as const;

function effectKey(effect: DossierAccessEffect): string {
  return `dossier.access.effect.${effect}`;
}

function RuleRow({
  dossierId,
  rule,
  membersById,
}: {
  dossierId: string;
  rule: DossierAccessRuleSummary;
  membersById: Map<string, MembershipSummary>;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [isConfirmingRevoke, setIsConfirmingRevoke] = useState(false);
  const member = membersById.get(rule.membershipId);
  const save = useMutation({
    mutationFn: (effect: DossierAccessEffect) =>
      updateDossierAccessRule(dossierId, rule.id, { effect }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: rulesKey(dossierId) });
      toast.success(t("dossier.access.updated"));
    },
    onError: (error) =>
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network")),
  });
  const revoke = useMutation({
    mutationFn: () => revokeDossierAccessRule(dossierId, rule.id),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: rulesKey(dossierId) });
      toast.success(t("dossier.access.revoked"));
    },
    onError: (error) =>
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network")),
  });

  const busy = save.isPending || revoke.isPending;
  return (
    <li className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium text-foreground">
            {member?.displayName ?? t("dossier.access.memberUnavailable")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{rule.reason}</p>
          {!rule.isEffective && (
            <p className="mt-1 text-xs text-muted-foreground">{t("dossier.access.inactive")}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={rule.effect === "ALLOW" ? "default" : "outline"}
            disabled={busy}
            onClick={() => save.mutate("ALLOW")}
          >
            {t(effectKey("ALLOW"))}
          </Button>
          <Button
            size="sm"
            variant={rule.effect === "DENY" ? "destructive" : "outline"}
            disabled={busy}
            onClick={() => save.mutate("DENY")}
          >
            {t(effectKey("DENY"))}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={busy}
            aria-label={t("dossier.access.revoke")}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setIsConfirmingRevoke(true)}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          </Button>
        </div>
      </div>
      {isConfirmingRevoke && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface p-2 text-sm">
          <span>{t("dossier.access.revokeConfirm")}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setIsConfirmingRevoke(false)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" variant="destructive" onClick={() => revoke.mutate()}>
              {t("dossier.access.revoke")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Per-dossier, explicit ALLOW/DENY management. It never computes access in the
 * browser: every request reaches the audited server-side authorization path.
 */
export function DossierAccessRulesPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const { identity } = useSession();
  const client = useQueryClient();
  const [membershipId, setMembershipId] = useState("");
  const [effect, setEffect] = useState<DossierAccessEffect>("ALLOW");
  const [reason, setReason] = useState("");
  const rules = useQuery({
    queryKey: rulesKey(dossierId),
    queryFn: ({ signal }) => listDossierAccessRules(dossierId, signal),
  });
  const memberships = useQuery({
    queryKey: ["team", "memberships"],
    queryFn: ({ signal }) => listMemberships(signal),
  });
  const members = memberships.data ?? [];
  const membersById = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  );
  const eligibleMembers = members.filter((member) => member.id !== identity?.membership.id);

  useEffect(() => {
    if (!membershipId && eligibleMembers[0]) setMembershipId(eligibleMembers[0].id);
  }, [eligibleMembers, membershipId]);

  const create = useMutation({
    mutationFn: () =>
      createDossierAccessRule(dossierId, { membershipId, effect, reason: reason.trim() }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: rulesKey(dossierId) });
      setReason("");
      toast.success(t("dossier.access.saved"));
    },
    onError: (error) =>
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network")),
  });

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-teal/30 bg-teal/5 p-4 text-sm text-foreground">
        <ShieldCheck className="me-2 inline h-4 w-4 text-teal" />
        {t("dossier.access.note")}
      </div>

      <section className="rounded-lg border border-border bg-card p-5">
        <h3 className="font-semibold text-foreground">{t("dossier.access.addTitle")}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{t("dossier.access.addDescription")}</p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div>
            <Label htmlFor="access-member">{t("dossier.access.member")}</Label>
            <Select
              value={membershipId}
              onValueChange={setMembershipId}
              disabled={memberships.isPending}
            >
              <SelectTrigger id="access-member">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {eligibleMembers.map((member) => (
                  <SelectItem key={member.id} value={member.id}>
                    {member.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="access-effect">{t("dossier.access.decision")}</Label>
            <Select
              value={effect}
              onValueChange={(value) => setEffect(value as DossierAccessEffect)}
            >
              <SelectTrigger id="access-effect">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALLOW">{t(effectKey("ALLOW"))}</SelectItem>
                <SelectItem value="DENY">{t(effectKey("DENY"))}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="access-reason">{t("dossier.access.reason")}</Label>
            <Input
              id="access-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
        </div>
        <Button
          className="mt-4"
          disabled={create.isPending || !membershipId || !reason.trim()}
          onClick={() => create.mutate()}
        >
          {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("dossier.access.save")}
        </Button>
      </section>

      <section>
        <h3 className="font-semibold text-foreground">{t("dossier.access.current")}</h3>
        {rules.isPending ? (
          <Loader2 className="m-5 h-5 w-5 animate-spin text-muted-foreground" />
        ) : rules.isError ? (
          <p className="mt-3 text-sm text-destructive">{t("dossier.access.error")}</p>
        ) : rules.data?.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t("dossier.access.empty")}</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {rules.data?.map((rule) => (
              <RuleRow key={rule.id} dossierId={dossierId} rule={rule} membersById={membersById} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
