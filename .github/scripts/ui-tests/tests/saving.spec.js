// saving.spec.js — what is kept: reloads, storage that is full, backups, and the same deal on two devices.

import { test, expect } from './_site.js';
import { readFileSync } from 'fs';
import { installSignedIn } from './_supabase-mock.js';
import { onLaptop, watchErrors, LAND_DEAL, menu, openList, loadSample, setField } from './_steps.js';

onLaptop();
// Signed in against a stubbed Supabase, on an empty account: "Load sample deal" and
// "+ Add property" are the ways to start.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

test('S7 persistence — a saved property survives a reload', async ({ page }) => {
  await loadSample(page);        // loadSample saves it via store
  await openList(page);
  await expect(page.locator('.lcard__name')).toContainText('715 Plumas St');
});

test('Storage full — Rename and a committed cell say the save failed, never "Renamed" or "Saved"', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  // From here on the browser refuses every write, as when storage is full.
  await page.evaluate(() => {
    Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); };
  });
  const warning = "Couldn't save: storage is full or the browser is in private mode. Make a backup to keep your data.";
  const nameBtn = page.locator('.switcher__name');
  await nameBtn.click();
  const input = page.locator('dialog.rename-modal[open] input');
  await input.fill('Kept only in memory');
  await input.press('Enter');
  await expect(page.locator('.toast')).toHaveText(warning);
  await expect(page.locator('.toast')).not.toHaveText(/Renamed/);
  // A committed cell: the same warning, and no "Saved" beside it
  const offer = page.locator('.deal-strip input[aria-label="Offer price"]');
  await offer.fill('1250000');
  await offer.press('Enter');
  await expect(page.locator('.toast')).toHaveText(warning);
  await page.waitForTimeout(300);
  await expect(page.locator('.cell-saved')).not.toHaveClass(/cell-saved--on/);
  expect(errors).toEqual([]);
});

test('S10 export/import round-trip — data restores identically', async ({ page }) => {
  await loadSample(page);
  // Export → capture the downloaded JSON (the real export path, signed in)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    menu(page, '#btn-export'),
  ]);
  const json = readFileSync(await download.path(), 'utf8');
  expect(json).toContain('715 Plumas St');
  // Import that same JSON back through the file picker → the property is still present
  expect(download.suggestedFilename()).toMatch(/^property-analytics-\d{4}-\d{2}-\d{2}\.json$/);
  const offer = page.locator('input[aria-label="Offer price"]');
  await setField(page, 'input[aria-label="Offer price"]', '999000');
  const load = async () => {
    page.once('filechooser', (fc) => fc.setFiles({ name: 'export.json', mimeType: 'application/json', buffer: Buffer.from(json) }));
    await menu(page, '#btn-import');
    const dlg = page.locator('dialog.dialog[open]');
    await expect(dlg.locator('.dialog-title')).toHaveText('Load this backup?');
    await expect(dlg).toContainText('1 deal you have now will be replaced');
    return dlg;
  };
  // Cancel leaves the deal as worked; Load backup is what replaces it.
  await (await load()).locator('button', { hasText: 'Cancel' }).click();
  await expect(offer).toHaveValue('$999,000');
  await (await load()).locator('.btn-danger', { hasText: 'Load backup' }).click();
  await expect(page.locator('.lcard__name')).toContainText('715 Plumas St');
  await page.click('.lcard__open');
  await expect(offer).toHaveValue('$1,300,000');
});

