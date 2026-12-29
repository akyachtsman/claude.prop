// exchange.spec.js — S84: a building marked sold and its 1031 exchange
// (js/exchange.js), at each project's own size.

import { readFileSync } from 'node:fs';
import { test, expect } from './lib/fixtures.js';
import { fitProblems } from './lib/fit.js';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}
// A day `n` days from today, on the browser's own clock.
const day = (page, n) => page.evaluate((k) => { const d = new Date(); d.setDate(d.getDate() + k); return d.toLocaleDateString('en-CA'); }, n);
const noSideways = (page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('S84 1031 exchange — a building marked sold leaves Owned, and its dates and price reach Home, the calendar, deals and listings', async ({ page, renderWitness }) => {
  test.setTimeout(90_000);
  renderWitness();
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  const listing = (id, name, price) => ({ ...sampleProspects()[1], id, name, price, status: 'new' });
  const closed = { track: { stage: 'Closed', next: '', nextDate: '' }, owned: { boughtOn: '2020-05-01' } };
  const { rows } = await installSignedIn(page, {
    seed: [deal('a', 'Alpha', closed), deal('b', 'Bravo', closed), deal('c', 'Charlie'),
      deal('d', 'Delta', { offer: { ...sampleProperty().offer, offerPrice: 2000000 }, split: { cash: 0.25, pref: 0.08, profit: null } })],
    prospects: [listing('l1', 'Big St', 2000000), listing('l2', 'Small St', 900000), { ...listing('l3', 'Gone St', 3000000), status: 'dismissed' }],
  });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  const analysis = () => page.locator('#view').innerText();
  const before = await analysis();

  await page.goto('./#/owned', { waitUntil: 'load' });
  await expect(page.locator('.owned-totals dd').first()).toHaveText('$2,600,000');
  const sell = page.locator('button[aria-label="Mark Alpha sold"]'), box = page.locator('dialog.owned-modal');
  const act = box.locator('.btn-primary');

  // What is missing is said at its field; a sale still to come is not one.
  await sell.click();
  await act.click();
  await expect(box).toContainText('Enter the day the sale closed.');
  await box.getByLabel('Sale closed on').fill(await day(page, 3));
  await act.click();
  await expect(box).toContainText('That day has not come yet.');
  await box.getByLabel('Sale closed on').fill('2020-04-01');
  await act.click();
  await expect(box).toContainText('You bought it on May 1, 2020.');
  const bought = box.getByLabel(/^Replacement bought/);
  await box.getByLabel('Sale closed on').fill('2021-02-01');                 // long over: it can be ticked done at once
  await expect(bought).toBeVisible();
  const on = await day(page, -10);
  await box.getByLabel('Sale closed on').fill(on);
  await act.click();
  await expect(box).toContainText('Enter the sale price');
  // What cannot be read is put back and said; "1.5M" is the full amount.
  await box.getByLabel('Sale price $').fill('about two');
  await box.getByLabel('Selling costs $').focus();
  await expect(box).toContainText('is not a number');
  await expect(box.getByLabel('Sale price $')).toHaveValue('');
  await box.getByLabel('Sale price $').fill('1.5M');
  await expect(box.locator('dd').nth(2)).toHaveText('$1,500,000');
  await box.getByLabel('Sale price $').fill('1,500,000');
  await box.getByLabel('Selling costs $').fill('1500000');
  await act.click();
  await expect(box).toContainText('have to be less than the sale price');
  await box.getByLabel('Selling costs $').fill('100000');
  await expect(bought).toBeHidden();
  await expect(box.locator('dd').nth(2)).toHaveText('$1,400,000');
  await expect(box).toContainText('not tax advice');
  expect(await fitProblems(box, { timeout: 10_000 })).toEqual([]);

  // Cancel changes nothing; marked, it leaves the totals for Sold.
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.owned-totals dd').first()).toHaveText('$2,600,000');
  await sell.click();
  await box.getByLabel('Sale closed on').fill('2021-02-01');
  await bought.check();                                                      // then the date is corrected: the tick goes with it
  await box.getByLabel('Sale closed on').fill(on);
  await box.getByLabel('Sale price $').fill('1,500,000');
  await box.getByLabel('Selling costs $').fill('100000');
  await act.click();
  await expect(box).toHaveCount(0);
  await expect(page.locator('.owned-totals dd').first()).toHaveText('$1,300,000');
  const sold = page.locator('.owned-table', { hasText: 'Name a replacement by' }).locator('tbody tr');
  await expect(sold).toHaveText(/Alpha.*In 35 days.*In 170 days.*\$1,400,000.*for \$1,500,000/);
  await noSideways(page);
  await expect.poll(() => rows.get('a').data.sold?.price).toBe(1500000);
  expect(rows.get('a').data.sold.bought).toBe(false);
  const head = page.locator('.home-head--action', { hasText: 'Sold' });
  const [own] = await Promise.all([page.waitForEvent('download'), head.locator('button').click()]);
  expect(readFileSync(await own.path(), 'utf8')).toContain('1031 exchange: name the replacement');

  // Home, and the calendar file.
  await page.goto('./#/', { waitUntil: 'load' });
  await expect(page.locator('#home-owned')).toContainText('1 property, equity $');
  await expect(page.locator('.home-steps')).toContainText('1031 exchange: name the replacement in writing');
  await expect(page.locator('.home-steps')).toContainText('1031 exchange: close on the replacement');
  await noSideways(page);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Add to calendar")')]);
  const ics = readFileSync(await file.path(), 'utf8').replace(/\r\n /g, '');
  for (const n of [35, 170]) expect(ics).toContain(`DTSTART;VALUE=DATE:${(await day(page, n)).replace(/-/g, '')}\r\nSUMMARY:1031 exchange: `);

  // Deals still being worked on, and listings, against what a replacement has to cost.
  await page.goto('./#/properties', { waitUntil: 'load' });
  const card = (name) => page.locator('.lcard', { hasText: name });
  await expect(card('Charlie')).toContainText('$100,000 short for your 1031 exchange, on its own.');
  // Large enough on its price, but bought with partners.
  await expect(card('Delta').locator('.lcard__replaces')).toHaveText('With partners, your share may not count for your 1031 exchange. Ask your tax adviser.');
  await expect(card('Alpha').locator('.lcard__stage')).toHaveText('Sold');
  await expect(card('Bravo').locator('.lcard__replaces')).toHaveCount(0);
  await expect(page.locator('#nav-owned')).toHaveText('Owned (1)');
  await page.goto('./#/targets', { waitUntil: 'load' });
  const row = (name) => page.locator('.targets-table tbody tr', { hasText: name });
  await expect(row('Big St')).toContainText('Large enough for your 1031 exchange');
  await expect(row('Small St')).toContainText('$500,000 short for your 1031 exchange, on its own');
  await page.click('#targets-tab-dismissed');
  await expect(row('Gone St')).toBeVisible();
  await expect(page.locator('.targets-replaces')).toHaveCount(0);
  await page.click('#targets-tab-new');
  await noSideways(page);

  // The deal's own page has not moved.
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  await page.mouse.move(0, 0);                      // off the numbers, whose formula shows under the pointer
  await expect.poll(analysis).toBe(before);

  // Named, listings have nothing more to say; the closing date stays.
  await page.goto('./#/owned', { waitUntil: 'load' });
  await page.click('button[aria-label="Edit the sale of Alpha"]');
  await expect(box.getByLabel('Sale price $')).toHaveValue('1,500,000');
  await box.getByLabel('Replacement named in writing').check();
  await act.click();
  await expect(sold).toContainText('Named');
  await page.goto('./#/targets', { waitUntil: 'load' });
  await expect(row('Big St')).toBeVisible();
  await expect(page.locator('.targets-replaces')).toHaveCount(0);

  // Not sold after all, once asked: back in Owned as it was.
  await page.goto('./#/owned', { waitUntil: 'load' });
  await page.click('button[aria-label="Edit the sale of Alpha"]');
  const ask = page.locator('dialog[open]', { hasText: 'Alpha is not sold?' });
  await box.locator('button:has-text("Not sold")').click();
  await ask.locator('button:has-text("Cancel")').click();
  await expect(box.getByLabel('Sale price $')).toHaveValue('1,500,000');
  await box.locator('button:has-text("Not sold")').click();
  await ask.locator('.btn-danger').click();
  await expect(page.locator('.owned-totals dd').first()).toHaveText('$2,600,000');
  await expect(sold).toHaveCount(0);
  await page.goto('./#/', { waitUntil: 'load' });
  await expect(page.locator('#home-owned')).toContainText('2 properties');
  await expect(page.locator('.home-steps')).toHaveCount(0);

  // Deleted on another device while its box is open: nothing is saved over it.
  await page.goto('./#/owned', { waitUntil: 'load' });
  await sell.click();
  await box.getByLabel('Sale closed on').fill(on);
  await box.getByLabel('Sale price $').fill('1,500,000');
  rows.delete('a');
  const fetched = page.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await fetched;
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('propanalytics.cloud') && localStorage[k].includes('"Alpha"')))).toBe(false);
  await act.click();
  await expect(box).toContainText('changed on another device');
  expect(errors).toEqual([]);
});

