// plan.spec.js — S81: the plan a deal closes on (js/plan.js), at each project's own size.

import { test, expect } from './lib/fixtures.js';
import { installSignedIn } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

test('S81 Plan at closing — taken when a deal is marked Closed, and unmoved by later edits to its page', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const { rows } = await installSignedIn(page, { seed: [
    { ...sampleProperty(), id: 'a', name: 'Alpha', track: { stage: 'Under contract', next: '', nextDate: '' }, owned: { rent: 100000, expenses: 20000 } },
  ] });
  const stored = () => rows.get('a').data;
  const stage = page.locator('select[aria-label="Stage"]'), offer = page.locator('input[aria-label="Offer price"]');
  const setOffer = async (v) => { await offer.fill(v); await offer.press('Enter'); await expect.poll(() => stored().offer.offerPrice).toBe(Number(v)); };
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.click('.topbar__edit');
  await stage.selectOption('Closed');
  await expect.poll(() => stored().plan?.offer.offerPrice).toBe(1300000);
  await setOffer('1500000');
  expect(stored().plan.offer.offerPrice).toBe(1300000);

  // Owned: what was paid, the loan and the plan are the closing's, not the page's:
  // straight after, back from another page, and read afresh from the account.
  const totals = page.locator('.owned-totals dd'), plan = page.locator('.owned-table').nth(1).locator('tbody tr');
  const heldAtClosing = async () => {
    await expect(totals.first()).toHaveText('$1,300,000');
    await expect(totals.nth(1)).toHaveText('$944,970');
    await expect(plan).toHaveText([/Alpha.*planned \$85,500.*planned \$23,373.*planned \$62,127.*planned 0\.84/]);
  };
  const fresh = async () => { await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); };
  await page.click('#nav-properties');
  await page.click('#nav-owned');
  await heldAtClosing();
  await page.click('#nav-home');
  await page.click('#home-owned');
  await heldAtClosing();
  await fresh();
  await heldAtClosing();
  await expect(page.locator('main')).toContainText('as it stood when you closed it');

  // Reopened and closed again takes a new one; Undo, past both, brings the first back.
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.click('.topbar__edit');
  await stage.selectOption('Under contract');
  await expect.poll(() => 'plan' in stored()).toBe(false);
  await stage.selectOption('Closed');
  await expect.poll(() => stored().plan?.offer.offerPrice).toBe(1500000);
  const undo = page.locator('button[aria-label="Undo last change"]');
  await undo.click();
  await expect.poll(() => 'plan' in stored()).toBe(false);
  await undo.click();
  await expect.poll(() => stored().plan?.offer.offerPrice).toBe(1300000);
  await page.click('#nav-home');
  await page.click('#home-owned');
  await heldAtClosing();
  await fresh();
  await heldAtClosing();
  expect(errors).toEqual([]);
});
