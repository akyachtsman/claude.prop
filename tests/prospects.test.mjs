import test from 'node:test';
import assert from 'node:assert/strict';
import { prospectKey, coverage, mostForListing, pricePerSf, otherPrices, dealType, prospectDeal, dealFor, prospectText, filterListing, weeksListed, priceChange, cameBack, listingLink } from '../js/prospects.js';
import { setCriteria } from '../js/criteria.js';
import { mergeListings, loadSql } from '../.github/scripts/prospects-sql.mjs';

test('prospectKey: one address written two ways is one property', () => {
  const same = (a, b) => assert.equal(prospectKey(a), prospectKey(b));
  same({ address: '1815-1817 Del Paso Blvd', city: 'Sacramento' }, { address: '1815 Del Paso Boulevard', city: 'sacramento' });
  same({ address: '920 J St', city: 'Sacramento' }, { address: '920 J Street', city: 'Sacramento' });
  same({ address: '561 Fifth St', city: 'Lincoln' }, { address: '561 5th St', city: 'Lincoln' });
  same({ address: '301 North 16th St.', city: 'Sacramento' }, { address: '301 N 16th Street', city: 'Sacramento' });
  same({ address: '258 Gibson Dr Unit 110', city: 'Roseville' }, { address: '258 Gibson Drive #110', city: 'Roseville' });
  same({ address: '8364 Elk Grove Florin Rd, Ste D', city: 'Elk Grove' }, { address: '8364 Elk Grove Florin Road Suite D', city: 'Elk Grove' });
  same({ address: '100-A Main St', city: 'Sacramento' }, { address: '100a Main Street', city: 'Sacramento' });
  assert.equal(prospectKey({ address: '1815-1817 Del Paso Blvd', city: 'Sacramento' }), '1815-del-paso-blvd-sacramento');
  assert.equal(prospectKey({ address: '100 Main Street N', city: 'Sacramento' }), prospectKey({ address: '100 Main St North', city: 'Sacramento' }));
});

test('prospectKey: different properties stay apart', () => {
  const differ = (a, b) => assert.notEqual(prospectKey(a), prospectKey(b));
  differ({ address: '100 Main St', city: 'Lincoln' }, { address: '100 Main St', city: 'Roseville' });
  differ({ address: '100 Main St', city: 'Lincoln' }, { address: '102 Main St', city: 'Lincoln' });
  differ({ address: '258 Gibson Dr Unit 110', city: 'Roseville' }, { address: '258 Gibson Dr Unit 120', city: 'Roseville' });
  differ({ address: '8364 Elk Grove Florin Rd, Ste D', city: 'Elk Grove' }, { address: '8364 Elk Grove Florin Rd', city: 'Elk Grove' });
  differ({ address: '3429 4th Ave', city: 'Sacramento' }, { address: '3429 4th St', city: 'Sacramento' });
  differ({ address: '100A Main St', city: 'Sacramento' }, { address: '100B Main St', city: 'Sacramento' });
  differ({ address: '100A Main St', city: 'Sacramento' }, { address: '100 Main St', city: 'Sacramento' });
  differ({ address: '301 N 16th St', city: 'Sacramento' }, { address: '301 S 16th St', city: 'Sacramento' });
});

test('prospectKey: no street number falls back to the name', () => {
  assert.equal(prospectKey({ name: 'The Mezzo', city: 'Sacramento' }), 'name-the-mezzo-sacramento');
  assert.equal(prospectKey({ address: '', name: 'Galt Ranch' }), 'name-galt-ranch');
});

test('coverage: cap rate over the standard loan, null with no cap rate', () => {
  // 70% at 6.5% over 25 years costs 5.6717% of the price a year.
  assert.equal(coverage(0.0812).toFixed(2), '1.43');
  assert.equal(coverage(0.1271).toFixed(2), '2.24');
  assert.equal(coverage(0.07).toFixed(2), '1.23');
  assert.equal(coverage(null), null);
  assert.equal(coverage(0), null);
  // The person's own usual loan, in the score and in the deal it becomes.
  setCriteria({ loan: { ltv: 0.5 } });
  assert.equal(coverage(0.07).toFixed(2), '1.73');
  assert.equal(prospectDeal({ id: 'x', name: 'X', links: [] }).loans[0].ltv, 0.5);
  setCriteria({ minCap: 0.08, minDscr: 1.25, loan: { termYears: 0 } });       // no years: unknown, not free
  assert.deepEqual([coverage(0.08), mostForListing({ price: 1e6, cap_rate: 0.08 })], [null, null]);
  setCriteria({ minCap: 0.08, minDscr: 0, loan: { termYears: 0 } });
  assert.equal(mostForListing({ price: 1e6, cap_rate: 0.08 }), 1e6);
  setCriteria({ loan: { ltv: 0 } });
  assert.equal(coverage(0.07), null);
  setCriteria(null);
});

