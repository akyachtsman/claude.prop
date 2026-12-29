// comps.test.mjs — comparable buildings (js/comps.js, FR-58).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProperty } from '../js/sample.js';
import { compute } from '../js/model.js';
import { compsOf, compProblem, compsSummary, dayOf, parseComps, similarListings } from '../js/comps.js';

const sale = (price, sf, cap = 0) => ({ kind: 'sale', name: 'x', on: '2026-01-01', price, sf, cap, rent: 0, per: '' });
const rental = (rent) => ({ kind: 'rent', name: 'y', on: '', price: 0, sf: 0, cap: 0, rent, per: 'SF' });
const deal = (over = {}) => ({ ...sampleProperty(), ...over });

test('a deal without comps reads as empty, and rows come back whole, newest first', () => {
  assert.deepEqual(compsOf(deal()), { rows: [], skip: [] });
  const { rows } = compsOf({ comps: { rows: [{ name: 'Old', on: '2024-01-01', price: '100', sf: 10 }, { kind: 'rent', on: '2025-01-01', rent: 2, price: 9, cap: 1 }] } });
  assert.deepEqual(rows.map((r) => r.kind), ['rent', 'sale']);
  assert.deepEqual([rows[0].price, rows[0].cap, rows[1].price], [0, 0, 100]);
});

test('a row counts with a price and SF, a CAP, or a rent', () => {
  assert.equal(compProblem(sale(100, 10)), '');
  assert.equal(compProblem(sale(0, 0, 0.07)), '');
  assert.equal(compProblem(rental(1.5)), '');
  assert.match(compProblem(sale(100, 0)), /SF/);
  assert.match(compProblem(sale(0, 10)), /price/);
  assert.match(compProblem(rental(0)), /rent/);
  assert.match(compProblem(rental(1500)), /one SF/);
  assert.equal(compProblem({ ...rental(1500), per: 'unit' }), '');
});

test('the middle comp sets the worth, by price per SF and by CAP', () => {
  const p = deal(), m = compute(p);   // 11,562 SF, NOI $66,627
  const s = compsSummary(p, m, [sale(1000000, 10000, 0.06), sale(1200000, 10000, 0.08), sale(9000000, 10000), rental(1), rental(2)]);
  assert.deepEqual(s.sold.perSF, { mid: 120, n: 3 });          // not moved by the odd one
  assert.equal(s.sold.bySF, 120 * 11562);
  assert.equal(s.sold.cap.n, 2);
  assert.ok(Math.abs(s.sold.byCap - m.noi / 0.07) < 1e-6);
  assert.deepEqual([s.rent.mid, s.rent.n], [1.5, 2]);
  assert.equal(s.asked.bySF, null);
});

test('worth is unknown without the SF or an income, never zero', () => {
  const p = deal();
  p.info = { ...p.info, rentableSF: 0 };
  p.tenants = p.tenants.map((t) => ({ ...t, monthlyIncome: 0 }));
  const s = compsSummary(p, compute(p), [sale(1000000, 10000, 0.06)]);
  assert.deepEqual([s.sold.bySF, s.sold.byCap, s.rent.now], [null, null, null]);
});

test('rent in place counts only space that pays, and is unknown while a tenant lacks its SF', () => {
  const p = deal();
  assert.ok(Math.abs(compsSummary(p, compute(p), []).rent.now - 7500 / (2679 + 3290 + 2914)) < 1e-9);
  p.tenants[0].sf = 0;
  assert.equal(compsSummary(p, compute(p), []).rent.now, null);
});

const NOW = new Date('2026-12-28T12:00:00Z');
const listing = (id, over = {}) => ({ id, name: id, address: id, city: 'Yuba City', property_type: 'Storefront', price: 1000000, size_sf: 11000, cap_rate: null, last_seen: '2026-12-20', links: [], ...over });

test('similar listings: same Type, half to twice the size, seen within a year, closest first, never its own', () => {
  const p = deal();
  p.info = { ...p.info, address: '715 Plumas St', city: 'Yuba City', source: 'https://www.crexi.com/properties/9' };
  const ids = similarListings(p, [
    listing('far', { size_sf: 22000 }), listing('near'), listing('small', { size_sf: 5000 }), listing('huge', { size_sf: 24000 }),
    listing('office', { property_type: 'Office' }), listing('old', { last_seen: '2025-11-01' }), listing('unpriced', { price: null }),
    listing('cap-only', { price: null, size_sf: null, cap_rate: 0.07 }),
    listing('715-plumas-st-yuba-city'), listing('same-link', { links: [{ source: 'crexi', url: 'https://www.crexi.com/properties/9' }] }),
  ], NOW).map((l) => l.id);
  assert.deepEqual(ids, ['near', 'far', 'cap-only']);
});

