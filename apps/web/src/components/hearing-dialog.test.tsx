// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/hearings", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/hearings")>("@/lib/api/hearings");
  return { ...actual, createHearing: vi.fn(), updateHearing: vi.fn() };
});

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, listDossiers: vi.fn() };
});

import { createHearing, updateHearing, type HearingSummary } from "@/lib/api/hearings";
import { HearingDialog } from "./hearing-dialog";

const mockedCreate = vi.mocked(createHearing);
const mockedUpdate = vi.mocked(updateHearing);

const DOSSIER_ID = "11111111-1111-4111-8111-111111111111";
const HEARING_ID = "22222222-2222-4222-8222-222222222222";

/** A mandatory field's label also carries the red star and the screen-reader «إلزامي». */
const requiredLabel = (label: string) => `${label}* (${ar["common.required"]})`;

function hearing(overrides: Partial<HearingSummary> = {}): HearingSummary {
  return {
    id: HEARING_ID,
    dossierId: DOSSIER_ID,
    scheduledAt: new Date("2026-09-10T09:00:00.000Z"),
    purpose: "OTHER",
    purposeLabel: "جلسة استطلاعية",
    status: "SCHEDULED",
    court: "المحكمة التجارية بالدار البيضاء",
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

function renderDialog(props: Partial<React.ComponentProps<typeof HearingDialog>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <HearingDialog
          open
          onOpenChange={props.onOpenChange ?? vi.fn()}
          dossierId={props.dossierId ?? DOSSIER_ID}
          hearing={props.hearing}
        />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedCreate.mockReset();
  mockedUpdate.mockReset();
});

afterEach(cleanup);

describe("HearingDialog — scheduling", () => {
  it("names the screen in Arabic and offers the scheduling submit", () => {
    renderDialog();

    expect(screen.getByText(ar["hearing.create.title"])).toBeInTheDocument();
    expect(screen.getByRole("button", { name: ar["hearing.create.submit"] })).toBeInTheDocument();
  });

  it("does not ask for a file when the dossier is fixed by the screen it opened from", () => {
    renderDialog();

    expect(
      screen.queryByLabelText(requiredLabel(ar["hearing.field.dossier"])),
    ).not.toBeInTheDocument();
  });

  it("posts the dossier, the sitting date, and the details it collected", async () => {
    mockedCreate.mockResolvedValue(hearing({ purpose: "PLEADING", purposeLabel: null }));
    renderDialog();

    fireEvent.change(screen.getByLabelText(requiredLabel(ar["hearing.field.scheduledAt"])), {
      target: { value: "2026-09-10T09:00" },
    });
    fireEvent.change(screen.getByLabelText(ar["hearing.field.court"]), {
      target: { value: "محكمة الاستئناف بفاس" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["hearing.create.submit"] }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const payload = mockedCreate.mock.calls[0]![0];
    expect(payload.dossierId).toBe(DOSSIER_ID);
    expect(payload.court).toBe("محكمة الاستئناف بفاس");
    expect(payload.scheduledAt).toBeInstanceOf(Date);
    // A new sitting is always SCHEDULED, and the outcome fields are unreachable.
    expect(payload).not.toHaveProperty("status");
    expect(payload).not.toHaveProperty("result");
  });

  it("omits an optional field left blank rather than sending an empty string", async () => {
    mockedCreate.mockResolvedValue(hearing());
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: ar["hearing.create.submit"] }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0]![0]).not.toHaveProperty("chamber");
  });

  it("refuses to post without a file to schedule against", async () => {
    renderDialog({ dossierId: undefined });

    fireEvent.click(screen.getByRole("button", { name: ar["hearing.create.submit"] }));

    await waitFor(() => expect(mockedCreate).not.toHaveBeenCalled());
  });
});

describe("HearingDialog — correcting a scheduled sitting", () => {
  it("starts from what is stored, including a free-text purpose", () => {
    renderDialog({ hearing: hearing() });

    expect(screen.getByText(ar["hearing.edit.title"])).toBeInTheDocument();
    expect(screen.getByLabelText(ar["hearing.field.purposeLabel"])).toHaveValue("جلسة استطلاعية");
    expect(screen.getByLabelText(ar["hearing.field.court"])).toHaveValue(
      "المحكمة التجارية بالدار البيضاء",
    );
  });

  it("patches the hearing instead of creating a second one", async () => {
    mockedUpdate.mockResolvedValue(hearing({ notes: "إحضار الأصول" }));
    renderDialog({ hearing: hearing() });

    fireEvent.change(screen.getByLabelText(ar["hearing.field.notes"]), {
      target: { value: "إحضار الأصول" },
    });
    fireEvent.click(screen.getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0]![0]).toBe(HEARING_ID);
    expect(mockedUpdate.mock.calls[0]![1].notes).toBe("إحضار الأصول");
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("says that a blank optional field keeps its stored value", () => {
    renderDialog({ hearing: hearing() });

    expect(screen.getByText(ar["hearing.edit.clearHint"])).toBeInTheDocument();
  });
});