test('S84 1031 exchange, a date gone by — late, in red, on the Sold table', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./', { waitUntil: 'load' });
  const sold = { on: await day(page, -60), price: 1500000, costs: 0, exchange: true, extended: true };
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', track: { stage: 'Closed', next: '', nextDate: '' }, sold }] });
  await page.goto('./#/owned', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  const line = page.locator('.sale-date .targets-sub');
  await expect(line).toHaveText(['15 days late', 'In 120 days']);
  const color = (el) => el.evaluate((n) => getComputedStyle(n).color);
  const red = await page.evaluate(() => { const s = document.createElement('i'); s.style.color = 'var(--color-fail)'; document.body.append(s); return getComputedStyle(s).color; });
  expect(await color(line.nth(0))).toBe(red);
  expect(await color(line.nth(1))).not.toBe(red);

  // A five-digit year is a slip, not a day long past.
  await page.click('button[aria-label="Edit the sale of Alpha"]');
  const box = page.locator('dialog.owned-modal');
  await box.getByLabel('Sale closed on').evaluate((n) => { n.removeAttribute('max'); n.value = '12026-01-01'; });
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('That day has not come yet.');
  expect(errors).toEqual([]);
});

test('S84 1031 exchange, everything sold — Owned is still reached from Home and Properties', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', track: { stage: 'Closed', next: '', nextDate: '' }, sold: { on: '2026-01-05', price: 1500000, costs: 0, exchange: false } }] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-owned')).toContainText('Nothing owned now, 1 sold');
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.click('#nav-owned');
  await expect(page.locator('main')).toContainText('Nothing owned now.');
  await expect(page.locator('.owned-table tbody tr')).toHaveText(/Alpha.*—.*for \$1,500,000/);
  await expect(page.locator('main')).not.toContainText('tax advice');      // no exchange, no clock
  expect(errors).toEqual([]);
});
