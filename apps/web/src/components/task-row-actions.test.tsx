// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

// Radix measures its trigger; jsdom ships no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("@/lib/api/tasks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/tasks")>("@/lib/api/tasks");
  return { ...actual, cancelTask: vi.fn(), reopenTask: vi.fn(), updateTask: vi.fn() };
});

vi.mock("@/lib/api/team", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/team")>("@/lib/api/team");
  return { ...actual, listMemberships: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import { cancelTask, reopenTask, updateTask, type TaskSummary } from "@/lib/api/tasks";
import { listMemberships } from "@/lib/api/team";
import { can } from "@/lib/session";
import { TaskRowActions } from "./task-row-actions";

const mockedCancel = vi.mocked(cancelTask);
const mockedReopen = vi.mocked(reopenTask);
const mockedUpdate = vi.mocked(updateTask);
const mockedCan = vi.mocked(can);

const TASK_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DOSSIER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** A mandatory field's label also carries the red star and the screen-reader «إلزامي». */
const requiredLabel = (label: string) => `${label}* (${ar["common.required"]})`;

function task(overrides: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id: TASK_ID,
    dossierId: DOSSIER_ID,
    title: "مراجعة المذكرة الجوابية",
    description: null,
    priority: "HIGH",
    dueAt: new Date("2026-09-15T11:00:00.000Z"),
    status: "PENDING",
    assignedMembershipId: null,
    completedAt: null,
    cancelledAt: null,
    cancelReason: null,
    createdAt: new Date("2026-08-01T09:00:00.000Z"),
    updatedAt: new Date("2026-08-01T09:00:00.000Z"),
    ...overrides,
  };
}

function renderActions(value = task()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <TaskRowActions task={value} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedCancel.mockReset();
  mockedReopen.mockReset();
  mockedUpdate.mockReset();
  mockedCan.mockReset();
  mockedCan.mockReturnValue(true);
  vi.mocked(listMemberships).mockResolvedValue([]);
});

afterEach(cleanup);

describe("TaskRowActions", () => {
  it("renders nothing for a member who may not manage tasks", () => {
    mockedCan.mockReturnValue(false);
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <TaskRowActions task={task()} />
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("offers edit and cancel on a pending task, and no reopen", () => {
    renderActions();

    expect(screen.getByRole("button", { name: ar["common.edit"] })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: ar["tasks.action.cancel"] })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: ar["tasks.action.reopen"] }),
    ).not.toBeInTheDocument();
  });

  it("offers only reopen on a completed task", () => {
    renderActions(task({ status: "COMPLETED", completedAt: new Date() }));

    expect(screen.getByRole("button", { name: ar["tasks.action.reopen"] })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: ar["common.edit"] })).not.toBeInTheDocument();
  });

  it("offers nothing at all on a cancelled task", () => {
    renderActions(
      task({ status: "CANCELLED", cancelledAt: new Date(), cancelReason: "لم تعد لازمة" }),
    );

    expect(screen.queryByRole("button", { name: ar["common.edit"] })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: ar["tasks.action.reopen"] }),
    ).not.toBeInTheDocument();
  });

  it("requires a reason of at least three characters before cancelling", async () => {
    mockedCancel.mockResolvedValue(task({ status: "CANCELLED" }));
    renderActions();

    fireEvent.click(screen.getByRole("button", { name: ar["tasks.action.cancel"] }));
    const confirm = screen.getByRole("button", { name: ar["common.confirm"] });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText(ar["tasks.field.reason"]), {
      target: { value: "لم" },
    });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText(ar["tasks.field.reason"]), {
      target: { value: "تكفّل بها زميل آخر" },
    });
    fireEvent.click(confirm);

    await waitFor(() => expect(mockedCancel).toHaveBeenCalledTimes(1));
    expect(mockedCancel.mock.calls[0]![0]).toBe(TASK_ID);
    expect(mockedCancel.mock.calls[0]![1]).toEqual({ reason: "تكفّل بها زميل آخر" });
  });

  it("reopens a completed task with its reason", async () => {
    mockedReopen.mockResolvedValue(task());
    renderActions(task({ status: "COMPLETED", completedAt: new Date() }));

    fireEvent.click(screen.getByRole("button", { name: ar["tasks.action.reopen"] }));
    fireEvent.change(screen.getByLabelText(ar["tasks.field.reason"]), {
      target: { value: "المذكرة تحتاج مراجعة ثانية" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["common.confirm"] }));

    await waitFor(() => expect(mockedReopen).toHaveBeenCalledTimes(1));
    expect(mockedReopen.mock.calls[0]![1]).toEqual({ reason: "المذكرة تحتاج مراجعة ثانية" });
  });

  it("patches the task itself without touching its state", async () => {
    mockedUpdate.mockResolvedValue(task({ title: "مراجعة المذكرة قبل الإيداع" }));
    renderActions();

    fireEvent.click(screen.getByRole("button", { name: ar["common.edit"] }));
    fireEvent.change(screen.getByLabelText(requiredLabel(ar["tasks.field.title"])), {
      target: { value: "مراجعة المذكرة قبل الإيداع" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    const update = mockedUpdate.mock.calls[0]![1];
    expect(update.title).toBe("مراجعة المذكرة قبل الإيداع");
    expect(update).not.toHaveProperty("status");
    // The task was team-owned; that stays an explicit null rather than an
    // omitted field.
    expect(update.assignedMembershipId).toBeNull();
  });
});
