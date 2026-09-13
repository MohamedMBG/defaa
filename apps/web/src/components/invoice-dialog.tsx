import {
  PAYMENT_METHODS,
  invoiceCreateSchema,
  invoiceUpdateSchema,
  type InvoiceSummary,
  type PaymentMethod,
} from "@dossier-calm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  createInvoice,
  updateInvoice,
  type InvoiceSummary as InvoiceSummaryType,
} from "@/lib/api/invoices";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";

interface InvoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dossierId: string;
  invoice?: InvoiceSummaryType;
}

function toLocalInputValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function InvoiceDialog({ open, onOpenChange, dossierId, invoice }: InvoiceDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const isEdit = invoice !== undefined;

  const [amount, setAmount] = useState("");
  const [vatEnabled, setVatEnabled] = useState(false);
  const [issuedAt, setIssuedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    if (invoice) {
      setAmount(String(invoice.amount));
      setVatEnabled(invoice.vatEnabled);
      setIssuedAt(invoice.issuedAt ? toLocalInputValue(invoice.issuedAt) : "");
      setNotes(invoice.notes ?? "");
      setFieldErrors({});
      return;
    }
    setAmount("");
    setVatEnabled(false);
    setIssuedAt("");
    setNotes("");
    setFieldErrors({});
  }, [open, invoice]);

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      const trimmedNotes = notes.trim() || undefined;
      const parsedAmount = amount ? parseFloat(amount) : 0;
      const parsedIssuedAt = issuedAt ? new Date(issuedAt) : undefined;

      if (invoice) {
        const parsed = invoiceUpdateSchema.parse({
          amount: parsedAmount || undefined,
          vatEnabled,
          issuedAt: parsedIssuedAt,
          notes: trimmedNotes,
        });
        await updateInvoice(invoice.id, parsed);
      } else {
        const parsed = invoiceCreateSchema.parse({
          amount: parsedAmount,
          vatEnabled,
          issuedAt: parsedIssuedAt,
          notes: trimmedNotes,
        });
        await createInvoice(dossierId, parsed);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["invoices", dossierId] });
      onOpenChange(false);
      toast.success(t(isEdit ? "finance.invoice.updated" : "finance.invoice.created"));
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        if (error.fieldErrors.length > 0) {
          const errors: Record<string, string> = {};
          for (const err of error.fieldErrors) {
            errors[err.field] = t(err.messageKey);
          }
          setFieldErrors(errors);
        } else {
          toast.error(t(messageKeyFor(error)));
        }
      } else {
        toast.error(t("api.error.network"));
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t(isEdit ? "finance.invoice.editTitle" : "finance.invoice.createTitle")}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label htmlFor="amount">
              {t("finance.invoice.amount")} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="amount"
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
            {fieldErrors.amount && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.amount}</p>
            )}
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border p-3">
            <Checkbox
              id="invoice-vat"
              checked={vatEnabled}
              onCheckedChange={(checked) => setVatEnabled(checked === true)}
            />
            <div className="space-y-1">
              <Label htmlFor="invoice-vat">{t("finance.invoice.vatLabel")}</Label>
              <p className="text-xs text-muted-foreground">{t("finance.invoice.vatDescription")}</p>
            </div>
          </div>

          <div>
            <Label htmlFor="issued-at">{t("finance.invoice.issuedAt")}</Label>
            <Input
              id="issued-at"
              type="date"
              value={issuedAt}
              onChange={(e) => setIssuedAt(e.target.value)}
            />
            {fieldErrors.issuedAt && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.issuedAt}</p>
            )}
          </div>

          <p className="text-sm text-muted-foreground">{t("finance.invoice.noDueDate")}</p>

          <div>
            <Label htmlFor="notes">{t("finance.invoice.notes")}</Label>
            <Textarea
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("finance.invoice.notesPlaceholder")}
              rows={3}
            />
            {fieldErrors.notes && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.notes}</p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {t(isEdit ? "finance.invoice.update" : "finance.invoice.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
