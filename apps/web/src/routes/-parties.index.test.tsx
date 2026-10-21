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
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_STATUSES, PARTY_TYPES } from "@defaa/contracts";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

// Radix measures the checkbox; jsdom ships no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, listParties: vi.fn(), getParty: vi.fn() };
});

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, getClient: vi.fn() };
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

import { getClient, type ClientDetail } from "@/lib/api/clients";
import { getParty, listParties, type PartyPage, type PartySummary } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { PartiesPage } from "./parties.index";

const mockedListParties = vi.mocked(listParties);
const mockedGetParty = vi.mocked(getParty);
const mockedGetClient = vi.mocked(getClient);
const mockedCan = vi.mocked(can);

const PARTY_ID = "44444444-4444-4444-4444-444444444444";
const CLIENT_ID = "66666666-6666-6666-6666-666666666666";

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

function clientDetail(overrides: Partial<ClientDetail> = {}): ClientDetail {
  return {
    id: CLIENT_ID,
    partyId: PARTY_ID,
    reference: "C-2026-001",
    status: "ACTIVE",
    clientSince: null,
    notes: null,
    archivedAt: null,
    displayName: "فاطمة الزهراء",
    partyType: "PERSON",
    dossiers: [],
    ...overrides,
  };
}

function buildRouter(initialEntry: string) {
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
  const clientsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients",
    component: () => <div data-testid="clients-list" />,
  });
  const clientDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients/$id",
    component: () => <div data-testid="client-detail" />,
  });
  const routeTree = rootRoute.addChildren([
    partiesIndexRoute,
    partyDetailRoute,
    clientsRoute,
    clientDetailRoute,
  ]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
}

function grant(...permissions: string[]) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
}

function renderAt(initialEntry = "/parties") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = buildRouter(initialEntry);
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return router;
}

function renderPage(canView = true, canManage = false) {
  const permissions: string[] = [];
  if (canView) permissions.push("party.view");
  if (canManage) permissions.push("party.manage");
  grant(...permissions);
  return renderAt();
}

async function waitForDebounce() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
}

beforeEach(() => {
  mockedListParties.mockReset();
  mockedGetParty.mockReset();
  mockedGetClient.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without party.view", async () => {
    renderPage(false);
    expect(await screen.findByText(ar["directory.unauthorized"])).toBeInTheDocument();
    expect(mockedListParties).not.toHaveBeenCalled();
  });

  it("sends a member with client.view but no party.view to the clients list", async () => {
    grant("client.view");
    const router = renderAt();
    expect(await screen.findByTestId("clients-list")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/clients");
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
  it("is titled «الموكلون والأطراف»", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage();
    expect(
      await screen.findByRole("heading", { level: 1, name: ar["directory.title"] }),
    ).toBeInTheDocument();
  });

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
  }, 20_000);

  it("renders only fields the API actually returned — no fabricated dossier count column", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage();
    await screen.findByText("فاطمة الزهراء");
    expect(screen.queryByText(ar["parties.col.dossiers"])).not.toBeInTheDocument();
  });
});

