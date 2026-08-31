import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetClose } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ReactNode } from "react";

interface MobileAction {
  id: string;
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost";
  disabled?: boolean;
}

interface MobileActionsMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  actions: MobileAction[];
  description?: string;
}

export function MobileActionsMenu({
  open,
  onOpenChange,
  title,
  actions,
  description,
}: MobileActionsMenuProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="w-full border-t px-4 py-6 sm:px-6">
        <SheetHeader className="mb-6 text-left">
          <SheetTitle>{title}</SheetTitle>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </SheetHeader>

        <div className="flex flex-col gap-3">
          {actions.map((action) => (
            <Button
              key={action.id}
              onClick={() => {
                action.onClick();
                onOpenChange(false);
              }}
              variant={action.variant || "outline"}
              disabled={action.disabled}
              className="h-12 w-full justify-start text-base font-medium"
              size="lg"
            >
              {action.icon && <span className="me-3">{action.icon}</span>}
              {action.label}
            </Button>
          ))}

          <SheetClose asChild>
            <Button variant="ghost" className="h-12 w-full">
              إلغاء
            </Button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}
