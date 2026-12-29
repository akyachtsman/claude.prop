// papers.spec.js — S87: a listing and its rent roll in one import, from Properties and from
// Targets, at each project's own size.

import { fileURLToPath } from 'node:url';
import { test, expect } from './lib/fixtures.js';
import { fitProblems } from './lib/fit.js';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

const fixture = (name) => fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url));
const CREXI = 'https://www.crexi.com/properties/2606773/california-3091-marysville-boulevard';

// Boots signed in, and records errors and every request to another site.
async function boot(page, baseURL, opts) {
  const errors = [], away = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(new URL(baseURL).origin) && !/supabase\.co|^(blob|data):|^https:\/\/ex\.com\//.test(r.url())) away.push(r.url()); });
  await page.route('https://ex.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' }));
  const account = await installSignedIn(page, opts);
  await page.goto('./', { waitUntil: 'load' });
  return { ...account, errors, away };
}

test('S87 a listing and its rent roll \u2014 one import ends as one deal, and Not now leaves the listing as it is', async ({ page, baseURL, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const { rows, errors, away } = await boot(page, baseURL, { seed: [sampleProperty()] });
  const papers = page.locator('dialog.papers-modal'), review = page.locator('dialog.review-modal');
  const listing = async () => {
    await page.click('#nav-properties');
    await page.waitForSelector('.lcard');
    await page.click('.toolbar button:has-text("Import")');
    await page.fill('.import-ta', CREXI);
    await page.click('.import-modal .dialog-footer .btn-primary');
  };

  // (a) the listing is in, then its rent roll is asked for: the step fits, and links to the listing
  await listing();
  await expect(papers).toContainText('3091 Marysville Boulevard is in your properties.');
  await expect(papers.locator('a')).toHaveAttribute('href', CREXI);
  await expect(papers.locator('a')).toHaveAttribute('target', '_blank');
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await fitProblems(papers, { timeout: 10_000 })).toEqual([]);

  // (b) a file that cannot be read says why under the box, and the step stays
  const file = papers.locator('input[type=file]');
  await file.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0]) });
  await expect(papers.locator('.inline-msg.err')).toContainText('photo.jpg: This is not a PDF, an Excel workbook or a CSV file.');

  // choosing it was not typing: Escape still goes on without a file
  await page.keyboard.press('Escape');
  await expect(papers).toHaveCount(0);
  await page.waitForSelector('.kpi-strip');
  await listing();
  await page.click('.reimport-modal button:text-is("Update listing details")');

  // (c) Cancel in What was read comes back to the step
  await file.setInputFiles(fixture('offering-memorandum.pdf'));
  await expect(review.getByLabel('Put it in').locator('option:checked')).toHaveText('3091 Marysville Boulevard', { timeout: 20_000 });
  await review.getByRole('button', { name: 'Cancel' }).click();
  await expect(papers).toBeVisible();

  // (d) taken: the same deal, with the listing's own details and the document's tenants and expenses
  await file.setInputFiles(fixture('offering-memorandum.pdf'));
  await review.getByRole('button', { name: 'Update property' }).click({ timeout: 20_000 });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.switcher__name')).toContainText('3091 Marysville Boulevard');
  await expect(page.locator('.income-table input[aria-label*="ame"]').first()).toHaveValue('Sample Dental');
  await expect.poll(() => rows.size).toBe(2);
  const deal = () => [...rows.values()].find((r) => r.data.info.source === CREXI).data;
  await expect.poll(() => deal().tenants[0].name).toBe('Sample Dental');
  expect(deal().info).toMatchObject({ askingPrice: 950000, rentableSF: 2996, source: CREXI });
  expect(deal().offer.offerPrice).toBe(950000);
  expect(deal().expenses.find((e) => e.label === 'Pest control').amount).toBeGreaterThan(0);

  // (e) one Undo takes the document back and leaves the listing
  await page.click('button[aria-label="Undo last change"]');
  await expect.poll(() => deal().tenants[0].name).toBe('');
  expect(deal().info.askingPrice).toBe(950000);

  // (f) the same listing again, still without a tenant: updating it asks too, and every way out opens the deal
  for (const out of [
    () => papers.getByRole('button', { name: 'Not now' }).click(),
    () => papers.getByRole('button', { name: 'Close' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(5, 5),
  ]) {
    await listing();
    await page.click('.reimport-modal button:text-is("Update listing details")');
    await expect(papers).toBeVisible();
    await out();
    await expect(papers).toHaveCount(0);
    await page.waitForSelector('.kpi-strip');
  }
  expect(rows.size).toBe(2);

  // (g) with a tenant on it, updating the listing opens it at once
  await listing();
  await page.click('.reimport-modal button:text-is("Update listing details")');
  await file.setInputFiles(fixture('offering-memorandum.pdf'));
  await review.getByRole('button', { name: 'Update property' }).click({ timeout: 20_000 });
  await page.waitForSelector('.kpi-strip');
  await expect.poll(() => deal().tenants[0].name).toBe('Sample Dental');
  await listing();
  await page.click('.reimport-modal button:text-is("Update listing details")');
  await page.waitForSelector('.kpi-strip');
  await expect(papers).toHaveCount(0);
  expect(deal().tenants[0].name).toBe('Sample Dental');
  expect(away).toEqual([]);     // no listing site is opened, and the file goes nowhere
  expect(errors).toEqual([]);
});

