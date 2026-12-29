// around.spec.js — S79: flood zone and people nearby (js/around.js), at each project's
// own size. The browser setting is map.spec.js's: it keeps the address finder's
// sandboxed frame inside the stubs, so no run asks the real service.

import { test, expect } from './lib/fixtures.js';
import { fitProblems } from './lib/fit.js';
import { installSignedIn, installMapServices } from './_supabase-mock.js';
import { sampleProperty } from '../../../../js/sample.js';

test.use({
  launchOptions: async ({ browserName, launchOptions }, use) => {
    await use(browserName === 'chromium'
      ? { ...launchOptions, args: [...(launchOptions.args || []), '--disable-features=IsolateSandboxedIframes'] }
      : launchOptions);
  },
});

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  return errors;
}

const ADDRESS = '715 Plumas St, Yuba City, CA 95991', AT = [39.1355, -121.6169];
const deal = (info = {}) => { const s = sampleProperty(); return { ...s, id: 'a', name: 'Alpha', info: { ...s.info, propertyType: 'Retail', address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991', ...info } }; };

/** FEMA and the Census Bureau's map, stubbed. `say` can be changed between presses. */
async function installAround(page, say) {
  const asked = [];
  const answer = (body) => (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body()) });
  };
  await page.route('https://hazards.fema.gov/**', answer(() => say.flood));
  await page.route('https://tigerweb.geo.census.gov/**', answer(() => say.people));
  return asked;
}
const HIGH = { features: [{ attributes: { FLD_ZONE: 'AE', ZONE_SUBTY: null, SFHA_TF: 'T' } }] };
const LOW = { features: [{ attributes: { FLD_ZONE: 'X', ZONE_SUBTY: 'AREA OF MINIMAL FLOOD HAZARD', SFHA_TF: 'F' } }] };
const FAILED = { error: { code: 500, message: 'Unable to complete operation.' } };
const PEOPLE = { features: [[0.2, 9000], [2, 21044], [4, 30000]].map(([miles, POP100]) => ({ attributes: { INTPTLAT: `+${AT[0] + miles / 69.09}`, INTPTLON: `${AT[1]}`, POP100 } })) };

test('S79 Around this address — nothing is sent until the button, then the flood zone and people nearby join Deal checks', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);   // the CI iPhone takes about a second a press
  renderWitness();
  const errors = watchErrors(page), outside = [], say = { flood: HIGH, people: FAILED };
  page.on('request', (r) => { if (/census\.gov|fema\.gov/.test(r.url())) outside.push(r.url()); });
  const { asked } = await installMapServices(page, { [ADDRESS]: AT });
  const spots = await installAround(page, say);
  const { rows } = await installSignedIn(page, { seed: [deal()] });
  const checks = page.locator('.checks-btn'), lines = page.locator('.checks-modal .around-lines'), box = page.locator('.around-modal');
  const rule = (label) => page.locator('.checks-modal .check-item', { hasText: label });

  await page.goto('./#/analysis', { waitUntil: 'load' });
  await expect(page.locator('.kpi__value')).toHaveCount(15);
  await expect(page.locator('#view')).not.toContainText(/flood/i);     // nothing of it on the deal's page
  const kpis = await page.locator('.kpi__value').allTextContents();
  await checks.click();
  await expect(rule('Flood zone')).toHaveCount(0);
  await lines.locator('button').click();
  await expect(page.locator('.checks-modal')).toHaveCount(0);
  await expect(box).toContainText(`sends ${ADDRESS} to the US Census Bureau`);
  const shown = await box.boundingBox(), screen = page.viewportSize();
  expect(shown.x >= 0 && shown.y >= 0 && shown.x + shown.width <= screen.width + 1 && shown.y + shown.height <= screen.height + 1, 'the dialog fits the screen').toBe(true);
  expect(outside).toEqual([]);

  // One service down, asked four times: what the other said is kept, and the gap is named.
  await box.locator('.btn-primary').click();
  await expect(box.locator('[role="alert"]').first()).toHaveText('The Census Bureau did not answer. Try again in a few minutes.', { timeout: 10000 });
  expect(spots.filter((u) => u.includes('tigerweb'))).toHaveLength(4);
  await expect(box.locator('.releasing-answer')).toHaveText('High-risk flood zone (zone AE).');
  await expect(box).toContainText('People nearby not known yet: the Census Bureau did not answer.');
  expect(asked).toEqual([ADDRESS]);
  expect(spots.join(' ')).not.toMatch(/Plumas|Alpha|1300000/);

  // Again, with both answering.
  say.flood = LOW; say.people = PEOPLE;
  await box.locator('.btn-primary').click();
  await expect(box.locator('[role="status"]').first()).toHaveText('Saved with this deal.');
  await expect(box.locator('.releasing-answer')).toHaveText('Low flood risk (zone X).');
  await expect(box.locator('tbody tr')).toHaveText(['Within 1 mileAbout 9,000', 'Within 3 milesAbout 30,000', 'Within 5 milesAbout 60,000']);
  await expect.poll(() => rows.get('a').data.around?.people?.[3]).toBe(30044);
  await box.locator('button[aria-label="Close"]').click();
  await expect(checks).toBeFocused();
  expect(await page.locator('.kpi__value').allTextContents()).toEqual(kpis);
  await checks.click();
  await expect(rule('Flood zone')).toContainText('Not high risk');
  await expect(rule('Enough people nearby')).toContainText('About 30,000, needs at least 25,000');
  expect(errors).toEqual([]);
});

