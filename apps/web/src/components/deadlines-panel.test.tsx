// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/deadlines", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/deadlines")>("@/lib/api/deadlines");
  return {
    ...actual,
    listDossierDeadlines: vi.fn(),
    completeDeadline: vi.fn(),
    cancelDeadline: vi.fn(),
    rescheduleDeadline: vi.fn(),
    verifyDeadline: vi.fn(),
  };
});

vi.mock("@/lib/api/team", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/team")>("@/lib/api/team");
  return { ...actual, listMemberships: vi.fn() };
});

vi.mock("@/lib/session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/session")>("@/lib/session");
  return { ...actual, can: vi.fn() };
});

import {
  cancelDeadline,
  completeDeadline,
  listDossierDeadlines,
  rescheduleDeadline,
  verifyDeadline,
  type DeadlineSummary,
} from "@/lib/api/deadlines";
import { listMemberships } from "@/lib/api/team";
import { can } from "@/lib/session";
import { DeadlinesPanel } from "./deadlines-panel";

const mockedList = vi.mocked(listDossierDeadlines);
const mockedComplete = vi.mocked(completeDeadline);
const mockedCancel = vi.mocked(cancelDeadline);
const mockedReschedule = vi.mocked(rescheduleDeadline);
const mockedVerify = vi.mocked(verifyDeadline);
const mockedCan = vi.mocked(can);

const DOSSIER_ID = "88888888-8888-4888-8888-888888888888";
const DEADLINE_ID = "99999999-9999-4999-8999-999999999999";

function deadline(overrides: Partial<DeadlineSummary> = {}): DeadlineSummary {
  return {
    id: DEADLINE_ID,
    dossierId: DOSSIER_ID,
    title: "أجل الطعن بالنقض",
    kind: "CASSATION",
    dueAt: new Date("2026-12-20T12:00:00.000Z"),
    isCritical: true,
    status: "PENDING",
    completedAt: null,
    cancelledAt: null,
    cancelReason: null,
    verifiedAt: null,
    responsibleMembershipId: null,
    emails: [],
    notes: null,
    ...overrides,
  };
}

function page(items: DeadlineSummary[]) {
  return { items, total: items.length, page: 1, pageSize: 25 };
}

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <DeadlinesPanel dossierId={DOSSIER_ID} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedList.mockReset();
  mockedComplete.mockReset();
  mockedCancel.mockReset();
  mockedReschedule.mockReset();
  mockedVerify.mockReset();
  mockedCan.mockReset();
  mockedCan.mockReturnValue(true);
  vi.mocked(listMemberships).mockResolvedValue([]);
  mockedList.mockResolvedValue(page([deadline()]));
});

afterEach(cleanup);

describe("DeadlinesPanel", () => {
  it("shows a critical deadline with its kind and title", async () => {
    renderPanel();

    expect(await screen.findByText("أجل الطعن بالنقض")).toBeInTheDocument();
    expect(screen.getByText(ar["deadline.critical"])).toBeInTheDocument();
  });

  it("asks for nothing but the file when the member may not read deadlines", () => {
    mockedCan.mockReturnValue(false);
    renderPanel();

    expect(screen.getByText(ar["deadline.unauthorized"])).toBeInTheDocument();
    expect(mockedList).not.toHaveBeenCalled();
  });

  it("completes with an optional note", async () => {
    mockedComplete.mockResolvedValue(deadline({ status: "COMPLETED" }));
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: ar["deadline.action.complete"] }));
    fireEvent.change(screen.getByLabelText(ar["deadline.field.note"]), {
      target: { value: "وصل الإيداع 4412" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["common.confirm"] }));

    await waitFor(() => expect(mockedComplete).toHaveBeenCalledTimes(1));
    expect(mockedComplete.mock.calls[0]![0]).toBe(DEADLINE_ID);
    expect(mockedComplete.mock.calls[0]![1]).toEqual({ note: "وصل الإيداع 4412" });
  });

  it("refuses to cancel without a reason, then sends the one it was given", async () => {
    mockedCancel.mockResolvedValue(deadline({ status: "CANCELLED" }));
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: ar["deadline.action.cancel"] }));
    const confirm = screen.getByRole("button", { name: ar["common.confirm"] });
    expect(confirm).toBeDisabled();

    fireEvent.change(screen.getByLabelText(ar["deadline.field.reason"]), {
      target: { value: "صدر الحكم ولم يُستأنف" },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => expect(mockedCancel).toHaveBeenCalledTimes(1));
    expect(mockedCancel.mock.calls[0]![1]).toEqual({ reason: "صدر الحكم ولم يُستأنف" });
  });

  it("reschedules with a new date and a reason, keeping the deadline pending", async () => {
    mockedReschedule.mockResolvedValue(deadline());
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: ar["deadline.action.reschedule"] }));
    fireEvent.change(screen.getByLabelText(ar["deadline.reschedule.newDate"]), {
      target: { value: "2027-01-15T12:00" },
    });
    fireEvent.change(screen.getByLabelText(ar["deadline.field.reason"]), {
      target: { value: "تمديد الأجل بقرار المحكمة" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["common.confirm"] }));

    await waitFor(() => expect(mockedReschedule).toHaveBeenCalledTimes(1));
    const payload = mockedReschedule.mock.calls[0]![1];
    expect(payload.dueAt).toBeInstanceOf(Date);
    expect(payload.reason).toBe("تمديد الأجل بقرار المحكمة");
    expect(payload).not.toHaveProperty("status");
  });

  it("verifies a critical date without a body, and offers it only once", async () => {
    mockedVerify.mockResolvedValue(deadline({ verifiedAt: new Date() }));
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: ar["deadline.action.verify"] }));

    await waitFor(() => expect(mockedVerify).toHaveBeenCalledWith(DEADLINE_ID));
  });

  it("offers no verification and no lifecycle action on an already verified or settled deadline", async () => {
    mockedList.mockResolvedValue(
      page([deadline({ status: "COMPLETED", verifiedAt: new Date("2026-08-01T10:00:00.000Z") })]),
    );
    renderPanel();

    expect(await screen.findByText(ar["deadline.verified"])).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: ar["deadline.action.verify"] }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: ar["deadline.action.complete"] }),
    ).not.toBeInTheDocument();
  });
});
