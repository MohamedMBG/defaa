import { expect, test } from "@playwright/test";

import { createDossier, newCabinet, signUp } from "./fixtures";

/**
 * A dossier from creation to the screen that lists it, and the tenant boundary
 * around it. The API integration suites prove RLS by calling services directly;
 * this proves the same boundary holds for a browser holding a real session
 * cookie, through the HTTP layer and the guards that sit on it.
 */
test.describe("a dossier through the browser", () => {
  test("appears in the list and opens its own page", async ({ page }) => {
    await signUp(page, newCabinet());
    const dossier = await createDossier(page, "ملف كراء تجاري للاختبار");

    await page.goto("/dossiers");
    await expect(page.getByText(dossier.title).first()).toBeVisible();
    await expect(page.getByText(dossier.internalReference).first()).toBeVisible();

    await page.goto(`/dossiers/${dossier.id}`);
    await expect(page.getByText(dossier.title).first()).toBeVisible();
  });

  test("is invisible to another cabinet, which is told it does not exist", async ({ browser }) => {
    const firstContext = await browser.newContext();
    const firstPage = await firstContext.newPage();
    await signUp(firstPage, newCabinet());
    const dossier = await createDossier(firstPage, "ملف سري لمكتب آخر");

    const secondContext = await browser.newContext();
    const secondPage = await secondContext.newPage();
    await signUp(secondPage, newCabinet());

    // Non-disclosing: another cabinet's dossier and a dossier that never existed
    // are the same 404. Anything else confirms what a competitor holds.
    const direct = await secondPage.request.get(`/api/v1/dossiers/${dossier.id}`);
    expect(direct.status()).toBe(404);

    await secondPage.goto("/dossiers");
    await expect(secondPage.getByText(dossier.title)).toHaveCount(0);
    await expect(secondPage.getByText(dossier.internalReference)).toHaveCount(0);

    await firstContext.close();
    await secondContext.close();
  });
});
