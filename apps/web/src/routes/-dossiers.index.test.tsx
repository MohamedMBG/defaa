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
import { DOSSIER_CATEGORIES, DOSSIER_STAGES, DOSSIER_STATUSES } from "@defaa/contracts";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, listDossiers: vi.fn(), archiveDossier: vi.fn(), updateDossier: vi.fn() };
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

import {
  archiveDossier,
  listDossiers,
  updateDossier,
  type DossierPage,
  type DossierSummary,
} from "@/lib/api/dossiers";
import { can } from "@/lib/session";
import { DossiersPage } from "./dossiers.index";

const mockedListDossiers = vi.mocked(listDossiers);
const mockedArchiveDossier = vi.mocked(archiveDossier);
const mockedUpdateDossier = vi.mocked(updateDossier);
const mockedCan = vi.mocked(can);

function dossier(overrides: Partial<DossierSummary> = {}): DossierSummary {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    internalReference: "REF-100",
    courtReference: null,
    title: "نزاع عقاري",
    category: "REAL_ESTATE",
    stage: "PLEADING",
    status: "ACTIVE",
    court: "المحكمة الابتدائية بالرباط",
    city: "الرباط",
    chamber: null,
    openedAt: new Date("2026-01-15T00:00:00.000Z"),
    nextActionText: "إيداع مذكرة جوابية",
    nextActionAt: new Date("2026-02-01T00:00:00.000Z"),
    isRestricted: false,
    notes: null,
    ...overrides,
  };
}

function page(overrides: Partial<DossierPage> = {}): DossierPage {
  return { items: [dossier()], total: 1, page: 1, pageSize: 25, ...overrides };
}

function buildRouter() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const dossiersIndexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers",
    component: DossiersPage,
  });
  const dossierDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers/$id",
    component: () => <div data-testid="dossier-detail" />,
  });
  const routeTree = rootRoute.addChildren([dossiersIndexRoute, dossierDetailRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/dossiers"] }),
  });
}

function renderPage(canView = true, permissions: string[] = []) {
  mockedCan.mockImplementation((permission) =>
    permission === "dossier.view" ? canView : permissions.includes(permission),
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
  mockedListDossiers.mockReset();
  mockedArchiveDossier.mockReset();
  mockedUpdateDossier.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without dossier.view", async () => {
    renderPage(false);
    expect(await screen.findByText(ar["dossiers.unauthorized"])).toBeInTheDocument();
    expect(mockedListDossiers).not.toHaveBeenCalled();
  });
});

describe("loading state", () => {
  it("shows a skeleton before the first response resolves", async () => {
    mockedListDossiers.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findAllByTestId("dossier-row-skeleton")).toHaveLength(5);
  });
});

describe("successful response", () => {
  it("renders live fields only — real UUID link and internal reference", async () => {
    mockedListDossiers.mockResolvedValue(page());
    renderPage();

    const link = await screen.findByRole("link", { name: /REF-100/ });
    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining("44444444-4444-4444-8444-444444444444"),
    );
    expect(screen.getByText("نزاع عقاري")).toBeInTheDocument();
  });

  it("renders the Arabic label for every real dossier status", async () => {
    for (const status of DOSSIER_STATUSES) {
      mockedListDossiers.mockReset();
      mockedListDossiers.mockResolvedValue(
        page({ items: [dossier({ status, id: `id-${status}` })] }),
      );
      renderPage();
      expect(await screen.findByText(ar[`dossier.status.${status}`]!)).toBeInTheDocument();
      cleanup();
    }
  });

  it("renders the Arabic label for every real dossier category", async () => {
    for (const category of DOSSIER_CATEGORIES) {
      mockedListDossiers.mockReset();
      mockedListDossiers.mockResolvedValue(
        page({ items: [dossier({ category, id: `id-${category}` })] }),
      );
      renderPage();
      expect(await screen.findByText(ar[`dossier.category.${category}`]!)).toBeInTheDocument();
      cleanup();
    }
  });

  it("renders the Arabic label for every real dossier stage", async () => {
    for (const stage of DOSSIER_STAGES) {
      mockedListDossiers.mockReset();
      mockedListDossiers.mockResolvedValue(
        page({ items: [dossier({ stage, id: `id-${stage}` })] }),
      );
      renderPage();
      expect(await screen.findByText(ar[`dossier.stage.${stage}`]!)).toBeInTheDocument();
      cleanup();
    }
  });

  it("shows a lock icon for restricted dossiers only", async () => {
    mockedListDossiers.mockResolvedValue(page({ items: [dossier({ isRestricted: true })] }));
    renderPage();
    expect(await screen.findByLabelText(ar["dossier.restricted"])).toBeInTheDocument();
  });
});

