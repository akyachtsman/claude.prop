// live.spec.js — screens left open (design.md §20): the page is the one only watching, a second
// device on the same account does the saving, and what it saved shows here within a minute with no
// press and no reload (S97 to S99); an older screen never writes over it (S100).

import { test, expect } from './_site.js';
import { installSignedIn, installMapServices, installShares, sampleProspects } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

test.describe.configure({ timeout: 90_000 });
test.use({
  launchOptions: async ({ browserName, launchOptions }, use) => {   // the map's address finder: see map.spec.js
    await use(browserName === 'chromium' ? { ...launchOptions, args: [...(launchOptions.args || []), '--disable-features=IsolateSandboxedIframes'] } : launchOptions);
  },
});

const PLACE = { address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991' };
const deal = (id, name, over = {}) => { const s = sampleProperty(); return { ...s, id, name, updatedAt: 'v1', info: { ...s.info, ...PLACE }, ...over }; };
const MARKET = { id: 'k1', name: 'Reno, NV', type: 'Retail', capRate: 0.08 };
const settings = (values) => ({ id: 'app-settings', name: 'Settings', archived: true, info: {}, offer: {}, updatedAt: 'v1', values });

/** Two devices on one account: the page watches, `save(id, change)` and `other` (its page) act on the second. */
async function devices(page, browser, seed, prospects = []) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install();
  const account = await installSignedIn(page, { seed, prospects });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }), other = await context.newPage();
  await installSignedIn(other, { account });
  await other.goto('./', { waitUntil: 'load' });
  await expect(other.locator('h1')).toHaveText('Home');
  const save = async (id, change) => {
    const store = (act, given) => other.evaluate(async ([name, value]) => {
      const it = await import(new URL('js/store.js', document.baseURI).href);
      if (name === 'get') { await it.refresh(); return it.get(value); }
      it.save(value);
      return it.landed(value.id);
    }, [act, given]);
    expect(await store('save', change(await store('get', id)))).toBe(true);
  };
  return { ...account, other, save, errors, close: () => context.close() };
}
const minute = (page) => page.clock.runFor(61_000);
const seeOnly = async (page, act, seen) => { await act(); await minute(page); await seen(); };

test('S97 Live — every page of the account shows a change saved elsewhere within a minute', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const owned = deal('own', 'Owned one', { track: { stage: 'Closed', next: '', nextDate: '' }, owned: { boughtOn: '2025-01-01', valueToday: 900000, rent: null, expenses: null } });
  await installMapServices(page);
  const d = await devices(page, browser, [deal('a', 'Alpha'), deal('b', 'Beta'), owned, deal('old', 'Put away', { archived: true }),
    settings({ market: { conditions: {}, markets: [MARKET] }, places: { [`${PLACE.address}, ${PLACE.city}, ${PLACE.state} ${PLACE.zip}`]: [39.1, -121.6] } })]);
  const rename = (id, name) => d.save(id, (p) => ({ ...p, name }));
  let n = 0;
  for (const [hash, id, where] of [
    ['#/p/a', 'a', '.switcher__name'], ['#/', 'a', '#home-analysis'], ['#/properties', 'a', '.lcard-grid'], ['#/compare', 'a', '.compare-table'], ['#/report/a', 'a', '.report-head'],
    ['#/owned', 'own', '.owned-table >> nth=0'], ['#/archive', 'old', '.archive-table'],
  ]) {
    await page.goto(`./${hash}`, { waitUntil: 'load' });
    await expect(page.locator(where), hash).toBeVisible();
    const name = `Named ${n += 1} there`;
    await seeOnly(page, () => rename(id, name), () => expect(page.locator(where), hash).toContainText(name));
  }
  await page.goto('./#/map', { waitUntil: 'load' });
  await expect(page.locator('.map-canvas .map-pin')).toHaveCount(1);
  await seeOnly(page, () => rename('a', 'On the map'), () => expect(page.locator('.map-canvas .map-pin')).toHaveAttribute('aria-label', /On the map/));

  await page.goto('./#/markets', { waitUntil: 'load' });
  const byName = page.locator('.markets-table').nth(1).locator('th', { hasText: 'Market' });
  await byName.locator('.th-sort').click();
  await byName.locator('.th-sort').click();
  await page.locator('.row-open', { hasText: 'Reno' }).click();       // its rules, left open
  const rules = page.locator('dialog.checks-modal');
  await expect(rules).toContainText('8.00%');
  await seeOnly(page, () => d.other.evaluate(async () => {
    const store = await import(new URL('js/store.js', document.baseURI).href);
    return store.changeSettings(({ market }) => ({ market: { ...market, markets: [{ ...market.markets[0], capRate: 0.0925 }, { ...market.markets[0], id: 'k2', name: 'Boise, ID' }] } }));
  }), async () => {
    await expect(rules).toContainText('9.25%');
    await expect(page.locator('.markets-table').nth(1)).toContainText('Boise, ID');
  });
  await page.keyboard.press('Escape');
  await expect(rules).toHaveCount(0);
  await expect(page.locator('.row-open', { hasText: 'Reno' })).toBeFocused();
  await expect(byName).toHaveAttribute('aria-sort', 'descending');     // sorted as it was
  await expect(page.locator('.row-open')).toHaveText(['Reno, NV', 'Boise, ID']);
  expect(d.errors).toEqual([]);
  await d.close();
});