test('S87 Targets \u2014 Add to my properties asks for the rent roll; Not now stays on Targets, a file fills the deal it made', async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const { rows, prospectRows, errors, away } = await boot(page, baseURL, { prospects: sampleProspects() });
  const papers = page.locator('dialog.papers-modal'), review = page.locator('dialog.review-modal');
  await page.click('#nav-targets');

  await page.click('button[aria-label="Add to my properties: 200 Low St"]');
  await expect(papers).toContainText('200 Low St is in your properties.');
  expect(prospectRows.get('200-low-sacramento').status).toBe('added');     // marked before it asks
  await papers.getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('h1')).toHaveText('Targets');
  await expect(page.locator('.row-actions button:focus')).toHaveCount(1);  // back on the list, not lost

  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  await papers.locator('input[type=file]').setInputFiles(fixture('rent-roll.xlsx'));
  await review.getByRole('button', { name: 'Update property' }).click({ timeout: 20_000 });
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.switcher__name')).toContainText('Corner Shops');
  await expect.poll(() => rows.get('target-100-high-sacramento').data.tenants[0].name).not.toBe('');
  expect(rows.get('target-100-high-sacramento').data.offer.offerPrice).toBe(1000000);
  expect(rows.size).toBe(2);

  // a listing with no price: the memorandum's asking price is the offer too, as it is when typed
  await page.click('#nav-targets');
  await page.click('button[aria-label="Add to my properties: The Plaza"]');
  await papers.locator('input[type=file]').setInputFiles(fixture('offering-memorandum.pdf'));
  await expect(review).toContainText('so it starts at the asking price, $2,950,000.', { timeout: 20_000 });
  await review.getByLabel('Take Asking price').uncheck();
  await expect(review).not.toContainText('starts at the asking price');
  await review.getByLabel('Take Asking price').check();
  await review.getByRole('button', { name: 'Update property' }).click({ timeout: 20_000 });
  await expect.poll(() => rows.get('target-name-the-plaza').data.offer.offerPrice).toBe(2950000);
  expect(away).toEqual([]);
  expect(errors).toEqual([]);
});