describe("empty and no-results states", () => {
  it("shows the empty state when there are no dossiers at all", async () => {
    mockedListDossiers.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    expect(await screen.findByText(ar["dossiers.empty"])).toBeInTheDocument();
  });

  it("shows a distinct no-results state when a search returns nothing", async () => {
    mockedListDossiers.mockResolvedValue(page({ items: [], total: 0 }));
    renderPage();
    await screen.findByText(ar["dossiers.empty"]);

    mockedListDossiers.mockResolvedValue(page({ items: [], total: 0 }));
    const input = screen.getByPlaceholderText(ar["dossiers.search"]);
    fireEvent.change(input, { target: { value: "لا يوجد" } });
    await waitForDebounce();

    expect(await screen.findByText(ar["dossiers.empty.search"])).toBeInTheDocument();
    expect(screen.queryByText(ar["dossiers.empty"])).not.toBeInTheDocument();
  });
});

describe("error and retry", () => {
  it("shows a generic load-error message with a retry action", async () => {
    mockedListDossiers.mockRejectedValue(
      new ApiError({ status: 500, code: "UNKNOWN", detail: "boom" }),
    );
    renderPage();

    expect(await screen.findByText(ar["dossiers.error.load"])).toBeInTheDocument();

    mockedListDossiers.mockResolvedValue(page());
    fireEvent.click(screen.getByRole("button", { name: ar["dossiers.retry"] }));

    expect(await screen.findByText("نزاع عقاري")).toBeInTheDocument();
  });

  it("shows the authorization-denied message for a 403 AUTHORIZATION_DENIED response", async () => {
    mockedListDossiers.mockRejectedValue(
      new ApiError({ status: 403, code: "AUTHORIZATION_DENIED", detail: "no" }),
    );
    renderPage();

    expect(await screen.findByText(ar["api.error.authorizationDenied"])).toBeInTheDocument();
  });
});

describe("search resets pagination to page 1", () => {
  it("requests page 1 again after typing a search, even if a later page was open", async () => {
    mockedListDossiers.mockResolvedValue(page({ total: 60, pageSize: 25, page: 1 }));
    renderPage();
    await screen.findByText("نزاع عقاري");

    mockedListDossiers.mockResolvedValue(page({ total: 60, pageSize: 25, page: 2 }));
    fireEvent.click(screen.getByRole("button", { name: ar["dossiers.next"] }));

    await waitFor(() => {
      const lastCall = mockedListDossiers.mock.calls.at(-1)!;
      expect(lastCall[0].page).toBe(2);
    });

    mockedListDossiers.mockResolvedValue(page({ items: [], total: 0, page: 1 }));
    const input = screen.getByPlaceholderText(ar["dossiers.search"]);
    fireEvent.change(input, { target: { value: "بحث" } });
    await waitForDebounce();

    await waitFor(() => {
      const lastCall = mockedListDossiers.mock.calls.at(-1)!;
      expect(lastCall[0].page).toBe(1);
      expect(lastCall[0].search).toBe("بحث");
    });
  });
});