// Apart from the scenario above so that neither runs long on the slowest device.
test('S79 Around this address — the answer is the same on reopening, after Undo and Redo, on another page and on another device', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);   // the CI iPhone takes about a second a press
  renderWitness();
  const errors = watchErrors(page), outside = [];
  page.on('request', (r) => { if (/census\.gov|fema\.gov/.test(r.url())) outside.push(r.url()); });
  await installMapServices(page, { [ADDRESS]: AT });
  await installAround(page, { flood: LOW, people: PEOPLE });
  const { rows } = await installSignedIn(page, { seed: [{ ...deal(), around: { address: ADDRESS, flood: { zone: 'AE', kind: 'high', on: '2026-12-01' }, people: null } }] });
  const checks = page.locator('.checks-btn'), lines = page.locator('.checks-modal .around-lines'), box = page.locator('.around-modal');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await checks.click();
  await expect(lines).toContainText('High-risk flood zone (zone AE). People nearby not known yet.');
  await lines.locator('button').click();
  await box.locator('.btn-primary').click();
  await expect(box.locator('[role="status"]').first()).toHaveText('Saved with this deal.');
  await box.locator('button[aria-label="Close"]').click();

  const says = async (text) => {
    await checks.click();
    await expect(lines).toContainText(text);
    await page.locator('.checks-modal button[aria-label="Close"]').click();
    await expect(page.locator('.checks-modal')).toHaveCount(0);
  };
  await says('Low flood risk (zone X). About 30,000 people within 3 miles.');
  await page.locator('button[aria-label="Undo last change"]').click();
  await says('High-risk flood zone (zone AE).');
  await page.locator('button[aria-label="Redo change"]').click();
  await page.goto('./#/properties', { waitUntil: 'load' });
  await expect(page.locator('.lcard')).toHaveCount(1);
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await says('Low flood risk (zone X). About 30,000 people within 3 miles.');
  await expect.poll(() => rows.get('a').data.around?.people?.[3]).toBe(30044);

  // Kept with the account: another device shows it and asks nobody.
  outside.length = 0;
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await checks.click();
  await expect(lines).toContainText('Low flood risk (zone X). About 30,000 people within 3 miles.');
  expect(outside).toEqual([]);

  // The same answer again leaves nothing for Undo to take back.
  await lines.locator('button').click();
  await box.locator('.btn-primary').click();
  await expect(box.locator('[role="status"]').first()).toHaveText('Saved with this deal.');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('S79 Around this address — an address nobody knows, and a deal without one, say so and save nothing', async ({ page, renderWitness }) => {
  renderWitness();
  const spots = await installAround(page, { flood: LOW, people: PEOPLE });
  await installMapServices(page, {});
  const { rows } = await installSignedIn(page, { seed: [deal(), { ...deal({ address: '', city: '' }), id: 'b', name: 'Bravo' }, { ...deal({ address: 'Highway 99 and Bogue Rd' }), id: 'c', name: 'Charlie' }, { ...deal({ address: '500-E Main St' }), id: 'd', name: 'Delta' }] });
  const open = async (id) => {
    await page.goto(`./#/p/${id}`, { waitUntil: 'load' });
    await page.locator('.checks-btn').click();
    await page.locator('.checks-modal .around-lines button').click();
  };
  const box = page.locator('.around-modal');
  await open('a');
  await box.locator('.btn-primary').click();
  await expect(box.locator('[role="alert"]').first()).toHaveText('The address finder does not know this address. Check it in Listing details.');
  await expect(box.locator('.btn-primary')).toBeFocused();
  expect(spots).toEqual([]);
  expect(rows.get('a').data.around).toBeUndefined();
  await box.locator('button[aria-label="Close"]').click();
  await open('b');
  await expect(box).toContainText('This deal has no street address yet.');
  await expect(box.locator('.btn-primary')).toHaveCount(0);
  await expect(box.locator('.dialog-footer button')).toHaveText(['Close']);
  await box.locator('button[aria-label="Close"]').click();
  await open('c');
  await expect(box).toContainText('The address finder needs a street number');
  await box.locator('button[aria-label="Close"]').click();
  await open('d');
  await expect(box).toContainText('Write 500 E Main St, or 500 Main St Unit E');
});

