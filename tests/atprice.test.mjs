import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { atYourPrice, mostForListing } from '../js/prospects.js';
import { mergeListings, loadSql } from '../.github/scripts/prospects-sql.mjs';
import { setCriteria } from '../js/criteria.js';

afterEach(() => setCriteria(null));   // the usual minimums: 8% CAP, 1.25 DSCR
const link = (source, over) => ({ source, url: `https://www.${source}.com/1`, ...over });

test('a listing asking the most to pay or less is at your price; a dollar more is not', () => {
  const p = { cap_rate: 0.06, links: [link('crexi', { price: 1500000, capRate: 0.06, capPrice: 1500000 })] };   // 90,000 / 8% = 1,125,000
  assert.equal(atYourPrice({ ...p, price: 1125000 }), 'At your price');
  assert.equal(atYourPrice({ ...p, price: 1000000 }), 'At your price');
  assert.equal(atYourPrice({ ...p, price: 1125001 }), '');
});

test('a cap rate exactly on the minimum is at your price at every round price', () => {
  setCriteria({ minDscr: 0 });
  for (let price = 100000; price <= 2000000; price += 12300) assert.equal(atYourPrice({ price, cap_rate: 0.08, links: [link('crexi', { price, capRate: 0.08 })] }), 'At your price', String(price));
});

test('no cap rate, no price or no minimum: never marked', () => {
  assert.equal(atYourPrice({ price: 100, cap_rate: null, links: [link('loopnet', { price: 100 })] }), '');
  assert.equal(atYourPrice({ price: null, cap_rate: 0.2, links: [link('crexi', { capRate: 0.2 })] }), '');
  setCriteria({ minCap: 0, minDscr: 0 });
  assert.equal(atYourPrice({ price: 100, cap_rate: 0.2, links: [link('crexi', { price: 100, capRate: 0.2 })] }), '');
});

test('a cap rate left by a listing since replaced marks nothing', () => {
  assert.equal(atYourPrice({ price: 3000000, cap_rate: 0.09, links: [link('crexi', { listingId: '2', price: 3000000 })] }), '');
});

test('two sites at two prices: the income is the cap rate at its own site’s price', () => {
  const links = [link('loopnet', { price: 515000 }), link('crexi', { price: 1325000, capRate: 0.06 })];   // 79,500 / 8% = 993,750
  assert.equal(mostForListing({ price: 515000, cap_rate: 0.06, links }), 993700);
  assert.equal(atYourPrice({ price: 515000, cap_rate: 0.06, links }), 'At your price');
  // Only the other site is low enough: the mark says which.
  const low = [link('loopnet', { price: 1400000 }), link('crexi', { price: 900000, capRate: 0.06, capPrice: 1325000 })];
  assert.equal(atYourPrice({ price: 1400000, cap_rate: 0.06, links: low }), 'At your price on Crexi');
  // Even when the two ask nearly the same.
  const near = [link('loopnet', { price: 1128000 }), link('crexi', { price: 1125000, capRate: 0.06, capPrice: 1500000 })];
  assert.equal(atYourPrice({ price: 1128000, cap_rate: 0.06, links: near }), 'At your price on Crexi');
});

test('the weekly load keeps the price a cap rate was quoted at', () => {
  const at = (over) => mergeListings([{ source: 'crexi', url: 'https://www.crexi.com/properties/2', address: '1 A St', city: 'Sacramento', ...over }]);
  assert.equal(at({ price: 1500000, capRate: 0.06 })[0].links[0].capPrice, 1500000);
  for (const part of [{ price: 1500000 }, { capRate: 0.06 }]) assert.equal(at(part)[0].links[0].capPrice, null);
  const two = mergeListings([{ source: 'loopnet', url: 'https://www.loopnet.com/Listing/9/', address: '1 A St', city: 'Sacramento', price: 1500000 },
    { source: 'crexi', url: 'https://www.crexi.com/properties/2', address: '1 A St', city: 'Sacramento', capRate: 0.06 }]);
  assert.deepEqual(two[0].links.map((l) => l.capPrice), [null, 1500000]);   // no price of its own: the property's
  assert.match(loadSql(at({ price: 1 })), /jsonb_build_object\('capPrice', case when l->>'capRate' is not null/);
});