test('S97 Live — windows left open on a deal: Deal checks, Around this address, Lender view', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const d = await devices(page, browser, [deal('a', 'Alpha')]);
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  const checks = page.locator('dialog.checks-modal'), before = await checks.innerText();
  await seeOnly(page, () => d.save('a', (p) => { p.loans[0].rate = 0.02; p.offer.offerPrice = 300000; return p; }), async () => {
    await expect.poll(() => checks.innerText()).not.toBe(before);
  });
  await checks.locator('button', { hasText: 'Nearby' }).click();
  const around = page.locator('dialog.around-modal');
  await expect(around).toBeVisible();
  await seeOnly(page, () => d.save('a', (p) => ({ ...p, around: { address: '715 Plumas St, Yuba City, CA 95991', place: 'PLUMAS ST', flood: { zone: 'AE', kind: 'high', on: '2026-12-31' }, people: null } })),
    () => expect(around).toContainText('zone AE'));

  // The places offered for one address are gone once the deal has another.
  await installMapServices(page, { '715 Plumas St, Yuba City, CA 95991': [[39.1, -121.6, '715 N PLUMAS ST'], [39.2, -121.6, '715 S PLUMAS ST']] });
  await around.locator('.btn-primary').click();
  await expect(around.locator('.around-pick button')).toHaveCount(2);
  await seeOnly(page, () => d.save('a', (p) => ({ ...p, info: { ...p.info, address: '9 Oak Ave' } })), () => expect(around).toContainText('9 Oak Ave'));
  await expect(around.locator('.around-pick button')).toHaveCount(0);
  await expect(page.locator('.checks-btn')).toHaveAttribute('aria-expanded', 'true');
  await around.locator('.dialog-footer button', { hasText: 'Close' }).click();
  await expect(page.locator('.checks-btn')).toBeFocused();

  await page.locator('button[aria-label="Lender view"]').click();
  const lender = page.locator('dialog.lender-modal'), was = await lender.locator('.dialog-facts').innerText();
  await seeOnly(page, () => d.save('a', (p) => { p.offer.offerPrice = 700000; return p; }), () => expect.poll(() => lender.locator('.dialog-facts').innerText()).not.toBe(was));
  await lender.locator('.btn-primary').click();                        // goes on with the deal as it is now
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  expect(d.errors).toEqual([]);
  await d.close();
});

test('S97 Live — Targets and Home follow a decision and a price made elsewhere', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const d = await devices(page, browser, [], sampleProspects());
  await page.goto('./', { waitUntil: 'load' });
  await expect(page.locator('#home-targets')).toContainText('4 new listings');
  await d.other.goto('./#/targets');
  await seeOnly(page, async () => { await d.other.click('button[aria-label="Keep Corner Shops"]'); await expect(d.other.locator('#targets-tab-kept')).toHaveText('Kept (1)'); },
    () => expect(page.locator('#home-targets')).toContainText('3 new listings'));

  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.locator('#targets-tab-kept').click();
  await expect(page.locator('.targets-table')).toContainText('Corner Shops');
  await seeOnly(page, async () => {
    d.prospectRows.set('100-high-sacramento', { ...d.prospectRows.get('100-high-sacramento'), price: 900000, updated_at: 'monday' });   // the weekly job
  }, () => expect(page.locator('.targets-table')).toContainText('$900,000'));
  expect(d.errors).toEqual([]);
  await d.close();
});