test('S79 Around this address — without an exact match the places found are offered, and only the one pressed is used', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);
  renderWitness();
  const say = { flood: LOW, people: PEOPLE }, spots = await installAround(page, say);
  const N = '715 N PLUMAS ST, YUBA CITY, CA, 95991', S = '715 S PLUMAS ST, YUBA CITY, CA, 95991';
  const { asked } = await installMapServices(page, {
    [ADDRESS]: [[...AT, N], [...AT, S]],
    '200-210 Main St, Yuba City, CA 95991': [...AT, '210 MAIN ST, YUBA CITY, CA, 95991'],
    '200 Main St, Yuba City, CA 95991': AT,
  });
  const { rows } = await installSignedIn(page, { seed: [deal(), { ...deal({ address: '200-210 Main St' }), id: 'b', name: 'Bravo' }] });
  const box = page.locator('.around-modal'), picks = box.locator('.around-pick button'), press = box.locator('.btn-primary');
  const look = async (id) => {
    await page.goto(`./#/p/${id}`, { waitUntil: 'load' });
    await page.locator('.checks-btn').click();
    await page.locator('.checks-modal .around-lines button').click();
    await press.click();
  };
  await look('b');
  await expect(picks).toHaveText(['210 MAIN ST, YUBA CITY, CA, 95991', '200 MAIN ST, YUBA CITY, CA, 95991']);
  expect(asked).toHaveLength(2);
  await box.locator('button[aria-label="Close"]').click();
  await page.route(/geocoding\.geo\.census\.gov.*address=200%20Main/, (route) => route.abort());   // the second question fails: what the first found is offered
  await look('b');
  await expect(picks).toHaveText(['210 MAIN ST, YUBA CITY, CA, 95991']);
  await box.locator('button[aria-label="Close"]').click();
  await look('a');
  await expect(box).toContainText('Which of these is the building?');
  await expect(picks).toHaveText([N, S]);
  await expect(picks.first()).toBeFocused();
  expect(spots).toEqual([]);
  expect(rows.get('a').data.around).toBeUndefined();
  Object.assign(say, { flood: FAILED, people: FAILED });                          // neither answers: the choice is still there
  await picks.last().click();
  await expect(box.locator('[role="alert"]').first()).toHaveText('FEMA and the Census Bureau did not answer. Try again in a few minutes.', { timeout: 10000 });
  await expect(picks).toHaveText([N, S]);
  Object.assign(say, { flood: LOW, people: PEOPLE });
  await picks.last().click();
  await expect(box.locator('[role="status"]').first()).toHaveText('Saved with this deal.');
  await expect(box).toContainText(`Found as ${S}.`);
  await expect(picks).toHaveCount(0);
  await expect.poll(() => rows.get('a').data.around?.place).toBe(S);

  // The other one, with FEMA silent: the first one's flood zone is not kept for it.
  say.flood = FAILED;
  await press.click();
  await picks.first().click();
  await expect(box.locator('[role="alert"]').first()).toHaveText('FEMA did not answer. Try again in a few minutes.', { timeout: 10000 });
  await expect(box).toContainText('Flood zone not known yet');
  await expect.poll(() => rows.get('a').data.around.place).toBe(N);
  expect(rows.get('a').data.around.flood).toBeNull();
});