describe("client marker", () => {
  it("marks a represented party with a «موكل» chip and links to the client card", async () => {
    grant("party.view", "client.view");
    mockedListParties.mockResolvedValue(
      page({
        items: [
          party({ client: { id: CLIENT_ID, status: "ACTIVE", reference: "C-1" } }),
          party({
            id: "77777777-7777-7777-7777-777777777777",
            displayName: "شركة الأطلس",
            client: null,
          }),
        ],
        total: 2,
      }),
    );
    renderAt();

    const chip = await screen.findByText(
      ar["directory.clientChip"]!.replace("{status}", ar["client.status.ACTIVE"]!),
    );
    expect(chip).toBeInTheDocument();
    expect(screen.getAllByText(/^موكل · /)).toHaveLength(1);

    const clientLink = screen.getByRole("link", {
      name: ar["directory.openClient.aria"]!.replace("{name}", "فاطمة الزهراء"),
    });
    expect(clientLink).toHaveAttribute("href", `/clients/${CLIENT_ID}`);
    expect(screen.getByText(ar["directory.col.relationship"])).toBeInTheDocument();
  });

  it("renders the Arabic label for every client status in the chip", async () => {
    grant("party.view", "client.view");
    mockedListParties.mockResolvedValue(
      page({
        items: CLIENT_STATUSES.map((status, index) =>
          party({
            id: `0000000${index}-0000-4000-8000-000000000000`,
            displayName: `موكل ${index}`,
            client: { id: CLIENT_ID, status, reference: null },
          }),
        ),
        total: CLIENT_STATUSES.length,
      }),
    );
    renderAt();

    for (const status of CLIENT_STATUSES) {
      expect(
        await screen.findByText(
          ar["directory.clientChip"]!.replace("{status}", ar[`client.status.${status}`]!),
        ),
      ).toBeInTheDocument();
    }
  });

  it("offers no relationship column, chip, or client filter without client.view", async () => {
    grant("party.view");
    mockedListParties.mockResolvedValue(page());
    renderAt();

    await screen.findByText("فاطمة الزهراء");
    expect(screen.queryByText(ar["directory.col.relationship"])).not.toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: ar["directory.filter.label"] }),
    ).not.toBeInTheDocument();
    expect(mockedListParties.mock.calls.at(-1)![0].isClient).toBeUndefined();
  });

  it("never sends the client filter from the URL for a member without client.view", async () => {
    grant("party.view");
    mockedListParties.mockResolvedValue(page());
    renderAt("/parties?filter=clients");

    await screen.findByText("فاطمة الزهراء");
    expect(mockedListParties.mock.calls.at(-1)![0].isClient).toBeUndefined();
  });
});

