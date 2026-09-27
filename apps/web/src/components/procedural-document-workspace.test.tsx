// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  ProceduralDocumentPreparation,
  ProceduralDocumentPrepare,
  ProceduralTemplateView,
} from "@defaa/contracts";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/procedural-documents", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/procedural-documents")>(
    "@/lib/api/procedural-documents",
  );
  return {
    ...actual,
    generateProceduralDocument: vi.fn(),
    listProceduralDocuments: vi.fn(),
    listProceduralTemplates: vi.fn(),
    prepareProceduralDocument: vi.fn(),
  };
});

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, listDossiers: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import {
  generateProceduralDocument,
  listProceduralDocuments,
  listProceduralTemplates,
  prepareProceduralDocument,
} from "@/lib/api/procedural-documents";
import { listDossiers, type DossierPage, type DossierSummary } from "@/lib/api/dossiers";
import { can } from "@/lib/session";
import { ProceduralDocumentWorkspace } from "./procedural-document-workspace";

const mockedGenerate = vi.mocked(generateProceduralDocument);
const mockedListProceduralDocuments = vi.mocked(listProceduralDocuments);
const mockedListProceduralTemplates = vi.mocked(listProceduralTemplates);
const mockedPrepare = vi.mocked(prepareProceduralDocument);
const mockedListDossiers = vi.mocked(listDossiers);
const mockedCan = vi.mocked(can);

const DOSSIER_ID = "44444444-4444-4444-8444-444444444444";
const CLIENT_PARTY_ID = "55555555-5555-4555-8555-555555555555";
const OPPONENT_PARTY_ID = "66666666-6666-4666-8666-666666666666";

const dossier: DossierSummary = {
  id: DOSSIER_ID,
  internalReference: "CAB-2026-001",
  courtReference: "2026/1201/999",
  title: "نزاع تجاري تجريبي",
  category: "CIVIL",
  stage: "PLEADING",
  status: "ACTIVE",
  court: "المحكمة الابتدائية بالرباط",
  city: "الرباط",
  chamber: null,
  openedAt: new Date("2026-01-01T00:00:00.000Z"),
  nextActionText: null,
  nextActionAt: null,
  isRestricted: false,
  notes: null,
};

const dossierPage: DossierPage = {
  items: [dossier],
  total: 1,
  page: 1,
  pageSize: 25,
};

const templates: ProceduralTemplateView[] = [
  template("SERVICE_DECISION_REQUEST", "SERVICE", "notification", true),
  template("ENFORCEMENT_TITLE_REQUEST", "ENFORCEMENT", "enforcement", true),
  template("SERVICE_AND_EXECUTORY_COPY_REQUEST", "SERVICE", "notification_and_enforcement", false),
];

function template(
  code: string,
  category: ProceduralTemplateView["category"],
  requestType: ProceduralTemplateView["requestType"],
  requiresTargetParty: boolean,
): ProceduralTemplateView {
  return {
    code,
    version: 1,
    category,
    requestType,
    titleAr: code,
    descriptionAr: "نموذج تجريبي",
    applicableCourtTypes: [],
    fields: [
      {
        key: "requesterName",
        labelAr: "موكل المكتب",
        requirement: "REQUIRED",
        missingSeverity: "BLOCKING",
        missingMessageAr: "الموكل مطلوب.",
        source: "CLIENT",
        editable: true,
      },
      {
        key: "court",
        labelAr: "المحكمة",
        requirement: "REQUIRED",
        missingSeverity: "BLOCKING",
        missingMessageAr: "المحكمة مطلوبة.",
        source: "DOSSIER",
        editable: false,
      },
    ],
    legalBasis: [],
    effectiveFrom: "2026-01-01",
    effectiveUntil: null,
    active: true,
    perParty: requiresTargetParty,
    requiresTargetParty,
    requiresDecision: false,
  };
}