test('S79 Around this address — an old answer keeps its own day, and a refused save closes the window with nothing kept', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);
  renderWitness();
  await installMapServices(page, { [ADDRESS]: AT });
  const say = { flood: FAILED, people: PEOPLE };
  await installAround(page, say);
  const { rows } = await installSignedIn(page, { seed: [{ ...deal(), around: { address: ADDRESS, flood: { zone: 'AE', kind: 'high', on: '2026-12-01' }, people: null } }] });
  const box = page.locator('.around-modal'), press = box.locator('.btn-primary');
  const open = async () => { await page.locator('.checks-btn').click(); await page.locator('.checks-modal .around-lines button').click(); };
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await open();
  await press.click();
  await expect(press).toBeDisabled();
  await expect(press).toHaveText('Looking up…');
  await expect(box.locator('[role="alert"]').first()).toHaveText('FEMA did not answer. Try again in a few minutes.', { timeout: 10000 });
  await expect(press).toHaveText('Look it up again');
  await expect(box).toContainText('FEMA’s flood map, looked up Dec 1');
  await expect.poll(() => rows.get('a').data.around.people?.[3]).toBe(30044);
  expect(rows.get('a').data.around.flood.on).toBe('2026-12-01');

  await box.locator('button[aria-label="Close"]').click();
  await expect(page.locator('.checks-btn')).toBeFocused();
  await open();

  // The same deal saved in another tab meanwhile: this answer is not kept over it.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('propanalytics.cloud.'));
    localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).map((d) => ({ ...d, name: 'From the other tab', updatedAt: 'v9' }))));
  });
  say.flood = LOW;                             // a new answer, so there is something to save
  await press.click();
  await expect(box).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('.toast')).toContainText('changed somewhere else');
  await expect(page.locator('.switcher__name')).toContainText('From the other tab');
});

test('S79 Around this address — leaving the deal while it is being looked up saves nothing', async ({ page, renderWitness }) => {
  renderWitness();
  let answer;
  const hold = new Promise((r) => { answer = r; });
  const { asked } = await installMapServices(page, { [ADDRESS]: AT }, { hold });
  await installAround(page, { flood: LOW, people: PEOPLE });
  const { rows } = await installSignedIn(page, { seed: [deal(), { ...deal(), id: 'b', name: 'Bravo' }] });
  await page.goto('./#/p/b', { waitUntil: 'load' });
  await expect(page.locator('.switcher__name')).toContainText('Bravo');
  await page.evaluate(() => { location.hash = '#/p/a'; });
  await expect(page.locator('.switcher__name')).toContainText('Alpha');
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  await page.locator('.around-modal .btn-primary').click();
  await expect.poll(() => asked.length).toBe(1);
  await page.goBack();
  await expect(page.locator('.switcher__name')).toContainText('Bravo');
  answer();
  await expect(page.locator('.around-modal')).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('nothing was saved');
  await expect(page.locator('button[aria-label="Undo last change"]')).toBeDisabled();
  expect([rows.get('a').data.around, rows.get('b').data.around]).toEqual([undefined, undefined]);
});