describe("archiving a dossier", () => {
  it("offers no archive control without dossier.archive", async () => {
    mockedListDossiers.mockResolvedValue(page());
    renderPage();

    expect(await screen.findByText("REF-100")).toBeInTheDocument();
    expect(
      screen.queryByLabelText(ar["dossier.archive.action.row"].replace("{ref}", "REF-100")),
    ).not.toBeInTheDocument();
  });

  it("archives the dossier the row belongs to and refreshes the list", async () => {
    mockedListDossiers.mockResolvedValue(page());
    mockedArchiveDossier.mockResolvedValue(undefined);
    const { queryClient } = renderPage(true, ["dossier.archive"]);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    fireEvent.click(
      await screen.findByLabelText(ar["dossier.archive.action.row"].replace("{ref}", "REF-100")),
    );
    fireEvent.click(await screen.findByRole("button", { name: ar["dossier.archive.confirm"] }));

    await waitFor(() =>
      expect(mockedArchiveDossier).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444"),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["dossiers"] }));
  });

  it("archives nothing until the confirmation is accepted", async () => {
    mockedListDossiers.mockResolvedValue(page());
    renderPage(true, ["dossier.archive"]);

    fireEvent.click(
      await screen.findByLabelText(ar["dossier.archive.action.row"].replace("{ref}", "REF-100")),
    );
    expect(await screen.findByText(ar["dossier.archive.title"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: ar["common.cancel"] }));

    expect(mockedArchiveDossier).not.toHaveBeenCalled();
  });

  it("hides the control for an already archived dossier", async () => {
    mockedListDossiers.mockResolvedValue(page({ items: [dossier({ status: "ARCHIVED" })] }));
    renderPage(true, ["dossier.archive"]);

    expect(await screen.findByText("REF-100")).toBeInTheDocument();
    expect(
      screen.queryByLabelText(ar["dossier.archive.action.row"].replace("{ref}", "REF-100")),
    ).not.toBeInTheDocument();
  });
});

describe("editing a dossier from the list", () => {
  const editLabel = ar["dossier.edit.action.row"].replace("{ref}", "REF-100");

  it("offers no edit control without dossier.update", async () => {
    mockedListDossiers.mockResolvedValue(page());
    renderPage();

    expect(await screen.findByText("REF-100")).toBeInTheDocument();
    expect(screen.queryByLabelText(editLabel)).not.toBeInTheDocument();
  });

  it("hides the edit control for an archived dossier", async () => {
    mockedListDossiers.mockResolvedValue(page({ items: [dossier({ status: "ARCHIVED" })] }));
    renderPage(true, ["dossier.update"]);

    expect(await screen.findByText("REF-100")).toBeInTheDocument();
    expect(screen.queryByLabelText(editLabel)).not.toBeInTheDocument();
  });

  it("opens the edit dialog in place, without opening the dossier, and saves the change", async () => {
    mockedListDossiers.mockResolvedValue(page());
    mockedUpdateDossier.mockResolvedValue(dossier({ internalReference: "REF-200" }));
    const { queryClient } = renderPage(true, ["dossier.update"]);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");

    fireEvent.click(await screen.findByLabelText(editLabel));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(ar["dossier.edit.title"])).toBeInTheDocument();
    // Still on the list: the row's link was not followed.
    expect(screen.queryByTestId("dossier-detail")).not.toBeInTheDocument();

    fireEvent.change(
      within(dialog).getByLabelText(new RegExp(`^${ar["dossier.edit.field.internalReference"]}`)),
      { target: { value: "REF-200" } },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    await waitFor(() =>
      expect(mockedUpdateDossier).toHaveBeenCalledWith("44444444-4444-4444-8444-444444444444", {
        internalReference: "REF-200",
      }),
    );
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["dossiers"] }));
    expect(screen.queryByTestId("dossier-detail")).not.toBeInTheDocument();
  });
});
