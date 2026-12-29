// choices.spec.js — S80: hold, sell or refinance on Owned (js/choices.js), at each project's own size.

import { test, expect } from './lib/fixtures.js';
import { installSignedIn } from './_supabase-mock.js';
import { shortDate } from '../../../../js/format.js';
import { sampleProperty } from '../../../../js/sample.js';

test('S80 Hold, sell or refinance — each owned building three ways today, from the figures already on Owned, and nothing saved', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  // The worked example: worth $2,000,000, $1,100,000 owed, $150,000 of income, $96,000 of payments.
  const example = { ...sampleProperty(), id: 'a', name: 'Alpha', track: { stage: 'Closed' }, offer: { offerPrice: 2000000, fees: 0, improvements: 0 },
    loans: [{ ltv: 0.55, rate: 96000 / 1100000, termYears: 25, maturityYears: 0, type: 'IO' }], owned: { boughtOn: '2025-09-22', rent: 190000, expenses: 40000 } };
  const { rows } = await installSignedIn(page, { seed: [example, { ...sampleProperty(), id: 'b', name: 'Beta', track: { stage: 'Closed' } },
    { ...sampleProperty(), id: 'c', name: 'Gamma', track: { stage: 'Closed' }, owned: { rent: 1000, expenses: 5000 } }] });
  await page.goto('./#/owned', { waitUntil: 'load' });
  const table = page.locator('.owned-table', { hasText: 'Hold: equity earns' }), row = (name) => table.locator('tbody tr', { hasText: name });
  const cells = (name) => row(name).locator('td');
  await expect(table).toBeVisible();
  const before = JSON.stringify([...rows.values()].map((r) => r.data));

  await expect(cells('Alpha')).toHaveText(['6.00%$54,000 a year', '$780,000after $120,000 to sell', '$272,000$1,400,000 loan at 6.69%', '$34,563$54,000 now']);
  // Planned income says so, a loan the income cannot carry is money to pay in, and no bought day is said.
  await expect(cells('Beta').nth(0)).toContainText('a year as planned');
  await expect(cells('Beta').nth(2)).toHaveClass(/neg/);
  await expect(cells('Beta').nth(3)).toContainText('now, as planned');
  await expect(page.locator('#view')).toContainText('The whole loan counts as still owed on Beta, Gamma: press Update to enter the day you bought each.');
  await expect(cells('Gamma').nth(2)).toHaveText('—no income to carry a loan');   // no loan to speak of, so no figures for one
  await expect(page.locator('#view')).toContainText('Loan rates are the ones on Markets, entered ');

  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(JSON.stringify([...rows.values()].map((r) => r.data))).toBe(before);
  expect(errors).toEqual([]);
});

test('S80 Hold, sell or refinance — rates the weekly run refreshed are dated by the run, and called old only when they are', async ({ page, renderWitness }) => {
  renderWitness();
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA');
  const seen = async (conditions) => {
    await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', track: { stage: 'Closed' } },
      { id: 'app-settings', name: 'Settings', archived: true, info: {}, offer: {}, schemaVersion: 1, updatedAt: 'v1', values: { market: { markets: [], conditions } } }] });
    await page.goto('about:blank');
    await page.goto('./#/owned', { waitUntil: 'load' });
    return page.locator('.view-note', { hasText: 'Loan rates are the ones on Markets' });
  };
  const fresh = await seen({ asOf: daysAgo(45), ratesAsOf: daysAgo(3), commercialLoan: 0.061 });
  await expect(fresh).toContainText(`Markets, as of ${shortDate(daysAgo(3))}.`);
  await expect(fresh).not.toContainText('over 30 days old');
  await expect(page.locator('.owned-table', { hasText: 'Hold: equity earns' })).toContainText('loan at 6.10%');
  await expect(await seen({ asOf: daysAgo(60), ratesAsOf: daysAgo(45) })).toContainText('They are over 30 days old');
});
