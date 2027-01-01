// places.spec.js — Home, Targets, Markets and Owned, the buying criteria and the calendar file.

import { test, expect } from './_site.js';
import { readFileSync } from 'fs';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';
import { onLaptop, watchErrors, archiveCard, loadSample, setField } from './_steps.js';
import { shortDate } from '../../../../js/format.js';   // a date of another year says its year
import { sampleProperty } from '../../../../js/sample.js';

onLaptop();
// Signed in against a stubbed Supabase, on an empty account: "Load sample deal" and
// "+ Add property" are the ways to start.
test.beforeEach(async ({ page }) => { await installSignedIn(page); });

test('S56 Markets — conditions, a market with its verdict, and a deal held against it', async ({ page }) => {
  const errors = watchErrors(page);
  const { rows } = await installSignedIn(page, {});
  await loadSample(page);
  await page.click('#nav-properties');
  await page.click('#nav-markets');
  await expect(page.locator('h1')).toHaveText('Markets');
  const types = page.locator('.markets-table').first().locator('tbody tr');
  await expect(types).toHaveCount(5);
  await expect(types.filter({ hasText: 'Residential' }).locator('td').nth(3)).toHaveText('—');   // no cap rate: no gap
  const saved = () => rows.get('app-settings')?.data.values.market;

  // a market: a figure that is not a number is refused beside its field
  await page.click('.empty-act');
  const form = page.locator('dialog.market-modal[open]');
  await form.locator('.btn-primary').click();
  await expect(form).toContainText('Name the market.');
  await form.getByLabel('Market', { exact: true }).fill('Yuba City, CA');
  await form.getByLabel('Cap rate %').fill('9');
  await expect(form.getByLabel('Median household income $')).toBeVisible();
  await form.getByLabel('Property type').selectOption('Retail');
  await expect(form.getByLabel('Median household income $')).toHaveCount(0);
  await expect(form.getByLabel('Cap rate %')).toHaveValue('9');                     // typed figures survive the switch
  await form.getByLabel('Vacancy %').fill('lots');
  await form.locator('.btn-primary').click();
  await expect(form).toContainText('Enter a number, or leave it blank.');
  await form.getByLabel('Vacancy %').fill('5');
  await form.getByLabel('Property tax, share of value %').fill('1.2');
  await form.getByLabel('Insurance, share of value %').fill('0.5');
  await form.locator('.btn-primary').click();
  await expect(form).toHaveCount(0);
  const row = page.locator('.markets-table').nth(1).locator('tbody tr');
  await expect(row).toHaveCount(1);
  await expect(row.locator('.pill')).toHaveText('Look: pays now');
  await expect.poll(() => saved()?.markets[0].capRate).toBe(0.09);
  expect(saved().markets[0].supply).toBe(null);                                     // blank stays blank, never 0
  expect(saved().conditions).toBeUndefined();                                       // saving a market does not date the rates

  // its rules, and the conditions they move with
  await row.locator('.row-open').click();
  const rules = page.locator('dialog.checks-modal[open]');
  await expect(rules.locator('.check-item')).toHaveCount(9);
  await expect(rules.locator('.check-item').first()).toContainText('cap rate 9.00%, needs at least 7.04%');
  await page.keyboard.press('Escape');
  await expect(rules).toHaveCount(0);
  await page.getByRole('button', { name: 'Market conditions' }).click();
  await form.getByLabel('10-year Treasury %').fill('8');
  await form.locator('.btn-primary').click();
  await expect(form).toHaveCount(0);
  await expect(row.locator('.pill')).toHaveText('Needs data');                      // one yield rule missed, growth unknown
  await expect.poll(() => saved()?.conditions?.treasury10).toBe(0.08);
  expect(saved().markets).toHaveLength(1);

  // the deal, linked in Listing details
  await page.click('#nav-properties');
  await page.click('.lcard__open');
  await expect(page.locator('.checks-btn')).toHaveText('0 of 10 pass');
  await page.click('button[aria-label="Listing details"]');
  await page.locator('.desc-modal').getByLabel('Market to compare with').selectOption({ label: 'Yuba City, CA, retail' });
  await page.click('.desc-modal .btn-primary');
  await expect(page.locator('.checks-btn')).toHaveText('2 of 14 pass');             // vacancy budget and running costs pass
  await page.click('.checks-btn');
  await expect(rules.locator('.check-group')).toHaveText(["The deal's own numbers", /^Today's rates, entered /, 'Against its market: Yuba City, CA']);
  await expect(rules).toContainText('CAP 5.13%, needs at least 9.00%');
  await page.keyboard.press('Escape');

  // reload, then delete the market: the deal goes back to having none
  await page.goto('./#/markets', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect(row.locator('td').last()).toHaveText('1');
  await row.locator('.row-open').click();
  await rules.locator('button', { hasText: 'Delete' }).click();
  const ask = page.locator('dialog.dialog[open]');
  await expect(ask).toContainText('1 deal is compared with it now');
  await ask.locator('button', { hasText: 'Delete' }).click();
  await expect(page.locator('.empty-title')).toHaveText('No markets yet.');
  await page.click('#nav-properties');
  await page.click('.lcard__open');
  await expect(page.locator('.checks-btn')).toHaveText('0 of 10 pass');
  expect(errors).toEqual([]);
});

test('S56 Markets on two devices — a market added elsewhere while a form is open here is kept', async ({ page }) => {
  const { rows } = await installSignedIn(page, {});
  await page.goto('./#/markets', { waitUntil: 'load' });
  const add = async (name) => {
    await page.click('.toolbar-add');
    await page.locator('.market-modal').getByLabel('Market', { exact: true }).fill(name);
  };
  const save = () => page.click('.market-modal .btn-primary');
  await add('Reno, NV');
  await save();
  await expect.poll(() => rows.get('app-settings')?.data.values.market.markets.length).toBe(1);
  await add('Boise, ID');
  // the other device saves, and this one picks it up behind the open form
  const elsewhere = async (updatedAt, change) => {
    const row = rows.get('app-settings');
    const { market } = row.data.values;
    rows.set('app-settings', { ...row, data: { ...row.data, updatedAt, values: { ...row.data.values, market: { ...market, ...change(market) } } } });
    const fetched = page.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await fetched;
  };
  await elsewhere('v9', ({ markets }) => ({ markets: [...markets, { ...markets[0], id: 'elsewhere', name: 'Tulsa, OK' }] }));
  await save();
  await expect(page.locator('.row-open')).toHaveText(['Boise, ID', 'Reno, NV', 'Tulsa, OK']);
  await expect.poll(() => rows.get('app-settings').data.values.market.markets.length).toBe(3);

  // the very market open here was edited there: refused, and the newer one shown
  await page.locator('.row-open', { hasText: 'Reno' }).click();
  await page.locator('.checks-modal button', { hasText: 'Edit' }).click();
  await page.locator('.market-modal').getByLabel('Cap rate %').fill('9');
  await elsewhere('v10', ({ markets }) => ({ markets: markets.map((k) => (k.name === 'Reno, NV' ? { ...k, capRate: 0.05 } : k)) }));
  await save();
  await expect(page.locator('.market-modal')).toContainText('changed on another device');
  await page.click('.market-modal button:has-text("Cancel")');
  await expect(page.locator('.markets-table').nth(1).locator('tr', { hasText: 'Reno' })).toContainText('5.00%');
  expect(rows.get('app-settings').data.values.market.markets.find((k) => k.name === 'Reno, NV').capRate).toBe(0.05);

  // the same for the conditions
  await page.getByRole('button', { name: 'Market conditions' }).click();
  await elsewhere('v11', () => ({ conditions: { treasury10: 0.03 } }));
  await save();
  await expect(page.locator('.market-modal')).toContainText('changed on another device');
  expect(rows.get('app-settings').data.values.market.conditions).toEqual({ treasury10: 0.03 });
});

test('S49 Buying criteria — saved for the account, judging every deal, and starting new ones', async ({ page }) => {
  const { rows } = await installSignedIn(page, {});
  await loadSample(page);
  await page.click('#nav-properties');
  await expect(page.locator('.lcard .verdict')).toHaveText('Below criteria');
  await expect(page.locator('.lcard__reason')).toHaveText('CAP 5.13%, needs 8.00% · DSCR 0.84, needs 1.25');
  await page.click('#btn-criteria');
  const dlg = page.locator('dialog.criteria-modal[open]');
  await expect(dlg.getByLabel('Minimum CAP %')).toHaveValue('8');
  await dlg.getByLabel('Minimum CAP %').fill('5');
  await dlg.getByLabel('Minimum DSCR').fill('');
  await dlg.getByLabel('Interest rate %').fill('7.25');
  await dlg.locator('button', { hasText: 'Save' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('.lcard .verdict')).toHaveText('Meets criteria');
  await expect(page.locator('.lcard')).toHaveCount(1);                    // the settings are never listed as a deal
  await expect.poll(() => rows.get('app-settings')?.data.values.minCap).toBe(0.05);
  await page.reload({ waitUntil: 'load' });
  await expect(page.locator('.lcard .verdict')).toHaveText('Meets criteria');
  await page.click('.toolbar-add');
  await expect(page.locator('input[aria-label="Loan 1 rate"]')).toHaveValue('7.25');
  await expect(page.locator('.kpi', { hasText: 'DSCR' }).locator('.kpi__note')).toHaveText('');   // not checked, so no minimum shown
  // the standard numbers are one press away
  await page.click('#nav-properties');
  await page.click('#btn-criteria');
  await dlg.locator('button', { hasText: 'Use the standard numbers' }).click();
  await expect(dlg.getByLabel('Minimum CAP %')).toHaveValue('8');
  await dlg.locator('button', { hasText: 'Cancel' }).click();
  await expect(page.locator('.lcard .verdict').first()).toHaveText('Meets criteria');
  // another tab changes one minimum while this form is open: saving here keeps it
  await page.click('#btn-criteria');
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    const held = JSON.parse(localStorage.getItem(key)).map((d) => (d.id === 'app-settings' ? { ...d, values: { ...d.values, minCap: 0.06 } } : d));
    localStorage.setItem(key, JSON.stringify(held));
  });
  await dlg.getByLabel('Cash to invest $').fill('1.3M+50k');
  await dlg.getByLabel('Months empty').fill('6m');              // months, not millions
  await dlg.getByLabel('Loan to value %').fill('abc');          // the old number stays
  await dlg.getByLabel('Minimum IRR %').fill('9');
  await dlg.getByLabel('Interest rate %').fill('7,2,5');
  await dlg.locator('button', { hasText: 'Save' }).click();       // held: the typo is pointed at first
  await expect(dlg.getByText('“7,2,5” is not a number')).toBeVisible();
  await dlg.locator('button', { hasText: 'Save' }).click();
  await expect.poll(() => rows.get('app-settings').data.values).toMatchObject({ minCap: 0.06, minIrr: 0.09, loan: { rate: 0.0725 }, releasing: { monthsEmpty: 6 }, cashToInvest: 1350000 });
});

test('S58 The most you can pay — on the deal, its card, Compare and Targets, following the buying criteria', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  const cell = page.locator('.deal-cell--most');
  await expect(cell.locator('.deal-cell__val')).toHaveText('$832,800');          // $66,627 NOI ÷ 8%
  await expect(cell.locator('.deal-cell__note')).toHaveText('CAP sets it · 38% below asking');
  // Offering exactly that meets the criteria, and the answer does not move with the offer.
  await setField(page, '.deal-strip input[aria-label="Offer price"]', '832800');
  await expect(page.locator('.topbar__verdict .pill')).toHaveText('Meets criteria');
  await expect(cell.locator('.deal-cell__val')).toHaveText('$832,800');
  await setField(page, 'input[aria-label="Insurance amount"]', '19073');         // $10,000 less income
  await expect(cell.locator('.deal-cell__val')).toHaveText('$707,800');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard__most')).toHaveText('Most you can pay: $707,800, 48% below asking');
  // Different criteria, different price.
  await page.click('#btn-criteria');
  await page.fill('.criteria-modal .field:has-text("Minimum CAP") input', '10');
  await page.click('.criteria-modal .btn-primary');
  await expect(page.locator('.lcard__most')).toContainText('$566,200');
  // A deal with no rent has no price and no line on its card.
  await page.click('.toolbar-add');
  await expect(cell.locator('.deal-cell__val')).toHaveText('—');
  await expect(cell.locator('.deal-cell__note')).toHaveText('Add rent to see it.');
  await page.click('#nav-properties');
  await expect(page.locator('.lcard__most')).toHaveCount(1);
  await page.click('#nav-compare');
  await expect(page.locator('.compare-table--rows thead .th-sort', { hasText: 'Most you can pay' })).toHaveCount(1);
  await expect(page.locator('.compare-table--rows tbody tr', { hasText: '715 Plumas' })).toContainText('$566,200');
  expect(errors).toEqual([]);
});

// ── S55 Targets ───────────────────────────────────────────────────────────
// Boot signed in with prospects in the account, on the Targets page. The
// file-level beforeEach already installed an account without any; the routes
// registered last win, so this one replaces it.
async function openTargets(page, prospects = sampleProspects()) {
  const account = await installSignedIn(page, { prospects });
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-targets');
  await expect(page.locator('h1')).toHaveText('Targets');
  await page.waitForSelector('.targets-table');   // the rows have come back from the account
  return account;
}

const targetNames = (page) => page.locator('.targets-table tbody .targets-listing strong').allTextContents();

const targetRow = (page, name) => page.locator('.targets-table tbody tr', { hasText: name });

// ── S57 Home ──────────────────────────────────────────────────────────────
const place = (page) => page.locator('.topbar__nav [aria-current]');

test('S55 Targets — listings are scored, ranked by loan coverage, searchable and sortable, and link to every site they are on', async ({ page }) => {
  const errors = watchErrors(page);
  await openTargets(page);
  await expect(page.locator('.segmented [role="tab"]')).toHaveText(['New (4)', 'Kept (0)', 'Dismissed (1)', 'Added (0)']);
  // Best coverage first; the two with no cap rate last.
  expect((await targetNames(page)).slice(0, 2)).toEqual(['Corner Shops', '200 Low St']);
  const best = targetRow(page, 'Corner Shops');
  await expect(best).toContainText('100 High St');
  await expect(best.locator('td.cell--best')).toHaveText('1.76');      // 10% cap ÷ the 5.67% yearly cost of the standard loan
  await expect(best).toContainText('10.00%');
  await expect(best).toContainText('$1,000,000');
  await expect(best).toContainText('Jun 4');
  await expect(targetRow(page, '200 Low St').locator('td').nth(1)).toHaveText('1.06');
  await expect(targetRow(page, '200 Low St').locator('td.cell--best')).toHaveCount(0);
  await expect(targetRow(page, 'The Plaza').locator('td').nth(1)).toHaveText('—');
  // Most to pay: the seller's income (cap rate × price) at an 8% CAP.
  await expect(best.locator('td').nth(4)).toHaveText('$1,250,00025% above asking');
  await expect(targetRow(page, '200 Low St').locator('td').nth(4)).toHaveText('$1,125,00025% below asking');
  await expect(targetRow(page, 'The Plaza').locator('td').nth(4)).toHaveText('—');
  await expect(page.locator('.targets-table')).not.toContainText(/NaN|undefined|null|Infinity/);

  // A price cut and a return, from what the weekly load kept.
  const cut = targetRow(page, '200 Low St');
  await expect(cut.locator('.targets-cut')).toHaveText(`Down $100,000 (6%) since ${shortDate('2026-06-04')}`);
  await expect(cut.locator('.targets-back')).toHaveText(`Back ${shortDate('2026-08-10')}, last seen ${shortDate('2026-06-11')}`);
  await expect(page.locator('.targets-cut')).toHaveCount(1);

  // On two sites at two prices: both links, both prices.
  const two = targetRow(page, '300 Two Prices Rd');
  await expect(two.locator('.targets-links a')).toHaveText(['LoopNet ↗', 'Crexi ↗']);
  await expect(two.locator('.targets-links a').nth(1)).toHaveAttribute('href', 'https://www.crexi.com/properties/4');
  await expect(two.locator('.targets-links a').first()).toHaveAttribute('rel', /noopener/);
  await expect(two).toContainText('Crexi: $1,325,000');

  // Sort by price, blanks last; the header keeps the focus.
  await page.click('.targets-table th:has-text("Price") >> nth=0 >> .th-sort');
  const sorted = await targetNames(page);
  expect(sorted[sorted.length - 1]).toBe('The Plaza');
  await expect(page.locator('.targets-table th[aria-sort] .th-sort')).toBeFocused();

  // Search, no match, clear.
  const search = page.locator('input[aria-label="Search targets"]');
  await search.fill('roseville');
  expect(await targetNames(page)).toEqual(['300 Two Prices Rd']);
  await search.fill('zzz');
  await expect(page.locator('.empty-state')).toContainText('No listings match your search.');
  await page.click('.empty-state button:has-text("Clear search")');
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(4);
  await expect(search).toBeFocused();

  // A place of its own: marked in the top bar, no Back link.
  await expect(page.locator('#nav-targets')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.view-back')).toHaveCount(0);
  await page.click('#nav-properties');
  await expect(page.locator('.targets-table')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S55 Targets — the filters narrow every tab, say what they leave out, and are still set on the next visit', async ({ page }) => {
  const errors = watchErrors(page);
  await openTargets(page);
  const cap = page.getByLabel('Lowest cap rate %'), price = page.getByLabel('Highest price $');
  const count = page.locator('.targets-count'), clear = page.locator('.targets-clear');
  await expect(clear).toBeHidden();
  await expect(targetRow(page, 'Corner Shops')).toContainText(/\d+ weeks/);
  // Folded on a phone, always there on a wider screen.
  const fold = page.locator('.targets-fold');
  if (page.viewportSize().width <= 760) {
    await expect(cap).toBeHidden();
    await fold.click();
  } else await expect(fold).toBeHidden();

  await cap.fill('7');
  expect(await targetNames(page)).toEqual(['Corner Shops']);
  await expect(count).toHaveText('Showing 1 of 4. 2 left out for not stating a cap rate.');
  await cap.fill('');
  await price.fill('1,200,000');
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(2);
  await page.getByLabel('City', { exact: true }).selectOption('Roseville');
  expect(await targetNames(page)).toEqual(['300 Two Prices Rd']);
  await page.locator('[role="tab"]', { hasText: 'Dismissed' }).click();
  await expect(page.locator('.empty-state')).toContainText('No listings match your filters.');

  // The next visit: a fresh load, straight to the page.
  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect(price).toHaveValue('1,200,000');
  await expect(page.getByLabel('City', { exact: true })).toHaveValue('Roseville');
  expect(await targetNames(page)).toEqual(['300 Two Prices Rd']);
  await clear.click();
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(4);
  await expect(clear).toBeHidden();
  await expect(price).toHaveValue('');
  await page.getByLabel('Type', { exact: true }).selectOption('Retail');
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('S55 Targets — Keep, Dismiss and Restore move a listing, Add to my properties makes one deal, and all of it survives a reload', async ({ page }) => {
  const errors = watchErrors(page);
  const { rows, prospectRows } = await openTargets(page);
  const tab = (word) => page.locator('.segmented [role="tab"]', { hasText: word });

  await page.click('button[aria-label="Dismiss 200 Low St"]');
  await expect(page.locator('.toast', { hasText: '200 Low St dismissed.' })).toBeVisible();
  await expect(targetRow(page, '200 Low St')).toHaveCount(0);
  await expect(page.locator('.row-actions button:focus')).toHaveCount(1);   // focus is on a row, not lost
  await page.click('button[aria-label="Keep Corner Shops"]');
  await expect(tab('New')).toHaveText('New (2)');
  await expect(tab('Kept')).toHaveText('Kept (1)');
  expect(prospectRows.get('100-high-sacramento').status).toBe('kept');

  await tab('Dismissed').click();
  await page.click('button[aria-label="Restore 200 Low St"]');
  await expect(tab('New')).toHaveText('New (3)');

  await tab('Kept').click();
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  await expect(page.locator('.toast', { hasText: 'Corner Shops added to your properties.' })).toBeVisible();
  await page.click('.papers-modal .dialog-footer button:text-is("Not now")');   // S87: its rent roll is asked for
  await expect(page.locator('[role="tabpanel"]:visible')).toContainText('Nothing kept yet.');
  await expect.poll(() => rows.size).toBe(1);
  const deal = rows.get('target-100-high-sacramento').data;
  expect(deal.name).toBe('Corner Shops');
  expect(deal.info).toMatchObject({ address: '100 High St', city: 'Sacramento', state: 'CA', askingPrice: 1000000, rentableSF: 5000, propertyType: 'Retail', yearBuilt: '1960', broker: 'A Broker' });
  expect(deal.offer.offerPrice).toBe(1000000);
  expect(prospectRows.get('100-high-sacramento')).toMatchObject({ status: 'added', property_id: 'target-100-high-sacramento' });

  // Straight from New, without keeping it first.
  await tab('New').click();
  await page.click('button[aria-label="Add to my properties: 200 Low St"]');
  await expect(page.locator('.toast', { hasText: '200 Low St added to your properties.' })).toBeVisible();
  await page.click('.papers-modal .dialog-footer button:text-is("Not now")');   // S87: its rent roll is asked for
  await expect(tab('New')).toHaveText('New (2)');
  await expect(tab('Kept')).toHaveText('Kept (0)');
  await expect.poll(() => rows.size).toBe(2);
  expect([...prospectRows.values()].filter((p) => p.status === 'added')).toHaveLength(2);

  // A fresh load reads it all back from the account.
  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect(tab('Added')).toHaveText('Added (2)');
  await tab('Added').click();
  await page.click('button[aria-label="Open Corner Shops"]');
  await page.waitForSelector('.kpi-strip');
  await expect(page.locator('.switcher__name')).toContainText('Corner Shops');
  expect(errors).toEqual([]);
});

test('S55 Targets — a refused change leaves the listing where it was, a failed load offers Try again, and an empty account says so', async ({ page }) => {
  const { rows, prospectRows } = await openTargets(page);
  let fail = true;
  await page.route('**/rest/v1/prospects**', (route) => (fail ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }) : route.fallback()));
  await page.click('button[aria-label="Keep Corner Shops"]');
  await expect(page.locator('.compare-actions-col .inline-msg.err', { hasText: "Couldn't save that change to Corner Shops." })).toBeVisible();
  await expect(page.locator('button[aria-label="Keep Corner Shops"]')).toBeEnabled();
  await expect(page.locator('.segmented [role="tab"]').first()).toHaveText('New (4)');
  expect(prospectRows.get('100-high-sacramento').status).toBe('new');

  // The deal itself refused: no deal, and the listing is not marked as added.
  fail = false;
  let failDeal = true, letGo;
  const held = new Promise((r) => { letGo = r; });
  await page.route('**/rest/v1/properties**', async (route) => {
    if (!failDeal || route.request().method() !== 'POST') return route.fallback();
    await held;
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' });
  });
  await page.click('button[aria-label="Keep Corner Shops"]');
  await page.locator('[role="tab"]', { hasText: 'Kept' }).click();
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  // Still saving: a redrawn row cannot be pressed again.
  await page.locator('[role="tab"]', { hasText: 'New' }).click();
  await page.locator('[role="tab"]', { hasText: 'Kept' }).click();
  await expect(page.locator('button[aria-label="Add to my properties: Corner Shops"]')).toBeDisabled();
  letGo();
  await expect(page.locator('.compare-actions-col .inline-msg.err', { hasText: "Couldn't add Corner Shops." })).toBeVisible();
  await expect(page.locator('button[aria-label="Add to my properties: Corner Shops"]')).toBeEnabled();
  expect(prospectRows.get('100-high-sacramento').status).toBe('kept');
  expect(rows.size).toBe(0);
  failDeal = false;
  await page.click('button[aria-label="Add to my properties: Corner Shops"]');
  await expect(page.locator('[role="tab"]', { hasText: 'Added' })).toHaveText('Added (1)');
  await page.click('.papers-modal .dialog-footer button:text-is("Not now")');   // S87: its rent roll is asked for
  expect(rows.size).toBe(1);

  fail = true;
  await page.click('#nav-home');
  await expect(page.locator('#home-targets')).toContainText("Couldn't count your listings");
  await page.click('#nav-targets');
  await expect(page.locator('.empty-state')).toContainText("Couldn't load your targets.");
  fail = false;
  prospectRows.clear();
  await page.click('button:has-text("Try again")');
  await expect(page.locator('.empty-state')).toContainText('No targets yet.');
});

test('S57 Home — a new account lands on Home with the ways to start and a card for each place', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('h1')).toHaveText('Home');
  await expect(page.locator('.topbar__nav a')).toHaveText(['Home', 'Analysis', 'Properties', 'Targets', 'Markets']);
  await expect(place(page)).toHaveText(['Home']);
  await expect(page.locator('.empty-state button')).toHaveText(['+ Add property', 'Import listing or rent roll', 'Load sample deal']);
  await expect(page.locator('.home-card .card-title')).toHaveText(['Analysis', 'Properties', 'Targets', 'Markets', 'Compare', 'Buying criteria']);
  await expect(page.locator('#home-properties')).toContainText('No deals yet');
  await expect(page.locator('#home-targets')).toContainText('No new listings');
  await expect(page.locator('#home-compare')).toContainText('Needs two deals');
  await expect(page.locator('.home-steps')).toHaveCount(0);
  // Analysis with no deals: its own page with the ways to start, not a dead end.
  await page.click('#nav-analysis');
  await expect(page.locator('h1')).toHaveText('Analysis');
  await expect(place(page)).toHaveText(['Analysis']);
  await page.click('.empty-state button:has-text("Load sample deal")');
  await page.waitForSelector('.kpi-strip');
  await expect(place(page)).toHaveText(['Analysis']);
  expect(errors).toEqual([]);
});

test('S57 Home — each card says what is there and opens it, the top bar marks the place, and next steps come soonest first', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  await installSignedIn(page, { prospects: sampleProspects(), seed: [
    deal('a', 'Alpha', { track: { stage: 'Screening', next: 'Call the broker', nextDate: '2099-03-01' } }),
    deal('b', 'Bravo', { track: { stage: 'Screening', next: '', nextDate: '2020-01-15' } }),
    deal('c', 'Charlie', { track: { stage: 'Screening', next: 'Ask for rent roll', nextDate: '' } }),
    deal('d', 'Delta'),
    deal('z', 'Zulu', { archived: true, track: { stage: 'Passed', next: 'Never shown', nextDate: '2020-01-01' } }),
  ] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('.empty-state')).toHaveCount(0);
  await expect(page.locator('#home-properties')).toContainText('4 deals, none meet your criteria');
  await expect(page.locator('#home-targets')).toContainText('4 new listings');      // the dismissed one is not counted
  await expect(page.locator('#home-markets')).toContainText('No markets yet');
  await expect(page.locator('#home-compare')).toContainText('4 deals side by side');
  await expect(page.locator('#home-criteria')).toContainText('At least CAP 8.00%, DSCR 1.25');
  await expect(page.locator('#home-archive')).toContainText('1 deal');

  // Next steps: soonest first, the late one said in words, no date last, no archived deal.
  await expect(page.locator('.home-steps tbody tr')).toHaveText([/Bravo.*Follow up.*Jan 15.*\(late\)/, /Alpha.*Call the broker.*Mar 1/, /Charlie.*Ask for rent roll.*—/]);
  await page.locator('.home-steps .row-open', { hasText: 'Alpha' }).click();
  await expect(page.locator('.switcher__name')).toContainText('Alpha');
  await expect(place(page)).toHaveText(['Analysis']);                                 // a deal's page is Analysis

  // Each card opens its place, and Home is one press away from everywhere.
  for (const [card, heading, here] of [
    ['#home-properties', 'Properties', 'Properties'], ['#home-targets', 'Targets', 'Targets'], ['#home-markets', 'Markets', 'Markets'],
    ['#home-compare', 'Compare', 'Properties'], ['#home-archive', 'Archive', 'Properties'],
  ]) {
    await page.click('#nav-home');
    await expect(page.locator('h1')).toHaveText('Home');
    await page.click(card);
    await expect(page.locator('h1')).toHaveText(heading);
    await expect(place(page)).toHaveText([here]);
    await expect(page.locator('.home-card')).toHaveCount(0);
  }
  await page.click('.topbar__brand');                                                // the logo goes Home too
  await expect(place(page)).toHaveText(['Home']);

  // Buying criteria opens over Home; saving updates the card.
  await page.click('#home-criteria');
  await page.locator('.criteria-modal').getByLabel('Minimum CAP %').fill('5');
  await page.locator('.criteria-modal').getByLabel('Minimum DSCR').fill('');
  await page.click('.criteria-modal .btn-primary');
  await expect(page.locator('#home-criteria')).toContainText('At least CAP 5.00%');
  await expect(page.locator('#home-properties')).toContainText('4 deals, 4 meet your criteria');
  expect(errors).toEqual([]);
});

test('S57 Analysis — opens the deal looked at last, from the top bar and from Home, and Back skips the hop', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = (id, name) => ({ ...sampleProperty(), id, name });
  await installSignedIn(page, { seed: [deal('a', 'Alpha'), deal('b', 'Bravo'), deal('c', 'Charlie')] });
  const name = page.locator('.switcher__name');
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-analysis')).toContainText('Alpha: CAP 5.13%, DSCR 0.84');   // none looked at yet: the first
  await page.click('#nav-analysis');
  await expect(name).toContainText('Alpha');

  await page.click('button[aria-label="Next property"]');
  await expect(name).toContainText('Bravo');
  await page.click('.topbar__edit');
  await page.click('#nav-analysis');                                                    // already there: the edit goes on
  await expect(page.locator('.topbar__edit')).toHaveText('Done');

  await page.click('#nav-targets');
  await expect(page.locator('h1')).toHaveText('Targets');
  await page.click('#nav-analysis');
  await expect(name).toContainText('Bravo');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Targets');

  await page.goto('./', { waitUntil: 'load' });                                          // it outlasts a reload
  await page.click('#home-analysis');
  await expect(name).toContainText('Bravo');

  // Archived, it is not a deal to open: the first one again.
  await page.click('#nav-properties');
  await archiveCard(page, 'button[aria-label="Archive Bravo"]');
  await page.click('#nav-analysis');
  await expect(name).toContainText('Alpha');
  expect(errors).toEqual([]);
});

