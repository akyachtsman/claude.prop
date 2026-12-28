// map.spec.js — S69: the map (#/map), at each project's own size.
//
// Why a file of its own: the address finder runs in a sandboxed frame, which
// Chromium gives its own process, and there Playwright's page.route misses some
// of its requests: counted 2026-12-28, 30 connections went past the stub in 36
// runs and none with the setting below. A missed one asks the real service, so
// the scenario failed now and then. The setting needs its own browser, hence file scope.

import { test, expect } from './lib/fixtures.js';
import { installSignedIn, sampleProspects, installMapServices } from './_supabase-mock.js';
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

async function expectNoSideways(page, what) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `${what} must not scroll sideways`).toBeLessThanOrEqual(page.viewportSize().width + 1);
}

const MAP_PLACES = { '715 Plumas St, Yuba City, CA 95991': [39.1355, -121.6169], '200 Low St, Sacramento, CA 95800': [38.58, -121.49], '100 High St, Sacramento, CA 95800': [38.6, -121.45] };
const mapDeal = () => { const s = sampleProperty(); return { ...s, id: 'a', name: 'Alpha', info: { ...s.info, address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991' } }; };

test('S69 Map — nothing is sent until the button, each address goes once, and pins say how a deal or listing stands', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  const outside = [];
  page.on('request', (r) => { if (/census\.gov|openstreetmap\.org/.test(r.url())) outside.push(r.url()); });
  const { asked } = await installMapServices(page, MAP_PLACES);
  const { rows } = await installSignedIn(page, { prospects: sampleProspects(), seed: [mapDeal()] });
  await page.goto('./#/targets', { waitUntil: 'load' });
  await page.click('#targets-map');
  await expect(page.locator('.map-ask')).toContainText('US Census Bureau');
  await expect(page.locator('.map-canvas')).toHaveCount(0);
  expect(outside).toEqual([]);

  await page.click('button:has-text("Find 4 addresses on the map")');
  const pins = page.locator('.map-canvas .map-pin');
  await expect(pins).toHaveCount(3);
  expect(asked.slice().sort()).toEqual([...Object.keys(MAP_PLACES), '300 Two Prices Rd, Roseville, CA 95800'].sort());
  expect(outside.join(' ')).not.toMatch(/Alpha|Corner|1300000/);
  await expect(page.locator('.map-ask')).toHaveCount(0);
  await expect(page.locator('details', { hasText: 'Not found by the address finder (1)' })).toContainText('300 Two Prices Rd');
  await expect(page.locator('details', { hasText: 'No street address to look up (1)' })).toContainText('The Plaza');
  await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap');
  // The mark, the shape and the name say it, not the colour alone.
  await expect(page.locator('[aria-label="Alpha. Your deal. Below them."]')).toHaveText('✕');
  const good = page.locator('[aria-label="Corner Shops. Listing. Meets your criteria."]');
  await expect(good).toHaveText('✓');
  await good.press('Enter');
  await expect(page.locator('.map-popup')).toContainText('Loan coverage 1.76');
  await expect(page.locator('.map-popup a')).toHaveAttribute('href', /loopnet\.com/);
  await expect.poll(() => Object.keys((rows.get('app-settings') || { data: { values: {} } }).data.values.places || {}).length).toBe(4);

  // Another device, later: the places come from the account and nobody is asked again.
  asked.length = 0;
  await page.evaluate(() => localStorage.clear());
  await page.goto('./', { waitUntil: 'load' });
  await page.click('#nav-properties');
  await page.click('#nav-map');
  await expect(pins).toHaveCount(3);
  await expect(page.locator('.map-ask')).toHaveCount(0);
  expect(asked).toEqual([]);
  await page.locator('[aria-label^="Alpha."]').press('Enter');
  await page.click('button[aria-label="Open Alpha"]');
  await page.waitForSelector('.kpi-strip');
  expect(errors).toEqual([]);
});

test('S69 Map fits — the page never scrolls sideways and the map leaves room to scroll past it', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  await installMapServices(page, { '200 Low St, Sacramento, CA 95800': [38.58, -121.49], '100 High St, Sacramento, CA 95800': [38.6, -121.45] });
  await installSignedIn(page, { prospects: sampleProspects() });
  await page.goto('./#/map', { waitUntil: 'load' });
  await page.waitForSelector('.map-ask');
  await expectNoSideways(page, 'Map, before the button');
  await page.click('.map-ask .btn-primary');
  await page.waitForSelector('.map-canvas .map-pin');
  await expectNoSideways(page, 'Map');
  const { height } = await page.locator('.map-canvas').boundingBox();
  expect(height).toBeLessThan(page.viewportSize().height * 0.9);
  expect(errors).toEqual([]);
});

test('S69 Map — two at one address share a pin that opens to both', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page);
  await installMapServices(page, MAP_PLACES);
  const deal = mapDeal();
  Object.assign(deal.info, { address: '100 High St, Suite 4', city: 'Sacramento', zip: '95800' });
  await installSignedIn(page, { prospects: sampleProspects(), seed: [deal] });
  await page.goto('./#/map', { waitUntil: 'load' });
  await page.click('.map-ask .btn-primary');
  const both = page.locator('.map-canvas .map-pin[aria-label^="2 at one address."]');
  await expect(both).toHaveText('2');
  await expect(page.locator('.map-canvas .map-pin')).toHaveCount(2);
  await both.press('Enter');
  await expect(page.locator('.map-popup')).toHaveCount(2);
  await expect(page.locator('.leaflet-popup')).toContainText('Corner Shops');
  await page.click('button[aria-label="Open Alpha"]');
  await page.waitForSelector('.kpi-strip');
  expect(errors).toEqual([]);
});

test('S69 Map — signing out during a search keeps what it finds out of the next one\'s storage', async ({ page }) => {
  let release;
  const { asked } = await installMapServices(page, MAP_PLACES, { hold: new Promise((r) => { release = r; }) });
  await installSignedIn(page, { prospects: sampleProspects(), seed: [mapDeal()] });
  await page.goto('./#/map', { waitUntil: 'load' });
  await page.click('.map-ask .btn-primary');
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.click('#topbar-menu');
  await page.locator('#topbar-account button', { hasText: 'Sign out' }).click();
  await expect(page.locator('body.is-gated')).toHaveCount(1);
  release();
  await expect(page.locator('iframe[sandbox]')).toHaveCount(0);   // the search has ended
  expect(await page.evaluate(() => localStorage.getItem('propanalytics.v1') || '')).not.toContain('Plumas');
});

test('S69 Map — works on this device alone, when the account service cannot be reached', async ({ page, renderWitness }) => {
  renderWitness();
  await installMapServices(page, MAP_PLACES);
  await page.route('**/js/account.js', (route) => route.abort());
  await page.addInitScript((d) => localStorage.setItem('propanalytics.v1', JSON.stringify([d])), mapDeal());
  await page.goto('./#/map', { waitUntil: 'load' });
  await page.click('.map-ask .btn-primary');
  await expect(page.locator('.map-canvas .map-pin').first()).toBeVisible();
});