test('S98 Live — a report\'s links made or switched off elsewhere, and the page behind one closes once it is off', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const d = await devices(page, browser, [deal('a', 'Alpha')]);
  await page.goto('./#/report/a', { waitUntil: 'load' });
  await page.locator('button:has-text("Share a link")').click();
  const box = page.locator('dialog.share-modal');
  await expect(box).toContainText('No links yet.');
  await d.other.goto('./#/report/a');
  await d.other.locator('button:has-text("Share a link")').click();
  const there = d.other.locator('dialog.share-modal');
  await seeOnly(page, async () => { await there.locator('.dialog-footer .btn-primary').click(); await expect(there.locator('li')).toHaveCount(1); },
    () => expect(box.locator('.share-links li')).toHaveCount(1));

  const visit = await browser.newContext(), guest = await visit.newPage();
  await guest.clock.install();
  await installShares(guest, d.shares);
  await guest.goto(await there.locator('.input').inputValue(), { waitUntil: 'load' });
  await expect(guest.locator('.report')).toContainText('Alpha');
  await d.save('a', (p) => ({ ...p, name: 'Renamed since' }));
  await minute(guest);
  await expect(guest.locator('.report')).toContainText('Alpha');       // as it was sent
  let down = true;
  await guest.route('**/rest/v1/rpc/read_shared_report', (r) => (down ? r.abort() : r.fallback()));
  await there.locator('.share-row .btn').last().click();
  await expect(there.locator('li')).toHaveCount(0);
  await minute(guest);
  await expect(guest.locator('.report')).toBeVisible();                // no answer is not an answer
  down = false;
  await guest.clock.runFor(11_000);
  await expect(guest.locator('.empty-state')).toContainText('This link no longer works.');
  await expect(guest.locator('.report')).toHaveCount(0);
  await minute(page);
  await expect(box.locator('.share-links li')).toHaveCount(0);
  await expect(box).toContainText('No links yet.');
  expect(d.errors).toEqual([]);
  await visit.close();
  await d.close();
});

test('S99 Live — the person\'s place: search, sorting, scrolling, a form open, a read that fails or is slow', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const d = await devices(page, browser, ['Alpha', 'Beta', 'Gamma', 'Delta', 'Omega'].map((name, i) => deal(`d${i}`, name)));
  const rename = (id, name) => d.save(id, (p) => ({ ...p, name }));
  await page.goto('./#/properties', { waitUntil: 'load' });
  const search = page.locator('input[type=search]');
  await search.fill('a');
  await search.press('Home');
  await page.evaluate(() => { document.scrollingElement.scrollTop = 120; });
  const top = await page.evaluate(() => window.scrollY);
  await seeOnly(page, () => rename('d0', 'Alpha two'), () => expect(page.locator('.lcard-grid')).toContainText('Alpha two'));
  await expect(search).toBeFocused();
  expect(await search.evaluate((n) => [n.value, n.selectionStart])).toEqual(['a', 0]);
  expect(await page.evaluate(() => window.scrollY)).toBe(top);

  // A form open holds it back, then it comes at once; what was typed is untouched.
  await page.click('#btn-criteria');
  const cap = page.locator('.criteria-modal').getByLabel('Minimum CAP %');
  await cap.fill('9');
  await seeOnly(page, () => rename('d0', 'Alpha three'), () => expect(page.locator('.lcard-grid')).toContainText('Alpha two'));
  await expect(cap).toHaveValue('9');
  await page.locator('.criteria-modal button', { hasText: 'Cancel' }).click();
  const drop = page.locator('dialog[open] button', { hasText: /Discard|Leave|Close without/ });
  if (await drop.count()) await drop.first().click();
  await page.clock.runFor(1000);
  await expect(page.locator('.lcard-grid')).toContainText('Alpha three');

  // A failed read changes nothing and is tried again by itself.
  let down = true;
  await page.route('**/rest/v1/properties**', (r) => (down && r.request().method() === 'GET' ? r.abort() : r.fallback()));
  await rename('d0', 'Alpha four');
  await minute(page);
  await expect(page.locator('.lcard-grid')).toContainText('Alpha three');
  down = false;
  await page.clock.runFor(11_000);
  await expect(page.locator('.lcard-grid')).toContainText('Alpha four');

  // A slow read overtaken by the person's own save: the save stands, and both show.
  let let_ = null;
  await page.route('**/rest/v1/properties**', async (r) => {
    if (r.request().method() !== 'GET' || let_) return r.fallback();
    await new Promise((done) => { let_ = done; });
    return r.fallback();
  });
  await rename('d1', 'Beta two');
  await minute(page);
  await expect.poll(() => !!let_).toBe(true);
  await page.click('#btn-criteria');
  await cap.fill('4');
  await page.locator('.criteria-modal .btn-primary').click();
  await expect(page.locator('.criteria-modal')).toHaveCount(0);
  let_();
  await expect(page.locator('.lcard-grid')).toContainText('Beta two');
  expect(d.rows.get('app-settings').data.values.minCap).toBe(0.04);

  // What was picked on Compare, and the order of a table, stay.
  await page.goto('./#/compare', { waitUntil: 'load' });
  await page.locator('input[aria-label="Include Gamma in comparison"]').uncheck();
  await page.locator('.compare-table th[data-key="name"] .th-sort').click();
  await seeOnly(page, () => rename('d3', 'Delta two'), () => expect(page.locator('.compare-table')).toContainText('Delta two'));
  await expect(page.locator('input[aria-label="Include Gamma in comparison"]')).not.toBeChecked();
  await expect(page.locator('.compare-table th[data-key="name"]')).toHaveAttribute('aria-sort', 'ascending');
  expect(d.errors).toEqual([]);
  await d.close();
});