test('S79 Around this address — household income comes only with the person\'s own Census key, which goes nowhere else', async ({ page, renderWitness }) => {
  test.setTimeout(60_000);
  renderWitness();
  const errors = watchErrors(page), KEY = '0123456789abcdef0123456789abcdef01234567', asked = [], others = [];
  let answers = true;
  const areas = (whole) => ({ features: PEOPLE.features.map(({ attributes }, i) => ({ attributes: { ...attributes, GEOID: `0610105050${i}1` + (whole ? '' : '001') } })) });
  await installMapServices(page, { [ADDRESS]: AT });
  await installAround(page, { flood: LOW, people: areas() });
  await page.route(/tigerweb.*MapServer\/11\//, (route) => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(areas(true)) }));
  await page.route('https://api.census.gov/**', (route) => {
    asked.push(route.request().url());
    if (!answers) return route.abort();        // what a browser makes of the answer to a wrong key
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([
      ['B19025_001E', 'B11001_001E', 'state', 'county', 'tract', 'block group'],
      ...[84000, 60000, 90000].map((each, i) => [String(each * 1000), '1000', '06', '101', `0505${String(i).padStart(2, '0')}`, '1'])]) });
  });
  page.on('request', (r) => { if (!r.url().startsWith('https://api.census.gov/') && `${r.url()} ${r.postData() || ''}`.includes(KEY)) others.push(r.url()); });
  const { rows } = await installSignedIn(page, { seed: [deal()] });
  const box = page.locator('.around-modal'), press = box.locator('.btn-primary'), key = box.getByLabel('Census key');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  await expect(press).toBeFocused();                                             // not the key's box
  await press.click();
  await expect(box.locator('[role="status"]').first()).toHaveText('Saved with this deal.');
  await expect(box.locator('thead th')).toHaveCount(2);
  expect(asked).toEqual([]);

  await key.fill('not a key');
  await box.getByRole('button', { name: 'Save key' }).click();
  await expect(box.locator('.around-key [role="alert"]')).toHaveText('That is not a Census key: one is 40 characters, all of them 0 to 9 or a to f.');
  await key.fill(` ${KEY} `);
  await key.press('Enter');
  await expect(box.locator('.around-key [role="status"]')).toHaveText('Key saved. Look the address up to see the income.');
  await expect(key).toHaveCount(0);
  await page.keyboard.press('Enter');                                            // a second Enter removes nothing
  await expect(box.getByRole('button', { name: 'Remove key' })).toBeVisible();
  await expect(box).toContainText('and your key with the names of the counties around it to the Census Bureau');
  await press.click();
  await expect(box.locator('thead th')).toHaveText(['Distance', 'People living there', 'Average household income']);
  await expect(box.locator('tbody tr').first()).toHaveText('Within 1 mileAbout 9,000About $84,000');
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain(KEY);
  expect(asked[0]).not.toMatch(/Plumas|Alpha|39\.13/);
  await expect.poll(() => rows.get('a').data.around.income?.[1]).toBe(84000);
  expect(JSON.stringify(rows.get('a').data)).not.toContain(KEY);
  expect(others.filter((u) => !/supabase/.test(u))).toEqual([]);                  // only the account it is saved with

  // A key that stops working: what was found before stays, and the message says what to check.
  answers = false;
  await press.click();
  await expect(box.locator('[role="alert"]').first()).toHaveText('No income came back. Try again in a few minutes. If it happens again, check your Census key.', { timeout: 15000 });
  await expect(box.locator('tbody tr').first()).toContainText('About $84,000');
  await box.getByRole('button', { name: 'Remove key' }).click();
  await expect(key).toBeFocused();
  // Pasted and looked up without Save key: it is kept first, and used.
  answers = true;
  const before = asked.length;
  await expect(box).not.toContainText('and your key');
  await key.fill(KEY);
  await expect(box).toContainText('and your key with the names of the counties around it to the Census Bureau');
  await press.click();
  await expect(box.locator('[role="status"]').first()).toHaveText('Saved with this deal.');
  expect(asked).toHaveLength(before + 1);
  await expect(box.getByRole('button', { name: 'Remove key' })).toBeVisible();
  await page.keyboard.press('Escape');                                           // nothing typed is left to lose
  await expect(box).toHaveCount(0);
  await page.locator('.checks-btn').click();
  await expect(page.locator('.checks-modal .around-lines')).toContainText('Average household income there about');
  expect(errors.filter((e) => !/ERR_FAILED|access control|Failed to load|due to/i.test(e))).toEqual([]);
});

test('S79 Around this address — a key pasted before pressing one of the places found is kept and used', async ({ page, renderWitness }) => {
  renderWitness();
  const KEY = '0123456789abcdef0123456789abcdef01234567', asked = [];
  await installMapServices(page, { [ADDRESS]: [[...AT, '715 N PLUMAS ST, YUBA CITY, CA, 95991'], [...AT, '715 S PLUMAS ST, YUBA CITY, CA, 95991']] });
  await installAround(page, { flood: LOW, people: { features: PEOPLE.features.map(({ attributes }) => ({ attributes: { ...attributes, GEOID: '061010505001001' } })) } });
  await page.route(/tigerweb.*MapServer\/11\//, (route) => route.abort());
  await page.route('https://api.census.gov/**', (route) => { asked.push(route.request().url()); return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([['B19025_001E', 'B11001_001E', 'state', 'county', 'tract', 'block group'], ['84000000', '1000', '06', '101', '050500', '1']]) }); });
  await installSignedIn(page, { seed: [deal()] });
  const box = page.locator('.around-modal');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  await box.locator('.btn-primary').click();
  await expect(box.locator('.around-pick button')).toHaveCount(2);
  await box.getByLabel('Census key').fill(KEY);
  // Both places pressed while the key is still being saved: one lookup, and the button comes back.
  await page.route('**/rest/v1/**', async (route) => { if (route.request().method() !== 'GET') await new Promise((done) => setTimeout(done, 700)); return route.fallback(); });
  await box.locator('.around-pick button').evaluateAll((all) => all.forEach((b) => b.click()));
  // The key worked and the map of areas did not: the key is not blamed.
  await expect(box.locator('[role="alert"]').first()).toHaveText('No income came back. Try again in a few minutes.', { timeout: 10000 });
  await expect(box.getByRole('button', { name: 'Remove key' })).toBeVisible();
  expect(asked[0]).toContain(KEY);
  await expect(box.locator('.btn-primary')).toBeEnabled();
});

