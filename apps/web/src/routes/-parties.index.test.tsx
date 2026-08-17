// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PARTY_TYPES } from "@dossier-calm/contracts";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, listParties: vi.fn() };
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

import { listParties, type PartyPage, type PartySummary } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { PartiesPage } from "./parties.index";

const mockedListParties = vi.mocked(listParties);
const mockedCan = vi.mocked(can);

const PARTY_ID = "44444444-4444-4444-4444-444444444444";

function party(overrides: Partial<PartySummary> = {}): PartySummary {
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
    ...overrides,
  };
}

function page(overrides: Partial<PartyPage> = {}): PartyPage {
  return { items: [party()], total: 1, page: 1, pageSize: 25, ...overrides };
}

function buildRouter() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const partiesIndexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties",
    component: PartiesPage,
  });
  const partyDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties/$id",
    component: () => <div data-testid="party-detail" />,
  });
  const routeTree = rootRoute.addChildren([partiesIndexRoute, partyDetailRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/parties"] }),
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

async function waitForDebounce() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

beforeEach(() => {
  mockedListParties.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without party.view", async () => {
    renderPage(false);
    expect(await screen.findByText(ar["parties.unauthorized"])).toBeInTheDocument();
    expect(mockedListParties).not.toHaveBeenCalled();
  });
});

describe("loading state", () => {
  it("shows a skeleton before the first response resolves", async () => {
    mockedListParties.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findAllByTestId("party-row-skeleton")).toHaveLength(5);
  });
});

describe("successful response", () => {
  it("renders a real UUID link to the party detail route", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage();

    const link = await screen.findByRole("link", { name: /فاطمة الزهراء/ });
    expect(link).toHaveAttribute("href", expect.stringContaining(PARTY_ID));
  });

  it("renders the Arabic label for every real party type", async () => {
    for (const type of PARTY_TYPES) {
      mockedListParties.mockReset();
      mockedListParties.mockResolvedValue(page({ items: [party({ type, id: `id-${type}` })] }));
      renderPage();
      expect(await screen.findAllByText(ar[`party.type.${type}`]!)).not.toHaveLength(0);
      cleanup();
    }
  });

  it("renders only fields the API actually returned — no fabricated dossier count column", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage();
    await screen.findByText("فاطمة الزهراء");
    expect(screen.queryByText(ar["parties.col.dossiers"])).not.toBeInTheDocument();
  });
});

describe("empty and no-results states", () => {
  it("shows the empty state when there are no parties at all", async () => {
    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    expect(await screen.findByText(ar["parties.empty.title"])).toBeInTheDocument();
  });

  it("shows a distinct no-results state when a search returns nothing", async () => {
    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    await screen.findByText(ar["parties.empty.title"]);

    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    const input = screen.getByPlaceholderText(ar["parties.search"]);
    fireEvent.change(input, { target: { value: "لا يوجد" } });
    await waitForDebounce();

    expect(await screen.findByText(ar["parties.empty.search"])).toBeInTheDocument();
    expect(screen.queryByText(ar["parties.empty.title"])).not.toBeInTheDocument();
  });
});

describe("error and retry", () => {
  it("shows a generic load-error message with a retry action", async () => {
    mockedListParties.mockRejectedValue(
      new ApiError({ status: 500, code: "UNKNOWN", detail: "boom" }),
    );
    renderPage();

    expect(await screen.findByText(ar["parties.error.load"])).toBeInTheDocument();

    mockedListParties.mockResolvedValue(page());
    fireEvent.click(screen.getByRole("button", { name: ar["parties.retry"] }));

    expect(await screen.findByText("فاطمة الزهراء")).toBeInTheDocument();
  });

  it("shows the authorization-denied message for a 403 AUTHORIZATION_DENIED response", async () => {
    mockedListParties.mockRejectedValue(
      new ApiError({ status: 403, code: "AUTHORIZATION_DENIED", detail: "no" }),
    );
    renderPage();

    expect(await screen.findByText(ar["api.error.authorizationDenied"])).toBeInTheDocument();
  });
});

describe("search and type filter reset pagination to page 1", () => {
  it("requests page 1 again after typing a search, even if a later page was open", async () => {
    mockedListParties.mockResolvedValue(page({ total: 60, pageSize: 25, page: 1 }));
    renderPage();
    await screen.findByText("فاطمة الزهراء");

    mockedListParties.mockResolvedValue(page({ total: 60, pageSize: 25, page: 2 }));
    fireEvent.click(screen.getByRole("button", { name: ar["parties.next"] }));

    await waitFor(() => {
      const lastCall = mockedListParties.mock.calls.at(-1)!;
      expect(lastCall[0].page).toBe(2);
    });

    mockedListParties.mockResolvedValue(page({ items: [], total: 0, page: 1 }));
    const input = screen.getByPlaceholderText(ar["parties.search"]);
    fireEvent.change(input, { target: { value: "بحث" } });
    await waitForDebounce();

    await waitFor(() => {
      const lastCall = mockedListParties.mock.calls.at(-1)!;
      expect(lastCall[0].page).toBe(1);
      expect(lastCall[0].search).toBe("بحث");
    });
  });

  it("sends the selected type filter on the next request", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage();
    await screen.findByText("فاطمة الزهراء");

    mockedListParties.mockResolvedValue(page({ items: [party({ type: "COMPANY" })] }));
    fireEvent.click(screen.getByText(ar["parties.filter.company"]));

    await waitFor(() => {
      const lastCall = mockedListParties.mock.calls.at(-1)!;
      expect(lastCall[0].type).toBe("COMPANY");
      expect(lastCall[0].page).toBe(1);
    });
  });
});

describe("no fake mutation behaviour", () => {
  it("renders the add-party control disabled with no active create flow", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage(true, true);

    const addButton = await screen.findByRole("button", { name: ar["parties.add"] });
    expect(addButton).toBeDisabled();
    // No create dialog exists to open — clicking a disabled button is a no-op.
    fireEvent.click(addButton);
    expect(screen.queryByText(ar["party.dialog.createDesc"])).not.toBeInTheDocument();
  });
});
