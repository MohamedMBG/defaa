import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Info, Loader2, Plus, Trash2, UserCog } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppLayout } from "@/components/app-layout";
import { StatusChip } from "@/components/status-chip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/hooks/use-session";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import {
  listMemberships,
  updateMembership,
  listInvitations,
  createInvitation,
  revokeInvitation,
  type MembershipSummary,
  type InvitationSummary,
} from "@/lib/api/team";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";
import {
  accessModeKey,
  ASSIGNABLE_STATUSES,
  DOSSIER_ACCESS_MODES,
  membershipStatusKey,
  membershipStatusTone,
  rolePresetKey,
  ROLE_PRESETS,
  type DossierAccessMode,
  type MembershipStatus,
  type RolePreset,
} from "@/lib/team-labels";
import type { MembershipAdminUpdate, InvitationCreate } from "@dossier-calm/contracts";

export const Route = createFileRoute("/equipe")({
  head: () => ({
    meta: [
      { title: "المساعدون — موكل" },
      {
        name: "description",
        content: "أعضاء المكتب وصفاتهم وصلاحياتهم ووصولهم إلى الملفات.",
      },
      { property: "og:title", content: "المساعدون — موكل" },
      { property: "og:description", content: "إدارة أعضاء المكتب وصلاحياتهم." },
    ],
  }),
  component: TeamPage,
});

type TFn = ReturnType<typeof useI18n>["t"];

export const TEAM_QUERY_KEY = ["team", "memberships"] as const;
export const INVITATIONS_QUERY_KEY = ["team", "invitations"] as const;

/** First letter of each of the first two words, e.g. "أحمد المرابط" -> "أم". */
function initialsFor(displayName: string): string {
  return displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? "")
    .join("");
}

function MemberRow({
  member,
  onSelect,
  t,
}: {
  member: MembershipSummary;
  onSelect: () => void;
  t: TFn;
}) {
  return (
    <tr className="cursor-pointer hover:bg-accent/50" onClick={onSelect}>
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy/10 text-xs font-semibold text-navy">
            {initialsFor(member.displayName)}
          </span>
          <span className="font-medium text-foreground">{member.displayName}</span>
        </div>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{t(rolePresetKey(member.rolePreset))}</td>
      <td className="px-4 py-3">
        <StatusChip tone={membershipStatusTone(member.status)}>
          {t(membershipStatusKey(member.status))}
        </StatusChip>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{t(accessModeKey(member.accessMode))}</td>
      <td className="px-4 py-3 text-end tabular-nums text-muted-foreground">
        {t("assistants.count", { count: member.permissions.length })}
      </td>
    </tr>
  );
}

function InvitationRow({
  invitation,
  onRevoke,
  isRevoking,
  t,
}: {
  invitation: InvitationSummary;
  onRevoke: () => void;
  isRevoking: boolean;
  t: TFn;
}) {
  return (
    <tr className="border-t border-border">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
            ?
          </span>
          <span className="font-medium text-foreground">{invitation.email}</span>
        </div>
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        {t(rolePresetKey(invitation.rolePreset))}
      </td>
      <td className="px-4 py-3">
        <StatusChip tone="navy">{t("team.status.INVITED")}</StatusChip>
      </td>
      <td className="px-4 py-3 text-muted-foreground">—</td>
      <td className="px-4 py-3 text-end">
        <Button
          size="sm"
          variant="ghost"
          onClick={onRevoke}
          disabled={isRevoking}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </td>
    </tr>
  );
}

