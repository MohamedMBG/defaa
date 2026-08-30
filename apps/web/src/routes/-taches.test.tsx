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

import { I18nProvider, ar } from "@/lib/i18n";

vi.mock("@/lib/api/tasks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/tasks")>("@/lib/api/tasks");
  return { ...actual, listTasks: vi.fn(), completeTask: vi.fn() };
});

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, listDossiers: vi.fn() };
});

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({
    status: "authenticated",
    identity: {
      user: { id: "10000000-0000-4000-8000-000000000001", displayName: "محام اختباري" },
      cabinet: { id: "20000000-0000-4000-8000-000000000002", name: "مكتب اختباري" },
      membership: {
        id: "30000000-0000-4000-8000-000000000003",
        status: "ACTIVE",
        rolePreset: "LAWYER",
        accessMode: "ALL_EXCEPT_DENIED",
        language: "ar",
        permissions: [],
      },
    },
    logout: vi.fn(),
    isLoggingOut: false,
  }),
}));

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { listDossiers } from "@/lib/api/dossiers";
import { completeTask, listTasks } from "@/lib/api/tasks";
import { can } from "@/lib/session";
import { Route as TaskFileRoute } from "./taches";

const mockedCan = vi.mocked(can);
const mockedListTasks = vi.mocked(listTasks);
const mockedCompleteTask = vi.mocked(completeTask);
const mockedListDossiers = vi.mocked(listDossiers);

const TASK = {
  id: "40000000-0000-4000-8000-000000000004",
  dossierId: "50000000-0000-4000-8000-000000000005",
  title: "إعداد المذكرة الجوابية",
  description: null,
  priority: "HIGH" as const,
  dueAt: new Date("2020-01-01T10:00:00.000Z"),
  status: "PENDING" as const,
  assignedMembershipId: null,
  completedAt: null,
  cancelledAt: null,
  cancelReason: null,
  createdAt: new Date("2020-01-01T08:00:00.000Z"),
  updatedAt: new Date("2020-01-01T08:00:00.000Z"),
};

async function renderPage(permissions: string[]) {
  mockedCan.mockImplementation((permission) => permissions.includes(permission));
  const root = createRootRoute({ component: () => <Outlet /> });
  const tasksRoute = createRoute({
    getParentRoute: () => root,
    path: "/taches",
    component: TaskFileRoute.options.component!,
  });
  const dossierRoute = createRoute({
    getParentRoute: () => root,
    path: "/dossiers/$id",
    component: () => <div />,
  });
  const router = createRouter({
    routeTree: root.addChildren([tasksRoute, dossierRoute]),
    history: createMemoryHistory({ initialEntries: ["/taches"] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedCan.mockReset();
  mockedListTasks.mockReset();
  mockedCompleteTask.mockReset();
  mockedListDossiers.mockReset();
  mockedListTasks.mockResolvedValue({ items: [TASK], total: 1, page: 1, pageSize: 25 });
  mockedCompleteTask.mockResolvedValue({
    ...TASK,
    status: "COMPLETED",
    completedAt: new Date(),
  });
  mockedListDossiers.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
  vi.stubGlobal("scrollTo", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("task page authorization and lifecycle", () => {
  it("does not query or render tasks without task.view", async () => {
    await renderPage([]);
    expect(await screen.findByText(ar["tasks.denied"])).toBeInTheDocument();
    expect(mockedListTasks).not.toHaveBeenCalled();
  });

  it("renders only API tasks and hides creation without task.manage", async () => {
    await renderPage(["task.view"]);
    expect(await screen.findByText(TASK.title)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: ar["tasks.create.title"] }),
    ).not.toBeInTheDocument();
  });

  it("persists completion only when task.complete is held", async () => {
    await renderPage(["task.view", "task.complete"]);
    fireEvent.click(
      await screen.findByRole("checkbox", {
        name: ar["tasks.complete"].replace("{title}", TASK.title),
      }),
    );
    await waitFor(() => expect(mockedCompleteTask).toHaveBeenCalledWith(TASK.id));
  });

  it("shows the creation action with task.manage", async () => {
    await renderPage(["task.view", "task.manage"]);
    expect(
      await screen.findByRole("button", { name: ar["tasks.create.title"] }),
    ).toBeInTheDocument();
  });
});
