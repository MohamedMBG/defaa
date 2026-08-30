// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dossierCreateSchema } from "@dossier-calm/contracts";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, createDossier: vi.fn() };
});

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, listClients: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { listClients, type ClientPage } from "@/lib/api/clients";
import { createDossier } from "@/lib/api/dossiers";
import { can } from "@/lib/session";
import {
  emptyDossierIntakeValues,
  toDossierCreateInput,
  type DossierIntakeValues,
} from "@/lib/dossier-intake-values";
import { NewDossierDialog } from "./new-dossier-dialog";

const mockedCreateDossier = vi.mocked(createDossier);
const mockedListClients = vi.mocked(listClients);
const mockedCan = vi.mocked(can);

const CLIENT_ID = "22222222-2222-4222-8222-222222222222";

const clientPage: ClientPage = {
  items: [
    {
      id: CLIENT_ID,
      partyId: "88888888-8888-4888-8888-888888888888",
      reference: "M/2026/001",
      status: "ACTIVE",
      clientSince: null,
      notes: null,
      archivedAt: null,
      displayName: "شركة الأطلس",
      partyType: "COMPANY",
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
};

function renderDialog(canViewClients = true) {
  mockedCan.mockImplementation((permission) => permission === "client.view" && canViewClients);

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <NewDossierDialog open onOpenChange={() => {}} onCreated={() => {}} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

/** Fills the file's own required fields, leaving الموكل to the test. */
function fillDossierFields() {
  fireEvent.change(screen.getByLabelText(ar["dossier.field.reference"]), {
    target: { value: "2026/123" },
  });
  fireEvent.change(screen.getByLabelText(ar["dossier.field.title"]), {
    target: { value: "نزاع حول عقد تجاري" },
  });
}

beforeEach(() => {
  mockedCreateDossier.mockReset();
  mockedListClients.mockReset();
  mockedCan.mockReset();
  mockedListClients.mockResolvedValue(clientPage);
});

afterEach(() => {
  cleanup();
});

describe("terminology", () => {
  it("asks for الموكل, never a generic party, as the first step", async () => {
    renderDialog();

    const legend = await screen.findByText(ar["dossier.new.clientSection"], {
      selector: "legend",
    });
    expect(legend).toBeInTheDocument();
    expect(ar["dossier.new.clientSection"]).toBe("الموكل");
    expect(ar["dossier.new.clientHint"]).toContain("يمثله المكتب");
  });

  it("explains that الأطراف are added to the file afterwards", async () => {
    renderDialog();

    expect(await screen.findByText(ar["dossier.new.partiesHint"])).toBeInTheDocument();
    expect(ar["dossier.new.partiesHint"]).toContain("الأطراف");
  });
});

describe("the client is required", () => {
  it("refuses to submit without a client and says so", async () => {
    renderDialog();
    await screen.findByText(ar["dossier.new.clientHint"]);
    fillDossierFields();

    fireEvent.click(screen.getByRole("button", { name: ar["dossier.new.submit"] }));

    expect(await screen.findByText(ar["dossier.error.clientRequired"])).toBeInTheDocument();
    expect(mockedCreateDossier).not.toHaveBeenCalled();
  });

  it("only lists the cabinet's clients to choose from", async () => {
    renderDialog();

    await waitFor(() => {
      expect(mockedListClients).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1 }),
        expect.anything(),
      );
    });
  });

  it("tells a member without client.view that a file cannot be opened", async () => {
    renderDialog(false);

    expect(await screen.findByText(ar["dossier.error.clientUnauthorized"])).toBeInTheDocument();
    expect(mockedListClients).not.toHaveBeenCalled();
  });
});

/**
 * Radix's Select cannot be opened from jsdom, so the payload is checked on the
 * pure builder the form submits — against the very schema the API parses with.
 */
describe("the created payload", () => {
  const filled: DossierIntakeValues = {
    ...emptyDossierIntakeValues,
    internalReference: "2026/123",
    title: "نزاع حول عقد تجاري",
    clientId: CLIENT_ID,
  };

  it("carries the client and its per-file role beside the dossier's own fields", () => {
    const payload = toDossierCreateInput(filled);

    expect(payload).toMatchObject({
      client: { clientId: CLIENT_ID, role: "PLAINTIFF" },
      internalReference: "2026/123",
      title: "نزاع حول عقد تجاري",
    });
  });

  it("satisfies dossierCreateSchema, which requires a client", () => {
    expect(dossierCreateSchema.safeParse(toDossierCreateInput(filled)).success).toBe(true);
    expect(
      dossierCreateSchema.safeParse(toDossierCreateInput({ ...filled, clientId: "" })).success,
    ).toBe(false);
  });

  it("allows both lawyer and court references to be omitted", () => {
    const withoutReferences = { ...filled, internalReference: "", courtReference: "" };
    expect(dossierCreateSchema.safeParse(toDossierCreateInput(withoutReferences)).success).toBe(
      true,
    );
  });

  it("carries no party list: الأطراف are linked to the file afterwards", () => {
    expect(toDossierCreateInput(filled)).not.toHaveProperty("parties");
  });

  it("sends a free-text role label only with role OTHER", () => {
    expect(
      toDossierCreateInput({ ...filled, clientRole: "DEFENDANT", clientRoleLabel: "صفة خاصة" }),
    ).toMatchObject({ client: { roleLabel: undefined } });
    expect(
      toDossierCreateInput({ ...filled, clientRole: "OTHER", clientRoleLabel: "صفة خاصة" }),
    ).toMatchObject({ client: { roleLabel: "صفة خاصة" } });
  });
});