test('S79 Around this address — signed out while saving the key: the window closes and the key is not kept on the device', async ({ page, renderWitness }) => {
  renderWitness();
  const KEY = '0123456789abcdef0123456789abcdef01234567';
  await installSignedIn(page, { seed: [deal()] });
  const box = page.locator('.around-modal');
  await page.goto('./#/p/a', { waitUntil: 'load' });
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  await page.route('**/rest/v1/**', (route) => (route.request().method() !== 'GET'
    ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"PGRST301","message":"JWT expired"}' }) : route.fallback()));
  await box.getByLabel('Census key').fill(KEY);
  await box.getByRole('button', { name: 'Save key' }).click();
  await expect(page.locator('input[type=password]').first()).toBeVisible();
  await expect(box).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('propanalytics.v1') || '')).not.toContain(KEY);
});

for (const short of [false, true]) {
  test(`S41 overlays fit — Around this address with places to pick, then filled in with income${short ? ' on a short screen' : ''}`, async ({ page, renderWitness }) => {
    renderWitness();
    if (short) await page.setViewportSize({ width: page.viewportSize().width, height: 340 });   // fit.spec.js's short screen
    await installMapServices(page, { [ADDRESS]: ['N', 'S', 'E', 'W'].map((side) => [...AT, `715 ${side} PLUMAS ST, YUBA CITY, CA, 95991`]) });
    await installAround(page, { flood: LOW, people: { features: PEOPLE.features.map(({ attributes }) => ({ attributes: { ...attributes, GEOID: '061010505001001' } })) } });
    await page.route('https://api.census.gov/**', (route) => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([['B19025_001E', 'B11001_001E', 'state', 'county', 'tract', 'block group'], ['84000000', '1000', '06', '101', '050500', '1']]) }));
    await installSignedIn(page, { seed: [deal()] });
    const box = page.locator('.around-modal');
    const fits = async () => {
      await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
      expect(await fitProblems(box, { timeout: 10000 })).toEqual([]);
    };
    await page.goto('./#/p/a', { waitUntil: 'load' });
    await page.locator('.checks-btn').click();
    await page.locator('.checks-modal .around-lines button').click();
    await fits();
    await box.locator('.btn-primary').click();
    await expect(box.locator('.around-pick button')).toHaveCount(4);
    await fits();
    await box.getByLabel('Census key').fill('0123456789abcdef0123456789abcdef01234567');
    await box.locator('.around-pick button').first().click();
    await expect(box.locator('thead th')).toHaveCount(3);
    await fits();
  });
}

test('S79 Around this address — the page left before the press: nothing is sent', async ({ page, renderWitness }) => {
  renderWitness();
  const asked = [];
  page.on('request', (r) => { if (/geocoding\.geo|hazards\.fema|tigerweb/.test(r.url())) asked.push(r.url()); });
  await installMapServices(page, { [ADDRESS]: AT });
  await installAround(page, { flood: LOW, people: PEOPLE });
  await installSignedIn(page, { seed: [deal(), { ...deal(), id: 'b', name: 'Second building' }] });
  await page.goto('./#/p/b', { waitUntil: 'load' });
  await expect(page.locator('.checks-btn')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/p/a'; });
  await expect(page.locator('.switcher__title')).not.toContainText('Second building');
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .around-lines button').click();
  await page.goBack();
  await expect(page.locator('.switcher__title')).toContainText('Second building');
  await page.locator('.around-modal .btn-primary').click();
  await expect(page.locator('.toast', { hasText: 'nothing was looked up' })).toBeVisible();
  await expect(page.locator('.around-modal')).toHaveCount(0);
  expect(asked).toEqual([]);
});