function preparation(input: ProceduralDocumentPrepare): ProceduralDocumentPreparation {
  const templateView = templates.find((item) => item.code === input.templateCode)!;
  const needsParty = templateView.requiresTargetParty;
  const missingTarget = needsParty && input.targetPartyIds.length === 0;
  return {
    templateCode: templateView.code,
    templateVersion: 1,
    category: templateView.category,
    requestType: templateView.requestType,
    titleAr: templateView.titleAr,
    partyOptions: [
      { id: CLIENT_PARTY_ID, displayName: "شركة الموكل", roleAr: "مدعٍ", isFirmClient: true },
      {
        id: OPPONENT_PARTY_ID,
        displayName: "شركة الطرف الآخر",
        roleAr: "مدعى عليه",
        isFirmClient: false,
      },
    ],
    decisionOptions: [],
    selectedDecisionId: null,
    perParty: [
      {
        partyId: input.targetPartyIds[0] ?? "",
        partyName: input.targetPartyIds.length > 0 ? "شركة الطرف الآخر" : "",
        partyRoleAr: input.targetPartyIds.length > 0 ? "مدعى عليه" : "",
        fields: [
          {
            key: "requesterName",
            labelAr: "موكل المكتب",
            value: "شركة الموكل",
            source: "CLIENT",
            requirement: "REQUIRED",
            editable: true,
            overridden: false,
          },
          {
            key: "court",
            labelAr: "المحكمة",
            value: dossier.court,
            source: "DOSSIER",
            requirement: "REQUIRED",
            editable: false,
            overridden: false,
          },
        ],
        issues: missingTarget
          ? [
              {
                severity: "BLOCKING",
                field: null,
                code: "TARGET_PARTY_REQUIRED",
                messageAr: "اختر الطرف المعني.",
              },
            ]
          : [],
        conflicts: [],
        previewBody: missingTarget ? null : "نص الطلب التجريبي",
      },
    ],
    legalBasis: [],
    canGenerate: !missingTarget,
  };
}

function renderWorkspace(props: { dossierId?: string; source?: "dossier" | "sidebar" } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <ProceduralDocumentWorkspace {...props} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

function chooseType(label: string) {
  const labelNode = screen.getByText(label, { exact: true });
  const button = labelNode.closest("button");
  expect(button).not.toBeNull();
  fireEvent.click(button!);
}

async function waitForPreparation() {
  await waitFor(() => expect(mockedPrepare).toHaveBeenCalled());
  await screen.findByDisplayValue("شركة الموكل");
}

async function waitForDebounce() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

beforeEach(() => {
  mockedCan.mockImplementation(() => true);
  mockedGenerate.mockReset().mockResolvedValue([]);
  mockedListProceduralDocuments.mockReset().mockResolvedValue({
    items: [],
    total: 0,
    page: 1,
    pageSize: 100,
  });
  mockedListProceduralTemplates.mockReset().mockResolvedValue(templates);
  mockedPrepare.mockReset().mockImplementation(async (input) => preparation(input));
  mockedListDossiers.mockReset().mockResolvedValue(dossierPage);
});

afterEach(() => cleanup());

describe("dossier entry point", () => {
  it.each([
    ["notification", ar["proceduralDocuments.type.notification"], "SERVICE_DECISION_REQUEST"],
    ["enforcement", ar["proceduralDocuments.type.enforcement"], "ENFORCEMENT_TITLE_REQUEST"],
    ["combined", ar["proceduralDocuments.type.combined"], "SERVICE_AND_EXECUTORY_COPY_REQUEST"],
  ])(
    "creates the %s flow without asking for a dossier again",
    async (_name, label, templateCode) => {
      renderWorkspace({ dossierId: DOSSIER_ID, source: "dossier" });

      fireEvent.click(screen.getByRole("button", { name: ar["proceduralDocuments.create"] }));
      chooseType(label);
      await waitForPreparation();

      expect(
        screen.queryByLabelText(ar["proceduralDocuments.dossierSearch"]),
      ).not.toBeInTheDocument();
      expect(mockedPrepare).toHaveBeenCalledWith(
        expect.objectContaining({ dossierId: DOSSIER_ID, templateCode }),
        expect.anything(),
      );
      expect(screen.getByDisplayValue("شركة الموكل")).toBeInTheDocument();
      expect(screen.getByDisplayValue(dossier.court!)).toHaveAttribute("readonly");
    },
  );

  it("keeps موكل المكتب separate from الأطراف when choosing a notification target", async () => {
    renderWorkspace({ dossierId: DOSSIER_ID, source: "dossier" });
    fireEvent.click(screen.getByRole("button", { name: ar["proceduralDocuments.create"] }));
    chooseType(ar["proceduralDocuments.type.notification"]);
    await waitForPreparation();

    const targetSelect = screen.getByRole("listbox");
    expect(targetSelect).toHaveDisplayValue([]);
    expect(screen.getByRole("option", { name: /شركة الطرف الآخر/u })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /شركة الموكل/u })).not.toBeInTheDocument();
  });
});

