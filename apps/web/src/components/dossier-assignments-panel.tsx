import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Plus, Trash2, UserCheck, Users } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/status-chip";
import {
  assignDossierMember,
  listDossierAssignments,
  unassignDossierMember,
  type DossierAssignment,
} from "@/lib/api/dossiers";
import { listMemberships, type MembershipSummary } from "@/lib/api/team";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import { rolePresetKey } from "@/lib/team-labels";

export function DossierAssignmentsPanel({ dossierId }: { dossierId: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canAssign = can("dossier.assign");
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");

  const assignmentsQuery = useQuery({
    queryKey: ["dossiers", "assignments", dossierId] as const,
    queryFn: ({ signal }) => listDossierAssignments(dossierId, signal),
  });

  const membersQuery = useQuery({
    queryKey: ["team", "memberships"] as const,
    queryFn: ({ signal }) => listMemberships(signal),
  });

  const assignments = assignmentsQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const membersById = new Map<string, MembershipSummary>(members.map((m) => [m.id, m]));

  const assignedMemberIds = new Set(assignments.map((a) => a.membershipId));
  const availableMembers = members.filter(
    (m) => m.status === "ACTIVE" && !assignedMemberIds.has(m.id),
  );

  const assignMutation = useMutation({
    mutationFn: (membershipId: string) => assignDossierMember(dossierId, membershipId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["dossiers", "assignments", dossierId],
      });
      toast.success(t("dossier.responsible.assigned"));
      setAssignOpen(false);
      setSelectedMemberId("");
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  const unassignMutation = useMutation({
    mutationFn: (membershipId: string) => unassignDossierMember(dossierId, membershipId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["dossiers", "assignments", dossierId],
      });
      toast.success(t("dossier.responsible.unassigned"));
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 text-gold" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("dossier.responsible")}
          </h3>
        </div>
        {canAssign && availableMembers.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setAssignOpen(true)}
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Plus className="me-1 h-3.5 w-3.5" />
            {t("dossier.responsible.assign")}
          </Button>
        )}
      </div>

      <div className="pt-3">
        {assignmentsQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : assignmentsQuery.isError ? (
          <p className="text-xs text-destructive">{t("dossier.responsible.error")}</p>
        ) : assignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("dossier.responsible.empty")}</p>
        ) : (
          <ul className="space-y-2">
            {assignments.map((assignment) => {
              const member = membersById.get(assignment.membershipId);
              return (
                <li
                  key={assignment.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {member ? member.displayName : assignment.membershipId}
                    </p>
                    {member && (
                      <p className="text-xs text-muted-foreground">
                        {t(rolePresetKey(member.rolePreset))}
                      </p>
                    )}
                  </div>
                  {canAssign && (
                    <button
                      type="button"
                      disabled={unassignMutation.isPending}
                      onClick={() => unassignMutation.mutate(assignment.membershipId)}
                      aria-label={t("dossier.responsible.unassign")}
                      title={t("dossier.responsible.unassign")}
                      className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canAssign && (
        <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("dossier.responsible.assign")}</DialogTitle>
              <DialogDescription>{t("dossier.responsible.select")}</DialogDescription>
            </DialogHeader>

            <div className="py-3">
              <Select value={selectedMemberId} onValueChange={setSelectedMemberId}>
                <SelectTrigger id="assigned-member-select">
                  <SelectValue placeholder={t("dossier.responsible.select")} />
                </SelectTrigger>
                <SelectContent>
                  {availableMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.displayName} — {t(rolePresetKey(m.rolePreset))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setAssignOpen(false)}
                disabled={assignMutation.isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button
                className="bg-teal text-teal-foreground hover:bg-teal/90"
                disabled={!selectedMemberId || assignMutation.isPending}
                onClick={() => assignMutation.mutate(selectedMemberId)}
              >
                {assignMutation.isPending && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {t("common.save")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
