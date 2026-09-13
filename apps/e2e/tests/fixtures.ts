import { randomUUID } from "node:crypto";

import { expect, type APIResponse, type Page } from "@playwright/test";

/**
 * The few Arabic strings the assertions need by name, mirroring
 * `apps/web/src/lib/i18n.tsx`. Everything else is addressed by id, role, or
 * href: a test that matches translated prose goes red when the copy is
 * improved, which is not a regression worth a broken build.
 */
export const ARABIC = {
  loginButton: "تسجيل الدخول",
  logout: "تسجيل الخروج",
};

export interface Cabinet {
  email: string;
  password: string;
  cabinetName: string;
  displayName: string;
}

/** A cabinet no other test shares, so one run cannot see another's rows. */
export function newCabinet(): Cabinet {
  const id = randomUUID().slice(0, 8);
  return {
    email: `owner-${id}@example.test`,
    password: `e2e-password-${id}`,
    cabinetName: `مكتب الاختبار ${id}`,
    displayName: `المحامي ${id}`,
  };
}

/** The authenticated shell has rendered — the gate only allows it with a session. */
function shell(page: Page) {
  return page.locator('a[href="/dossiers"]').first();
}

/**
 * Onboards a cabinet through the public signup screen and waits for the
 * authenticated shell. This is the real path: no seeded row and no injected
 * cookie. The browser posts the form, the API opens a session, and
 * `SessionGate` renders the application only once that session resolves.
 */
export async function signUp(page: Page, cabinet: Cabinet): Promise<void> {
  await page.goto("/signup");
  await page.locator("#signup-name").fill(cabinet.displayName);
  await page.locator("#signup-cabinet").fill(cabinet.cabinetName);
  await page.locator("#signup-email").fill(cabinet.email);
  await page.locator("#signup-password").fill(cabinet.password);
  await page.locator('form button[type="submit"]').click();

  await expect(shell(page)).toBeVisible();
}

/** Signs a registered owner in through the gate's own login screen. */
export async function signIn(page: Page, cabinet: Cabinet): Promise<void> {
  await page.goto("/");
  await page.locator('input[type="email"]').fill(cabinet.email);
  await page.locator('input[type="password"]').fill(cabinet.password);
  await page.getByRole("button", { name: ARABIC.loginButton }).click();

  await expect(shell(page)).toBeVisible();
}

/**
 * Signs out through the sidebar control. `first()` because the shell renders the
 * same action twice — the sidebar and the account menu — and either is the one a
 * person would reach for.
 */
export async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: ARABIC.logout }).first().click();
  await expectLoginScreen(page);
}

export async function expectAuthenticated(page: Page): Promise<void> {
  await expect(shell(page)).toBeVisible();
}

export async function expectLoginScreen(page: Page): Promise<void> {
  await expect(page.getByRole("button", { name: ARABIC.loginButton })).toBeVisible();
  await expect(page.locator('a[href="/dossiers"]')).toHaveCount(0);
}

export interface Dossier {
  id: string;
  title: string;
  internalReference: string;
}

/**
 * Creates the party, the client relationship, and the dossier through the API
 * the browser is already authenticated against. `page.request` carries the
 * session cookie, so these are the same authorized calls the screens make —
 * which keeps the assertions on what the application renders, instead of
 * spending the test driving three dialogs to arrange one row.
 */
export async function createDossier(page: Page, title: string): Promise<Dossier> {
  const id = randomUUID().slice(0, 8);

  const party = await page.request.post("/api/v1/parties", {
    data: { type: "PERSON", displayName: `الموكل ${id}` },
  });
  const partyId = (await ok<{ party: { id: string } }>(party)).party.id;

  const client = await page.request.post("/api/v1/clients", {
    data: { partyId, reference: `CLI-${id}` },
  });
  const clientId = (await ok<{ id: string }>(client)).id;

  const internalReference = `E2E-${id}`;
  const dossier = await page.request.post("/api/v1/dossiers", {
    data: {
      internalReference,
      title,
      category: "CIVIL",
      stage: "PLEADING",
      status: "ACTIVE",
      isRestricted: false,
      client: { clientId, role: "PLAINTIFF" },
    },
  });

  return { id: (await ok<{ id: string }>(dossier)).id, title, internalReference };
}

/** Asserts success and returns the body, so a failure says what the API objected to. */
async function ok<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), `${response.status()} ${await response.text()}`).toBe(true);
  return response.json();
}
