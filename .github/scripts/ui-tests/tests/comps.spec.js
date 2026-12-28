// comps.spec.js — S75: comparable buildings (js/comps.js), at each project's own size.

import { test, expect } from './lib/fixtures.js';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

test('S75 Comps — sales, rents and asking prices from Targets say what a deal is worth, from Deal checks, and move no figure', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  const listing = (id, name, over) => ({ ...sampleProspects()[1], id, name, last_seen: new Date().toISOString().slice(0, 10), price: 1200000, size_sf: 10000, cap_rate: 0.08, ...over });
  const { rows } = await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'a', name: 'Alpha' }],
    prospects: [listing('l1', 'First St'), listing('l2', 'Second St', { price: 1400000, cap_rate: null }), listing('l3', 'Huge St', { size_sf: 90000 })] });
  const checks = page.locator('.checks-btn'), into = page.locator('.checks-modal .comps-lines button'), box = page.locator('.comps-modal');
  const answer = box.locator('.releasing-answer'), row = (label) => box.locator('.comps-table tbody tr', { hasText: label });
  await page.goto('./#/analysis', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  await expect(page.locator('#view')).not.toContainText('Comps');    // nothing of it on the deal's page
  const figures = async () => [await page.locator('.kpi__value').allTextContents(), await checks.textContent()];
  const before = await figures();

  // The two listings of its Type and size already say something.
  await checks.click();
  await into.click();
  await expect(page.locator('.checks-modal')).toHaveCount(0);
  await expect(answer).toHaveText('Similar asking prices put this building at about $833,000 to $1,503,000. Your offer is $1,300,000.');
  await box.locator('summary', { hasText: 'Asking prices from Targets (2 of 2 counted)' }).click();
  await box.getByLabel('Second St').uncheck();
  await expect(box.locator('summary').first()).toHaveText('Asking prices from Targets (1 of 2 counted)');
  await expect(row('Price per SF')).toHaveText('Price per SF—$120.00of 1$112.44');

  // A sale by hand: what is missing is said beside it; then more, pasted.
  await box.getByLabel('Address').fill('100 Main St');
  await box.getByLabel('Price $').fill('1,000,000');
  await box.locator('button:has-text("Add comp")').click();
  await expect(box).toContainText('Enter its SF, or its CAP.');
  await box.getByLabel('SF', { exact: true }).fill('10,000');
  await box.locator('button:has-text("Add comp")').click();
  await expect(box).toContainText('Only 1 sale: a hint, not a price.');
  await box.locator('summary', { hasText: 'Paste rows' }).click();
  await box.getByLabel('Rows').fill('Address\tSale date\tSale price\tBldg SF\tCap rate\n200 Main St\t3/15/2026\t$1,200,000\t10,000\t7%\n300 Main St\t2/15/2026\t$1,300,000\t10,000\t\nNo numbers\t\t\t\t');
  await box.locator('button:has-text("Add these rows")').click();
  await expect(box).toContainText('2 comps added. 1 row left out');
  await expect(answer).toHaveText('Similar sales put this building at about $952,000 to $1,387,000. Your offer is $1,300,000.');
  await expect(row('Worth by SF')).toHaveText('Worth by SF$1,387,000$1,387,000$1,300,000');

  // A rent typed and not added yet is kept by Save.
  await box.getByLabel('What').selectOption('rent');
  await box.getByLabel('Rent, $ a month per SF').fill('1.25');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  expect(await figures()).toEqual(before);
  await expect.poll(() => (rows.get('a').data.comps || { rows: [] }).rows.length).toBe(4);
  expect(rows.get('a').data.comps.skip).toEqual(['l2']);

  // Kept with the account, summed up in Deal checks, and Cancel changes nothing.
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await checks.click();
  await expect(page.locator('.comps-lines')).toContainText('Similar sales put this building at about $952,000 to $1,387,000.');
  await expect(into).toHaveText('Comps (4)');
  await into.click();
  await expect(box).toContainText('Rent: similar space goes for $1.25 a month per SF (1). This deal gets $0.84.');
  await box.locator('button[aria-label="Remove 100 Main St"]').click();
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  await expect(checks).toBeFocused();
  expect(rows.get('a').data.comps.rows).toHaveLength(4);
  expect(errors).toEqual([]);
});
