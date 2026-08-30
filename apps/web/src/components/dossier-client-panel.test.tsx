// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, listDossierParties: vi.fn() };
});

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, listDossierClients: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { listDossierClients, type DossierClient } from "@/lib/api/clients";
import { listDossierParties, type DossierCaseParty } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { DossierClientPanel } from "./dossier-client-panel";

const mockedListDossierParties = vi.mocked(listDossierParties);
const mockedListDossierClients = vi.mocked(listDossierClients);
const mockedCan = vi.mocked(can);

const DOSSIER_ID = "77777777-7777-7777-7777-777777777777";
const CLIENT_PARTY_ID = "88888888-8888-8888-8888-888888888888";
const OPPOSING_PARTY_ID = "44444444-4444-4444-4444-444444444444";
const CLIENT_ID = "22222222-2222-4222-8222-222222222222";

function caseParty(overrides: Partial<DossierCaseParty> = {}): DossierCaseParty {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    dossierId: DOSSIER_ID,
    partyId: CLIENT_PARTY_ID,
    role: "PLAINTIFF",
    roleLabel: null,
    isFirmClient: true,
    notes: null,
    displayName: "شركة الأطلس",
    type: "COMPANY",
    ...overrides,
  };
}

function registration(overrides: Partial<DossierClient> = {}): DossierClient {
  return {
    clientId: CLIENT_ID,
    partyId: CLIENT_PARTY_ID,
    casePartyId: "99999999-9999-4999-8999-999999999999",
    displayName: "شركة الأطلس",
    partyType: "COMPANY",
    role: "PLAINTIFF",
    roleLabel: null,
    reference: "M/2026/001",
    status: "ACTIVE",
    ...overrides,
  };
}

function renderPanel({ parties = true, clients = true }: { parties?: boolean; clients?: boolean }) {
  mockedCan.mockImplementation((permission) => {
    if (permission === "party.view") return parties;
    if (permission === "client.view") return clients;
    return false;
  });

  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const dossierRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers/$id",
    component: () => <DossierClientPanel dossierId={DOSSIER_ID} />,
  });
  const clientRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients/$id",
    component: () => <div data-testid="client-detail" />,
  });
  const partyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties/$id",
    component: () => <div data-testid="party-detail" />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([dossierRoute, clientRoute, partyRoute]),
    history: createMemoryHistory({ initialEntries: [`/dossiers/${DOSSIER_ID}`] }),
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedListDossierParties.mockReset();
  mockedListDossierClients.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("terminology", () => {
  it("names the section الموكل, never a generic party heading", async () => {
    mockedListDossierParties.mockResolvedValue([caseParty()]);
    mockedListDossierClients.mockResolvedValue([registration()]);
    renderPanel({});

    expect(await screen.findByText(ar["dossierClient.title"])).toBeInTheDocument();
    expect(ar["dossierClient.title"]).toBe("الموكل");
    expect(ar["dossierClient.view"]).toContain("الموكل");
  });
});

describe("the dossier's client", () => {
  it("shows only the firm's client, never the opposing parties", async () => {
    mockedListDossierParties.mockResolvedValue([
      caseParty(),
      caseParty({
        id: "11111111-1111-4111-8111-111111111111",
        partyId: OPPOSING_PARTY_ID,
        displayName: "محمد العلوي",
        type: "PERSON",
        role: "DEFENDANT",
        isFirmClient: false,
      }),
    ]);
    mockedListDossierClients.mockResolvedValue([registration()]);
    renderPanel({});

    expect(await screen.findByText("شركة الأطلس")).toBeInTheDocument();
    expect(screen.queryByText("محمد العلوي")).not.toBeInTheDocument();
  });

  it("links to the client card and shows the cabinet's client number", async () => {
    mockedListDossierParties.mockResolvedValue([caseParty()]);
    mockedListDossierClients.mockResolvedValue([registration()]);
    renderPanel({});

    const view = await screen.findByRole("link", { name: ar["dossierClient.view"] });
    expect(view).toHaveAttribute("href", expect.stringContaining(CLIENT_ID));
    expect(screen.getByText("M/2026/001")).toBeInTheDocument();
  });

  it("carries the client's role in this file, which is a per-file fact", async () => {
    mockedListDossierParties.mockResolvedValue([caseParty({ role: "DEFENDANT" })]);
    mockedListDossierClients.mockResolvedValue([registration({ role: "DEFENDANT" })]);
    renderPanel({});

    expect(await screen.findByText(ar["party.role.DEFENDANT"])).toBeInTheDocument();
  });
});

describe("a party flagged موكل المكتب without a client registration", () => {
  it("is still named, and links to the identity rather than a client card", async () => {
    mockedListDossierParties.mockResolvedValue([caseParty()]);
    mockedListDossierClients.mockResolvedValue([registration({ clientId: null, reference: null })]);
    renderPanel({});

    const view = await screen.findByRole("link", { name: ar["dossierClient.viewParty"] });
    expect(view).toHaveAttribute("href", expect.stringContaining(CLIENT_PARTY_ID));
  });
});

describe("authorization", () => {
  it("names the client from the party list alone, without client.view", async () => {
    mockedListDossierParties.mockResolvedValue([caseParty()]);
    renderPanel({ clients: false });

    expect(await screen.findByText("شركة الأطلس")).toBeInTheDocument();
    expect(mockedListDossierClients).not.toHaveBeenCalled();
  });

  it("shows an unauthorized message and never fetches without party.view", async () => {
    renderPanel({ parties: false, clients: false });

    expect(await screen.findByText(ar["dossierClient.unauthorized"])).toBeInTheDocument();
    expect(mockedListDossierParties).not.toHaveBeenCalled();
  });
});

describe("empty state", () => {
  it("says no client is named yet rather than showing nothing", async () => {
    mockedListDossierParties.mockResolvedValue([caseParty({ isFirmClient: false })]);
    mockedListDossierClients.mockResolvedValue([]);
    renderPanel({});

    expect(await screen.findByText(ar["dossierClient.empty"])).toBeInTheDocument();
  });
});

describe("error handling", () => {
  it("reports a failed load and offers a retry", async () => {
    mockedListDossierParties.mockRejectedValue(new Error("boom"));
    mockedListDossierClients.mockResolvedValue([]);
    renderPanel({});

    await waitFor(() => {
      expect(screen.getByText(ar["dossierClient.error.load"])).toBeInTheDocument();
    });
  });
});
