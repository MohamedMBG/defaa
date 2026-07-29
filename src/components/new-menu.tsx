import { useNavigate } from "@tanstack/react-router";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { UserPlus, FolderPlus, CalendarPlus, CheckSquare, FileUp } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { toast } from "sonner";

export function NewMenu({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();

  const go = (path: string, message: string) => {
    onOpenChange(false);
    navigate({ to: path });
    setTimeout(() => toast(message), 150);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("new.title")}
      description={t("top.new")}
    >
      <CommandInput placeholder={t("new.title")} />
      <CommandList>
        <CommandEmpty>—</CommandEmpty>
        <CommandGroup heading={t("top.new")}>
          <CommandItem onSelect={() => go("/clients", t("new.toast.client"))}>
            <UserPlus className="me-2 h-4 w-4" /> {t("new.client")}
          </CommandItem>
          <CommandItem onSelect={() => go("/dossiers", t("new.toast.dossier"))}>
            <FolderPlus className="me-2 h-4 w-4" /> {t("new.dossier")}
          </CommandItem>
          <CommandItem onSelect={() => go("/calendrier", t("new.toast.hearing"))}>
            <CalendarPlus className="me-2 h-4 w-4" /> {t("new.hearing")}
          </CommandItem>
          <CommandItem onSelect={() => go("/taches", t("new.toast.task"))}>
            <CheckSquare className="me-2 h-4 w-4" /> {t("new.task")}
          </CommandItem>
          <CommandItem onSelect={() => go("/documents", t("new.toast.document"))}>
            <FileUp className="me-2 h-4 w-4" /> {t("new.document")}
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
