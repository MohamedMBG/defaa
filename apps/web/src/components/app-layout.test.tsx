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

import { ar, I18nProvider } from "@/lib/i18n";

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

vi.mock("@/components/license-panel", () => ({ LicenseBanner: () => null }));

// The create dialogs have their own suites; here only "which one opened" matters.
vi.mock("@/components/new-client-dialog", () => ({
  NewClientDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" data-testid="new-client-dialog" /> : null,
}));
vi.mock("@/components/new-party-dialog", () => ({
  NewPartyDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" data-testid="new-party-dialog" /> : null,
}));
vi.mock("@/components/new-dossier-dialog", () => ({
  NewDossierDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" data-testid="new-dossier-dialog" /> : null,
}));

import { can } from "@/lib/session";
import { AppLayout } from "./app-layout";

const mockedCan = vi.mocked(can);

function renderAt(path: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const page = (to: string) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: to,
      component: () => (
        <AppLayout>
          <div data-testid="page">{to}</div>
        </AppLayout>
      ),
    });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      page("/"),
      page("/clients"),
      page("/dossiers"),
      page("/reports"),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return router;
}

function grant(...permissions: string[]) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
}

beforeEach(() => mockedCan.mockReset());
afterEach(() => cleanup());

describe("sidebar quick-create button", () => {
  it("shows the green + only on the active section and opens its dialog without navigating", async () => {
    grant("client.view", "client.create", "party.manage", "dossier.create");
    const router = renderAt("/clients");

    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    const button = within(nav).getByRole("button", { name: ar["nav.quickCreate.client"] });
    expect(button).toHaveClass("bg-success");
    // Only the active section carries it, even though dossier.create is held too.
    expect(
      within(nav).queryByRole("button", { name: ar["nav.quickCreate.dossier"] }),
    ).not.toBeInTheDocument();
    // A sibling of the link, never nested inside the anchor.
    expect(button.closest("a")).toBeNull();

    fireEvent.click(button);
    expect(await screen.findByTestId("new-party-dialog")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/clients");
  });

  it("opens the dossier creation flow when the dossiers section is active", async () => {
    grant("dossier.create");
    renderAt("/dossiers");

    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    fireEvent.click(within(nav).getByRole("button", { name: ar["nav.quickCreate.dossier"] }));
    expect(await screen.findByTestId("new-dossier-dialog")).toBeInTheDocument();
  });

  it("is hidden when the member lacks the section's create permission", async () => {
    grant("client.view");
    renderAt("/clients");

    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    expect(within(nav).queryByTestId("sidebar-quick-create")).not.toBeInTheDocument();
  });

  it("hides client creation when no readable or writable party can be selected", async () => {
    grant("client.view", "client.create");
    renderAt("/clients");

    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    expect(within(nav).queryByTestId("sidebar-quick-create")).not.toBeInTheDocument();
  });

  it("is hidden on a section without a create flow", async () => {
    grant("client.create", "dossier.create");
    renderAt("/");

    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    expect(within(nav).queryByTestId("sidebar-quick-create")).not.toBeInTheDocument();
  });

  it("places reports under dossiers without showing the dossier create action", async () => {
    grant("report.view", "dossier.create");
    renderAt("/reports");

    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    const dossier = within(nav).getByRole("link", { name: ar["nav.dossiers"] });
    const reports = within(nav).getByRole("link", { name: ar["nav.reports"] });
    expect(dossier.parentElement).toContainElement(reports);
    expect(
      within(nav).queryByRole("button", { name: ar["nav.quickCreate.dossier"] }),
    ).not.toBeInTheDocument();
  });

  it("hides the reports link without report.view", async () => {
    grant("dossier.view");
    renderAt("/dossiers");
    const nav = await screen.findByRole("navigation", { name: ar["nav.primary"] });
    expect(within(nav).queryByRole("link", { name: ar["nav.reports"] })).not.toBeInTheDocument();
  });
});