function AddAssistantDialog({
  open,
  onOpenChange,
  onSuccess,
  t,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  t: TFn;
}) {
  const [email, setEmail] = useState("");
  const [rolePreset, setRolePreset] = useState<RolePreset>("ADMINISTRATOR");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const mutation = useMutation({
    mutationFn: (data: InvitationCreate) => createInvitation(data),
    onSuccess: () => {
      toast.success(t("assistants.invited"));
      setEmail("");
      setRolePreset("ADMINISTRATOR");
      onOpenChange(false);
      onSuccess();
    },
    onError: (error) => {
      const code = error instanceof ApiError ? error.code : "NETWORK";
      if (code === "CONFLICT") {
        toast.error(t("assistants.error.alreadyInvited"));
      } else {
        toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
      }
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      toast.error(t("validation.required"));
      return;
    }
    mutation.mutate({
      email: email.trim(),
      rolePreset,
      accessMode: "ASSIGNED_ONLY",
      language: "ar",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("assistants.add.title")}</DialogTitle>
          <DialogDescription>{t("assistants.add.subtitle")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="email">{t("assistants.add.email")}</Label>
            <Input
              id="email"
              type="email"
              placeholder="user@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={mutation.isPending}
              dir="ltr"
            />
          </div>

          <div>
            <Label htmlFor="role">{t("assistants.add.role")}</Label>
            <Select value={rolePreset} disabled={mutation.isPending} onValueChange={(value) => setRolePreset(value as RolePreset)}>
              <SelectTrigger id="role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLE_PRESETS.map((preset) => (
                  <SelectItem key={preset} value={preset}>
                    {t(rolePresetKey(preset))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
              className="flex-1"
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={mutation.isPending} className="flex-1">
              {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              {t("assistants.add.submit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The detail panel. Every control it offers maps to one field of
 * `membershipAdminUpdateSchema` and is sent through `PATCH`; nothing is kept in
 * local state pending a save. Controls are hidden when the member is the caller
 * themselves or when the caller lacks the administering permission — an
 * affordance only, since `canAdministerMembershipUpdate` decides server-side and
 * refuses either case regardless of what the UI showed.
 */
function MemberPanel({
  member,
  isSelf,
  isSaving,
  onUpdate,
  t,
}: {
  member: MembershipSummary;
  isSelf: boolean;
  isSaving: boolean;
  onUpdate: (update: MembershipAdminUpdate) => void;
  t: TFn;
}) {
  const canManageRoles = can("team.manage_roles");
  const canManageAccess = can("team.manage_access");
  const editable = !isSelf && (canManageRoles || canManageAccess);

  return (
    <>
      <SheetHeader>
        <SheetTitle>{member.displayName}</SheetTitle>
        <SheetDescription>{t(rolePresetKey(member.rolePreset))}</SheetDescription>
      </SheetHeader>

      <div className="mt-6 space-y-6">
        <div className="rounded-md border border-border bg-surface p-3 text-xs text-muted-foreground">
          <Info className="me-1.5 inline h-3.5 w-3.5 align-[-2px] text-teal" />
          {isSelf
            ? t("assistants.panel.self")
            : editable
              ? t("assistants.panel.note")
              : t("assistants.panel.readOnly")}
        </div>

        <div>
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("assistants.panel.role")}
          </h4>
          {!isSelf && canManageRoles ? (
            <Select
              value={member.rolePreset}
              disabled={isSaving}
              onValueChange={(value) => onUpdate({ rolePreset: value as RolePreset })}
            >
              <SelectTrigger aria-label={t("assistants.panel.role")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLE_PRESETS.map((preset) => (
                  <SelectItem key={preset} value={preset}>
                    {t(rolePresetKey(preset))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-sm text-foreground">{t(rolePresetKey(member.rolePreset))}</p>
          )}
        </div>

        <div>
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("assistants.panel.status")}
          </h4>
          {!isSelf && canManageAccess ? (
            <Select
              value={member.status === "INVITED" ? undefined : member.status}
              disabled={isSaving}
              onValueChange={(value) =>
                // Narrowed to the assignable statuses: `INVITED` is not one a
                // person can set, and the API's schema excludes it too.
                onUpdate({ status: value as Exclude<MembershipStatus, "INVITED"> })
              }
            >
              <SelectTrigger aria-label={t("assistants.panel.status")}>
                <SelectValue placeholder={t(membershipStatusKey(member.status))} />
              </SelectTrigger>
              <SelectContent>
                {ASSIGNABLE_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {t(membershipStatusKey(status))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <p className="text-sm text-foreground">{t(membershipStatusKey(member.status))}</p>
          )}
        </div>

        <div>
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("assistants.panel.access")}
          </h4>
          {!isSelf && canManageAccess ? (
            <RadioGroup
              value={member.accessMode}
              disabled={isSaving}
              onValueChange={(value) => onUpdate({ accessMode: value as DossierAccessMode })}
              className="space-y-2"
            >
              {DOSSIER_ACCESS_MODES.map((mode) => (
                <label
                  key={mode}
                  className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-accent/50"
                >
                  <RadioGroupItem value={mode} id={`access-${mode}`} />
                  <span className="text-sm">{t(accessModeKey(mode))}</span>
                </label>
              ))}
            </RadioGroup>
          ) : (
            <p className="text-sm text-foreground">{t(accessModeKey(member.accessMode))}</p>
          )}
        </div>

        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("assistants.panel.permissions")}
          </h4>
          <p className="mb-3 text-xs text-muted-foreground">
            {t("assistants.panel.permissionsNote")}
          </p>
          {member.permissions.length === 0 ? (
            <p className="text-sm text-muted-foreground">—</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {member.permissions.map((permission) => (
                <li
                  key={permission}
                  dir="ltr"
                  className="rounded border border-border bg-surface px-2 py-1 font-mono text-[11px] text-muted-foreground"
                >
                  {permission}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

export function TeamPage() {
  const { t, dir } = useI18n();
  const queryClient = useQueryClient();
  const { identity } = useSession();
  const canView = can("team.view");
  const canInvite = can("team.invite");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);

  const query = useQuery({
    queryKey: TEAM_QUERY_KEY,
    queryFn: ({ signal }) => listMemberships(signal),
    enabled: canView,
  });

  const invitationsQuery = useQuery({
    queryKey: INVITATIONS_QUERY_KEY,
    queryFn: ({ signal }) => listInvitations(signal),
    enabled: canView,
  });

  const mutation = useMutation({
    mutationFn: ({ id, update }: { id: string; update: MembershipAdminUpdate }) =>
      updateMembership(id, update),
    // The response IS the updated membership, so the row is replaced from what
    // the server actually stored rather than from what the UI hoped it sent.
    onSuccess: (updated) => {
      queryClient.setQueryData<MembershipSummary[]>(TEAM_QUERY_KEY, (current) =>
        current?.map((member) => (member.id === updated.id ? updated : member)),
      );
      toast.success(t("assistants.saved"));
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) => revokeInvitation(invitationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: INVITATIONS_QUERY_KEY });
      toast.success(t("assistants.invitation.revoked"));
    },
    onError: (error) => {
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network"));
    },
  });

  if (!canView) {
    return (
      <AppLayout>
        <div className="mx-auto max-w-lg py-16 text-center">
          <UserCog className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm text-muted-foreground">{t("assistants.unauthorized")}</p>
        </div>
      </AppLayout>
    );
  }

  const members = query.data ?? [];
  const invitations = invitationsQuery.data ?? [];
  const selected = members.find((member) => member.id === selectedId) ?? null;
  const isInitialLoading = query.isPending;
  const authorizationDenied =
    query.error instanceof ApiError && query.error.code === "AUTHORIZATION_DENIED";

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-display text-3xl text-foreground md:text-4xl">
              {t("assistants.title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("assistants.subtitle")}</p>
          </div>
          <div className="flex items-center gap-2">
            {(mutation.isPending || revokeMutation.isPending) && (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
            )}
            {canInvite && (
              <Button size="sm" onClick={() => setAddDialogOpen(true)}>
                <Plus className="h-4 w-4" />
                {t("assistants.add.button")}
              </Button>
            )}
          </div>
        </div>

        <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.name")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.role")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.status")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("assistants.col.access")}</th>
                <th className="px-4 py-3 text-end font-medium">
                  {t("assistants.col.permissions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border" aria-busy={isInitialLoading}>
              {isInitialLoading &&
                Array.from({ length: 4 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} data-testid="member-row-skeleton">
                    <td className="px-4 py-3" colSpan={5}>
                      <Skeleton className="h-8 w-full" />
                    </td>
                  </tr>
                ))}

              {!isInitialLoading && query.isError && (
                <tr>
                  <td colSpan={5} className="px-4 py-16 text-center">
                    <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
                    <div className="mt-3 text-sm font-medium text-foreground">
                      {authorizationDenied
                        ? t("api.error.authorizationDenied")
                        : t("assistants.error.load")}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={() => query.refetch()}
                    >
                      {t("assistants.retry")}
                    </Button>
                  </td>
                </tr>
              )}

              {!isInitialLoading &&
                !query.isError &&
                members.map((member) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    onSelect={() => setSelectedId(member.id)}
                    t={t}
                  />
                ))}

              {!isInitialLoading &&
                !query.isError &&
                invitations.map((invitation) => (
                  <InvitationRow
                    key={invitation.id}
                    invitation={invitation}
                    onRevoke={() => revokeMutation.mutate(invitation.id)}
                    isRevoking={revokeMutation.isPending}
                    t={t}
                  />
                ))}

              {!isInitialLoading && !query.isError && members.length === 0 && invitations.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-16 text-center">
                    <UserCog className="mx-auto h-8 w-8 text-muted-foreground" />
                    <div className="mt-3 text-sm text-muted-foreground">
                      {t("assistants.empty")}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent
          side={dir === "rtl" ? "left" : "right"}
          className="w-full overflow-y-auto sm:max-w-md"
        >
          {selected && (
            <MemberPanel
              member={selected}
              isSelf={selected.id === identity?.membership.id}
              isSaving={mutation.isPending}
              onUpdate={(update) => mutation.mutate({ id: selected.id, update })}
              t={t}
            />
          )}
        </SheetContent>
      </Sheet>

      <AddAssistantDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: INVITATIONS_QUERY_KEY })}
        t={t}
      />
    </AppLayout>
  );
}