test('S99 Live — two tabs of one browser, and the connection off and on', async ({ page, context, renderWitness }) => {
  renderWitness();
  const account = await installSignedIn(page, { seed: [deal('a', 'Alpha')] });
  await page.goto('./#/properties', { waitUntil: 'load' });
  const tab = await context.newPage();
  await installSignedIn(tab, { account });
  await tab.goto('./#/p/a', { waitUntil: 'load' });
  await tab.click('.switcher__name');
  await tab.locator('.rename-modal .input').fill('From the other tab');
  await tab.locator('.rename-modal .btn-primary').click();
  await expect(page.locator('.lcard-grid')).toContainText('From the other tab');
  await context.setOffline(true);
  const row = account.rows.get('a');
  account.rows.set('a', { ...row, data: { ...row.data, name: 'While offline', updatedAt: 'v9' } });
  await context.setOffline(false);
  await expect(page.locator('.lcard-grid')).toContainText('While offline');

  // The sign-in has ended: nothing of the account stays up, a form open or not.
  await page.click('#btn-criteria');
  await page.route('**/rest/v1/properties**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"PGRST301","message":"JWT expired"}' }));
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(page.locator('.authgate')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('S100 Older screen — a decision, a price, a criterion and a looked-up address never replace a newer one', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const d = await devices(page, browser, [deal('a', 'Alpha'), settings({ minCap: 0.05 })], sampleProspects());
  const id = '100-high-sacramento', held = () => d.prospectRows.get(id);
  const button = (label) => page.locator(`button[aria-label="${label}"]`);
  await page.goto('./#/targets', { waitUntil: 'load' });
  await expect(button('Keep Corner Shops')).toBeVisible();
  d.prospectRows.set(id, { ...held(), status: 'dismissed', updated_at: 'x1' });
  await button('Keep Corner Shops').click();
  await expect(page.locator('.toast.err')).toHaveText('Corner Shops was dismissed somewhere else, so nothing was changed.');
  await expect(page.locator('#targets-tab-dismissed')).toHaveText('Dismissed (2)');
  expect(held().status).toBe('dismissed');

  d.prospectRows.set(id, { ...held(), status: 'kept', updated_at: 'x2' });
  await page.locator('#targets-tab-dismissed').click();
  await button('Restore Corner Shops').click();
  await expect(page.locator('.toast.err')).toHaveText('Corner Shops was kept somewhere else, so nothing was changed.');

  await page.locator('#targets-tab-kept').click();
  d.prospectRows.set(id, { ...held(), price: 1200000, updated_at: 'x3' });
  await button('Add to my properties: Corner Shops').click();
  await expect(page.locator('.row-actions ~ .inline-msg, .inline-msg.err')).toContainText('The price of Corner Shops is $1,200,000 now');
  await expect(page.locator('.targets-table')).toContainText('$1,200,000');
  expect([held().status, d.rows.has(`target-${id}`)]).toEqual(['kept', false]);
  await button('Add to my properties: Corner Shops').click();           // seen now, so it goes through
  await expect.poll(() => held().status).toBe('added');
  expect(d.rows.get(`target-${id}`).data.info.askingPrice).toBe(1200000);

  await page.locator('dialog[open]').getByRole('button', { name: 'Not now' }).click();   // the offer to read its papers

  // A decision that never left is not taken for the same one made elsewhere; one that arrived, its answer lost, is this tab's own.
  const low = '200-low-sacramento';
  let fate = 'never left';
  await page.route('**/rest/v1/prospects**', (r) => {
    if (r.request().method() !== 'PATCH' || !fate) return r.fallback();
    if (fate === 'answer lost') d.prospectRows.set(low, { ...d.prospectRows.get(low), ...JSON.parse(r.request().postData()) });
    fate = '';
    return r.abort();
  });
  const why = page.locator('.inline-msg.err');
  await page.locator('#targets-tab-new').click();
  await button('Keep 200 Low St').click();
  await expect(why).toContainText("Couldn't save that change to 200 Low St");
  d.prospectRows.set(low, { ...d.prospectRows.get(low), status: 'kept', updated_at: '2026-01-01T00:00:00+00:00' });
  await button('Dismiss 200 Low St').click();
  await expect(page.locator('.toast.err').last()).toHaveText('200 Low St was kept somewhere else, so nothing was changed.');
  expect(d.prospectRows.get(low).status).toBe('kept');
  await page.locator('#targets-tab-kept').click();
  fate = 'answer lost';
  await button('Dismiss 200 Low St').click();
  await expect(why).toContainText("Couldn't save that change to 200 Low St");
  expect(d.prospectRows.get(low).status).toBe('dismissed');
  await button('Add to my properties: 200 Low St').click();
  await expect.poll(() => d.prospectRows.get(low).status).toBe('added');
  await page.locator('dialog[open]').getByRole('button', { name: 'Not now' }).click();

  // Buying criteria: the same number changed elsewhere is told, never replaced unseen.
  await page.goto('./#/properties', { waitUntil: 'load' });
  await page.click('#btn-criteria');
  const form = page.locator('.criteria-modal'), cap = form.getByLabel('Minimum CAP %'), save = form.locator('.btn-primary');
  await cap.fill('9');
  await form.getByLabel('Minimum DSCR').fill('1.4');
  const values = () => d.rows.get('app-settings').data.values;
  const there = (change) => { const row = d.rows.get('app-settings'); d.rows.set('app-settings', { ...row, data: { ...row.data, updatedAt: `y${Math.random()}`, values: { ...row.data.values, ...change } } }); };
  there({ minCap: 0.07, minIrr: 0.12 });
  await save.click();
  await expect(form.locator('.inline-msg')).toContainText('Changed to 7 somewhere else');
  await expect(cap).toBeFocused();
  expect([values().minCap, values().minDscr]).toEqual([0.07, undefined]);
  await save.click();
  await expect(form).toHaveCount(0);
  expect([values().minCap, values().minDscr, values().minIrr]).toEqual([0.09, 1.4, 0.12]);
  expect(d.errors).toEqual([]);
  await d.close();
});

