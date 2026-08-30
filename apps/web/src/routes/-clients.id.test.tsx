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
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/clients")>("@/lib/api/clients");
  return {
    ...actual,
    getClient: vi.fn(),
    updateClient: vi.fn(),
    archiveClient: vi.fn(),
    attachClientDossier: vi.fn(),
    unlinkClientDossier: vi.fn(),
  };
});

// The attach-dossier picker lists files through `listDossiers`; the page never
// opens it in these tests (Radix Select cannot open in jsdom), so an empty page
// is enough and keeps the query from touching the network.
vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return {
    ...actual,
    listDossiers: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 }),
  };
});

// `AppLayout` reads `useSession()` for the top bar only; stubbing it keeps these
// tests focused on the client card rather than the session-fetch lifecycle.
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

import {
  getClient,
  updateClient,
  archiveClient,
  attachClientDossier,
  unlinkClientDossier,
  type ClientDetail,
  type ClientDossier,
} from "@/lib/api/clients";
import { can } from "@/lib/session";
import { ClientDetailPage } from "./clients.$id";

const mockedGetClient = vi.mocked(getClient);
const mockedUpdateClient = vi.mocked(updateClient);
const mockedArchiveClient = vi.mocked(archiveClient);
const mockedAttachClientDossier = vi.mocked(attachClientDossier);
const mockedUnlinkClientDossier = vi.mocked(unlinkClientDossier);
const mockedCan = vi.mocked(can);

const CLIENT_ID = "44444444-4444-4444-4444-444444444444";
const PARTY_ID = "55555555-5555-5555-5555-555555555555";
const DOSSIER_ID = "66666666-6666-6666-6666-666666666666";

function dossier(overrides: Partial<ClientDossier> = {}): ClientDossier {
  return {
    dossierId: DOSSIER_ID,
    casePartyId: "77777777-7777-7777-7777-777777777777",
    internalReference: "CIV-2026-0135",
    title: "نزاع كراء تجاري",
    status: "ACTIVE",
    stage: "PLEADING",
    role: "PLAINTIFF",
    roleLabel: null,
    ...overrides,
  };
}

function client(overrides: Partial<ClientDetail> = {}): ClientDetail {
  return {
    id: CLIENT_ID,
    partyId: PARTY_ID,
    reference: "M/2026/001",
    status: "ACTIVE",
    clientSince: new Date("2026-01-15T00:00:00.000Z"),
    notes: "يفضّل التواصل صباحاً.",
    archivedAt: null,
    displayName: "فاطمة الزهراء العمراني",
    partyType: "PERSON",
    dossiers: [dossier()],
    ...overrides,
  };
}

function buildRouter() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const clientDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients/$id",
    component: ClientDetailPage,
  });
  const clientsIndexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/clients",
    component: () => <div data-testid="clients-list" />,
  });
  const dossierRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers/$id",
    component: () => <div data-testid="dossier-detail" />,
  });
  const partyRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties/$id",
    component: () => <div data-testid="party-detail" />,
  });
  const routeTree = rootRoute.addChildren([
    clientsIndexRoute,
    clientDetailRoute,
    dossierRoute,
    partyRoute,
  ]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [`/clients/${CLIENT_ID}`] }),
  });
}

/** Grants exactly the permissions named, denying every other one. */
function renderPage(permissions: string[] = ["client.view", "party.view"]) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={buildRouter()} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { queryClient };
}

beforeEach(() => {
  mockedGetClient.mockReset();
  mockedCan.mockReset();
  mockedUpdateClient.mockReset();
  mockedArchiveClient.mockReset();
  mockedAttachClientDossier.mockReset();
  mockedUnlinkClientDossier.mockReset();
  // Writers resolve by default; a test that asserts an error overrides its own.
  mockedUpdateClient.mockResolvedValue({ displayName: "فاطمة الزهراء العمراني" } as never);
  mockedArchiveClient.mockResolvedValue(undefined);
  mockedAttachClientDossier.mockResolvedValue({ internalReference: "CIV-2026-0135" } as never);
  mockedUnlinkClientDossier.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without client.view", async () => {
    renderPage([]);
    expect(await screen.findByText(ar["clients.unauthorized"])).toBeInTheDocument();
    expect(mockedGetClient).not.toHaveBeenCalled();
  });
});

describe("loading state", () => {
  it("renders skeletons before the response resolves", async () => {
    mockedGetClient.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findByTestId("client-detail-skeleton")).toBeInTheDocument();
  });
});

