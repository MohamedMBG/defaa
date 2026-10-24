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
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/parties", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/parties")>("@/lib/api/parties");
  return { ...actual, listDossierParties: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { listDossierParties, type DossierCaseParty } from "@/lib/api/parties";
import { can } from "@/lib/session";
import { CasePartiesPanel } from "./case-parties-panel";

const mockedListDossierParties = vi.mocked(listDossierParties);
const mockedCan = vi.mocked(can);

const DOSSIER_ID = "77777777-7777-7777-8777-777777777777";
const PARTY_ID = "88888888-8888-8888-8888-888888888888";
const CASE_PARTY_ID = "99999999-9999-9999-8999-999999999999";

function link(overrides: Partial<DossierCaseParty> = {}): DossierCaseParty {
  return {
    id: CASE_PARTY_ID,
    dossierId: DOSSIER_ID,
    partyId: PARTY_ID,
    role: "PLAINTIFF",
    roleLabel: null,
    isFirmClient: false,
    notes: null,
    displayName: "شركة الأطلس",
    type: "COMPANY",
    ...overrides,
  };
}

function renderPanel(
  canView = true,
  canManage = false,
  history?: ReturnType<typeof createMemoryHistory>,
) {
  mockedCan.mockImplementation((permission) => {
    if (permission === "party.view") return canView;
    if (permission === "party.manage") return canManage;
    return false;
  });

  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const dossierDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers/$id",
    component: () => <CasePartiesPanel dossierId={DOSSIER_ID} />,
  });
  const partyDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/parties/$id",
    component: () => <div data-testid="party-detail" />,
  });
  const routeTree = rootRoute.addChildren([dossierDetailRoute, partyDetailRoute]);
  const router = createRouter({
    routeTree,
    history: history ?? createMemoryHistory({ initialEntries: [`/dossiers/${DOSSIER_ID}`] }),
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
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization", () => {
  it("shows an unauthorized message and never fetches without party.view", async () => {
    renderPanel(false);
    expect(await screen.findByText(ar["caseParties.unauthorized"])).toBeInTheDocument();
    expect(mockedListDossierParties).not.toHaveBeenCalled();
  });

  it("shows the unauthorized message for a 403 AUTHORIZATION_DENIED response", async () => {
    mockedListDossierParties.mockRejectedValue(
      new ApiError({ status: 403, code: "AUTHORIZATION_DENIED", detail: "no" }),
    );
    renderPanel();
    expect(await screen.findByText(ar["caseParties.unauthorized"])).toBeInTheDocument();
  });
});

describe("loading state", () => {
  it("shows a loading skeleton before the response resolves", async () => {
    mockedListDossierParties.mockReturnValue(new Promise(() => {}));
    renderPanel();
    await waitFor(() => {
      expect(document.querySelectorAll('[class*="animate-pulse"]').length).toBeGreaterThan(0);
    });
  });
});

describe("successful response", () => {
  it("requests the real dossier UUID, not an internal reference", async () => {
    mockedListDossierParties.mockResolvedValue([]);
    renderPanel();
    await waitFor(() => {
      expect(mockedListDossierParties).toHaveBeenCalledWith(DOSSIER_ID, expect.anything());
    });
  });

  it("renders the flattened displayName/type/role from the link itself", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel();

    expect(await screen.findByText("شركة الأطلس")).toBeInTheDocument();
    expect(screen.getByText(ar["party.type.COMPANY"])).toBeInTheDocument();
    expect(screen.getByText(ar["party.role.PLAINTIFF"])).toBeInTheDocument();
  });

  it("links the party name to its real UUID detail route", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel();

    const nameLink = await screen.findByRole("link", { name: "شركة الأطلس" });
    expect(nameLink).toHaveAttribute("href", expect.stringContaining(PARTY_ID));
  });
});

