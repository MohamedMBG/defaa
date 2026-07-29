import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const chip = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1",
  {
    variants: {
      tone: {
        neutral: "bg-muted text-muted-foreground ring-border",
        gold: "bg-gold/10 text-gold-foreground ring-gold/40",
        success: "bg-success/10 text-success ring-success/25",
        warning: "bg-warning/10 text-warning ring-warning/30",
        danger: "bg-destructive/10 text-destructive ring-destructive/30",
        navy: "bg-navy/8 text-navy ring-navy/20",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export interface StatusChipProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof chip> {
  icon?: React.ReactNode;
}

export function StatusChip({ tone, icon, className, children, ...props }: StatusChipProps) {
  return (
    <span className={cn(chip({ tone }), className)} {...props}>
      {icon}
      {children}
    </span>
  );
}
