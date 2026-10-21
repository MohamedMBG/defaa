// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FunctionalPermission } from "@defaa/contracts";

import { ar, I18nProvider } from "@/lib/i18n";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

vi.mock("@/lib/api/reports", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/reports")>("@/lib/api/reports");
  return { ...actual, getReportsOverview: vi.fn() };
});

vi.mock("@/components/app-layout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ identity: { membership: { id: "membership-1" } } }),
}));

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { getReportsOverview, type ReportsOverview } from "@/lib/api/reports";
import { can } from "@/lib/session";
import { ReportsPage } from "./reports";

const mockedGetReportsOverview = vi.mocked(getReportsOverview);
const mockedCan = vi.mocked(can);

const overview: ReportsOverview = {
  dossiers: {
    total: 2,
    byCategory: [{ category: "CIVIL", count: 2 }],
    byCity: [
      { city: "الرباط", count: 1 },
      { city: null, count: 1 },
    ],
    cityLimit: 20,
  },
  clients: { total: 1, byType: [{ type: "COMPANY", count: 1 }] },
};

function renderPage(
  permissions: FunctionalPermission[] = ["report.view", "dossier.view", "client.view"],
) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <ReportsPage />
      </QueryClientProvider>
    </I18nProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("reports", () => {
  it("shows dossier category, city, and client type breakdowns in Arabic", async () => {
    mockedGetReportsOverview.mockResolvedValue(overview);
    renderPage();

    expect(await screen.findAllByText(ar["reports.dossiers.byCategory"])).not.toHaveLength(0);
    expect(screen.getAllByText(ar["dossier.category.CIVIL"])).not.toHaveLength(0);
    expect(screen.getAllByText("الرباط")).not.toHaveLength(0);
    expect(screen.getByText(ar["reports.dossiers.cityMissing"])).toBeInTheDocument();
    expect(screen.getAllByText(ar["party.type.COMPANY"])).not.toHaveLength(0);
    const leadingCategory = screen.getByRole("region", {
      name: `${ar["reports.dossiers.byCategory"]}، ${ar["dossier.category.CIVIL"]}`,
    });
    const leadingCity = screen.getByRole("region", {
      name: `${ar["reports.dossiers.byCity"]}، الرباط`,
    });
    const leadingClientType = screen.getByRole("region", {
      name: `${ar["reports.clients.byType"]}، ${ar["party.type.COMPANY"]}`,
    });
    expect(leadingCategory).toHaveTextContent(
      new Intl.NumberFormat("ar-MA", { style: "percent", maximumFractionDigits: 0 }).format(1),
    );
    expect(leadingCity).toHaveTextContent("الرباط");
    expect(leadingCity).toHaveTextContent(
      new Intl.NumberFormat("ar-MA", { style: "percent", maximumFractionDigits: 0 }).format(0.5),
    );
    expect(leadingClientType).toHaveTextContent(
      new Intl.NumberFormat("ar-MA", { style: "percent", maximumFractionDigits: 0 }).format(1),
    );
    expect(mockedGetReportsOverview).toHaveBeenCalledOnce();
  });

  it("hides every section without its underlying data permission", async () => {
    mockedGetReportsOverview.mockResolvedValue({ dossiers: null, clients: null });
    renderPage(["report.view"]);

    expect(await screen.findByText(ar["reports.noSections"])).toBeInTheDocument();
    expect(screen.queryByText(ar["reports.dossiers.byCategory"])).not.toBeInTheDocument();
    expect(screen.queryByText(ar["reports.clients.byType"])).not.toBeInTheDocument();
  });

  it("shows only insight sections covered by the viewer's data permissions", async () => {
    mockedGetReportsOverview.mockResolvedValue(overview);
    renderPage(["report.view", "dossier.view"]);

    expect(await screen.findAllByText(ar["dossier.category.CIVIL"])).not.toHaveLength(0);
    expect(
      screen.queryByRole("region", { name: ar["reports.clients.byType"] }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(ar["party.type.COMPANY"])).not.toBeInTheDocument();
  });

  it("does not request reports without report.view", async () => {
    renderPage([]);

    expect(await screen.findByText(ar["reports.unauthorized"])).toBeInTheDocument();
    expect(mockedGetReportsOverview).not.toHaveBeenCalled();
  });

  it("queries the selected date range and prevents a reversed range", async () => {
    mockedGetReportsOverview.mockResolvedValue(overview);
    renderPage();
    await screen.findAllByText(ar["reports.dossiers.byCategory"]);

    fireEvent.change(screen.getByLabelText(ar["reports.period.from"]), {
      target: { value: "2026-03-01" },
    });
    fireEvent.change(screen.getByLabelText(ar["reports.period.to"]), {
      target: { value: "2026-03-31" },
    });
    await waitFor(() =>
      expect(mockedGetReportsOverview).toHaveBeenLastCalledWith(
        { from: "2026-03-01", to: "2026-03-31" },
        expect.anything(),
      ),
    );

    const callCount = mockedGetReportsOverview.mock.calls.length;
    fireEvent.change(screen.getByLabelText(ar["reports.period.to"]), {
      target: { value: "2026-02-01" },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(ar["reports.period.invalid"]);
    expect(mockedGetReportsOverview).toHaveBeenCalledTimes(callCount);

    fireEvent.click(screen.getByRole("button", { name: ar["reports.period.clear"] }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