test('S87 slow and refused saves \u2014 two listings added at once are asked about one after the other, and a listing the account refused is not asked about', async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const { rows } = await boot(page, baseURL, { prospects: sampleProspects() });
  const papers = page.locator('dialog.papers-modal'), notNow = papers.getByRole('button', { name: 'Not now' });
  let letGo, refuse = false;
  const held = new Promise((r) => { letGo = r; });
  await page.route('**/rest/v1/properties**', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await held;
    return refuse ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }) : route.fallback();
  });
  await page.click('#nav-targets');
  await page.click('button[aria-label="Add to my properties: 200 Low St"]');
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  letGo();
  await expect(page.locator('[role="tab"]', { hasText: 'Added' })).toHaveText('Added (2)');
  await expect(papers).toHaveCount(1);
  const first = await papers.locator('p').first().textContent();
  await notNow.click();
  await expect(papers.locator('p').first()).toContainText(first.startsWith('200 Low St') ? 'Corner Shops' : '200 Low St');
  await notNow.click();
  await expect(papers).toHaveCount(0);
  await expect(page.locator('h1')).toHaveText('Targets');
  await expect(page.locator(':focus')).toHaveCount(1);

  // an import still being saved is asked about at once, and can be left; refused, the question goes away
  let free;
  const slow = new Promise((r) => { free = r; });
  await page.route('**/rest/v1/properties**', async (route) => {
    if (route.request().method() !== 'POST' || !refuse) return route.fallback();
    await slow;
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' });
  });
  const listing = async () => { await page.click('#nav-properties'); await page.waitForSelector('.lcard'); await page.click('.toolbar button:has-text("Import")'); await page.fill('.import-ta', CREXI); await page.click('.import-modal .dialog-footer .btn-primary'); };
  refuse = true;
  await listing();
  await expect(papers).toContainText('3091 Marysville Boulevard is in your properties.');
  free();
  await expect(page.locator('.toast', { hasText: "Couldn't save" })).toBeVisible();
  await expect(papers).toHaveCount(0);
  await expect(page.locator('h1')).toHaveText('Properties');               // no deal to open
  expect(rows.size).toBe(2);
  refuse = false;
  await listing();
  await expect(papers).toContainText('3091 Marysville Boulevard is in your properties.');
  await expect.poll(() => rows.size).toBe(3);

  // the deal goes to Archived elsewhere while its rent roll is asked for: that is said, not a second deal offered in silence
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).map((d) => (/^3091/.test(d.name) ? { ...d, archived: true } : d))));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  });
  await papers.locator('input[type=file]').setInputFiles(fixture('rent-roll.xlsx'));
  await expect(page.locator('.toast', { hasText: 'in Archived now' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('dialog.review-modal').getByLabel('Put it in').locator('option:checked')).toHaveText('A new property');
});

test('S87 while it is saving \u2014 a redrawn Targets still asks, a refused update takes its question away, and Import closes after a file it could not read', async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await boot(page, baseURL, { prospects: sampleProspects() });
  const papers = page.locator('dialog.papers-modal'), again = page.locator('dialog.reimport-modal'), box = page.locator('dialog.import-modal');
  let letGo, refuse = false;
  const held = new Promise((r) => { letGo = r; });
  await page.route('**/rest/v1/properties**', async (route) => {
    if (!['POST', 'PATCH'].includes(route.request().method())) return route.fallback();
    await held;
    return refuse ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }) : route.fallback();
  });
  await page.click('#nav-targets');
  const old = await page.waitForSelector('.targets-table');
  await page.click('button[aria-label="Add to my properties: 200 Low St"]');
  await page.click('#nav-properties');
  await page.click('#nav-targets');
  await page.waitForSelector('.targets-table');
  await expect.poll(() => old.evaluate((n) => n.isConnected)).toBe(false);   // the list was drawn again
  letGo();
  await expect(papers).toContainText('200 Low St is in your properties.');
  // Not now works while a file is still being read, and the file is then let go
  let load;
  const reader = new Promise((r) => { load = r; });
  await page.route('**/pdf.min.mjs', async (route) => { await reader; return route.fallback(); });
  await papers.locator('input[type=file]').setInputFiles(fixture('offering-memorandum.pdf'));
  await expect(papers.getByRole('button', { name: /^Reading/ })).toBeDisabled();
  await papers.getByRole('button', { name: 'Not now' }).click();
  await expect(papers).toHaveCount(0);
  const read = page.waitForResponse(/pdf\.worker/);
  load();
  await read;
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  const open = async () => { await page.click('#nav-properties'); await page.waitForSelector('.lcard'); await page.click('.toolbar button:has-text("Import")'); await expect(box).toBeVisible(); };
  const listing = async () => { await open(); await page.fill('.import-ta', CREXI); await box.locator('.dialog-footer .btn-primary').click(); };
  await listing();
  await papers.getByRole('button', { name: 'Not now' }).click();
  await page.waitForSelector('.kpi-strip');
  await listing();
  refuse = true;
  await again.getByRole('button', { name: 'Update listing details' }).click();
  await expect(page.locator('.toast', { hasText: "Couldn't save" })).toBeVisible();
  await expect(papers).toHaveCount(0);
  await page.waitForSelector('.kpi-strip');                                // the deal itself is still here, and opens

  await open();
  await box.locator('input[type=file]').setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0]) });
  await expect(box.locator('.inline-msg.err')).toContainText('photo.jpg');
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
});
