import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import {
  createCustomRole,
  deleteCustomRole,
  listCustomRoles,
  updateCustomRole,
  type CustomRoleSummary,
} from "@/lib/api/team";
import { useI18n } from "@/lib/i18n";
import {
  FUNCTIONAL_PERMISSIONS,
  functionalPermissionKey,
  type FunctionalPermission,
} from "@/lib/team-labels";

export const CUSTOM_ROLES_QUERY_KEY = ["team", "custom-roles"] as const;

function RoleEditor({ role, onDone }: { role: CustomRoleSummary | null; onDone: () => void }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<FunctionalPermission[]>([]);

  useEffect(() => {
    setName(role?.name ?? "");
    setDescription(role?.description ?? "");
    setPermissions(role?.permissions ?? []);
  }, [role]);

  const save = useMutation({
    mutationFn: () => {
      const value = { name: name.trim(), description: description.trim() || null, permissions };
      return role ? updateCustomRole(role.id, value) : createCustomRole(value);
    },
    onSuccess: () => {
      client.invalidateQueries({ queryKey: CUSTOM_ROLES_QUERY_KEY });
      client.invalidateQueries({ queryKey: ["team", "memberships"] });
      toast.success(t(role ? "customRoles.updated" : "customRoles.created"));
      onDone();
    },
    onError: (error) =>
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network")),
  });

  function toggle(permission: FunctionalPermission, checked: boolean) {
    setPermissions((current) =>
      checked
        ? [...new Set([...current, permission])]
        : current.filter((entry) => entry !== permission),
    );
  }

  return (
    <div className="space-y-4 border-s border-border ps-5">
      <div>
        <Label htmlFor="custom-role-name" required>
          {t("customRoles.name")}
        </Label>
        <Input
          id="custom-role-name"
          aria-required="true"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={save.isPending}
        />
      </div>
      <div>
        <Label htmlFor="custom-role-description">{t("customRoles.description")}</Label>
        <Input
          id="custom-role-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          disabled={save.isPending}
        />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t("customRoles.permissions")}</legend>
        <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto rounded-md border border-border p-3 sm:grid-cols-2">
          {FUNCTIONAL_PERMISSIONS.map((permission) => {
            const id = `custom-role-${permission}`;
            return (
              <label key={permission} htmlFor={id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={id}
                  checked={permissions.includes(permission)}
                  onCheckedChange={(checked) => toggle(permission, checked === true)}
                  disabled={save.isPending}
                />
                {t(functionalPermissionKey(permission))}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending}>
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending || name.trim().length < 2}
        >
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

export function CustomRolesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [editing, setEditing] = useState<CustomRoleSummary | null | "new">(null);
  const query = useQuery({
    queryKey: CUSTOM_ROLES_QUERY_KEY,
    queryFn: ({ signal }) => listCustomRoles(signal),
    enabled: open,
  });
  const remove = useMutation({
    mutationFn: deleteCustomRole,
    onSuccess: () => {
      client.invalidateQueries({ queryKey: CUSTOM_ROLES_QUERY_KEY });
      toast.success(t("customRoles.deleted"));
    },
    onError: (error) =>
      toast.error(t(error instanceof ApiError ? messageKeyFor(error) : "api.error.network")),
  });
  const roles = query.data ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setEditing(null);
        onOpenChange(value);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("customRoles.title")}</DialogTitle>
          <DialogDescription>{t("customRoles.subtitle")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" />
              {t("customRoles.add")}
            </Button>
            {query.isPending && (
              <Loader2 className="m-6 h-5 w-5 animate-spin text-muted-foreground" />
            )}
            {!query.isPending && roles.length === 0 && (
              <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                {t("customRoles.empty")}
              </p>
            )}
            {roles.map((role) => (
              <div key={role.id} className="rounded-md border border-border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{role.name}</p>
                    {role.description && (
                      <p className="mt-1 text-xs text-muted-foreground">{role.description}</p>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t("customRoles.memberCount", { count: role.memberCount })} ·{" "}
                      {t("customRoles.permissionCount", { count: role.permissions.length })}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("customRoles.edit")}
                      onClick={() => setEditing(role)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("customRoles.delete")}
                      disabled={remove.isPending || role.memberCount > 0}
                      onClick={() => {
                        if (window.confirm(t("customRoles.deleteConfirm", { name: role.name })))
                          remove.mutate(role.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {editing !== null && (
            <RoleEditor role={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
