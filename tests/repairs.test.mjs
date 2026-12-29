import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairsOf, repairsPlan } from '../js/repairs.js';
import { releasingCost } from '../js/releasing.js';
import { compute } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2026-12-28T00:00:00Z');
// The re-leasing side of a year: what it needs and the deal's cash flow.
const releasing = (cash, needs = [0, 0, 0, 0, 0]) => ({ years: needs.map((need, i) => ({ year: i + 1, ends: NOW, need, cash })) });
const pick = (r, key) => r.years.map((y) => y[key]);

test('the worked example given to the user, to the dollar', () => {
  const plan = { reserve: 10000, rows: [{ name: 'Heating and cooling', cost: 15000, year: 1 }, { name: 'Roof', cost: 60000, year: 3 }, { name: 'Parking lot', cost: 12000, year: 5 }] };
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
  const r = repairsPlan(releasing(5000), { reserve: 0, rows: [{ name: 'Roof', cost: 4000, year: 2 }, { name: '', cost: 2000, year: 2 }] });
  assert.deepEqual(pick(r, 'need'), [0, 6000, 0, 0, 0]);
  assert.deepEqual(r.years[1].repairs, ['Roof', 'Unnamed repair']);
  assert.deepEqual(r.short.map((y) => y.year), [2]);
  // A year that needs nothing is not called short, even with no cash flow.
  assert.deepEqual(repairsPlan(releasing(-100), { reserve: 0, rows: [] }).short, []);
});

test('on a real deal it adds to the cost of re-leasing and moves no headline figure', () => {
  const p = sampleProperty(), m = compute(p), before = JSON.stringify(m);
  const c = releasingCost(p, m, undefined, NOW);
  p.repairs = { reserve: 5000, rows: [{ name: 'Roof', cost: 30000, year: 2 }] };
  const r = repairsPlan(c, repairsOf(p));
  assert.equal(r.years[1].releasing, c.years[1].need);
  assert.ok(Math.abs(r.years[1].need - (c.years[1].need + 5000 + 20000)) < 1e-6);
  assert.equal(r.years[1].cash, m.proforma.operating[1]);
  assert.equal(JSON.stringify(compute(p)), before);
});

test('what is kept: nothing until saved, no row without a cost, a year outside the hold brought into it', () => {
  assert.deepEqual(repairsOf({}), { rows: [], reserve: 0 });
  const p = { repairs: { reserve: '7500', rows: [{ name: ' Roof ', cost: '100', year: '3' }, { name: 'Parking lot', cost: 0, year: 1 }, { cost: 5, year: 9 }, { name: 'x', cost: 5 }] } };
  assert.deepEqual(repairsOf(p), { reserve: 7500, rows: [{ name: 'Roof', cost: 100, year: 3 }, { name: '', cost: 5, year: 5 }, { name: 'x', cost: 5, year: 1 }] });
});
