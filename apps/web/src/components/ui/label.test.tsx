// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ar } from "@/lib/i18n";
import { Label } from "./label";

afterEach(() => cleanup());

describe("Label", () => {
  it("renders a decorative red star and the screen-reader word for a required field", () => {
    render(
      <>
        <Label htmlFor="name" required>
          الاسم
        </Label>
        <input id="name" aria-required="true" />
      </>,
    );

    const star = screen.getByText("*");
    expect(star).toHaveAttribute("aria-hidden", "true");
    expect(star).toHaveClass("text-destructive");
    expect(screen.getByText(`(${ar["common.required"]})`, { exact: false })).toHaveClass("sr-only");
    // The control's accessible name says it is mandatory, without the glyph.
    expect(screen.getByRole("textbox")).toHaveAccessibleName(`الاسم (${ar["common.required"]})`);
  });

  it("renders neither marker for an optional field", () => {
    render(<Label htmlFor="notes">ملاحظات</Label>);

    expect(screen.queryByText("*")).not.toBeInTheDocument();
    expect(screen.queryByText(ar["common.required"], { exact: false })).not.toBeInTheDocument();
  });
});