describe("clients / others filter", () => {
  it("sends isClient=true for «الموكلون» and isClient=false for «الأطراف الأخرى»", async () => {
    grant("party.view", "client.view");
    mockedListParties.mockResolvedValue(page({ total: 60 }));
    renderAt();
    await screen.findByText("فاطمة الزهراء");
    expect(mockedListParties.mock.calls.at(-1)![0].isClient).toBeUndefined();

    const group = screen.getByRole("group", { name: ar["directory.filter.label"] });
    fireEvent.click(within(group).getByRole("button", { name: ar["directory.filter.clients"] }));
    await waitFor(() => {
      const lastCall = mockedListParties.mock.calls.at(-1)!;
      expect(lastCall[0].isClient).toBe(true);
      expect(lastCall[0].page).toBe(1);
    });
    expect(
      within(group).getByRole("button", { name: ar["directory.filter.clients"] }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(within(group).getByRole("button", { name: ar["directory.filter.others"] }));
    await waitFor(() => {
      expect(mockedListParties.mock.calls.at(-1)![0].isClient).toBe(false);
    });

    fireEvent.click(within(group).getByRole("button", { name: ar["directory.filter.all"] }));
    await waitFor(() => {
      expect(mockedListParties.mock.calls.at(-1)![0].isClient).toBeUndefined();
    });
  });

  it("opens on the clients slice for ?filter=clients — the old /clients address", async () => {
    grant("party.view", "client.view");
    mockedListParties.mockResolvedValue(page());
    renderAt("/parties?filter=clients");

    await screen.findByText("فاطمة الزهراء");
    expect(mockedListParties.mock.calls.at(-1)![0].isClient).toBe(true);
    // The first request already carried the filter — never an unfiltered flash.
    expect(mockedListParties.mock.calls.every((call) => call[0].isClient === true)).toBe(true);
  });

  it("treats a filtered empty page as no results, not as an empty register", async () => {
    grant("party.view", "client.view");
    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    renderAt("/parties?filter=others");

    expect(await screen.findByText(ar["parties.empty.search"])).toBeInTheDocument();
    expect(screen.queryByText(ar["directory.empty.title"])).not.toBeInTheDocument();
  });
});

describe("empty and no-results states", () => {
  it("shows the empty state when there are no parties at all", async () => {
    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    expect(await screen.findByText(ar["directory.empty.title"])).toBeInTheDocument();
  });

  it("shows a distinct no-results state when a search returns nothing", async () => {
    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    await screen.findByText(ar["directory.empty.title"]);

    mockedListParties.mockResolvedValue(page({ items: [], total: 0 }));
    const input = screen.getByPlaceholderText(ar["parties.search"]);
    fireEvent.change(input, { target: { value: "لا يوجد" } });
    await waitForDebounce();

    expect(await screen.findByText(ar["parties.empty.search"])).toBeInTheDocument();
    expect(screen.queryByText(ar["directory.empty.title"])).not.toBeInTheDocument();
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

describe("row edit", () => {
  it("offers no edit control without party.manage, client.update", async () => {
    grant("party.view", "client.view");
    mockedListParties.mockResolvedValue(
      page({ items: [party({ client: { id: CLIENT_ID, status: "ACTIVE", reference: null } })] }),
    );
    renderAt();
    await screen.findByText("فاطمة الزهراء");
    expect(
      screen.queryByRole("button", {
        name: ar["directory.edit.row"]!.replace("{name}", "فاطمة الزهراء"),
      }),
    ).not.toBeInTheDocument();
  });

  it("edits a client row with the client dialog, fetching the record only on demand", async () => {
    grant("party.view", "client.view", "client.update");
    mockedListParties.mockResolvedValue(
      page({ items: [party({ client: { id: CLIENT_ID, status: "ACTIVE", reference: null } })] }),
    );
    mockedGetClient.mockResolvedValue(clientDetail());
    const router = renderAt();
    await screen.findByText("فاطمة الزهراء");
    expect(mockedGetClient).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", {
        name: ar["directory.edit.row"]!.replace("{name}", "فاطمة الزهراء"),
      }),
    );

    expect(
      await screen.findByRole("dialog", { name: ar["client.edit.title"] }),
    ).toBeInTheDocument();
    expect(mockedGetClient).toHaveBeenCalledWith(CLIENT_ID, expect.anything());
    expect(screen.getByDisplayValue("C-2026-001")).toBeInTheDocument();
    // Editing opens in place; it never navigates to either card.
    expect(router.state.location.pathname).toBe("/parties");
  });

  it("edits any other row with the party dialog", async () => {
    grant("party.view", "party.manage", "client.view");
    mockedListParties.mockResolvedValue(page({ items: [party({ client: null })] }));
    renderAt();
    await screen.findByText("فاطمة الزهراء");

    fireEvent.click(
      screen.getByRole("button", {
        name: ar["directory.edit.row"]!.replace("{name}", "فاطمة الزهراء"),
      }),
    );
    expect(
      await screen.findByRole("dialog", { name: ar["party.dialog.edit"] }),
    ).toBeInTheDocument();
    expect(mockedGetClient).not.toHaveBeenCalled();
  });
});

describe("creation", () => {
  it("opens the unified create dialog for a member with party.manage", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage(true, true);

    const addButton = await screen.findByRole("button", { name: ar["directory.add"] });
    expect(addButton).toBeEnabled();
    fireEvent.click(addButton);
    expect(await screen.findByText(ar["directory.dialog.desc"])).toBeInTheDocument();
  });

  it("offers no create button without party.manage", async () => {
    mockedListParties.mockResolvedValue(page());
    renderPage(true, false);
    await screen.findByText("فاطمة الزهراء");
    expect(screen.queryByRole("button", { name: ar["directory.add"] })).not.toBeInTheDocument();
  });

  it("ticks «موكل لدى المكتب» when created from the clients slice", async () => {
    grant("party.view", "party.manage", "client.view", "client.create");
    mockedListParties.mockResolvedValue(page());
    renderAt("/parties?filter=clients");

    fireEvent.click(await screen.findByRole("button", { name: ar["directory.add"] }));
    expect(
      await screen.findByRole("checkbox", { name: ar["directory.dialog.isClient"] }),
    ).toBeChecked();
  });
});
