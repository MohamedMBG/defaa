// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ar, I18nProvider } from "@/lib/i18n";
import { PasswordInput } from "./password-input";

afterEach(() => cleanup());

describe("PasswordInput", () => {
  it("starts hidden and reveals then re-hides the typed password", () => {
    render(
      <I18nProvider>
        <PasswordInput aria-label={ar["auth.signup.password"]} />
      </I18nProvider>,
    );

    const field = screen.getByLabelText(ar["auth.signup.password"]);
    expect(field).toHaveAttribute("type", "password");

    fireEvent.click(screen.getByRole("button", { name: ar["auth.password.show"] }));
    expect(field).toHaveAttribute("type", "text");

    const hide = screen.getByRole("button", { name: ar["auth.password.hide"] });
    expect(hide).not.toHaveAttribute("aria-pressed");
    fireEvent.click(hide);
    expect(field).toHaveAttribute("type", "password");
  });

  it("does not submit the surrounding form when toggled", () => {
    let submitted = false;
    render(
      <I18nProvider>
        <form onSubmit={() => (submitted = true)}>
          <PasswordInput aria-label={ar["auth.signup.password"]} />
        </form>
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: ar["auth.password.show"] }));
    expect(submitted).toBe(false);
  });
});
