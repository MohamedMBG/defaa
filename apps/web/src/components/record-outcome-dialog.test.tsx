// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/hearings", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/hearings")>("@/lib/api/hearings");
  return { ...actual, recordHearingResult: vi.fn() };
});

import { recordHearingResult, type HearingSummary } from "@/lib/api/hearings";
import { RecordOutcomeDialog } from "./record-outcome-dialog";

const mockedRecord = vi.mocked(recordHearingResult);

const HEARING_ID = "33333333-3333-4333-8333-333333333333";

/** A mandatory field's label also carries the red star and the screen-reader «إلزامي». */
const requiredLabel = (label: string) => `${label}* (${ar["common.required"]})`;

function hearing(overrides: Partial<HearingSummary> = {}): HearingSummary {
  return {
    id: HEARING_ID,
    dossierId: "44444444-4444-4444-8444-444444444444",
    scheduledAt: new Date("2026-09-10T09:00:00.000Z"),
    purpose: "PLEADING",
    purposeLabel: null,
    status: "SCHEDULED",
    court: "محكمة الاستئناف بفاس",
    chamber: null,
    courtroom: null,
    judgePanel: null,
    notes: null,
    result: null,
    resultRecordedAt: null,
    nextHearingId: null,
    cancelledAt: null,
    cancelReason: null,
    ...overrides,
  };
}

function renderDialog(onOpenChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <RecordOutcomeDialog open onOpenChange={onOpenChange} hearing={hearing()} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return onOpenChange;
}

const next = () => screen.getByRole("button", { name: new RegExp(ar["common.next"]) });
const confirm = () => screen.getByRole("button", { name: ar["common.confirm"] });

function fillResult(text = "أجلت القضية للمرافعة") {
  fireEvent.change(screen.getByLabelText(requiredLabel(ar["outcome.result"])), {
    target: { value: text },
  });
}

beforeEach(() => mockedRecord.mockReset());
afterEach(cleanup);

describe("RecordOutcomeDialog", () => {
  it("names the sitting it is about to settle", () => {
    renderDialog();

    expect(screen.getByText(ar["dossier.recordOutcome"])).toBeInTheDocument();
    expect(screen.getByText(/الجلسة المعنية/)).toBeInTheDocument();
  });

  it("will not move past the result step until the result is written", () => {
    renderDialog();

    expect(next()).toBeDisabled();
    fillResult();
    expect(next()).toBeEnabled();
  });

  it("records the outcome, the follow-up sitting, and the next action in one call", async () => {
    mockedRecord.mockResolvedValue({
      hearing: hearing({ status: "POSTPONED" }),
      followUpHearing: null,
    });
    renderDialog();

    fillResult();
    fireEvent.click(next());
    fireEvent.change(screen.getByLabelText(new RegExp(ar["outcome.nextDate"])), {
      target: { value: "2026-10-01T09:00" },
    });
    fireEvent.change(screen.getByPlaceholderText(ar["outcome.nextActionPlaceholder"]), {
      target: { value: "إيداع مذكرة تعقيبية" },
    });
    fireEvent.click(next());
    fireEvent.click(confirm());

    await waitFor(() => expect(mockedRecord).toHaveBeenCalledTimes(1));
    expect(mockedRecord.mock.calls[0]![0]).toBe(HEARING_ID);
    const payload = mockedRecord.mock.calls[0]![1];
    expect(payload.status).toBe("POSTPONED");
    expect(payload.result).toBe("أجلت القضية للمرافعة");
    expect(payload.nextHearingAt).toBeInstanceOf(Date);
    expect(payload.nextActionText).toBe("إيداع مذكرة تعقيبية");
  });

  it("requires a cancellation reason and refuses to schedule a follow-up for a cancelled sitting", () => {
    renderDialog();

    fillResult("ألغيت الجلسة");
    fireEvent.click(screen.getByLabelText(ar["hearing.status.CANCELLED"]));

    // The reason is the answer to "on whose decision", and step one stays put
    // until it is given.
    expect(next()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(requiredLabel(ar["outcome.cancelReason"])), {
      target: { value: "بقرار من المحكمة" },
    });
    expect(next()).toBeEnabled();

    fireEvent.click(next());
    expect(screen.getByText(ar["outcome.noFollowUp"])).toBeInTheDocument();
    expect(screen.queryByLabelText(new RegExp(ar["outcome.nextDate"]))).not.toBeInTheDocument();
  });

  it("lists only the records the confirmation actually writes", () => {
    renderDialog();

    fillResult();
    fireEvent.click(next());
    fireEvent.click(next());

    expect(screen.getByText(ar["outcome.review"])).toBeInTheDocument();
    expect(screen.getByText(/الجلسة — الحالة/)).toBeInTheDocument();
    // No timeline event and no reminder are promised: neither has a backend.
    expect(screen.queryByText(/سجل النشاط/)).not.toBeInTheDocument();
    expect(screen.queryByText(/تذكير/)).not.toBeInTheDocument();
  });

  it("does not call the API a second time while the first call is in flight", async () => {
    let settle: (value: Awaited<ReturnType<typeof recordHearingResult>>) => void = () => {};
    mockedRecord.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    renderDialog();

    fillResult();
    fireEvent.click(next());
    fireEvent.click(next());
    fireEvent.click(confirm());
    await waitFor(() => expect(confirm()).toBeDisabled());
    fireEvent.click(confirm());
    expect(mockedRecord).toHaveBeenCalledTimes(1);

    // Settled before the test ends so the mutation does not outlive it.
    settle({ hearing: hearing({ status: "HELD" }), followUpHearing: null });
    await waitFor(() => expect(mockedRecord).toHaveBeenCalledTimes(1));
  });
});