test('pricePerSf and otherPrices', () => {
  assert.equal(pricePerSf({ price: 600000, size_sf: 8000 }), 75);
  assert.equal(pricePerSf({ price: null, size_sf: 8000 }), null);
  const links = [{ source: 'loopnet', price: 515000 }, { source: 'crexi', price: 1325000 }];
  assert.deepEqual(otherPrices({ price: 515000, links }).map((l) => l.source), ['crexi']);
  assert.deepEqual(otherPrices({ price: 515000, links: [links[0]] }), []);
  assert.deepEqual(otherPrices({ price: 825086, links: [{ source: 'crexi', price: 825085 }] }), []);
  assert.deepEqual(otherPrices({ price: null, links: [{ source: 'loopnet', price: null }] }), []);
});

test('dealType maps the sites\' words to the app\'s own types', () => {
  assert.equal(dealType('Storefront/residential'), 'Retail');
  assert.equal(dealType('Medical'), 'Office');
  assert.equal(dealType('Industrial condo, not retail'), 'Industrial');
  assert.equal(dealType('Apartment building'), 'Multifamily');
  assert.equal(dealType(null), 'Commercial');
});

test('prospectDeal: the advertised numbers land in a normal deal, once', () => {
  const p = {
    id: '1236-arden-sacramento', name: '1236 Arden Way', address: '1236 Arden Way', city: 'Sacramento', state: 'CA', zip: '95815',
    property_type: 'Showroom', price: 1500000, size_sf: 4000, cap_rate: 0.1195, year_built: 1960, broker: 'A Broker',
    links: [{ source: 'loopnet', url: 'https://www.loopnet.com/Listing/1/' }], note: 'Corner lot.',
  };
  const d = prospectDeal(p);
  assert.equal(d.id, 'target-1236-arden-sacramento');
  assert.equal(prospectDeal(p).id, d.id);
  assert.equal(d.name, '1236 Arden Way');
  assert.equal(d.info.askingPrice, 1500000);
  assert.equal(d.offer.offerPrice, 1500000);
  assert.equal(d.info.rentableSF, 4000);
  assert.equal(d.info.propertyType, 'Retail');
  assert.equal(d.info.city, 'Sacramento');
  assert.equal(d.info.source, 'https://www.loopnet.com/Listing/1/');
  assert.equal(prospectDeal({ id: 'y', name: 'Y', links: [{ url: 'https://example.com/' }, { url: 'https://www.crexi.com/properties/2' }] }).info.source, 'https://www.crexi.com/properties/2');
  assert.match(d.info.description, /11\.95%.*not checked.*Corner lot\./);
  assert.equal(d.archived, false);
  assert.equal(d.expenses.find((e) => e.key === 'taxes').amount, 18000);
  assert.equal(prospectDeal({ id: 'x', name: 'X' }).offer.offerPrice, 0);
});

test('dealFor finds the deal already made or imported from any of the links', () => {
  const p = { id: 'x', name: 'X', links: [{ source: 'loopnet', url: 'https://www.loopnet.com/Listing/1/' }, { source: 'crexi', url: 'https://www.crexi.com/properties/2' }] };
  const imported = { id: 'p-1', info: { source: 'https://www.crexi.com/properties/2' } };
  assert.equal(dealFor(p, [{ id: 'p-0', info: { source: '' } }, imported]), imported);
  assert.equal(dealFor(p, [{ id: 'target-x', info: {} }]).id, 'target-x');
  assert.equal(dealFor(p, [{ id: 'p-0', info: { source: '' } }]), null);
  assert.equal(dealFor({ id: 'y', links: [] }, [{ id: 'p-0', info: {} }]), null);
});

test('prospectText carries the words a search would use', () => {
  const t = prospectText({ name: 'Dairy Queen', city: 'Sacramento', zip: '95822', links: [{ source: 'loopnet' }] });
  for (const w of ['dairy', 'sacramento', '95822', 'loopnet']) assert.ok(t.includes(w));
});

const loop = { source: 'loopnet', listingId: '1', url: 'https://www.loopnet.com/Listing/1/', address: '9098 Laguna Main St', city: 'Elk Grove', state: 'CA', price: 825086, sizeSf: 1517, type: 'Retail condo' };
const crexi = { source: 'crexi', listingId: '2', url: 'https://www.crexi.com/properties/2', name: 'Abel Pet Clinic', address: '9098 Laguna Main Street', city: 'Elk Grove', price: 825085, capRate: 0.07, type: 'NNN veterinary' };

test('mergeListings: one property on both sites is one row with both links', () => {
  const [row, ...rest] = mergeListings([loop, crexi]);
  assert.equal(rest.length, 0);
  assert.equal(row.id, '9098-laguna-main-st-elk-grove');
  assert.equal(row.name, 'Abel Pet Clinic');      // a real name beats the address
  assert.equal(row.price, 825086);                // the first site's figures lead
  assert.equal(row.cap_rate, 0.07);               // the second fills the gaps
  assert.deepEqual(row.links.map((l) => l.source), ['loopnet', 'crexi']);
});

