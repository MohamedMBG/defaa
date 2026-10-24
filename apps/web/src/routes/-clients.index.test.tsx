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

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return { ...actual, listClients: vi.fn(), updateClient: vi.fn() };
});

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, getParty: vi.fn(), updateParty: vi.fn() };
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

import { listClients, updateClient, type ClientPage, type ClientSummary } from "@/lib/api/clients";
import { getParty, updateParty, type PartyDetail } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { ClientsPage } from "./clients.index";

const mockedListClients = vi.mocked(listClients);
const mockedUpdateClient = vi.mocked(updateClient);
const mockedGetParty = vi.mocked(getParty);
const mockedUpdateParty = vi.mocked(updateParty);
const mockedCan = vi.mocked(can);

const PARTY_ID = "55555555-5555-5555-8555-555555555555";

function party(overrides: Partial<PartyDetail> = {}): PartyDetail {
  return {
    id: PARTY_ID,
    type: "PERSON",
    displayName: "فاطمة الزهراء العمراني",
    nationalId: "AB123456",
    registrationNumber: null,
    iceNumber: null,
    legalRepresentative: null,
    phone: "0612345678",
    email: null,
    addressLine: null,
    city: "الرباط",
    notes: null,
    caseParties: [],
    ...overrides,
  };
}

function client(overrides: Partial<ClientSummary> = {}): ClientSummary {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    partyId: "55555555-5555-5555-8555-555555555555",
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

function renderPage(canView = true, permissions: string[] = []) {
  mockedCan.mockImplementation((permission) =>
    permission === "client.view" ? canView : permissions.includes(permission),
  );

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
  mockedUpdateClient.mockReset();
  mockedGetParty.mockReset();
  mockedUpdateParty.mockReset();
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
      expect.stringContaining("44444444-4444-4444-8444-444444444444"),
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

describe("editing a client from the list", () => {
  const editLabel = ar["client.edit.action.row"].replace("{name}", "فاطمة الزهراء العمراني");
  const nameLabel = new RegExp(`^${ar["party.field.displayName"]}`);

  it("offers no edit control without client.update or party.manage", async () => {
    mockedListClients.mockResolvedValue(page());
    renderPage();

    expect(await screen.findByText("فاطمة الزهراء العمراني")).toBeInTheDocument();
    expect(screen.queryByLabelText(editLabel)).not.toBeInTheDocument();
  });

  it("opens in place without opening the client card", async () => {
    mockedListClients.mockResolvedValue(page());
    renderPage(true, ["client.update"]);

    fireEvent.click(await screen.findByLabelText(editLabel));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(ar["client.edit.title"])).toBeInTheDocument();
    expect(screen.queryByTestId("client-detail")).not.toBeInTheDocument();
    // Without party.manage the identity panel is not offered, nor fetched.
    expect(within(dialog).queryByLabelText(nameLabel)).not.toBeInTheDocument();
    expect(mockedGetParty).not.toHaveBeenCalled();
  });

  it("saves the changed identity to the party and the relationship to the client", async () => {
    mockedListClients.mockResolvedValue(page());
    mockedGetParty.mockResolvedValue(party());
    mockedUpdateParty.mockResolvedValue({ ...party(), displayName: "فاطمة العمراني" });
    mockedUpdateClient.mockResolvedValue(client({ displayName: "فاطمة العمراني" }));
    const { queryClient } = renderPage(true, ["client.update", "party.manage"]);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    fireEvent.click(await screen.findByLabelText(editLabel));
    const dialog = await screen.findByRole("dialog");

    const name = await within(dialog).findByLabelText(nameLabel);
    expect(name).toHaveAttribute("aria-required", "true");
    fireEvent.change(name, { target: { value: "فاطمة العمراني" } });
    fireEvent.change(within(dialog).getByLabelText(ar["client.field.reference"]), {
      target: { value: "REF-200" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    // Only the changed identity field travels; the unchanged CIN and phone do not.
    await waitFor(() =>
      expect(mockedUpdateParty).toHaveBeenCalledWith(PARTY_ID, { displayName: "فاطمة العمراني" }),
    );
    await waitFor(() => expect(mockedUpdateClient).toHaveBeenCalledTimes(1));
    const [id, update] = mockedUpdateClient.mock.calls[0]!;
    expect(id).toBe("44444444-4444-4444-8444-444444444444");
    expect(update).toMatchObject({ reference: "REF-200", status: "ACTIVE" });
    expect(update).not.toHaveProperty("displayName");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["parties"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["clients"] });
  });

  it("skips the party write when only the relationship changed", async () => {
    mockedListClients.mockResolvedValue(page());
    mockedGetParty.mockResolvedValue(party());
    mockedUpdateClient.mockResolvedValue(client());
    renderPage(true, ["client.update", "party.manage"]);

    fireEvent.click(await screen.findByLabelText(editLabel));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByLabelText(nameLabel);
    fireEvent.change(within(dialog).getByLabelText(ar["client.field.reference"]), {
      target: { value: "REF-200" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(mockedUpdateClient).toHaveBeenCalledTimes(1));
    expect(mockedUpdateParty).not.toHaveBeenCalled();
  });

  it("refuses a blank name before writing anything", async () => {
    mockedListClients.mockResolvedValue(page());
    mockedGetParty.mockResolvedValue(party());
    renderPage(true, ["client.update", "party.manage"]);

    fireEvent.click(await screen.findByLabelText(editLabel));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText(nameLabel), { target: { value: " " } });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    expect(await within(dialog).findByText(ar["validation.required"])).toBeInTheDocument();
    expect(mockedUpdateParty).not.toHaveBeenCalled();
    expect(mockedUpdateClient).not.toHaveBeenCalled();
  });

  it("says the identity was saved when the relationship write then fails", async () => {
    mockedListClients.mockResolvedValue(page());
    mockedGetParty.mockResolvedValue(party());
    mockedUpdateParty.mockResolvedValue({ ...party(), displayName: "فاطمة العمراني" });
    mockedUpdateClient.mockRejectedValue(
      new ApiError({ status: 409, code: "CONFLICT", detail: "dup" }),
    );
    renderPage(true, ["client.update", "party.manage"]);

    fireEvent.click(await screen.findByLabelText(editLabel));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(await within(dialog).findByLabelText(nameLabel), {
      target: { value: "فاطمة العمراني" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    expect(await within(dialog).findByText(ar["client.edit.partialSaved"])).toBeInTheDocument();
    expect(within(dialog).getByText(ar["client.error.referenceTaken"])).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
