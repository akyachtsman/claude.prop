// _steps.js — what several spec files share: the laptop-sized window, the console-error
// gate, and the steps that open the app and read or type a figure.

// Each test gets a fresh browser context (empty localStorage), so no explicit clear is
// needed, and clearing via addInitScript would wipe the store on the reloads some rely on.

import { test, expect } from './_site.js';

// Laptop-first functional tests: a desktop, fine-pointer context, so the one-screen and
// 44px-touch behaviours are tested in their intended mode. Called once, at the top of a
// spec file. (The generic app.spec.js covers the mobile and touch viewports.)
export function onLaptop() {
  // Density 1 goes with the laptop size: kept at the iPhone's 3, WebKit painted 4320x2700 a
  // frame, and as a click waits for frames, each took 3 to 7s on a slow CI runner.
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  // That replaces EVERY project's width: these scenarios run at 1440x900 in the tablet and
  // phone projects too. The mark keeps check-ui-viewports.js from counting them toward a
  // width they never rendered at (test.md -> UI coverage gates); in a hook, so a scenario
  // added later has it too.
  test.beforeEach(() => {
    test.info().annotations.push({ type: 'viewport-override', description: '1440' });
  });
}

// Console-error gate (test.md): fail if any pageerror or console.error fires.
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

// A stored deal at a known version, of a type the Type list does not hold.
export const LAND_DEAL = {
  id: 'land', schemaVersion: 1, name: 'Corner lot', updatedAt: 'v1',
  info: { propertyType: 'Land', askingPrice: 100000, rentableSF: 1000 },
  offer: { offerPrice: 100000, fees: 0, improvements: 0 },
  loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'CONV' }],
  tenants: [{ name: 'Lot', sf: 1000, monthlyIncome: 1000, leaseExpires: '', leaseOptions: '' }], expenses: [],
  assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
};

// Read the KPI strip into a { LABEL: valueText } map.
export async function kpis(page) {
  return page.evaluate(() => {
    const out = {};
    document.querySelectorAll('.kpi').forEach((k) => {
      const label = k.querySelector('.kpi__label')?.textContent?.trim();
      const val = k.querySelector('.kpi__value')?.textContent?.trim();
      if (label) out[label] = val;
    });
    return out;
  });
}

// Archive a card (design.md §7): its archive-box icon asks in the house
// confirmation, "Archive <name>?", and the act's own button archives it.
export async function archiveCard(page, selector) {
  await page.click(selector);
  const dlg = page.locator('dialog.dialog[open]');
  await expect(dlg.locator('.dialog-title')).toHaveText(/^Archive .+\?$/);
  await dlg.locator('.btn-danger', { hasText: 'Archive' }).click();
  await expect(page.locator('dialog.dialog')).toHaveCount(0);
}

// Backup, Load backup and Sign out are in the top bar's ⋮ menu.
export async function menu(page, item) {
  await page.click('#topbar-menu');
  await page.click(item);
}

// Open the app from its address (a real reload; it lands on Home), then the
// Properties page.
export async function openList(page) {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-properties');
}

export async function loadSample(page) {
  await page.goto('./', { waitUntil: 'load' });
  await page.click('button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
}

// Fields commit on `change` (Enter/blur), not per keystroke — fill then blur to
// commit the edit so the dashboard recomputes.
export async function setField(page, selector, value) {
  const loc = page.locator(selector);
  await loc.fill(String(value));
  await loc.blur();
}
