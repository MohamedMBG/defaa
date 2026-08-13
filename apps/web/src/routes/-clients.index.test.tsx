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
import { CLIENT_STATUSES, PARTY_TYPES } from "@dossier-calm/contracts";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, listClients: vi.fn() };
});

// `AppLayout` (rendered by `ClientsPage`) reads `useSession()` for the top bar
// only; stubbing it keeps these tests focused on the clients list itself
// instead of the unrelated session-fetch lifecycle.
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

import { listClients, type ClientPage, type ClientSummary } from "@/lib/api/clients";
import { can } from "@/lib/session";
import { ClientsPage } from "./clients.index";

const mockedListClients = vi.mocked(listClients);
const mockedCan = vi.mocked(can);

function client(overrides: Partial<ClientSummary> = {}): ClientSummary {
  return {
    id: "44444444-4444-4444-4444-444444444444",
    partyId: "55555555-5555-5555-5555-555555555555",
    reference: "REF-100",
    status: "ACTIVE",
    clientSince: new Date("2026-01-15T00:00:00.000Z"),
    notes: null,
    archivedAt: null,
    displayName: "فاطمة الزهراء العمراني",
    partyType: "PERSON",
    ...overrides,
  };
}

function page(overrides: Partial<ClientPage> = {}): ClientPage {
  return { items: [client()], total: 1, page: 1, pageSize: 25, ...overrides };
}

function buildRouter() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const clientsIndexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients",
    component: ClientsPage,
  });
  const clientDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients/$id",
    component: () => <div data-testid="client-detail" />,
  });
  const routeTree = rootRoute.addChildren([clientsIndexRoute, clientDetailRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/clients"] }),
  });
}

function renderPage(canView = true) {
  mockedCan.mockImplementation((permission) => (permission === "client.view" ? canView : false));

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = buildRouter();
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { queryClient };
}

async function waitForDebounce() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

beforeEach(() => {
  mockedListClients.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without client.view", async () => {
    renderPage(false);
    expect(await screen.findByText(ar["clients.unauthorized"])).toBeInTheDocument();
    expect(mockedListClients).not.toHaveBeenCalled();
  });
});

describe("loading state", () => {
  it("shows a skeleton before the first response resolves", async () => {
    mockedListClients.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findAllByTestId("client-row-skeleton")).toHaveLength(5);
  });
});

describe("successful response", () => {
  it("renders live fields only — real UUID link, no balance, no fabricated dossier count", async () => {
    mockedListClients.mockResolvedValue(page());
    renderPage();

    const link = await screen.findByRole("link", { name: /فاطمة الزهراء العمراني/ });
    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining("44444444-4444-4444-4444-444444444444"),
    );
    expect(screen.queryByText(/MAD/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(ar["clients.col.dossiers"] ?? "__no_such_key__"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("REF-100")).toBeInTheDocument();
  });

  it("renders the Arabic label for every real client status", async () => {
    for (const status of CLIENT_STATUSES) {
      mockedListClients.mockReset();
      mockedListClients.mockResolvedValue(
        page({ items: [client({ status, id: `id-${status}` })] }),
      );
      renderPage();
      expect(await screen.findByText(ar[`client.status.${status}`]!)).toBeInTheDocument();
      cleanup();
    }
  });

  it("renders the Arabic label for every real Party type", async () => {
    for (const type of PARTY_TYPES) {
      mockedListClients.mockReset();
      mockedListClients.mockResolvedValue(
        page({ items: [client({ partyType: type, id: `party-${type}` })] }),
      );
      renderPage();
      expect(await screen.findByText(ar[`party.type.${type}`]!)).toBeInTheDocument();
      cleanup();
    }
  });
});

describe("empty and no-results states", () => {
  it("shows the empty state when there are no clients at all", async () => {
    mockedListClients.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    expect(await screen.findByText(ar["clients.empty"])).toBeInTheDocument();
  });

  it("shows a distinct no-results state when a search returns nothing", async () => {
    mockedListClients.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    await screen.findByText(ar["clients.empty"]);

    mockedListClients.mockResolvedValue(page({ items: [], total: 0 }));
    const input = screen.getByPlaceholderText(ar["clients.search"]);
    fireEvent.change(input, { target: { value: "لا يوجد" } });
    await waitForDebounce();

    expect(await screen.findByText(ar["clients.empty.search"])).toBeInTheDocument();
    expect(screen.queryByText(ar["clients.empty"])).not.toBeInTheDocument();
  });
});

describe("error and retry", () => {
  it("shows a generic load-error message with a retry action", async () => {
    mockedListClients.mockRejectedValue(
      new ApiError({ status: 500, code: "UNKNOWN", detail: "boom" }),
    );
    renderPage();

    expect(await screen.findByText(ar["clients.error.load"])).toBeInTheDocument();

    mockedListClients.mockResolvedValue(page());
    fireEvent.click(screen.getByRole("button", { name: ar["clients.retry"] }));

    expect(await screen.findByText("فاطمة الزهراء العمراني")).toBeInTheDocument();
  });

  it("shows the authorization-denied message for a 403 AUTHORIZATION_DENIED response", async () => {
    mockedListClients.mockRejectedValue(
      new ApiError({ status: 403, code: "AUTHORIZATION_DENIED", detail: "no" }),
    );
    renderPage();

    expect(await screen.findByText(ar["api.error.authorizationDenied"])).toBeInTheDocument();
  });
});

describe("search resets pagination to page 1", () => {
  it("requests page 1 again after typing a search, even if a later page was open", async () => {
    mockedListClients.mockResolvedValue(page({ total: 60, pageSize: 25, page: 1 }));
    renderPage();
    await screen.findByText("فاطمة الزهراء العمراني");

    mockedListClients.mockResolvedValue(page({ total: 60, pageSize: 25, page: 2 }));
    fireEvent.click(screen.getByRole("button", { name: ar["clients.next"] }));

    await waitFor(() => {
      const lastCall = mockedListClients.mock.calls.at(-1)!;
      expect(lastCall[0].page).toBe(2);
    });

    mockedListClients.mockResolvedValue(page({ items: [], total: 0, page: 1 }));
    const input = screen.getByPlaceholderText(ar["clients.search"]);
    fireEvent.change(input, { target: { value: "بحث" } });
    await waitForDebounce();

    await waitFor(() => {
      const lastCall = mockedListClients.mock.calls.at(-1)!;
      expect(lastCall[0].page).toBe(1);
      expect(lastCall[0].search).toBe("بحث");
    });
  });
});