test('S61 Owned, a loan with no years — the total after the loans says why it is missing', async ({ page }) => {
  const d = sampleProperty();
  await installSignedIn(page, { seed: [{ ...d, id: 'a', name: 'Alpha', track: { stage: 'Closed', next: '', nextDate: '' }, loans: d.loans.map((l) => ({ ...l, termYears: 0 })) }] });
  await page.goto('./#/owned', { waitUntil: 'load' });
  await expect(page.locator('.owned-totals dd').last()).toHaveText('—');
  await expect(page.locator('.owned-totals')).toContainText('A loan is missing its type or years.');
  await expect(page.locator('main')).not.toContainText('NaN');
});

test('S61 Owned — closed deals added together, loans and leases by year, and each against its plan', async ({ page }) => {
  test.setTimeout(90_000);   // about as long as S59: see S31's budget
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  const { rows } = await installSignedIn(page, { seed: [
    deal('a', 'Alpha', { track: { stage: 'Closed', next: '', nextDate: '' }, escrow: { dates: { closing: '2026-06-01' } } }),
    deal('b', 'Bravo', { track: { stage: 'Closed', next: '', nextDate: '' } }),
    deal('c', 'Charlie'),
  ] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-owned')).toContainText('2 properties, equity $');
  await page.click('#home-owned');
  await expect(page.locator('h1')).toHaveText('Owned');
  await expect(place(page)).toHaveText(['Properties']);
  const totals = page.locator('.owned-totals dd');
  await expect(totals.first()).toHaveText('$2,600,000');                                // what was paid, until a value is typed in
  await expect(totals.last()).toHaveText('0.84');                                       // two of the same deal: its own DSCR
  const props = page.locator('.owned-table').nth(0);
  await expect(props.locator('tbody tr')).toHaveText([/Alpha.*Jun 1.*as planned/, /Bravo.*—.*as planned/]);
  await expect(page.locator('main')).toContainText('2 properties have no actual rent and expenses yet');
  await expect(page.locator('main')).toContainText('1 loan is not shown');              // Bravo has no date
  await expect(page.locator('.owned-table', { hasText: 'Balance owed then' })).toContainText('2036Alpha, Loan 1$725,708');
  await expect(page.locator('.rollover-table tbody tr').first()).toContainText('perfection (Alpha), perfection (Alpha), perfection (Bravo), perfection (Bravo)');

  // Actual figures: both or neither, and they replace the plan in the totals.
  await page.click('button[aria-label="Update Bravo"]');
  const box = page.locator('.owned-modal');
  await box.getByLabel('Bought on').fill('2025-01-15');
  await box.getByLabel('Worth today $').fill('1,500,000');
  await box.getByLabel('Rent collected $').fill('100000');
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('Enter both the rent and the expenses');
  await box.getByLabel('Expenses paid $').fill('20000');
  await box.locator('.btn-primary').click();
  await expect(box).toHaveCount(0);
  await expect(totals.first()).toHaveText('$2,800,000');
  await expect(totals.last()).toHaveText('0.96');                                       // (62,127 + 80,000) over two years of payments
  await expect(page.locator('.owned-table', { hasText: 'Rent collected' }).locator('tbody tr')).toHaveText([/Bravo.*\$100,000planned \$85,500.*\$20,000planned \$23,373.*\$80,000planned \$62,127.*1\.08planned 0\.84/]);

  // Changed on another device while the box is open here: refused, and the newer one kept.
  await expect.poll(() => rows.get('b').data.owned?.rent).toBe(100000);
  await page.click('button[aria-label="Update Bravo"]');
  await box.getByLabel('Rent collected $').fill('1');
  const row = rows.get('b');
  rows.set('b', { ...row, data: { ...row.data, updatedAt: 'v9', owned: { ...row.data.owned, valueToday: 1600000 } } });
  const fetched = page.waitForResponse((r) => r.url().includes('rest/v1/properties') && r.request().method() === 'GET');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await fetched;
  await box.locator('.btn-primary').click();
  await expect(box).toContainText('changed on another device');
  await box.locator('button:has-text("Cancel")').click();
  await expect(totals.first()).toHaveText('$2,900,000');
  expect(rows.get('b').data.owned).toMatchObject({ rent: 100000, valueToday: 1600000 });

  // Kept with the account, and the deal's own page has not moved.
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await expect(totals.first()).toHaveText('$2,900,000');
  await props.locator('.row-open', { hasText: 'Bravo' }).click();
  await expect(page.locator('.kpi-strip')).toContainText('5.13%');
  await page.goBack();
  await expect(page.locator('h1')).toHaveText('Owned');
  await page.click('.view-back');
  await expect(page.locator('#nav-owned')).toHaveText('Owned (2)');

  // Archived, it is no longer owned; with none left the page says how one gets here.
  await archiveCard(page, 'button[aria-label="Archive Alpha"]');
  await expect(page.locator('#nav-owned')).toHaveText('Owned (1)');
  await archiveCard(page, 'button[aria-label="Archive Bravo"]');
  await expect(page.locator('#nav-owned')).toHaveCount(0);
  await page.goto('./#/owned', { waitUntil: 'load' });
  await expect(page.locator('main')).toContainText('Nothing owned yet.');
  expect(errors).toEqual([]);
});

test('S62 Calendar file — the open dates on Home, and the leases and loans of an owned property', async ({ page }) => {
  const errors = watchErrors(page);
  const deal = (id, name, over = {}) => ({ ...sampleProperty(), id, name, ...over });
  await installSignedIn(page, { seed: [
    deal('a', 'Alpha, LLC', { track: { stage: 'Screening', next: 'Call the broker', nextDate: '2099-03-01' } }),
    deal('b', 'Bravo', { track: { stage: 'Closed', next: '', nextDate: '' }, escrow: { dates: { closing: '2026-06-01' } } }),
    deal('z', 'Zulu', { archived: true, track: { stage: 'Screening', next: 'Never', nextDate: '2099-01-01' } }),
  ] });
  const file = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Add to calendar")')]);
    expect(d.suggestedFilename()).toMatch(/^property-dates-\d{4}-\d{2}-\d{2}\.ics$/);
    return readFileSync(await d.path(), 'utf8').replace(/\r\n /g, '');
  };
  await page.goto('./', { waitUntil: 'load' });
  const home = await file();
  expect(home).toContain('DTSTART;VALUE=DATE:20990301\r\nSUMMARY:Call the broker (Alpha\\, LLC)\r\n');
  expect(home).toContain('DTSTART;VALUE=DATE:20360601\r\nSUMMARY:Loan 1 comes due (Bravo)\r\n');
  expect(home).not.toContain('Never');
  await page.click('#home-owned');
  const owned = await file();
  expect(owned).toContain('Loan 1 comes due (Bravo)');
  expect(owned).not.toContain('Alpha');
  expect(errors).toEqual([]);
});

test('S62 Calendar file, no next step on any deal — Home still offers the dates of what you own', async ({ page }) => {
  const errors = watchErrors(page);
  await installSignedIn(page, { seed: [{ ...sampleProperty(), id: 'b', name: 'Bravo', track: { stage: 'Closed', next: '', nextDate: '' }, escrow: { dates: { closing: '2026-06-01' } } }] });
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('h2', { hasText: 'Dates ahead' })).toBeVisible();
  await expect(page.locator('.home-steps')).toHaveCount(0);
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Add to calendar")')]);
  expect(readFileSync(await d.path(), 'utf8').replace(/\r\n /g, '')).toContain('Loan 1 comes due (Bravo)');
  expect(errors).toEqual([]);
});