describe("empty state", () => {
  it("shows the empty state when the dossier has no parties", async () => {
    mockedListDossierParties.mockResolvedValue([]);
    renderPanel();
    expect(await screen.findByText(ar["caseParties.empty"])).toBeInTheDocument();
  });
});

describe("error and retry", () => {
  it("shows a load-error message with a retry action for a non-authorization failure", async () => {
    mockedListDossierParties.mockRejectedValue(
      new ApiError({ status: 500, code: "UNKNOWN", detail: "boom" }),
    );
    renderPanel();

    expect(await screen.findByText(ar["caseParties.error.load"])).toBeInTheDocument();

    mockedListDossierParties.mockResolvedValue([link()]);
    fireEvent.click(screen.getByRole("button", { name: ar["parties.retry"] }));

    expect(await screen.findByText("شركة الأطلس")).toBeInTheDocument();
  });
});

describe("client and party stay distinct", () => {
  it("never lists موكل المكتب among the parties", async () => {
    mockedListDossierParties.mockResolvedValue([
      link({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", isFirmClient: true }),
    ]);
    renderPanel();

    // The firm's client belongs to DossierClientPanel, so this section is empty.
    expect(await screen.findByText(ar["caseParties.empty"])).toBeInTheDocument();
    expect(screen.queryByText("شركة الأطلس")).not.toBeInTheDocument();
  });

  it("lists only the opposing parties when a dossier holds both", async () => {
    mockedListDossierParties.mockResolvedValue([
      link({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        partyId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        displayName: "شركة الأطلس",
        isFirmClient: true,
        role: "PLAINTIFF",
      }),
      link({ displayName: "محمد العلوي", role: "DEFENDANT", type: "PERSON" }),
    ]);
    renderPanel();

    expect(await screen.findByText("محمد العلوي")).toBeInTheDocument();
    expect(screen.queryByText("شركة الأطلس")).not.toBeInTheDocument();
  });

  it("labels the section الأطراف and never calls these records clients", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel();

    expect(await screen.findByText(ar["caseParties.title"])).toBeInTheDocument();
    expect(ar["caseParties.title"]).toBe("الأطراف");
    // No موكل المكتب badge survives on a party row.
    expect(screen.queryByText(ar["caseParties.firmClient"])).not.toBeInTheDocument();
  });
});

describe("linking a party", () => {
  it("offers ربط طرف بالملف to a member who may manage parties", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel(true, true);

    const addButton = await screen.findByRole("button", { name: ar["caseParties.add"] });
    expect(addButton).toBeEnabled();
    expect(ar["caseParties.add"]).toBe("ربط طرف بالملف");
  });

  it("hides the link control from a member without party.manage", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel(true, false);

    await screen.findByText("شركة الأطلس");
    expect(screen.queryByRole("button", { name: ar["caseParties.add"] })).not.toBeInTheDocument();
  });
});

describe("managing existing case parties", () => {
  it("offers edit and unlink actions when caller has party.manage", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel(true, true);

    expect(
      await screen.findByRole("button", { name: ar["caseParties.dialog.edit"] }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: ar["caseParties.remove"] })).toBeInTheDocument();
  });

  it("hides edit and unlink actions when caller lacks party.manage", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel(true, false);

    await screen.findByText("شركة الأطلس");
    expect(
      screen.queryByRole("button", { name: ar["caseParties.dialog.edit"] }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: ar["caseParties.remove"] }),
    ).not.toBeInTheDocument();
  });

  it("opens unlink dialog with clear explanation that party record is kept", async () => {
    mockedListDossierParties.mockResolvedValue([link()]);
    renderPanel(true, true);

    const unlinkBtn = await screen.findByRole("button", { name: ar["caseParties.remove"] });
    fireEvent.click(unlinkBtn);

    expect(await screen.findByText(ar["caseParties.remove.title"])).toBeInTheDocument();
    expect(screen.getByText(ar["caseParties.remove.desc"])).toBeInTheDocument();
  });
});
