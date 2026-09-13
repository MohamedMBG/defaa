import { expect, test } from "@playwright/test";

import {
  ARABIC,
  expectAuthenticated,
  expectLoginScreen,
  newCabinet,
  signIn,
  signOut,
  signUp,
} from "./fixtures";

/**
 * Onboarding and the session. The unit tests mock `loginNative` and the session
 * hook, so nothing they assert depends on a cookie being signed, stored, sent
 * back, or honoured — which is the whole of authentication.
 */
test.describe("onboarding a cabinet", () => {
  test("registers an owner, lands in the Arabic shell, and keeps the session across a reload", async ({
    page,
  }) => {
    const cabinet = newCabinet();
    await signUp(page, cabinet);

    // Arabic-only and fully RTL is a product promise, not a preference.
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");

    // The cookie, not client state: a reload re-resolves the session from scratch.
    await page.reload();
    await expectAuthenticated(page);

    await expect(page.getByRole("button", { name: ARABIC.logout }).first()).toBeInViewport();
    await signOut(page);
    await signIn(page, cabinet);
  });

  test("shows the login screen to an anonymous visitor and never the shell underneath", async ({
    page,
  }) => {
    await page.goto("/dossiers");
    await expectLoginScreen(page);
  });

  test("refuses a wrong password without revealing whether the account exists", async ({
    page,
  }) => {
    const cabinet = newCabinet();
    await signUp(page, cabinet);
    await signOut(page);

    await page.locator('input[type="email"]').fill(cabinet.email);
    await page.locator('input[type="password"]').fill("not-the-password");
    await page.getByRole("button", { name: ARABIC.loginButton }).click();

    await expect(page.getByRole("alert")).toBeVisible();
    await expectLoginScreen(page);
  });
});