describe("successful response", () => {
  it("renders live fields and fetches by the route id", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage();

    expect(await screen.findByText("فاطمة الزهراء العمراني")).toBeInTheDocument();
    expect(mockedGetClient).toHaveBeenCalledWith(CLIENT_ID, expect.anything());
    expect(screen.getByText("M/2026/001")).toBeInTheDocument();
    expect(screen.getByText(ar["client.field.notes"])).toBeInTheDocument();
    expect(screen.getByText("1 ملف")).toBeInTheDocument();
  });

  it("renders no invented contact, language, or balance field", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage();
    await screen.findByText("فاطمة الزهراء العمراني");

    // The endpoint returns none of these, and a client is a relationship rather
    // than a second copy of the party's identity (ADR 0013).
    expect(screen.queryByText("الهاتف")).not.toBeInTheDocument();
    expect(screen.queryByText("البريد الإلكتروني")).not.toBeInTheDocument();
    expect(screen.queryByText("لغة المراسلة")).not.toBeInTheDocument();
    expect(screen.queryByText("الرصيد")).not.toBeInTheDocument();
    expect(screen.queryByText(/MAD/)).not.toBeInTheDocument();
  });

  it("links each dossier by its real UUID and shows the client's role in that file", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage();

    const link = await screen.findByRole("link", { name: /CIV-2026-0135/ });
    expect(link).toHaveAttribute("href", `/dossiers/${DOSSIER_ID}`);
    // Scoped to the row: the dossier's status label ("نشط") is the same word as
    // the client's own status chip in the header, and they are different facts.
    expect(within(link).getByText(ar["party.role.PLAINTIFF"])).toBeInTheDocument();
    expect(within(link).getByText(ar["dossier.stage.PLEADING"])).toBeInTheDocument();
    expect(within(link).getByText(ar["dossier.status.ACTIVE"])).toBeInTheDocument();
  });

  it("counts only the dossiers the API returned, never a fabricated total", async () => {
    // The API omits files this member may not open, so the array IS the honest
    // count and the page must not adjust it.
    mockedGetClient.mockResolvedValue(client({ dossiers: [] }));
    renderPage();

    expect(await screen.findByText(ar["client.noDossiers"])).toBeInTheDocument();
    expect(screen.getByText("0 ملف")).toBeInTheDocument();
  });

  it("links to the party card for identity, and hides it without party.view", async () => {
    mockedGetClient.mockResolvedValue(client());
    const { queryClient } = renderPage(["client.view", "party.view"]);
    const partyLink = await screen.findByRole("link", { name: ar["client.viewParty"] });
    expect(partyLink).toHaveAttribute("href", `/parties/${PARTY_ID}`);

    queryClient.clear();
    cleanup();

    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view"]);
    await screen.findByText("فاطمة الزهراء العمراني");
    expect(screen.queryByRole("link", { name: ar["client.viewParty"] })).not.toBeInTheDocument();
  });

  it("reports an archived client through its status, exactly once", async () => {
    mockedGetClient.mockResolvedValue(
      client({ status: "ARCHIVED", archivedAt: new Date("2026-06-01T00:00:00.000Z") }),
    );
    renderPage();

    await screen.findByText("فاطمة الزهراء العمراني");
    // `archivedAt` and `status = ARCHIVED` are written together under a CHECK
    // constraint, so a second "archived" badge would say the same thing twice.
    expect(screen.getAllByText(ar["client.status.ARCHIVED"])).toHaveLength(1);
  });
});

describe("error states", () => {
  it("treats a 404 as 'not found' and offers the way back", async () => {
    mockedGetClient.mockRejectedValue(
      new ApiError({ status: 404, code: "RESOURCE_NOT_FOUND", detail: "gone" }),
    );
    renderPage();

    expect(await screen.findByText(ar["client.notFound"])).toBeInTheDocument();
    expect(screen.getByRole("link", { name: ar["client.back"] })).toHaveAttribute(
      "href",
      "/clients",
    );
  });

  it("offers a retry for any other failure", async () => {
    mockedGetClient.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL", detail: "boom" }),
    );
    renderPage();

    expect(await screen.findByText(ar["clients.error.load"])).toBeInTheDocument();

    mockedGetClient.mockResolvedValue(client());
    fireEvent.click(screen.getByRole("button", { name: ar["clients.retry"] }));
    expect(await screen.findByText("فاطمة الزهراء العمراني")).toBeInTheDocument();
  });
});

