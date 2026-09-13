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
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARTY_ROLES } from "@dossier-calm/contracts";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, getParty: vi.fn(), updateParty: vi.fn() };
});

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({
    status: "authenticated",
    identity: null,
    logout: vi.fn(),
    isLoggingOut: false,
  }),
}));

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { getParty, type PartyDetail, updateParty } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { PartyDetailPage } from "./parties.$id";

const mockedGetParty = vi.mocked(getParty);
const mockedUpdateParty = vi.mocked(updateParty);
const mockedCan = vi.mocked(can);

const PARTY_ID = "44444444-4444-4444-4444-444444444444";
const DOSSIER_ID = "55555555-5555-5555-5555-555555555555";
const CASE_PARTY_ID = "66666666-6666-6666-6666-666666666666";

function partyDetail(overrides: Partial<PartyDetail> = {}): PartyDetail {
  return {
    id: PARTY_ID,
    type: "PERSON",
    displayName: "فاطمة الزهراء",
    nationalId: "AB123456",
    registrationNumber: null,
    iceNumber: null,
    legalRepresentative: null,
    phone: "0600000000",
    email: null,
    addressLine: null,
    city: null,
    notes: null,
    caseParties: [],
    ...overrides,
  };
}

function buildRouter(id = PARTY_ID) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const partiesListRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties",
    component: () => <div data-testid="parties-list" />,
  });
  const partyDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties/$id",
    component: PartyDetailPage,
  });
  const dossierDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers/$id",
    component: () => <div data-testid="dossier-detail" />,
  });
  const routeTree = rootRoute.addChildren([partiesListRoute, partyDetailRoute, dossierDetailRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [`/parties/${id}`] }),
  });
}

function renderPage(canView = true, canManage = false) {
  mockedCan.mockImplementation((permission) => {
    if (permission === "party.view") return canView;
    if (permission === "party.manage") return canManage;
    return false;
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = buildRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedGetParty.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without party.view", async () => {
    renderPage(false);
    expect(await screen.findByText(ar["parties.unauthorized"])).toBeInTheDocument();
    expect(mockedGetParty).not.toHaveBeenCalled();
  });
});

describe("successful response", () => {
  it("renders real identity fields only", async () => {
    mockedGetParty.mockResolvedValue(partyDetail());
    renderPage();

    expect(await screen.findByText("فاطمة الزهراء")).toBeInTheDocument();
    expect(screen.getByText("AB123456")).toBeInTheDocument();
  });

  it("omits a field the API returned as null rather than rendering a dash", async () => {
    mockedGetParty.mockResolvedValue(partyDetail({ city: null, addressLine: null }));
    renderPage();
    await screen.findByText("فاطمة الزهراء");

    expect(screen.queryByText(ar["party.field.city"])).not.toBeInTheDocument();
    expect(screen.queryByText(ar["party.field.addressLine"])).not.toBeInTheDocument();
  });

  it("renders the Arabic label for every real party role on a case-party link", async () => {
    for (const role of PARTY_ROLES) {
      mockedGetParty.mockReset();
      mockedGetParty.mockResolvedValue(
        partyDetail({
          caseParties: [
            {
              id: CASE_PARTY_ID,
              dossierId: DOSSIER_ID,
              partyId: PARTY_ID,
              role,
              roleLabel: null,
              isFirmClient: false,
              notes: null,
            },
          ],
        }),
      );
      renderPage();
      expect(await screen.findByText(ar[`party.role.${role}`]!)).toBeInTheDocument();
      cleanup();
    }
  });

  it("links a case-party involvement to the dossier by its real UUID", async () => {
    mockedGetParty.mockResolvedValue(
      partyDetail({
        caseParties: [
          {
            id: CASE_PARTY_ID,
            dossierId: DOSSIER_ID,
            partyId: PARTY_ID,
            role: "DEFENDANT",
            roleLabel: null,
            isFirmClient: true,
            notes: null,
          },
        ],
      }),
    );
    renderPage();

    const link = await screen.findByRole("link", { name: ar["party.openDossier"] });
    expect(link).toHaveAttribute("href", expect.stringContaining(DOSSIER_ID));
    expect(await screen.findByText(ar["caseParties.firmClient"])).toBeInTheDocument();
  });

  it("shows the no-related-dossiers state when caseParties is empty", async () => {
    mockedGetParty.mockResolvedValue(partyDetail({ caseParties: [] }));
    renderPage();
    expect(await screen.findByText(ar["party.noDossiers"])).toBeInTheDocument();
  });
});

describe("not-found and error states", () => {
  it("shows the neutral not-found message for a 404 — never a distinguishing 'denied' message", async () => {
    mockedGetParty.mockRejectedValue(
      new ApiError({ status: 404, code: "RESOURCE_NOT_FOUND", detail: "no" }),
    );
    renderPage();

    expect(await screen.findByText(ar["party.notFound"])).toBeInTheDocument();
    expect(screen.getByRole("link", { name: ar["party.back"] })).toBeInTheDocument();
    expect(screen.queryByText(ar["api.error.authorizationDenied"])).not.toBeInTheDocument();
  });

  it("shows a generic load-error message with a retry action for any other failure", async () => {
    mockedGetParty.mockRejectedValue(
      new ApiError({ status: 500, code: "UNKNOWN", detail: "boom" }),
    );
    renderPage();

    expect(await screen.findByText(ar["party.error.load"])).toBeInTheDocument();

    mockedGetParty.mockResolvedValue(partyDetail());
    fireEvent.click(screen.getByRole("button", { name: ar["parties.retry"] }));

    expect(await screen.findByText("فاطمة الزهراء")).toBeInTheDocument();
  });
});

describe("party editing", () => {
  it("opens the persisted edit form for members who can manage parties", async () => {
    mockedGetParty.mockResolvedValue(partyDetail());
    mockedUpdateParty.mockResolvedValue(partyDetail({ displayName: "فاطمة الجديدة" }));
    renderPage(true, true);

    const editButton = await screen.findByRole("button", { name: ar["common.edit"] });
    fireEvent.click(editButton);
    expect(await screen.findByText(ar["party.dialog.edit"])).toBeInTheDocument();
    expect(screen.getByDisplayValue("فاطمة الزهراء")).toBeInTheDocument();
  });
});
