// repairs.spec.js — S78: big repairs and the yearly set-aside (js/repairs.js), at each
// project's own size.

import { test, expect } from './lib/fixtures.js';
import { fitProblems } from './lib/fit.js';
import { installSignedIn } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

// The day a year of the hold ends, counted from today.
const endOf = (year) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + 12 * year); return d.toISOString().slice(0, 10); };

// The worked example given to the user: $44,000 a year after costs and no loan or growth,
// and one lease ending in year 2 that takes $39,200 to re-let on the usual numbers.
function workedExample() {
  const p = sampleProperty(), t = { ...p.tenants[0], monthlyIncome: 2000, sf: 1000 }, end = new Date();
  end.setUTCMonth(end.getUTCMonth() + 18);
  p.loans.forEach((l) => { l.ltv = 0; });
  p.assumptions.cashflowAppr = 0;
  p.tenants = [{ ...t, name: 'Bakery', leaseExpires: end.toISOString().slice(0, 10) }, { ...t, name: 'Barber', leaseExpires: '' }];
  p.expenses = p.expenses.map((e, i) => ({ ...e, amount: i ? 0 : 4000, included: true, useDefault: false }));
  return { ...p, id: 'a', name: 'Alpha' };
}

test('S78 Big repairs — with a set-aside and re-leasing against the cash flow, in Lease rollover, moving no figure', async ({ page, renderWitness }) => {
  test.setTimeout(90_000);
  renderWitness();
  const errors = watchErrors(page);
  const own = { monthsEmpty: 6, improvementsPerSF: 20, commission: 0.06, leaseYears: 5 };   // a deal's own, the same as the usual ones today
  const { rows } = await installSignedIn(page, { seed: [workedExample(), { ...sampleProperty(), id: 'b', name: 'Vacant', tenants: [], releasing: own }] });
  const open = page.locator('button[aria-label="Lease rollover"]'), box = page.locator('.rollover-modal');
  const said = box.locator('.repairs-answer'), line = (i) => box.locator('.repairs-row').nth(i), year = (i) => box.locator('.repairs-table tbody tr').nth(i);
  const kept = () => rows.get('a').data.repairs;
  const show = async (id) => { await page.goto(`./#/p/${id}`, { waitUntil: 'load' }); await expect(page.locator('.kpi__value')).toHaveCount(15); };
  await show('a');
  await expect(page.locator('#view')).not.toContainText('repairs');          // nothing of it on the deal's page
  const figures = () => page.locator('.kpi__value').allTextContents(), before = await figures();

  // Before anything is typed: three repairs to fill in, no table and no warning.
  await open.click();
  await expect(box.locator('.repairs-row')).toHaveCount(3);
  await expect(box.locator('.repairs-table')).toHaveCount(0);
  await expect(said).not.toHaveClass(/neg/);

  // The worked example, to the dollar.
  await line(0).getByLabel('Cost $').fill('60,000');
  await line(0).getByLabel('Year').selectOption('3');
  await line(1).getByLabel('Cost $').fill('15,000');
  await expect(said).toHaveText("Big repairs take $75,000 over 5 years. With re-leasing, the deal's cash flow does not cover the cash needed in year 3.");
  await line(2).getByLabel('Cost $').fill('12,000');
  await line(2).getByLabel('Year').selectOption('5');
  await box.getByLabel('Set aside each year $').fill('10,000');
  await expect(said).toHaveText("Big repairs take $87,000 over 5 years, and the set-aside pays $42,000 of it. With re-leasing, the deal's cash flow does not cover the cash needed in years 2 and 3.");
  await expect(year(0).locator('td')).toHaveText(['$15,000Heating and cooling', '$10,000$0 left in it', '—', '$15,000', '$44,000', '$29,000']);
  await expect(year(1).locator('td')).toHaveText(['—', '—$10,000 left in it', '$39,200', '$49,200', '$44,000', '-$5,200']);
  await expect(year(2).locator('td')).toHaveText(['$60,000Roof', '$20,000$0 left in it', '—', '$50,000', '$44,000', '-$6,000']);
  await expect(year(4).locator('td')).toHaveText(['$12,000Parking lot', '$12,000$8,000 left in it', '—', '$10,000', '$44,000', '$34,000']);
  expect(await fitProblems(box, { timeout: 10_000 })).toEqual([]);

  // It follows the re-leasing numbers above it.
  await box.getByLabel('Months empty').fill('3');
  await expect(year(1).locator('td').nth(2)).toHaveText('$33,200');
  await box.getByLabel('Months empty').fill('6');

  // A repair named and not priced is asked about; Save keeps the rest once it is taken out.
  await box.locator('button:has-text("+ Add repair")').click();
  await expect(line(3).getByLabel('Repair', { exact: true })).toBeFocused();
  await line(3).getByLabel('Repair', { exact: true }).fill('Elevator');
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('Enter what it costs.');
  await line(3).getByRole('button', { name: 'Remove Elevator' }).click();
  await expect(box).not.toContainText('Enter what it costs.');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(await figures()).toEqual(before);
  await expect.poll(() => (kept() || { rows: [] }).rows).toEqual([
    { name: 'Roof', cost: 60000, by: endOf(3) }, { name: 'Heating and cooling', cost: 15000, by: endOf(1) }, { name: 'Parking lot', cost: 12000, by: endOf(5) }]);
  expect(kept().reserve).toBe(10000);
  expect(rows.get('a').data.releasing).toBeUndefined();                      // still on the usual numbers

  // Reopened, then on another device; Cancel changes nothing.
  await open.click();
  await expect(said).toContainText('does not cover the cash needed in years 2 and 3');
  await box.locator('button:has-text("Cancel")').click();
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await show('a');
  await open.click();
  await expect(line(0).getByLabel('Cost $')).toHaveValue('60,000');
  await expect(line(0).getByLabel('Year')).toHaveValue('3');
  await line(0).getByRole('button', { name: 'Remove Roof' }).click();
  await expect(box.locator('.repairs-row')).toHaveCount(2);
  await box.locator('button:has-text("Cancel")').click();
  await expect(box).toHaveCount(0);
  expect(kept().rows).toHaveLength(3);

  // The answer grows with the typing: a comma on its way to three digits is no error.
  await open.click();
  await line(0).getByLabel('Cost $').fill('');
  for (const [key, total] of [['7', '27,007'], ['0', '27,070'], [',', '27,070'], ['0', '27,700'], ['0', '34,000'], ['0', '97,000']]) {
    await line(0).getByLabel('Cost $').pressSequentially(key);
    await expect(said).toHaveText(new RegExp(`^Big repairs take \\$${total} `));
  }
  await box.locator('button:has-text("Cancel")').click();

  // What cannot be read as a number is asked about, never dropped.
  await open.click();
  await box.getByLabel('Set aside each year $').fill('ten');
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('“ten” is not a number');
  await box.getByLabel('Set aside each year $').fill('10,000');
  await line(0).getByLabel('Cost $').fill('sixty');
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('“sixty” is not a number');
  await line(0).getByLabel('Cost $').fill('-60000');
  await expect(box).not.toContainText('Enter an amount');
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('Enter an amount, like 60,000.');
  await box.locator('button:has-text("Cancel")').click();
  expect(kept().rows).toHaveLength(3);

  // Everything cleared: the deal is as it was.
  await open.click();
  for (const i of [0, 1, 2]) await line(i).getByLabel('Cost $').fill('');
  await box.getByLabel('Set aside each year $').fill('');
  await box.locator('.btn-primary').click();
  await expect.poll(kept).toBeUndefined();

  // An empty building has no lease to re-let, and its roof still wears out.
  await show('b');
  await open.click();
  await expect(box).toContainText('No tenant pays rent yet.');
  await expect(box.locator('button:has-text("Use my usual numbers")')).toHaveCount(0);
  await line(0).getByLabel('Cost $').fill('1000');
  await line(0).getByLabel('Cost $').fill('1.2M');
  await expect(said).toContainText('Big repairs take $1,200,000 ');
  await line(0).getByLabel('Cost $').fill('1,000,-');
  await expect(said).toContainText('Big repairs take $1,000 ');
  await line(0).getByLabel('Cost $').fill('1,000 est.');                      // counted with its note, so saved with it
  await expect(said).toHaveText("Big repairs take $1,000 over 5 years. The deal's cash flow does not cover the cash needed in year 1.");
  await box.locator('.btn-primary').click();
  await expect.poll(() => rows.get('b').data.repairs).toEqual({ rows: [{ name: 'Roof', cost: 1000, by: endOf(1) }], reserve: 0 });
  expect(rows.get('b').data.releasing).toEqual(own);                         // saving repairs leaves these alone
  expect(errors).toEqual([]);
});
