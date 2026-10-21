import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useMemo } from "react";
import { Plus } from "lucide-react";

import { DOSSIER_PAGE_SIZE_DEFAULT, listDossiers } from "@/lib/api/dossiers";
import { useI18n } from "@/lib/i18n";
import type { QuickCreateKind } from "@/lib/quick-create";
import { can } from "@/lib/session";
import { cn } from "@/lib/utils";

// Loaded on first use: the layout wraps every page, and none of these dialogs
// is needed until the member actually presses the «+».
const NewClientDialog = lazy(() =>
  import("@/components/new-client-dialog").then((m) => ({ default: m.NewClientDialog })),
);
const NewPartyDialog = lazy(() =>
  import("@/components/new-party-dialog").then((m) => ({ default: m.NewPartyDialog })),
);
const NewDossierDialog = lazy(() =>
  import("@/components/new-dossier-dialog").then((m) => ({ default: m.NewDossierDialog })),
);
const HearingDialog = lazy(() =>
  import("@/components/hearing-dialog").then((m) => ({ default: m.HearingDialog })),
);
const TaskDialog = lazy(() =>
  import("@/components/task-dialog").then((m) => ({ default: m.TaskDialog })),
);
const DocumentUploadDialog = lazy(() =>
  import("@/components/document-upload-dialog").then((m) => ({
    default: m.DocumentUploadDialog,
  })),
);

/**
 * The green round «+» shown beside the active sidebar section. It is a sibling
 * of the nav link, never nested inside it, so pressing it opens the create
 * dialog without navigating.
 */
export function QuickCreateButton({
  kind,
  collapsed,
  onClick,
}: {
  kind: QuickCreateKind;
  collapsed: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  const label = t(`nav.quickCreate.${kind}`);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid="sidebar-quick-create"
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
        "bg-success text-success-foreground shadow-md shadow-success/30 ring-2 ring-sidebar",
        "transition-[transform,background-color,box-shadow] duration-150",
        "hover:bg-success/90 hover:shadow-lg hover:shadow-success/40 motion-safe:active:scale-95",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-75 motion-safe:duration-200",
        "motion-safe:hover:scale-110",
        collapsed ? "mx-auto mt-1" : "absolute inset-y-0 end-2 my-auto",
      )}
    >
      <Plus className="h-4 w-4" strokeWidth={2.75} aria-hidden="true" />
    </button>
  );
}

/**
 * Hosts the dialog the sidebar «+» opened. It lives at the layout level, not
 * inside the nav, so closing the mobile drawer does not unmount the dialog the
 * member just asked for. Only the requested dialog is mounted.
 */
export function QuickCreateDialogs({
  kind,
  onClose,
}: {
  kind: QuickCreateKind | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const onOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  if (!kind) return null;
  return <Suspense fallback={null}>{renderDialog()}</Suspense>;

  function renderDialog() {
    switch (kind) {
      case "client":
        // A new client is a new identity plus its relationship, recorded by the
        // unified dialog with «موكل لدى المكتب» ticked. Without `party.manage`
        // no identity can be recorded, so the member registers an existing one.
        return can("party.manage") ? (
          <NewPartyDialog open onOpenChange={onOpenChange} defaultClient />
        ) : (
          <NewClientDialog open onOpenChange={onOpenChange} />
        );
      case "party":
        return <NewPartyDialog open onOpenChange={onOpenChange} />;
      case "dossier":
        return (
          <NewDossierDialog
            open
            onOpenChange={onOpenChange}
            onCreated={(dossier) => {
              void queryClient.invalidateQueries({ queryKey: ["dossiers", "list"] });
              void navigate({ to: "/dossiers/$id", params: { id: dossier.id } });
            }}
          />
        );
      case "hearing":
        return <HearingDialog open onOpenChange={onOpenChange} />;
      case "task":
        return <TaskDialog open onOpenChange={onOpenChange} />;
      case "document":
        return <QuickDocumentUpload onOpenChange={onOpenChange} />;
      default:
        return null;
    }
  }
}

/** The documents page loads the dossiers a file can attach to; so does this. */
function QuickDocumentUpload({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const dossierQuery = useQuery({
    queryKey: ["dossiers", "document-targets"],
    queryFn: ({ signal }) =>
      listDossiers({ includeArchived: true, page: 1, pageSize: DOSSIER_PAGE_SIZE_DEFAULT }, signal),
    staleTime: 60_000,
  });
  const dossiers = useMemo(() => dossierQuery.data?.items ?? [], [dossierQuery.data]);
  return <DocumentUploadDialog open onOpenChange={onOpenChange} dossiers={dossiers} />;
}
