import { PAYMENT_METHODS, paymentCreateSchema, type PaymentMethod } from "@dossier-calm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { recordPayment, type InvoiceSummary } from "@/lib/api/invoices";
import { ApiError, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";

interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: InvoiceSummary;
  dossierId: string;
}

function toLocalInputValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function RecordPaymentDialog({
  open,
  onOpenChange,
  invoice,
  dossierId,
}: RecordPaymentDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [paidAt, setPaidAt] = useState(toLocalInputValue(new Date()));
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setAmount(String(invoice.remainingBalance));
    setMethod("BANK_TRANSFER");
    setPaidAt(toLocalInputValue(new Date()));
    setReference("");
    setNotes("");
    setFieldErrors({});
  }, [open, invoice]);

  const mutation = useMutation({
    mutationFn: async (): Promise<void> => {
      const parsedAmount = amount ? parseFloat(amount) : 0;
      const trimmedNotes = notes.trim() || undefined;
      const trimmedReference = reference.trim() || undefined;

      const parsed = paymentCreateSchema.parse({
        amount: parsedAmount,
        method,
        paidAt: new Date(paidAt),
        reference: trimmedReference,
        notes: trimmedNotes,
      });

      await recordPayment(invoice.id, parsed);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["invoices", dossierId] });
      onOpenChange(false);
      toast.success(t("finance.payment.recorded"));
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
          <DialogTitle>{t("finance.payment.recordTitle")}</DialogTitle>
        </DialogHeader>

        <div className="bg-muted p-3 rounded-lg mb-4">
          <div className="text-sm text-muted-foreground">
            {t("finance.payment.remainingBalance")}
          </div>
          <div className="text-2xl font-semibold">{invoice.remainingBalance.toFixed(2)}</div>
        </div>

        <div className="space-y-4">
          <div>
            <Label htmlFor="payment-amount">
              {t("finance.payment.amount")} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="payment-amount"
              type="number"
              step="0.01"
              min="0"
              max={invoice.remainingBalance}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
            {fieldErrors.amount && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.amount}</p>
            )}
          </div>

          <div>
            <Label htmlFor="payment-method">
              {t("finance.payment.method")} <span className="text-destructive">*</span>
            </Label>
            <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
              <SelectTrigger id="payment-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {t(`finance.payment.method.${m}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.method && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.method}</p>
            )}
          </div>

          <div>
            <Label htmlFor="payment-date">
              {t("finance.payment.date")} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="payment-date"
              type="date"
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              required
            />
            {fieldErrors.paidAt && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.paidAt}</p>
            )}
          </div>

          <div>
            <Label htmlFor="payment-reference">{t("finance.payment.reference")}</Label>
            <Input
              id="payment-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={t("finance.payment.referencePlaceholder")}
            />
            {fieldErrors.reference && (
              <p className="text-sm text-destructive mt-1">{fieldErrors.reference}</p>
            )}
          </div>

          <div>
            <Label htmlFor="payment-notes">{t("finance.payment.notes")}</Label>
            <Textarea
              id="payment-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("finance.payment.notesPlaceholder")}
              rows={2}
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
            {t("finance.payment.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