test('S100 Older screen — addresses just looked up join settings changed meanwhile', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const place = `${PLACE.address}, ${PLACE.city}, ${PLACE.state} ${PLACE.zip}`;
  let go;
  await installMapServices(page, { [place]: [39.1355, -121.6169] }, { hold: new Promise((r) => { go = r; }) });
  const d = await devices(page, browser, [deal('a', 'Alpha'), settings({ minCap: 0.05, places: {} })]);
  await page.goto('./#/map', { waitUntil: 'load' });
  await page.locator('.map-ask .btn-primary').click();
  const row = d.rows.get('app-settings');
  d.rows.set('app-settings', { ...row, data: { ...row.data, updatedAt: 'v7', values: { minCap: 0.07, places: { elsewhere: [1, 2] } } } });
  go();
  await expect(page.locator('.map-canvas .map-pin')).toHaveCount(1);
  await expect.poll(() => Object.keys(d.rows.get('app-settings').data.values.places).sort()).toEqual([place, 'elsewhere'].sort());
  expect(d.rows.get('app-settings').data.values.minCap).toBe(0.07);
  await expect(page.locator('.toast.err')).toHaveCount(0);
  await d.close();
});

test('S100 Older screen — printing and a link take the figures as they are at the press', async ({ page, browser, renderWitness }) => {
  renderWitness();
  const d = await devices(page, browser, [deal('a', 'Alpha'), settings({ minCap: 0.05 })]);
  await page.goto('./#/report/a', { waitUntil: 'load' });
  await expect(page.locator('.report h1')).toHaveText('Alpha');
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('.report h1').textContent; }; });
  const print = page.locator('button', { hasText: 'Print or save as PDF' });
  await d.save('a', (p) => ({ ...p, name: 'Alpha today' }));
  await print.click();
  await expect(page.locator('.toast')).toContainText('the newest figures are printed');
  await expect.poll(() => page.evaluate(() => window.printed)).toBe('Alpha today');

  // The numbers it is judged by count too.
  await page.getByLabel('My verdict and the most to pay').check();
  const sheet = page.locator('.report'), judged = await sheet.innerText();
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('.report').innerText; }; });
  const { data } = d.rows.get('app-settings');
  d.rows.set('app-settings', { ...d.rows.get('app-settings'), data: { ...data, updatedAt: 'v2', values: { minCap: 0.2 } } });
  await print.click();
  await expect.poll(() => page.evaluate(() => window.printed)).toContain('20.00%');
  expect(judged).not.toContain('20.00%');
  await expect(sheet).toContainText('20.00%');
  await page.getByLabel('My verdict and the most to pay').uncheck();
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('.report h1').textContent; }; });

  // No answer in time: pressing again prints, and the answer that comes after prints nothing more.
  let answer = null;
  await page.route('**/rest/v1/properties**', async (r) => { if (!answer) await new Promise((go) => { answer = go; }); return r.fallback(); }, { times: 1 });
  await page.evaluate(() => { window.times = 0; window.print = () => { window.times += 1; }; });
  await print.click();
  await expect.poll(() => !!answer).toBe(true);
  await page.clock.runFor(31_000);
  await expect(page.locator('.inline-msg.err')).toContainText('Press again to print these.');
  await print.click();
  await expect.poll(() => page.evaluate(() => window.times)).toBe(1);
  answer();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => window.times)).toBe(1);
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('.report h1').textContent; }; });

  // It cannot be read: said, and pressing again prints what is on screen.
  let down = true;
  await page.route('**/rest/v1/properties**', (r) => (down ? r.abort() : r.fallback()));
  await d.save('a', (p) => ({ ...p, name: 'Alpha tonight' }));
  await page.evaluate(() => { window.printed = null; });
  await print.click();
  await expect(page.locator('.inline-msg.err')).toHaveText("Couldn't check for newer figures. Press again to print these.", { timeout: 15_000 });   // the library tries a read a few times itself
  expect(await page.evaluate(() => window.printed)).toBe(null);
  await print.click();
  await expect.poll(() => page.evaluate(() => window.printed)).toBe('Alpha today');

  await page.locator('button:has-text("Share a link")').click();
  const box = page.locator('dialog.share-modal'), make = box.locator('.dialog-footer .btn-primary');
  await make.click();
  await expect(box.locator('.inline-msg.err')).toContainText("Couldn't make the link", { timeout: 15_000 });
  expect(d.shares.size).toBe(0);
  // Nothing was sent, so a link made elsewhere meanwhile is not taken for this one.
  d.shares.set('elsewhere', { token: 'elsewhere', deal_id: 'a', report: { title: 'Not this' }, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString() });
  down = false;
  await make.click();
  await expect(page.locator('.toast').last()).toContainText('Link made');
  expect([...d.shares.values()].map((r) => r.report.title)).toEqual(['Not this', 'Alpha tonight']);

  // Made, but the answer was lost: pressing again finds that very one.
  let lose = true;
  await page.route('**/rest/v1/shared_reports**', async (r) => {
    if (r.request().method() !== 'POST' || !lose) return r.fallback();
    lose = false;
    const { report } = JSON.parse(r.request().postData());
    d.shares.set('lost', { token: 'lost', deal_id: 'a', report, attempt: report.attempt, created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString() });
    return r.abort();
  });
  await make.click();
  await expect(box.locator('.inline-msg.err')).toContainText("Couldn't make the link");
  await make.click();
  await expect(page.locator('.toast').last()).toContainText('That link was made already');
  expect(d.shares.size).toBe(3);

  // The photo a link shows instead of a file is read again too, though the page here looks the same.
  const photos = (web) => (p) => ({ ...p, media: { ...p.media, photos: ['file:00000000-0000-0000-0000-000000000001/a/22222222-1111-4111-8111-111111111111.jpg', web] } });
  await d.save('a', photos('https://example.com/old.jpg'));
  await minute(page);
  await d.save('a', photos('https://example.com/new.jpg'));
  await make.click();
  await expect.poll(() => d.shares.size).toBe(4);
  expect([...d.shares.values()].at(-1).report.photo).toBe('https://example.com/new.jpg');
  expect(d.errors).toEqual([]);
  await d.close();
});
