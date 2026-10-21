// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";
import { DateTimeInput } from "./date-time-input";

afterEach(cleanup);

describe("DateTimeInput", () => {
  it("selects a date from the Arabic calendar without changing its day", async () => {
    const onChange = vi.fn();
    render(
      <I18nProvider>
        <label htmlFor="day">التاريخ</label>
        <DateTimeInput id="day" type="date" value="2026-04-14" onChange={onChange} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: ar["datePicker.open"] }));
    expect(await screen.findByRole("grid", {}, { timeout: 10000 })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: ar["datePicker.previousMonth"] }),
    ).toBeInTheDocument();
    const nextDay = new Date(2026, 3, 15).toLocaleDateString();
    fireEvent.click(document.querySelector(`button[data-day="${nextDay}"]`)!);

    expect(onChange).toHaveBeenCalledWith("2026-04-15");
    expect(screen.queryByRole("grid")).not.toBeInTheDocument();
  }, 15000);

  it("keeps the chosen date while editing time and respects the minimum", () => {
    const onChange = vi.fn();
    render(
      <I18nProvider>
        <label htmlFor="hearing">الجلسة</label>
        <DateTimeInput
          id="hearing"
          type="datetime-local"
          value="2026-04-14T09:15"
          min="2026-04-14T10:00"
          onChange={onChange}
        />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: ar["datePicker.open"] }));
    const time = screen.getByLabelText(ar["datePicker.time"]);
    expect(time).toHaveValue("09:15");
    expect(screen.getByRole("button", { name: ar["datePicker.apply"] })).toBeDisabled();
    fireEvent.change(time, { target: { value: "10:30" } });
    fireEvent.click(screen.getByRole("button", { name: ar["datePicker.apply"] }));

    expect(onChange).toHaveBeenCalledWith("2026-04-14T10:30");
  });
});
