import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairsOf, repairsPlan, repairYear } from '../js/repairs.js';
import { releasingCost } from '../js/releasing.js';
import { monthsOn } from '../js/leases.js';
import { compute } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2026-12-28T00:00:00Z');
// The re-leasing side of a year: what it needs and the deal's cash flow.
const releasing = (cash, needs = [0, 0, 0, 0, 0]) => ({ years: needs.map((need, i) => ({ year: i + 1, ends: monthsOn(NOW, 12 * (i + 1)), need, cash })) });
const by = (year) => `${2026 + year}-12-28`;
const pick = (r, key) => r.years.map((y) => y[key]);

test('the worked example given to the user, to the dollar', () => {
  const plan = { reserve: 10000, rows: [{ name: 'Heating and cooling', cost: 15000, by: by(1) }, { name: 'Roof', cost: 60000, by: by(3) }, { name: 'Parking lot', cost: 12000, by: by(5) }] };
  const r = repairsPlan(releasing(44000, [0, 39200, 0, 0, 0]), plan);
  assert.deepEqual(pick(r, 'cost'), [15000, 0, 60000, 0, 12000]);
  assert.deepEqual(pick(r, 'fromReserve'), [10000, 0, 20000, 0, 12000]);
  assert.deepEqual(pick(r, 'reserveLeft'), [0, 10000, 0, 10000, 8000]);
  assert.deepEqual(pick(r, 'need'), [15000, 49200, 50000, 10000, 10000]);
  assert.deepEqual(pick(r, 'left'), [29000, -5200, -6000, 34000, 34000]);
  assert.deepEqual(r.short.map((y) => y.year), [2, 3]);
  // Every dollar is there once: what was needed is the repairs, re-leasing and what is still set aside.
  assert.equal(pick(r, 'need').reduce((a, b) => a + b, 0), r.cost + r.releasing + r.years[4].reserveLeft);
});

test('no set-aside: the year pays for its own repairs, two in one year are added', () => {
  const r = repairsPlan(releasing(5000), { reserve: 0, rows: [{ name: 'Roof', cost: 4000, by: by(2) }, { name: '', cost: 2000, by: by(2) }] });
  assert.deepEqual(pick(r, 'need'), [0, 6000, 0, 0, 0]);
  assert.deepEqual(r.years[1].repairs, ['Roof', 'Unnamed repair']);
  assert.deepEqual(r.short.map((y) => y.year), [2]);
  // A year that needs nothing is not called short, even with no cash flow.
  assert.deepEqual(repairsPlan(releasing(-100), { reserve: 0, rows: [] }).short, []);
});

test('on a real deal it adds to the cost of re-leasing and moves no headline figure', () => {
  const p = sampleProperty(), m = compute(p), before = JSON.stringify(m);
  const c = releasingCost(p, m, undefined, NOW);
  p.repairs = { reserve: 5000, rows: [{ name: 'Roof', cost: 30000, by: by(2) }] };
  const r = repairsPlan(c, repairsOf(p));
  assert.equal(r.years[1].releasing, c.years[1].need);
  assert.ok(Math.abs(r.years[1].need - (c.years[1].need + 5000 + 20000)) < 1e-6);
  assert.equal(r.years[1].cash, m.proforma.operating[1]);
  assert.equal(JSON.stringify(compute(p)), before);
});

test('a repair draws nearer as time passes, as a lease end does, and one past is still to be paid for', () => {
  const at = (day) => releasingCost(sampleProperty(), compute(sampleProperty()), undefined, new Date(day)).years;
  assert.equal(repairYear(by(3), at('2026-12-28')), 3);
  assert.equal(repairYear(by(3), at('2026-12-29')), 3);
  assert.equal(repairYear(by(3), at('2026-12-27')), 3);   // a clock a day behind
  assert.equal(repairYear(by(3), at('2028-01-15')), 2);
  assert.equal(repairYear(by(3), at('2029-01-15')), 1);
  assert.equal(repairYear(by(3), at('2031-01-15')), 1);
  assert.equal(repairYear(by(5), at('2026-12-01')), 5);   // a device whose clock is behind
  assert.equal(repairYear('', at('2026-12-28')), 1);
});

test('what is kept: nothing until saved, no row without a cost, and damaged data is no repairs', () => {
  assert.deepEqual(repairsOf({}), { rows: [], reserve: 0 });
  const p = { repairs: { reserve: '7500', rows: [{ name: ' Roof ', cost: '100', by: by(3) }, { name: 'Parking lot', cost: 0, by: by(1) }, null, { cost: 5 }] } };
  assert.deepEqual(repairsOf(p), { reserve: 7500, rows: [{ name: 'Roof', cost: 100, by: by(3) }, { name: '', cost: 5, by: '' }] });
  for (const rows of [null, {}, 'x', [null]]) assert.deepEqual(repairsOf({ repairs: { rows } }), { rows: [], reserve: 0 });
});