test('S10b a deal with parts missing, or a mangled link, never leaves a blank page', async ({ page }) => {
  // One such deal used to blank Properties, Compare and the map for every other deal.
  await installSignedIn(page, { seed: [LAND_DEAL, { id: 'bare', name: 'From an old backup', info: {}, updatedAt: 'v1' }] });
  await openList(page);
  await expect(page.locator('.lcard__name')).toHaveText(['Corner lot', 'From an old backup']);
  await page.goto('./#/compare', { waitUntil: 'load' });
  await expect(page.locator('.row-open')).toHaveCount(2);
  await page.goto('./#/p/bare', { waitUntil: 'load' });
  await page.click('.topbar__edit');
  await setField(page, 'input[aria-label="Offer price"]', '500000');
  await expect(page.locator('input[aria-label="Offer price"]')).toHaveValue('$500,000');
  await page.goto('./#/p/%E0%A4%A', { waitUntil: 'load' });
  await expect(page.locator('.toast', { hasText: 'no longer exists' })).toBeVisible();
  await expect(page.locator('.lcard')).toHaveCount(2);
  // a very long name with no spaces stays inside the top bar
  await page.goto('./#/p/land', { waitUntil: 'load' });
  await page.click('.switcher__name');
  await page.locator('dialog.rename-modal[open] input').fill('Longname'.repeat(40));
  await page.locator('dialog.rename-modal[open] button', { hasText: 'Save' }).click();
  await expect(page.locator('.switcher__name')).toContainText('LongnameLongname');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('S47 two devices — an edit made elsewhere is picked up, and an older screen never saves over it', async ({ page }) => {
  const { rows } = await installSignedIn(page, { seed: [LAND_DEAL] });
  await page.goto('./#/p/land', { waitUntil: 'load' });
  const offer = page.locator('input[aria-label="Offer price"]');
  const elsewhere = (offerPrice, updatedAt) => {
    const row = rows.get('land');
    rows.set('land', { ...row, data: { ...row.data, updatedAt, offer: { ...row.data.offer, offerPrice } } });
  };
  // opening a deal writes nothing
  expect(rows.get('land').data.updatedAt).toBe('v1');

  // (a) the other device saves while this screen is open; the edit here is
  // refused, says why, and the newer deal is shown
  await page.click('.topbar__edit');
  await page.locator('input[aria-label="Fees"]').fill('5000');   // typed, not yet committed
  elsewhere(111000, 'v2');
  await page.locator('input[aria-label="Fees"]').blur();
  await expect(page.locator('.toast')).toContainText('changed somewhere else');
  await expect(offer).toHaveValue('$111,000');
  await expect(page.locator('input[aria-label="Fees"]')).toHaveValue('$0');
  expect(rows.get('land').data.offer.offerPrice).toBe(111000);
  // still open for editing, and the next edit lands on the newer version
  await setField(page, 'input[aria-label="Fees"]', '6000');
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(6000);
  expect(rows.get('land').data.offer.offerPrice).toBe(111000);

  // (b) coming back to the tab with a dialog open leaves the page alone; once it
  // closes, the page shows what changed meanwhile, and Undo cannot reach past it
  await page.locator('button[aria-label="Listing details"]').click();
  elsewhere(222000, 'v3');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  await expect(offer).toHaveValue('$111,000');
  await page.locator('dialog[open] [data-dialog-close]').first().click();
  await expect(offer).toHaveValue('$222,000');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeDisabled();

  // (c) another tab of this browser saves: it writes the cache both tabs share
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const deals = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'land' ? { ...d, updatedAt: 'v4', offer: { ...d.offer, offerPrice: 333000 } } : d));
    localStorage.setItem(key, JSON.stringify(deals));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await expect(offer).toHaveValue('$333,000');

  // (d) coming back again within seconds of the last look still picks up a change
  elsewhere(444000, 'v5');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(offer).toHaveValue('$444,000', { timeout: 8000 });

  // (e) a number just entered is no longer being typed in: another tab's save shows at
  // once, so the next edit here builds on it instead of being refused
  await offer.fill('555000');
  await offer.press('Enter');
  await expect.poll(() => rows.get('land').data.offer.offerPrice).toBe(555000);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const deals = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'land' ? { ...d, updatedAt: 'v6', offer: { ...d.offer, improvements: 777 } } : d));
    localStorage.setItem(key, JSON.stringify(deals));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await expect(page.locator('input[aria-label="Improvements"]')).toHaveValue('$777');
  // nor is the next box, only stepped into
  const row = rows.get('land');                      // that save reached the account too
  rows.set('land', { ...row, data: { ...row.data, updatedAt: 'v6', offer: { ...row.data.offer, improvements: 777 } } });
  await offer.fill('556000');
  await page.locator('input[aria-label="Fees"]').focus();
  await expect.poll(() => rows.get('land').data.offer.offerPrice).toBe(556000);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const deals = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'land' ? { ...d, updatedAt: 'v7', offer: { ...d.offer, improvements: 888 } } : d));
    localStorage.setItem(key, JSON.stringify(deals));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await expect(page.locator('input[aria-label="Improvements"]')).toHaveValue('$888');
});

