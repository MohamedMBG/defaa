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
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, getDossier: vi.fn() };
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

// The parties tab renders `CasePartiesPanel`, which runs its own query against
// `GET /dossiers/:id/parties`. Stubbed here so this suite tests the dossier
// detail screen only, not the case-parties panel it embeds.
vi.mock("@/components/case-parties-panel", () => ({
  CasePartiesPanel: () => <div data-testid="case-parties-panel" />,
}));

import { getDossier, type DossierSummary } from "@/lib/api/dossiers";
import { can } from "@/lib/session";
import { DossierPage } from "./dossiers.$id";

const mockedGetDossier = vi.mocked(getDossier);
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

function buildRouter(id = "44444444-4444-4444-8444-444444444444") {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const dossiersListRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers",
    component: () => <div data-testid="dossiers-list" />,
  });
  const dossierDetailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dossiers/$id",
    component: DossierPage,
  });
  const routeTree = rootRoute.addChildren([dossiersListRoute, dossierDetailRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [`/dossiers/${id}`] }),
  });
}

function renderPage(canView = true, permissions: string[] = []) {
  mockedCan.mockImplementation((permission) => {
    if (permission === "dossier.view") return canView;
    return permissions.includes(permission);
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
  mockedGetDossier.mockReset();
  mockedCan.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("authorization gate", () => {
  it("shows an unauthorized message and never fetches without dossier.view", async () => {
    renderPage(false);
    expect(await screen.findByText(ar["api.error.authorizationDenied"])).toBeInTheDocument();
    expect(mockedGetDossier).not.toHaveBeenCalled();
  });
});

describe("successful response", () => {
  it("renders live fields only — real reference, title, and category/stage/status", async () => {
    mockedGetDossier.mockResolvedValue(dossier());
    renderPage();

    expect(await screen.findByText("REF-100")).toBeInTheDocument();
    expect(screen.getByText("نزاع عقاري")).toBeInTheDocument();
    expect(screen.getByText(ar["dossier.category.REAL_ESTATE"])).toBeInTheDocument();
    expect(screen.getAllByText(ar["dossier.stage.PLEADING"]).length).toBeGreaterThan(0);
    expect(screen.getByText(ar["dossier.status.ACTIVE"])).toBeInTheDocument();
  });

  it("shows a lock badge only for a restricted dossier", async () => {
    mockedGetDossier.mockResolvedValue(dossier({ isRestricted: true }));
    renderPage();
    expect(await screen.findByText(ar["dossier.restricted"])).toBeInTheDocument();
  });

  it("does not show the restricted badge for a non-restricted dossier", async () => {
    mockedGetDossier.mockResolvedValue(dossier({ isRestricted: false }));
    renderPage();
    await screen.findByText("REF-100");
    expect(screen.queryByText(ar["dossier.restricted"])).not.toBeInTheDocument();
  });

  it("shows the honest empty state for the not-yet-built timeline, not fabricated history", async () => {
    mockedGetDossier.mockResolvedValue(dossier());
    renderPage();
    await screen.findByText("REF-100");
    expect(screen.getAllByText(ar["dossier.timeline.empty"]).length).toBeGreaterThan(0);
  });
});

describe("editing the dossier from its header", () => {
  it("offers no edit action without dossier.update", async () => {
    mockedGetDossier.mockResolvedValue(dossier());
    renderPage();
    await screen.findByText("REF-100");
    expect(
      screen.queryByRole("button", { name: ar["dossier.edit.action"] }),
    ).not.toBeInTheDocument();
  });

  it("hides the edit action for an archived dossier", async () => {
    mockedGetDossier.mockResolvedValue(dossier({ status: "ARCHIVED" }));
    renderPage(true, ["dossier.update"]);
    await screen.findByText("REF-100");
    expect(
      screen.queryByRole("button", { name: ar["dossier.edit.action"] }),
    ).not.toBeInTheDocument();
  });

  it("opens the edit dialog prefilled with the stored references", async () => {
    mockedGetDossier.mockResolvedValue(dossier({ courtReference: "1201/2026" }));
    renderPage(true, ["dossier.update"]);

    fireEvent.click(await screen.findByRole("button", { name: ar["dossier.edit.action"] }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByLabelText(new RegExp(`^${ar["dossier.edit.field.internalReference"]}`)),
    ).toHaveValue("REF-100");
    expect(within(dialog).getByLabelText(ar["dossier.edit.field.courtReference"])).toHaveValue(
      "1201/2026",
    );
  });
});

describe("not-found and error states", () => {
  it("shows the not-found message and a link back for a 404 RESOURCE_NOT_FOUND response", async () => {
    mockedGetDossier.mockRejectedValue(
      new ApiError({ status: 404, code: "RESOURCE_NOT_FOUND", detail: "no" }),
    );
    renderPage();

    expect(await screen.findByText(ar["dossier.notFound"])).toBeInTheDocument();
    expect(screen.getByRole("link", { name: ar["dossier.back"] })).toBeInTheDocument();
  });

  it("shows a generic load-error message with a retry action for any other failure", async () => {
    mockedGetDossier.mockRejectedValue(
      new ApiError({ status: 500, code: "UNKNOWN", detail: "boom" }),
    );
    renderPage();

    expect(await screen.findByText(ar["dossiers.error.load"])).toBeInTheDocument();

    mockedGetDossier.mockResolvedValue(dossier());
    fireEvent.click(screen.getByRole("button", { name: ar["dossiers.retry"] }));

    expect(await screen.findByText("REF-100")).toBeInTheDocument();
  });
});
