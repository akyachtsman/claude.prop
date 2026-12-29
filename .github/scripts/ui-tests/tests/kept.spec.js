// kept.spec.js — S86: kept listings at your price (atYourPrice() in js/prospects.js), at each project's own size.

import { test, expect } from './lib/fixtures.js';
import { installSignedIn, sampleProspects } from './_supabase-mock.js';

test('S86 Kept listings at your price — Home counts them, the Kept tab marks them, and both follow the buying criteria', async ({ page, renderWitness }) => {
  renderWitness();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const listing = (id, name, over = {}) => ({ ...sampleProspects()[1], id, name, price: 1000000, cap_rate: 0.1, status: 'kept', ...over,
    links: over.links || [{ source: 'crexi', listingId: id, url: `https://www.crexi.com/properties/${id}`, price: 1000000, capRate: 'cap_rate' in over ? over.cap_rate : 0.1 }] });
  await installSignedIn(page, { prospects: [
    listing('a', 'Reached St'),
    // Cut to under its $1,125,000 with no new cap rate stated: the income is still the one quoted at $1,500,000.
    listing('b', 'Cut St', { price: 1100000, cap_rate: 0.06, history: [{ on: '2026-06-04', price: 1500000 }, { on: '2026-08-10', price: 1100000 }],
      links: [{ source: 'crexi', listingId: '2', url: 'https://www.crexi.com/properties/2', price: 1100000, capRate: 0.06, capPrice: 1500000 }] }),
    listing('c', 'Dear St', { cap_rate: 0.06 }),
    listing('d', 'Silent St', { cap_rate: null }),
    listing('e', 'New St', { status: 'new' }),
  ] });
  const card = page.locator('#home-targets'), good = card.locator('.home-card__good');
  await page.goto('./', { waitUntil: 'load' });
  await expect(card).toContainText('1 new listing');
  await expect(good).toHaveText('2 kept listings at your price');

  await card.click();
  await page.waitForSelector('.targets-table');
  await expect(page.locator('.targets-back')).toHaveCount(0);      // a new listing is not marked
  await page.click('#targets-tab-kept');
  const row = (name) => page.locator('.targets-table tbody tr', { hasText: name });
  await expect(page.locator('.targets-table tbody tr')).toHaveCount(4);
  await expect(page.locator('.targets-back')).toHaveText(['At your price', 'At your price']);
  await expect(row('Cut St').locator('.targets-back')).toBeVisible();
  await expect(row('Cut St')).toContainText('Down $400,000 (27%) since Jun 4');
  await expect(row('Cut St')).toContainText('$1,125,000');
  for (const name of ['Dear St', 'Silent St']) await expect(row(name).locator('.targets-back')).toHaveCount(0);

  // A harder minimum: only the 10% one still clears it, then none does.
  for (const [cap, left] of [['9', '1 kept listing at your price'], ['20', null]]) {
    await page.goto('./#/', { waitUntil: 'load' });
    await page.click('#home-criteria');
    await page.fill('.criteria-modal .field:has-text("Minimum CAP") input', cap);
    await page.click('.criteria-modal .btn-primary');
    await expect(page.locator('.criteria-modal')).toHaveCount(0);
    await expect(card).toContainText('1 new listing');
    if (left) await expect(good).toHaveText(left); else await expect(good).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
