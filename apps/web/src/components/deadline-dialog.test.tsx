// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

// Radix measures the switch thumb; jsdom ships no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("@/lib/api/deadlines", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/deadlines")>("@/lib/api/deadlines");
  return { ...actual, createDeadline: vi.fn(), updateDeadline: vi.fn() };
});

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, listDossiers: vi.fn() };
});

vi.mock("@/lib/api/team", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/team")>("@/lib/api/team");
  return { ...actual, listMemberships: vi.fn() };
});

import { createDeadline, updateDeadline, type DeadlineSummary } from "@/lib/api/deadlines";
import { listMemberships } from "@/lib/api/team";
import { DeadlineDialog } from "./deadline-dialog";

const mockedCreate = vi.mocked(createDeadline);
const mockedUpdate = vi.mocked(updateDeadline);
const mockedMembers = vi.mocked(listMemberships);

const DOSSIER_ID = "55555555-5555-4555-8555-555555555555";
const DEADLINE_ID = "66666666-6666-4666-8666-666666666666";
const MEMBERSHIP_ID = "77777777-7777-4777-8777-777777777777";

/** A mandatory field's label also carries the red star and the screen-reader «إلزامي». */
const requiredLabel = (label: string) => `${label}* (${ar["common.required"]})`;

function deadline(overrides: Partial<DeadlineSummary> = {}): DeadlineSummary {
  return {
    id: DEADLINE_ID,
    dossierId: DOSSIER_ID,
    title: "أجل الطعن بالنقض",
    kind: "CASSATION",
    dueAt: new Date("2026-09-20T12:00:00.000Z"),
    isCritical: true,
    status: "PENDING",
    completedAt: null,
    cancelledAt: null,
    cancelReason: null,
    verifiedAt: null,
    responsibleMembershipId: MEMBERSHIP_ID,
    emails: [],
    notes: null,
    ...overrides,
  };
}

function renderDialog(props: Partial<React.ComponentProps<typeof DeadlineDialog>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <DeadlineDialog
          open
          onOpenChange={props.onOpenChange ?? vi.fn()}
          dossierId={props.dossierId ?? DOSSIER_ID}
          deadline={props.deadline}
        />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedCreate.mockReset();
  mockedUpdate.mockReset();
  mockedMembers.mockReset();
  mockedMembers.mockResolvedValue([]);
});

afterEach(cleanup);

describe("DeadlineDialog — recording a deadline", () => {
  it("posts the file, the title, and the due date", async () => {
    mockedCreate.mockResolvedValue(deadline());
    renderDialog();

    fireEvent.change(screen.getByLabelText(requiredLabel(ar["deadline.field.title"])), {
      target: { value: "أجل الاستئناف" },
    });
    fireEvent.change(screen.getByLabelText(requiredLabel(ar["deadline.field.dueAt"])), {
      target: { value: "2026-09-20T12:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["deadline.create.submit"] }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const payload = mockedCreate.mock.calls[0]![0];
    expect(payload.dossierId).toBe(DOSSIER_ID);
    expect(payload.title).toBe("أجل الاستئناف");
    expect(payload.dueAt).toBeInstanceOf(Date);
    // A new deadline is always PENDING and never pre-verified.
    expect(payload).not.toHaveProperty("status");
    expect(payload).not.toHaveProperty("verifiedAt");
  });

  it("sends the explicit reminder emails as an array", async () => {
    mockedCreate.mockResolvedValue(deadline());
    renderDialog();

    fireEvent.change(screen.getByLabelText(requiredLabel(ar["deadline.field.title"])), {
      target: { value: "أجل الاستئناف" },
    });
    fireEvent.change(screen.getByLabelText(ar["deadline.field.emails"]), {
      target: { value: "lawyer@example.invalid، assistant@example.invalid" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["deadline.create.submit"] }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0]![0].emails).toEqual([
      "lawyer@example.invalid",
      "assistant@example.invalid",
    ]);
  });

  it("leaves the deadline with the file's team when no member is chosen", async () => {
    mockedCreate.mockResolvedValue(deadline({ responsibleMembershipId: null }));
    renderDialog();

    fireEvent.change(screen.getByLabelText(requiredLabel(ar["deadline.field.title"])), {
      target: { value: "أداء الرسوم" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["deadline.create.submit"] }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0]![0]).not.toHaveProperty("responsibleMembershipId");
  });

  it("refuses to post without a title", async () => {
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: ar["deadline.create.submit"] }));

    await waitFor(() => expect(mockedCreate).not.toHaveBeenCalled());
  });
});

describe("DeadlineDialog — correcting a pending deadline", () => {
  it("does not offer the due date, and says where moving it lives instead", () => {
    renderDialog({ deadline: deadline() });

    expect(screen.getByText(ar["deadline.edit.title"])).toBeInTheDocument();
    expect(
      screen.queryByLabelText(requiredLabel(ar["deadline.field.dueAt"])),
    ).not.toBeInTheDocument();
    expect(screen.getByText(ar["deadline.edit.rescheduleHint"])).toBeInTheDocument();
  });

  it("patches the description and hands an unowned deadline back to the team explicitly", async () => {
    mockedUpdate.mockResolvedValue(deadline({ title: "أجل النقض" }));
    renderDialog({ deadline: deadline({ responsibleMembershipId: null }) });

    fireEvent.change(screen.getByLabelText(requiredLabel(ar["deadline.field.title"])), {
      target: { value: "أجل النقض" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0]![0]).toBe(DEADLINE_ID);
    const update = mockedUpdate.mock.calls[0]![1];
    expect(update.title).toBe("أجل النقض");
    expect(update.emails).toEqual([]);
    // Explicit null is "give it back to the team", which an omitted field is not.
    expect(update.responsibleMembershipId).toBeNull();
    expect(update).not.toHaveProperty("dueAt");
    expect(mockedCreate).not.toHaveBeenCalled();
  });
});
