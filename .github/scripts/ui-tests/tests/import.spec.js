// import.spec.js — S74: a rent roll or offering memorandum through Import, at each project's own size.

import { fileURLToPath } from 'node:url';
import { test, expect } from './lib/fixtures.js';
import { installSignedIn } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

test('S74 import \u2014 a rent roll or offering memorandum is read on the device, shown, and saved only when confirmed', async ({ page, baseURL, renderWitness }) => {
  renderWitness();
  test.setTimeout(90_000);
  const errors = [], away = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(new URL(baseURL).origin) && !/supabase\.co|^(blob|data):/.test(r.url())) away.push(r.url()); });
  const { rows } = await installSignedIn(page, { seed: [sampleProperty()] });
  const review = page.locator('dialog.review-modal'), input = page.locator('.import-modal input[type=file]');
  const open = async () => { await page.goto('./', { waitUntil: 'load' }); await page.click('#nav-properties'); await page.waitForSelector('.lcard'); await page.click('.toolbar button:text-is("Import listing or rent roll")'); await expect(page.locator('.import-modal')).toBeVisible(); };
  const fixture = (name) => fileURLToPath(new URL(`../../../../tests/fixtures/${name}`, import.meta.url));
  const row = (text) => review.locator('tbody tr', { hasText: text });

  // (a) what cannot be read says why, under the box, and leaves the box ready
  await open();
  await input.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0]) });
  await expect(page.locator('.import-modal .inline-msg.err')).toContainText('photo.jpg: This is not a PDF, an Excel workbook or a CSV file.');
  await expect(page.locator('.import-upload button')).toHaveText('Choose file');

  // (b) an invented offering memorandum: details, tenants, expenses, the seller's numbers
  await input.setInputFiles(fixture('offering-memorandum.pdf'));
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByLabel('Name', { exact: true })).toHaveValue('Juniper Corner Shops');
  await expect(review.locator('h3')).toHaveText(['Tenants: 6, and 1 empty space', 'Expenses, a year', 'The seller\u2019s numbers', 'Details']);
  await expect(review.locator('.review-notes li')).toHaveText([/rents read add up/, /expenses read add up/]);
  await expect(row('Sample Dental')).toContainText('2,400$4,800Jun 30, 20302 x 5 years3.00%Pays its share');
  await expect(row('Vacant (Unit 106)')).toContainText('1,300$0');
  await expect(row('Asking price')).toContainText('$2,950,000');
  await review.getByLabel('Take Pest control').uncheck();
  await review.getByRole('button', { name: 'Cancel' }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator('.lcard')).toHaveCount(1);                 // looked at, nothing saved

  // (c) taken into a new property, without the unticked line
  await open();
  await input.setInputFiles(fixture('offering-memorandum.pdf'));
  await review.getByLabel('Take Pest control').uncheck({ timeout: 20_000 });
  await review.getByRole('button', { name: 'Add property' }).click();
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.income-table input[aria-label*="ame"]').first()).toHaveValue('Sample Dental');
  const costs = () => [...rows.values()].find((r) => r.name === 'Juniper Corner Shops')?.data.expenses.map((e) => e.label) || [];
  await expect.poll(() => costs().length).toBeGreaterThan(0);
  expect(costs()).not.toContain('Pest control');

  // (d) into a deal already here: its tenants are replaced, its details kept, one Undo takes it back
  await open();
  await input.setInputFiles(fixture('rent-roll.xlsx'));
  await expect(review).toBeVisible();
  await review.getByLabel('Put it in').selectOption({ label: '715 Plumas St \u2014 Commercial' });
  await expect(review).toContainText('The ticked rows replace the');
  await expect(review.getByLabel('Take Rentable SF')).not.toBeChecked();
  await review.getByLabel('Take Rentable SF').check();
  // a tenant left out stays out when the target changes
  const one = review.getByRole('checkbox', { name: /^Take (?!all)/ }).first();
  await one.uncheck();
  await review.getByLabel('Put it in').selectOption({ label: 'A new property' });
  await expect(one).not.toBeChecked();
  await one.check();
  await review.getByLabel('Put it in').selectOption({ label: '715 Plumas St \u2014 Commercial' });
  await review.getByLabel('Take Rentable SF').check();
  // offline nothing is saved, and nothing that was read or ticked is lost
  await page.context().setOffline(true);
  await review.getByRole('button', { name: 'Update property' }).click();
  await expect(page.getByText('Reconnect, then press it again.')).toBeVisible();
  await expect(review.getByLabel('Take Rentable SF')).toBeChecked();
  const again = page.waitForResponse((r) => /\/rest\/v1\/properties/.test(r.url()) && r.request().method() === 'GET');   // back online, the deals are read again
  await page.context().setOffline(false);
  await (await again).finished();
  await expect(page.locator('body')).not.toHaveClass(/is-readonly/);
  // another tab saves the deal meanwhile: nothing is taken until it has been looked at again
  const [id, held] = [...rows].find(([, r]) => /^715 Plumas/.test(r.data.name || ''));
  rows.set(id, { ...held, data: { ...held.data, updatedAt: 'elsewhere' } });
  await page.evaluate((deal) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).map((d) => (d.id === deal.id ? deal : d))));
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: localStorage.getItem(key) }));
  }, rows.get(id).data);
  await review.getByRole('button', { name: 'Update property' }).click();
  await expect(page.getByText('That property was changed meanwhile.')).toBeVisible();
  await expect(review).toHaveCount(1);
  await expect(review.getByLabel('Put it in')).toHaveValue(id);
  await expect(review.getByLabel('Take Rentable SF')).not.toBeChecked();   // a detail the deal has by now starts unticked again
  await review.getByRole('button', { name: 'Update property' }).click();
  await page.waitForSelector('.kpi-strip');
  const first = page.locator('.income-table input[aria-label*="ame"]').first();
  await expect(first).toHaveValue('Sample Dental');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(first).not.toHaveValue('Sample Dental');

  // (e) cells pasted out of a spreadsheet
  await open();
  await page.fill('.import-ta', 'Tenant\tSF\tMonthly Rent\nSample One\t1,000\t2,000\nSample Two\t900\t1,500');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(row('Sample Two')).toContainText('900$1,500');
  await expect(review.getByLabel('Its rents are')).toHaveCount(0);

  // (f) rents that do not say whose period they are: read one way, and changed by the person
  await review.getByRole('button', { name: 'Cancel' }).click();
  await open();
  await page.fill('.import-ta', 'Tenant\tSF\tRent\nSample One\t20,000\t120,000\nSample Two\t10,000\t60,000');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(row('Sample Two')).toContainText('10,000$60,000');
  await expect(review.locator('.review-notes')).toContainText('They are read as monthly');
  await review.getByLabel('Its rents are').selectOption('yr');
  await expect(row('Sample Two')).toContainText('10,000$5,000');
  await expect(review.locator('.review-notes')).toBeHidden();   // what it said was of the other period

  // (g) a roll of all a building's units says how many are rented, before anything is saved
  await review.getByRole('button', { name: 'Cancel' }).click();
  await open();
  await page.fill('.import-ta', 'Total Units\t3\n\nUnit\tSF\tMonthly Rent\n1\t600\t1,500\n2\t600\t1,500\n3\t600\t0');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await expect(review.locator('h3').first()).toHaveText('Tenants: 2, and 1 empty space');
  await expect(review).toContainText('Units rented becomes 2 of 3.');
  expect(away).toEqual([]);
  expect(errors).toEqual([]);
});