test('pasted rows: headings in any order, a price per SF and the lot left alone', () => {
  const { rows, skipped } = parseComps('Property Type\tCap Rate\tSale Price\tPrice/SF\tLot SF\tBldg SF\tAddress\tSale Date\n'
    + 'Retail\t6.5%\t$1,300,000\t$130\t40,000\t10,000\t100 Main St\t3/15/2026\nRetail\t\t$900,000\t\t\t\tNo size\t');
  assert.deepEqual(rows, [{ kind: 'sale', name: '100 Main St', on: '2026-03-15', price: 1300000, sf: 10000, cap: 0.065, rent: 0, per: '' }]);
  assert.equal(skipped, 1);
});

test('pasted rows: commas with quotes, no headings, a first cell left empty, and a cap rate as a ratio', () => {
  const { rows } = parseComps('"100 Main St, Unit 2",2026-03-15,"$1,300,000","10,000",0.065\n,,1.2M,8000,7');
  assert.deepEqual(rows.map((r) => [r.name, r.on, r.price, r.sf, r.cap]), [['100 Main St, Unit 2', '2026-03-15', 1300000, 10000, 0.065], ['', '', 1200000, 8000, 0.07]]);
});

test('pasted rents: a yearly rent becomes a month, and one that is no rent per SF is left out', () => {
  const year = parseComps('Address\tSF\tRent/SF/Yr\n1 A St\t1,000\t$18.00');
  assert.deepEqual([year.rows[0].kind, year.rows[0].rent, year.rows[0].sf], ['rent', 1.5, 1000]);
  assert.equal(parseComps('Address\tRent / SF\n1 A St\t1.45').rows[0].rent, 1.45);
  assert.deepEqual(parseComps('Address\tRent / SF\n1 A St\t2,500'), { rows: [], skipped: 1 });
  assert.equal(parseComps('Unit address\tMonthly rent\n1 A St\t1,900', 'unit').rows[0].rent, 1900);
  assert.deepEqual(parseComps('  \n'), { rows: [], skipped: 0 });
});

test('pasted rents for the whole space are worked out per SF, and the other way round for a unit', () => {
  const whole = 'Address\tSF\tMonthly rent\n1 A St\t1,000\t1,500\n2 A St\t\t1,500';
  const got = parseComps(whole);
  assert.deepEqual([got.rows.map((r) => r.rent), got.skipped], [[1.5], 1]);        // no SF to divide by
  assert.equal(parseComps('Address\tSF\tAnnual rent\n1 A St\t1,000\t$18,000').rows[0].rent, 1.5);
  assert.deepEqual(parseComps(whole, 'unit').rows.map((r) => [r.rent, r.per]), [[1500, 'unit'], [1500, 'unit']]);
  assert.equal(parseComps('Address\tSF\tRent/SF\n1 A St\t800\t2', 'unit').rows[0].rent, 1600);
  assert.equal(parseComps('Address\tRent/SF\n1 A St\t2', 'unit').skipped, 1);
});

test('a rent kept per SF is not compared with a deal since changed to apartments', () => {
  const p = deal();
  assert.equal(compsSummary(p, compute(p), [rental(1.5)]).rent.n, 1);
  p.info = { ...p.info, propertyType: 'Multifamily' };
  assert.equal(compsSummary(p, compute(p), compsOf({ ...p, comps: { rows: [rental(1.5)] } }).rows).rent.n, 0);
});

test('dates: US, ISO, two-digit years and words; nonsense is no date', () => {
  assert.deepEqual(['3/5/26', '2026-03-05', 'Mar 5, 2026', '13/45/2026', 'soon', ''].map(dayOf), ['2026-03-05', '2026-03-05', '2026-03-05', '', '', '']);
});

test('a pasted price may say M, and a size in m\u00b2 is not millions', () => {
  const { rows } = parseComps('Address\tPrice\tSF\tCAP\n1 Main St\t$1.3M\t450 m\u00b2\t6.5%');
  assert.deepEqual([rows[0].price, rows[0].sf, rows[0].cap], [1300000, 450, 0.065]);
});
