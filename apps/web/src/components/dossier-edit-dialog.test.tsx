// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dossierUpdateSchema } from "@defaa/contracts";

import { ApiError } from "@/lib/api/errors";
import { ar, I18nProvider } from "@/lib/i18n";

vi.mock("@/lib/api/dossiers", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/dossiers")>("@/lib/api/dossiers");
  return { ...actual, updateDossier: vi.fn() };
});

import { updateDossier, type DossierSummary } from "@/lib/api/dossiers";
import { DossierEditDialog, dossierToEditValues, toDossierUpdate } from "./dossier-edit-dialog";

const mockedUpdateDossier = vi.mocked(updateDossier);

const DOSSIER_ID = "44444444-4444-4444-8444-444444444444";

function dossier(overrides: Partial<DossierSummary> = {}): DossierSummary {
  return {
    id: DOSSIER_ID,
    internalReference: "REF-100",
    courtReference: "1201/2026",
    title: "نزاع عقاري",
    category: "REAL_ESTATE",
    stage: "PLEADING",
    status: "ACTIVE",
    court: "المحكمة الابتدائية بالرباط",
    city: "الرباط",
    chamber: null,
    openedAt: new Date("2026-01-15T00:00:00.000Z"),
    nextActionText: null,
    nextActionAt: null,
    isRestricted: false,
    notes: null,
    ...overrides,
  };
}

function renderDialog(stored = dossier()) {
  const onOpenChange = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <DossierEditDialog dossier={stored} open onOpenChange={onOpenChange} />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return { onOpenChange, dialog: screen.getByRole("dialog") };
}

/** Labels of required fields also carry the star and «(إلزامي)», so match by prefix. */
const labelled = (key: string) => new RegExp(`^${ar[key]}`);

beforeEach(() => {
  mockedUpdateDossier.mockReset();
  mockedUpdateDossier.mockResolvedValue(dossier());
});

afterEach(() => {
  cleanup();
});

describe("toDossierUpdate", () => {
  it("returns nothing when nothing changed", () => {
    const stored = dossier();
    expect(toDossierUpdate(stored, dossierToEditValues(stored))).toEqual({});
  });

  it("returns only the changed fields, and a cleared optional field as null", () => {
    const stored = dossier();
    const update = toDossierUpdate(stored, {
      ...dossierToEditValues(stored),
      internalReference: " REF-200 ",
      courtReference: "",
      chamber: "الغرفة المدنية",
      stage: "JUDGMENT",
      openedAt: "",
    });
    expect(update).toEqual({
      internalReference: "REF-200",
      courtReference: null,
      chamber: "الغرفة المدنية",
      stage: "JUDGMENT",
      openedAt: null,
    });
    // The update contract accepts exactly this shape — null is its "erase".
    expect(dossierUpdateSchema.safeParse(update).success).toBe(true);
  });

  it("sends a changed opening date as UTC midnight", () => {
    const stored = dossier();
    const update = toDossierUpdate(stored, {
      ...dossierToEditValues(stored),
      openedAt: "2026-03-02",
    });
    expect(update).toEqual({ openedAt: new Date("2026-03-02T00:00:00.000Z") });
  });
});

describe("DossierEditDialog", () => {
  it("marks the two mandatory fields with a red star and aria-required", () => {
    const { dialog } = renderDialog();
    const reference = within(dialog).getByLabelText(
      labelled("dossier.edit.field.internalReference"),
    );
    const title = within(dialog).getByLabelText(labelled("dossier.field.title"));
    expect(reference).toHaveAttribute("aria-required", "true");
    expect(title).toHaveAttribute("aria-required", "true");
    // Exactly two stars: the reference and the title.
    expect(within(dialog).getAllByText("*")).toHaveLength(2);
    expect(
      within(dialog).getByLabelText(ar["dossier.edit.field.courtReference"]),
    ).not.toHaveAttribute("aria-required");
  });

  it("sends only the fields the user changed", async () => {
    const { dialog, onOpenChange } = renderDialog();

    fireEvent.change(
      within(dialog).getByLabelText(labelled("dossier.edit.field.internalReference")),
      {
        target: { value: "REF-200" },
      },
    );
    fireEvent.change(within(dialog).getByLabelText(ar["dossier.edit.field.chamber"]), {
      target: { value: "الغرفة المدنية" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(mockedUpdateDossier).toHaveBeenCalledTimes(1));
    expect(mockedUpdateDossier).toHaveBeenCalledWith(DOSSIER_ID, {
      internalReference: "REF-200",
      chamber: "الغرفة المدنية",
    });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("sends a cleared court reference as null", async () => {
    const { dialog } = renderDialog();

    fireEvent.change(within(dialog).getByLabelText(ar["dossier.edit.field.courtReference"]), {
      target: { value: "" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    await waitFor(() =>
      expect(mockedUpdateDossier).toHaveBeenCalledWith(DOSSIER_ID, { courtReference: null }),
    );
  });

  it("closes without a request when nothing changed", async () => {
    const { dialog, onOpenChange } = renderDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(mockedUpdateDossier).not.toHaveBeenCalled();
  });

  it("refuses a blank reference or title before sending anything", async () => {
    const { dialog } = renderDialog();

    fireEvent.change(
      within(dialog).getByLabelText(labelled("dossier.edit.field.internalReference")),
      {
        target: { value: "  " },
      },
    );
    fireEvent.change(within(dialog).getByLabelText(labelled("dossier.field.title")), {
      target: { value: "" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    expect(await within(dialog).findAllByText(ar["validation.required"])).toHaveLength(2);
    expect(mockedUpdateDossier).not.toHaveBeenCalled();
    expect(
      within(dialog).getByLabelText(labelled("dossier.edit.field.internalReference")),
    ).toHaveAttribute("aria-invalid", "true");
  });

  it("shows a taken reference on the field, and keeps the dialog open", async () => {
    mockedUpdateDossier.mockRejectedValue(
      new ApiError({ status: 409, code: "CONFLICT", detail: "dup" }),
    );
    const { dialog, onOpenChange } = renderDialog();

    fireEvent.change(
      within(dialog).getByLabelText(labelled("dossier.edit.field.internalReference")),
      {
        target: { value: "REF-101" },
      },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: ar["common.save"] }));

    expect(await within(dialog).findByText(ar["dossier.error.referenceTaken"])).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