test('S47b a connection lost and found under an open dialog loses nothing, and leaving mid-save asks first', async ({ page, context }) => {
  const { rows } = await installSignedIn(page, { seed: [LAND_DEAL] });
  await page.goto('./#/p/land', { waitUntil: 'load' });
  await page.click('.topbar__edit');
  await page.locator('button[aria-label="Listing details"]').click();
  const dlg = page.locator('dialog.desc-modal[open]');
  await dlg.getByLabel('City').fill('Yuba City');
  await context.setOffline(true);
  await expect(page.locator('#offline-banner')).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator('#offline-banner')).toBeHidden();
  await page.waitForTimeout(400);                    // the look for newer deals that follows
  await dlg.locator('button', { hasText: 'Save' }).click();
  await expect.poll(() => rows.get('land').data.info.city).toBe('Yuba City');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeEnabled();
  await setField(page, 'input[aria-label="Fees"]', '6000');   // was refused as "changed somewhere else"
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(6000);

  const asks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  expect(await asks()).toBe(false);
  let answer;
  const slow = async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((done) => { answer = done; });
    await route.fallback();
  };
  await page.route('**/rest/v1/properties**', slow);
  await setField(page, 'input[aria-label="Fees"]', '7000');
  await expect.poll(() => !!answer).toBe(true);
  expect(await asks()).toBe(true);
  answer();
  await expect.poll(asks).toBe(false);
  await page.unroute('**/rest/v1/properties**', slow);

  // a save the account refuses is taken off the screen at once, with the next number
  // already in hand, so the edit after it lands
  const down = (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fallback());
  await page.route('**/rest/v1/properties**', down);
  const fees = page.locator('input[aria-label="Fees"]');
  await fees.fill('8000');
  await fees.press('Tab');
  await expect(page.locator('.toast', { hasText: "Couldn't save that change" })).toBeVisible();
  await expect(fees).toHaveValue('$7,000');
  await page.unroute('**/rest/v1/properties**', down);
  await setField(page, 'input[aria-label="Fees"]', '9000');
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(9000);

  // the account answers nothing, the reload included: the same number typed again is a retry, never
  // called saved, and the screen goes back to what the account holds
  const cut = (route) => route.fulfill({ status: 500, json: { message: 'down' } });
  await page.route('**/rest/v1/properties**', cut);
  await setField(page, 'input[aria-label="Fees"]', '9100');
  await expect(page.locator('.toast', { hasText: "Couldn't save that change" })).toBeVisible();
  await page.waitForTimeout(300);
  await page.unroute('**/rest/v1/properties**', cut);
  await setField(page, 'input[aria-label="Fees"]', '9,100');
  await expect(fees).toHaveValue('$9,000');
  await setField(page, 'input[aria-label="Fees"]', '9100');
  await expect.poll(() => rows.get('land').data.offer.fees).toBe(9100);
});

test('S18 auto-save — edits persist without Save, and switching never prompts', async ({ page }) => {
  let asked = false;
  page.on('dialog', (d) => { asked = true; d.dismiss(); });
  await loadSample(page);
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '777000');   // fill + blur commits
  await page.waitForTimeout(600);                          // let the auto-save debounce fire
  await page.click('button[aria-label="Next property"]');  // must NOT show an unsaved-changes prompt
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.deal-strip input[aria-label="Offer price"]')).toHaveValue('$777,000');
  expect(asked).toBe(false);
});
