import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface MobileFormProps {
  children: ReactNode;
  onSubmit?: (e: React.FormEvent) => void;
  className?: string;
}

export function MobileForm({ children, onSubmit, className }: MobileFormProps) {
  return (
    <form onSubmit={onSubmit} className={cn("space-y-5 sm:space-y-6", className)} autoComplete="on">
      {children}
    </form>
  );
}

interface MobileFormFieldProps {
  children: ReactNode;
  label?: string;
  error?: string;
  required?: boolean;
  className?: string;
}

export function MobileFormField({
  children,
  label,
  error,
  required,
  className,
}: MobileFormFieldProps) {
  return (
    <div className={cn("space-y-2", className)}>
      {label && (
        <label className="text-sm font-medium text-foreground">
          {label}
          {required && <span className="text-destructive ms-1">*</span>}
        </label>
      )}
      {children}
      {error && <p className="text-xs text-destructive font-medium">{error}</p>}
    </div>
  );
}

interface MobileInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  required?: boolean;
  helperText?: string;
}

export function MobileInput({
  label,
  error,
  required,
  helperText,
  className,
  ...props
}: MobileInputProps) {
  return (
    <MobileFormField label={label} error={error} required={required}>
      <input
        {...props}
        className={cn(
          "w-full rounded-lg border border-input bg-background px-4 py-3 text-base text-foreground placeholder:text-muted-foreground",
          "transition-colors",
          "focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "active:bg-accent/50",
          error && "border-destructive focus:ring-destructive",
          className,
        )}
      />
      {helperText && !error && <p className="text-xs text-muted-foreground">{helperText}</p>}
    </MobileFormField>
  );
}

interface MobileTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  required?: boolean;
  helperText?: string;
}

export function MobileTextarea({
  label,
  error,
  required,
  helperText,
  className,
  ...props
}: MobileTextareaProps) {
  return (
    <MobileFormField label={label} error={error} required={required}>
      <textarea
        {...props}
        className={cn(
          "w-full rounded-lg border border-input bg-background px-4 py-3 text-base text-foreground placeholder:text-muted-foreground resize-none",
          "transition-colors",
          "focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
          "disabled:cursor-not-allowed disabled:opacity-50",
          error && "border-destructive focus:ring-destructive",
          className,
        )}
      />
      {helperText && !error && <p className="text-xs text-muted-foreground">{helperText}</p>}
    </MobileFormField>
  );
}