test('S74 slow and refused saves \u2014 What was read waits for the account, and a refused save loses nothing', async ({ page }) => {
  test.setTimeout(60_000);
  const { rows } = await installSignedIn(page, { seed: [sampleProperty()] });
  const review = page.locator('dialog.review-modal'), refused = page.locator('.toast', { hasText: "Couldn't save" });
  let letGo, refuse = true, held = new Promise((r) => { letGo = r; });
  await page.route('**/rest/v1/properties**', async (route) => {
    if (!['POST', 'PATCH'].includes(route.request().method())) return route.fallback();
    await held;
    return refuse ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }) : route.fallback();
  });
  const before = JSON.stringify([...rows.values()].map((r) => r.data));
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await page.click('.toolbar button:text-is("Import listing or rent roll")');
  await page.fill('.import-ta', 'Tenant\tSF\tMonthly Rent\nSample One\t1,000\t2,000\nSample Two\t900\t1,500');
  await page.click('.import-modal .dialog-footer .btn-primary');
  for (const [into, button] of [['715 Plumas St \u2014 Commercial', 'Update property'], ['A new property', 'Add property']]) {
    refuse = true;
    await review.getByLabel('Put it in').selectOption({ label: into });
    if (into === 'A new property') await review.getByLabel('Name', { exact: true }).fill('Twice Tried');
    await review.getByLabel('Take Sample Two').uncheck();
    await review.getByRole('button', { name: button }).click();
    await expect(review.getByRole('button', { name: 'Saving\u2026' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(review).toHaveCount(1);                                   // busy: nothing throws it away
    await expect(page.locator('.toast', { hasText: /Property (added|updated)/ })).toHaveCount(0);
    letGo();
    await expect(refused).toBeVisible();
    await expect(review.getByRole('button', { name: button })).toBeEnabled();
    await expect(review.getByLabel('Put it in').locator('option:checked')).toHaveText(into);
    await expect(review.getByLabel('Take Sample Two')).not.toBeChecked();
    if (into === 'A new property') await expect(review.getByLabel('Name', { exact: true })).toHaveValue('Twice Tried');
    expect(JSON.stringify([...rows.values()].map((r) => r.data))).toBe(before);
    held = new Promise((r) => { letGo = r; });
    await expect(refused).toHaveCount(0, { timeout: 15_000 });
  }
  // pressed again, it goes through
  refuse = false; letGo();
  await review.getByRole('button', { name: 'Add property' }).click();
  await page.waitForSelector('.kpi-strip');
  await expect(review).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Property added.' })).toBeVisible();
  const made = [...rows.values()].filter((r) => r.name === 'Twice Tried');
  expect(made.map((r) => r.data.tenants.map((t) => t.name))).toEqual([['Sample One']]);
});

test('S74 signed out while saving \u2014 the sign-in page shows, with no What was read over it', async ({ page }) => {
  await installSignedIn(page, { seed: [sampleProperty()] });
  await page.route('**/rest/v1/properties**', (route) => (['POST', 'PATCH'].includes(route.request().method())
    ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"PGRST301","message":"JWT expired"}' }) : route.fallback()));
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-properties');
  await page.waitForSelector('.lcard');
  await page.click('.toolbar button:text-is("Import listing or rent roll")');
  await page.fill('.import-ta', 'Tenant\tSF\tMonthly Rent\nSample One\t1,000\t2,000\nSample Two\t900\t1,500');
  await page.click('.import-modal .dialog-footer .btn-primary');
  await page.locator('dialog.review-modal').getByRole('button', { name: 'Add property' }).click();
  await expect(page.locator('.toast', { hasText: 'Signed out.' })).toBeVisible();
  await expect(page.locator('input[type=password]').first()).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});