describe("editing the relationship", () => {
  it("hides the edit action without client.update", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view"]);
    await screen.findByText("فاطمة الزهراء العمراني");
    expect(
      screen.queryByRole("button", { name: ar["client.edit.action"] }),
    ).not.toBeInTheDocument();
  });

  it("patches only the relationship fields and reports success", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view", "client.update"]);
    await screen.findByText("فاطمة الزهراء العمراني");

    fireEvent.click(screen.getByRole("button", { name: ar["client.edit.action"] }));
    const dialog = await screen.findByRole("dialog");

    // Change the cabinet's own reference — an identity field like the name is
    // deliberately absent from this form (ADR 0013).
    const reference = within(dialog).getByLabelText(ar["client.field.reference"]);
    fireEvent.change(reference, { target: { value: "M/2026/002" } });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(mockedUpdateClient).toHaveBeenCalledTimes(1));
    const [id, update] = mockedUpdateClient.mock.calls[0];
    expect(id).toBe(CLIENT_ID);
    expect(update).toMatchObject({ reference: "M/2026/002", status: "ACTIVE" });
    // The identity never leaks into a client update.
    expect(update).not.toHaveProperty("displayName");
    expect(update).not.toHaveProperty("partyId");
  });

  it("surfaces a taken reference on the field, not as a toast", async () => {
    mockedGetClient.mockResolvedValue(client());
    mockedUpdateClient.mockRejectedValue(
      new ApiError({ status: 409, code: "CONFLICT", detail: "dup" }),
    );
    renderPage(["client.view", "client.update"]);
    await screen.findByText("فاطمة الزهراء العمراني");

    fireEvent.click(screen.getByRole("button", { name: ar["client.edit.action"] }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    expect(await within(dialog).findByText(ar["client.error.referenceTaken"])).toBeInTheDocument();
  });
});

describe("archiving the client", () => {
  it("hides the archive action without client.archive", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view", "client.update"]);
    await screen.findByText("فاطمة الزهراء العمراني");
    expect(
      screen.queryByRole("button", { name: ar["client.archive.action"] }),
    ).not.toBeInTheDocument();
  });

  it("hides the archive action for an already-archived client", async () => {
    mockedGetClient.mockResolvedValue(client({ status: "ARCHIVED", archivedAt: new Date() }));
    renderPage(["client.view", "client.archive"]);
    await screen.findByText("فاطمة الزهراء العمراني");
    expect(
      screen.queryByRole("button", { name: ar["client.archive.action"] }),
    ).not.toBeInTheDocument();
  });

  it("soft-archives then returns to the list", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view", "client.archive"]);
    await screen.findByText("فاطمة الزهراء العمراني");

    fireEvent.click(screen.getByRole("button", { name: ar["client.archive.action"] }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: ar["client.archive.confirm"] }));

    await waitFor(() => expect(mockedArchiveClient).toHaveBeenCalledWith(CLIENT_ID));
    expect(await screen.findByTestId("clients-list")).toBeInTheDocument();
  });
});

describe("dossier links", () => {
  it("hides attach and unlink controls without client.update", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view"]);
    await screen.findByText("فاطمة الزهراء العمراني");
    expect(
      screen.queryByRole("button", { name: ar["client.dossier.attach.action"] }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: ar["client.dossier.unlink.action"].replace("{ref}", "CIV-2026-0135"),
      }),
    ).not.toBeInTheDocument();
  });

  it("disables attach while the client is archived", async () => {
    mockedGetClient.mockResolvedValue(client({ status: "ARCHIVED", archivedAt: new Date() }));
    renderPage(["client.view", "client.update"]);
    await screen.findByText("فاطمة الزهراء العمراني");
    expect(screen.getByRole("button", { name: ar["client.dossier.attach.action"] })).toBeDisabled();
  });

  it("validates that a dossier is chosen before attaching", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view", "client.update"]);
    await screen.findByText("فاطمة الزهراء العمراني");

    fireEvent.click(screen.getByRole("button", { name: ar["client.dossier.attach.action"] }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: ar["client.dossier.attach.submit"] }),
    );

    // No dossier picked (Radix Select cannot open in jsdom); the form refuses
    // rather than sending an empty link, and never calls the API.
    expect(await within(dialog).findByText(ar["api.error.validation"])).toBeInTheDocument();
    expect(mockedAttachClientDossier).not.toHaveBeenCalled();
  });

  it("unlinks a dossier from its row control", async () => {
    mockedGetClient.mockResolvedValue(client());
    renderPage(["client.view", "client.update"]);
    await screen.findByText("فاطمة الزهراء العمراني");

    fireEvent.click(
      screen.getByRole("button", {
        name: ar["client.dossier.unlink.action"].replace("{ref}", "CIV-2026-0135"),
      }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: ar["client.dossier.unlink.confirm"] }),
    );

    await waitFor(() =>
      expect(mockedUnlinkClientDossier).toHaveBeenCalledWith(CLIENT_ID, DOSSIER_ID),
    );
  });
});
