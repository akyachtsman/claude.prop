// setup.spec.js — S90: the parts js/config.js can leave out, at each project's own size.

import { test, expect } from './_site.js';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';
import { watchErrors } from './_steps.js';
import { sampleProperty } from '../../../../js/sample.js';
import * as config from '../../../../js/config.js';

const PARTS = ['TARGETS_ON', 'LISTING_IMPORT_ON'];

test('S90 Parts left out — with Targets and the listing sites off, nothing offers them and the rest works', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = watchErrors(page), asked = [], sample = sampleProperty();
  const deal = { ...sample, id: 'a', name: 'Alpha', info: { ...sample.info, address: '100 Main St', city: 'Yuba City', state: 'CA', zip: '95991' } };
  await installSignedIn(page, { seed: [deal], prospects: sampleProspects() });
  page.on('request', (r) => { if (/\/rest\/v1\/prospects|import-listing/.test(r.url())) asked.push(r.url()); });
  await page.route('**/js/config.js', async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: PARTS.reduce((s, k) => s.replace(`${k} = true`, `${k} = false`), await res.text()) });
  });
  const view = page.locator('#view');

  // Home, and the address someone may have kept.
  await page.goto('./#/targets', { waitUntil: 'load' });
  await expect(page.locator('h1')).toHaveText('Home');
  await expect(page.locator('#home-markets')).toBeVisible();
  await expect(page.locator('#nav-targets')).toBeHidden();
  await expect(view).not.toContainText(/Targets|LoopNet|Crexi/);

  // Import still takes a document or a table, and says no to a link without sending it.
  await page.goto('./#/properties');
  await page.getByRole('button', { name: 'Import rent roll', exact: true }).click();
  const box = page.locator('dialog.import-modal[open]');
  await expect(box).toBeVisible();
  await expect(box).not.toContainText(/Crexi|LoopNet|URL|page source/i);
  await box.getByLabel('Table', { exact: true }).fill('https://www.crexi.com/properties/123/some-place');
  await box.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(box.locator('.inline-msg.err')).toHaveText("That doesn't look like a table. Paste cells copied from a spreadsheet.");
  await box.getByRole('button', { name: 'Start blank instead' }).click();   // closes it with no question about what was typed
  await expect(box).toHaveCount(0);

  // Comps are the ones typed in; the map has the deals.
  await page.goto('./#/p/a');
  await page.locator('.checks-btn').click();
  await page.locator('.checks-modal .comps-lines button').click();
  await expect(page.locator('.comps-modal')).toBeVisible();
  await expect(page.locator('.comps-modal')).not.toContainText('Targets');
  await page.keyboard.press('Escape');
  await page.goto('./#/map');
  await expect(view).toContainText('on the map');
  await expect(view).not.toContainText(/Targets|listing/i);

  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test('S90 The app as published has every part on', () => {
  expect(PARTS.filter((k) => config[k] !== true)).toEqual([]);
});