test('mergeListings refuses a bad row instead of loading it', () => {
  assert.throws(() => mergeListings([{ ...loop, url: 'javascript:alert(1)' }]), /link/);
  assert.throws(() => mergeListings([{ ...loop, source: 'other' }]), /source/);
  assert.throws(() => mergeListings([{ ...loop, capRate: 7 }]), /cap rate/);
  assert.throws(() => mergeListings([{ ...loop, price: '$825,086' }]), /price/);
  assert.throws(() => mergeListings([{ ...loop, address: '', name: '' }]), /name/);
});

test('loadSql: listing text cannot leave its quotes, and a status is never written over', () => {
  const evil = "x'; drop table prospects; -- $prospects$ $q$";
  const sql = loadSql(mergeListings([{ ...loop, name: evil }]));
  const tag = sql.match(/\$q[0-9a-f]+\$/)[0];
  assert.equal(sql.split(tag).length, 3);         // one quoted value, two marks
  const outside = sql.split(tag).filter((_, i) => i % 2 === 0).join('');
  assert.ok(!outside.includes('drop table'));
  const update = sql.slice(sql.indexOf('do update set'));
  assert.ok(!/\b(status|property_id|first_seen)\s*=/.test(update));
  // Price and cap rate follow the first site that states one, whatever order a batch lists them in.
  assert.ok(!/excluded\.(price|cap_rate|links->)/.test(update));
});

test('filterListing: each filter alone, and a listing that states no number is unknown, not a match', () => {
  const p = { price: 1000000, cap_rate: 0.07, property_type: 'Storefront', city: 'Lincoln' };
  assert.equal(filterListing(p, {}), 'pass');
  assert.equal(filterListing(p, { minCap: 0.07, maxPrice: 1000000, type: 'Retail', city: 'Lincoln' }), 'pass');
  for (const f of [{ minCap: 0.071 }, { maxPrice: 999999 }, { type: 'Office' }, { city: 'Roseville' }]) assert.equal(filterListing(p, f), 'fail');
  // Every tenth of a percent typed in finds a listing at exactly that rate (7.2 / 100 is a hair over 0.072).
  for (let t = 1; t <= 200; t++) assert.equal(filterListing({ ...p, cap_rate: Number((t / 1000).toFixed(3)) }, { minCap: t / 10 / 100 }), 'pass', `${t / 10}%`);
  const bare = { ...p, price: null, cap_rate: null };
  assert.equal(filterListing(bare, { minCap: 0.05 }), 'unknown');
  assert.equal(filterListing(bare, { maxPrice: 5 }), 'unknown');
  assert.equal(filterListing(bare, { maxPrice: 5, city: 'Roseville' }), 'fail');
  assert.equal(filterListing({ ...p, cap_rate: null }, { minCap: 0.05, maxPrice: 5 }), 'fail');   // too dear whatever its cap rate
  assert.equal(filterListing(bare, { type: 'Retail' }), 'pass');
});

test('weeksListed: whole weeks since first seen', () => {
  const now = new Date(2026, 11, 28, 9);
  assert.deepEqual(['2026-12-28', '2026-12-22', '2026-12-21', '2026-12-01', null].map((first_seen) => weeksListed({ first_seen }, now)), ['This week', 'This week', '1 week', '3 weeks', '']);
});

test('priceChange and cameBack: against the first price seen, and only once something happened', () => {
  const y = new Date().getFullYear();
  const p = (price, ...history) => ({ price, history });
  assert.equal(priceChange(p(900000, { on: `${y}-11-01`, price: 1000000 }, { on: `${y}-12-01`, price: 950000 })), 'Down $100,000 (10%) since Nov 1');
  assert.equal(priceChange(p(1100000, { on: `${y}-11-01` }, { on: `${y}-11-08`, price: 1000000 })), 'Up $100,000 (10%) since Nov 8');
  for (const same of [p(1000000, { on: `${y}-11-01`, price: 1000000 }), p(null, { on: `${y}-11-01`, price: 5 }), p(5), { price: 5 }]) assert.equal(priceChange(same), '');
  assert.equal(cameBack(p(1, { on: `${y}-11-01`, price: 1 }, { on: `${y}-12-28`, price: 1, back: `${y}-11-28` })), 'Back Dec 28, last seen Nov 28');
  assert.equal(cameBack(p(1, { on: `${y}-11-01`, price: 1 })), '');
});

test('listingLink: named by the site it opens, and only for the two sites', () => {
  const site = (url) => listingLink(url)?.site ?? null;
  for (const url of ['https://www.loopnet.com/Listing/1/', 'https://loopnet.com/Listing/1/', 'https://link.mail.loopnet.com/ls/click?upn=u001.x']) assert.equal(site(url), 'LoopNet');
  assert.equal(site('https://www.crexi.com/properties/2'), 'Crexi');
  for (const url of ['https://example.com/www.loopnet.com', 'https://loopnet.com.example.com/', 'https://notloopnet.com/', 'https://www.crexi.com@example.com/', 'javascript:alert(1)', '', null]) assert.equal(listingLink(url), null);
});
