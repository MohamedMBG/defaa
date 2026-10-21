import { type DocumentSource } from "@defaa/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  DOCUMENT_MAX_SIZE_MB,
  documentFileError,
  uploadDocument,
  type DocumentSummary,
} from "@/lib/api/documents";
import { ApiError, fieldMessageKeyFor, messageKeyFor } from "@/lib/api/errors";
import { useI18n } from "@/lib/i18n";
import { can } from "@/lib/session";

export const DOCUMENT_SOURCES: readonly DocumentSource[] = [
  "CABINET",
  "ADVERSE",
  "COURT",
  "CLIENT",
  "INTERNAL",
];

/** Bytes are what the API reports; a reader wants an order of magnitude. */
export function formatDocumentSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface DocumentUploadTarget {
  id: string;
  internalReference: string;
  title: string;
}

/**
 * Upload dialog for الوثائق, shared by the documents index and the dossier
 * detail tab.
 *
 * When `dossierId` is supplied the file is fixed and no picker is shown — the
 * dossier page already establishes which matter the user is on, and offering to
 * retarget the upload from there invites filing a document against the wrong
 * case.
 */
export function DocumentUploadDialog({
  open,
  onOpenChange,
  dossiers,
  dossierId: fixedDossierId,
  previousDocumentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dossiers?: DocumentUploadTarget[];
  dossierId?: string;
  previousDocumentId?: string;
}) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const canMarkInternal = can("document.view_internal");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dossierId, setDossierId] = useState(fixedDossierId ?? "");
  const [source, setSource] = useState<DocumentSource>("CABINET");
  const [name, setName] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (fixedDossierId) {
      setDossierId(fixedDossierId);
      return;
    }
    if (!dossierId && dossiers && dossiers.length > 0) setDossierId(dossiers[0]!.id);
  }, [dossierId, dossiers, fixedDossierId]);

  const reset = useCallback(() => {
    setSelectedFile(null);
    setName("");
    setFileError(null);
    setIsInternal(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleFileSelect = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      // A pre-check only. The API sniffs the real bytes and is the authority,
      // so this exists to fail fast rather than to decide anything.
      const error = documentFileError(file);
      if (error) {
        setFileError(
          error === "TYPE"
            ? t("documents.dialog.error.type")
            : t("documents.dialog.error.size", { max: DOCUMENT_MAX_SIZE_MB }),
        );
        setSelectedFile(null);
        return;
      }
      setFileError(null);
      setSelectedFile(file);
      if (!name) setName(file.name);
    },
    [name, t],
  );

  const mutation = useMutation<DocumentSummary, unknown, File>({
    mutationFn: (file) =>
      uploadDocument({
        dossierId,
        file,
        ...(previousDocumentId ? { previousDocumentId } : {}),
        ...(name ? { name } : {}),
        source,
        isInternal,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["documents"] });
      onOpenChange(false);
      reset();
      toast.success(t("documents.toast.uploaded"));
    },
    onError: (error) =>
      toast.error(
        t(
          error instanceof ApiError
            ? (fieldMessageKeyFor(error) ?? messageKeyFor(error))
            : "api.error.network",
        ),
      ),
  });

  const canSubmit = selectedFile !== null && !fileError && dossierId !== "" && !mutation.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        onOpenChange(value);
        if (!value) reset();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("documents.dialog.title")}</DialogTitle>
          <DialogDescription>{t("documents.dialog.desc")}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit && selectedFile) mutation.mutate(selectedFile);
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept=".pdf,.docx,.doc,.jpg,.jpeg,.png"
            onChange={handleFileSelect}
            aria-label={t("documents.dialog.selectFile")}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-md border-2 border-dashed border-border bg-surface px-4 py-8 text-center transition-colors hover:border-teal hover:bg-accent/30"
            aria-label={t("documents.dialog.selectFile")}
          >
            {selectedFile ? (
              <>
                <FileText className="mx-auto h-6 w-6 text-teal" />
                <div className="mt-2 text-sm font-medium text-foreground">{selectedFile.name}</div>
                <div className="text-xs text-muted-foreground">
                  {formatDocumentSize(selectedFile.size)}
                </div>
              </>
            ) : (
              <>
                <Upload className="mx-auto h-6 w-6 text-muted-foreground" />
                <div className="mt-2 text-sm text-foreground">
                  {t("documents.dialog.selectFile")}
                </div>
                <div className="text-xs text-muted-foreground">
                  {t("documents.dialog.drophint", { max: DOCUMENT_MAX_SIZE_MB })}
                </div>
              </>
            )}
          </button>
          {fileError && <p className="text-[0.8rem] font-medium text-destructive">{fileError}</p>}

          {!fixedDossierId && (
            <div className="space-y-1.5">
              <Label htmlFor="doc-dossier" required>
                {t("documents.dialog.dossier")}
              </Label>
              <Select value={dossierId} onValueChange={setDossierId}>
                <SelectTrigger id="doc-dossier" aria-required="true">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(dossiers ?? []).map((dossier) => (
                    <SelectItem key={dossier.id} value={dossier.id}>
                      {dossier.internalReference} — {dossier.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="doc-source">{t("documents.dialog.source")}</Label>
            <Select value={source} onValueChange={(value) => setSource(value as DocumentSource)}>
              <SelectTrigger id="doc-source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DOCUMENT_SOURCES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`documents.source.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="doc-name">{t("documents.dialog.name")}</Label>
            <Input
              id="doc-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("documents.dialog.namePlaceholder")}
            />
          </div>

          {/* Offered only to a member who may read internal material: the API
              refuses the flag otherwise, and a control that always fails is
              worse than no control at all. */}
          {canMarkInternal && (
            <div className="flex items-start gap-2">
              <Checkbox
                id="doc-internal"
                checked={isInternal}
                onCheckedChange={(value) => setIsInternal(value === true)}
              />
              <div className="space-y-0.5">
                <Label htmlFor="doc-internal">{t("documents.dialog.internal")}</Label>
                <p className="text-xs text-muted-foreground">
                  {t("documents.dialog.internalHint")}
                </p>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit}
              className="bg-navy text-navy-foreground hover:bg-navy/90"
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
