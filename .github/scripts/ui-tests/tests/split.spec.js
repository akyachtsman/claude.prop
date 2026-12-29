// split.spec.js — S83: your share with partners (js/split.js), at each project's own size.

import { test, expect } from './lib/fixtures.js';
import { fitProblems } from './lib/fit.js';
import { installSignedIn } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

test('S83 Your share with partners — from Cash to close, kept with the deal, and moving no figure', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);   // four page loads: see S31's budget
  renderWitness();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const settings = { id: 'app-settings', schemaVersion: 1, name: 'x', values: { cashToInvest: 100000 } };
  // Sold at a 2.5% CAP, so there is something above the preferred return.
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha', exit: { cap: 0.025 } }, settings] });
  const cash = page.locator('.cash-modal'), box = page.locator('.split-modal'), button = page.locator('.cash-btn');
  const open = cash.locator('button[aria-label="Your share with partners"]');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  await expect(page.locator('#view')).not.toContainText(/partner/i);
  const kpis = await page.locator('.kpi__value').allTextContents();
  await expect(button).toHaveText('$255,030 over your cash');

  // On the fees typed in the window under it, which keep.
  await button.click();
  await cash.getByLabel('Title and escrow').fill('4,970');
  await open.click();
  await expect(box).toContainText('Type your share of the cash.');
  await box.getByLabel('Preferred return').fill('10');       // without a share there is nothing to save, and what was typed stays
  await box.locator('.btn-primary').click();
  await expect(box.getByLabel('Your share of the cash')).toBeFocused();
  await expect(box.getByLabel('Preferred return')).toHaveValue('10');
  await box.getByLabel('Preferred return').fill('8');
  await box.getByLabel('Your share of the cash').fill('10');
  await expect(box.locator('.dialog-facts')).toContainText('$36,000');
  const row = (label) => box.locator('.split-table tr', { hasText: label }).locator('td');
  await expect(row('IRR a year').nth(1)).toHaveText(await row('IRR a year').nth(0).textContent());   // blank: the same as the cash
  await box.getByLabel('Your share above that').fill('150');
  await box.getByLabel('Your share above that').blur();
  await expect(box.getByLabel('Your share above that')).toHaveValue('100');   // what is counted is what is shown
  await box.getByLabel('Your share above that').fill('30');
  await expect(box.locator('.releasing-answer')).toContainText('more than 10% of it.');
  await expect(row('Put in at closing')).toHaveText(['-$360,000', '-$36,000', '-$324,000']);
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await fitProblems(box, { timeout: 10_000 })).toEqual([]);
  expect(await box.locator('.table-wrap').evaluate((t) => t.scrollWidth - t.clientWidth), 'every column is on screen').toBeLessThanOrEqual(0);
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(cash).toContainText(/You put in \$36,000\. You earn [\d.]+% a year\./);
  await expect(cash.getByLabel('Title and escrow')).toHaveValue('4,970');
  await expect(cash).toContainText('$64,000 left after your share.');
  await cash.locator('button:has-text("Cancel")').click();
  await expect(button).toHaveText('Fits your cash');
  expect(await page.locator('.kpi__value').allTextContents()).toEqual(kpis);
  await expect.poll(() => rows.get('a').data.split).toEqual({ cash: 0.1, pref: 0.08, profit: 0.3 });

  // On the report only when ticked.
  await page.goto('./#/report/a');
  await expect(page.locator('.report')).not.toContainText(/partners/i);
  await page.locator('.report-controls').getByLabel('Split with partners').check();
  await expect(page.locator('.report-section--split')).toContainText('I put in 10% of the cash and partners 90%.');

  // A fresh device: kept with the account, Cancel changes nothing, and clearing the share ends it.
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await button.click();
  await open.click();
  await expect(box.getByLabel('Your share above that')).toHaveValue('30');
  await box.getByLabel('Your share of the cash').fill('');
  await box.locator('button:has-text("Cancel")').click();
  await expect(cash).toContainText('You put in $35,503');
  await open.click();
  await box.getByLabel('Your share of the cash').fill('');
  await box.locator('.btn-primary').click();
  await expect(cash).toContainText('Split the cash, a preferred return and the profit with partners.');
  await expect.poll(() => 'split' in rows.get('a').data).toBe(false);

  // Storage full: the save says so itself, and the fee typed under it stays.
  await cash.getByLabel('Title and escrow').fill('1,234');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await open.click();
  await box.getByLabel('Your share of the cash').fill('20');
  await box.locator('.btn-primary').click();
  await expect(cash).toContainText('You put in $71,253.');
  await expect(cash.getByLabel('Title and escrow')).toHaveValue('1,234');
  expect(errors).toEqual([]);
});