describe("global sidebar entry point", () => {
  it.each([
    [ar["proceduralDocuments.type.notification"], "SERVICE_DECISION_REQUEST"],
    [ar["proceduralDocuments.type.enforcement"], "ENFORCEMENT_TITLE_REQUEST"],
    [ar["proceduralDocuments.type.combined"], "SERVICE_AND_EXECUTORY_COPY_REQUEST"],
  ])("selects a dossier before using the shared %s form", async (label, templateCode) => {
    renderWorkspace({ source: "sidebar" });
    fireEvent.click(screen.getByRole("button", { name: ar["proceduralDocuments.createNew"] }));
    chooseType(label);

    const search = screen.getByLabelText(ar["proceduralDocuments.dossierSearch"]);
    expect(mockedListDossiers).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "CAB-2026" } });
    await waitForDebounce();
    await waitFor(() =>
      expect(mockedListDossiers).toHaveBeenCalledWith(
        expect.objectContaining({ search: "CAB-2026", page: 1 }),
        expect.anything(),
      ),
    );

    fireEvent.click(await screen.findByRole("button", { name: /نزاع تجاري تجريبي/u }));
    await waitForPreparation();
    expect(mockedPrepare).toHaveBeenCalledWith(
      expect.objectContaining({ dossierId: DOSSIER_ID, templateCode }),
      expect.anything(),
    );
  });

  it("requests only the missing target information and blocks the draft until it is supplied", async () => {
    renderWorkspace({ source: "sidebar" });
    fireEvent.click(screen.getByRole("button", { name: ar["proceduralDocuments.createNew"] }));
    chooseType(ar["proceduralDocuments.type.notification"]);
    fireEvent.change(screen.getByLabelText(ar["proceduralDocuments.dossierSearch"]), {
      target: { value: "CAB" },
    });
    await waitForDebounce();
    fireEvent.click(await screen.findByRole("button", { name: /نزاع تجاري تجريبي/u }));
    await waitForPreparation();

    expect(screen.getByText("اختر الطرف المعني.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: ar["proceduralDocuments.saveDraft"] }),
    ).toBeDisabled();
    expect(screen.getByDisplayValue("شركة الموكل")).toBeInTheDocument();
  });
});

describe("generation payload", () => {
  it.each([
    [ar["proceduralDocuments.type.notification"], "SERVICE_DECISION_REQUEST"],
    [ar["proceduralDocuments.type.enforcement"], "ENFORCEMENT_TITLE_REQUEST"],
    [ar["proceduralDocuments.type.combined"], "SERVICE_AND_EXECUTORY_COPY_REQUEST"],
  ])("sends the selected %s through the shared generator", async (label, templateCode) => {
    mockedPrepare.mockImplementation(async (input) => ({
      ...preparation(input),
      canGenerate: true,
      perParty: [{ ...preparation(input).perParty[0]!, previewBody: "نص الطلب" }],
    }));
    renderWorkspace({ dossierId: DOSSIER_ID, source: "dossier" });
    fireEvent.click(screen.getByRole("button", { name: ar["proceduralDocuments.create"] }));
    chooseType(label);
    const save = await screen.findByRole("button", { name: ar["proceduralDocuments.saveDraft"] });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(mockedGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ dossierId: DOSSIER_ID, templateCode, targetPartyIds: [] }),
      ),
    );
  });
});
