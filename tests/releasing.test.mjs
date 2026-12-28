import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { releasingCost, releasingTerms } from '../js/releasing.js';
import { setCriteria } from '../js/criteria.js';
import { compute } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2026-12-28T00:00:00Z');
const cost = (p, terms) => releasingCost(p, compute(p), terms, NOW);
afterEach(() => setCriteria(null));

test('715 Plumas on the usual numbers — the two 2028 leases in year 2, the 2030 one in year 4', () => {
  const p = sampleProperty();
  const c = cost(p);
  assert.deepEqual(c.years.map((y) => y.tenants.length), [0, 2, 0, 1, 0]);
  const y2 = c.years[1];   // 2 × $2,500 a month, 3,290 + 2,914 SF
  assert.equal(y2.lostRent, 5000 * 6);
  assert.equal(y2.improvements, 6204 * 20);
  assert.ok(Math.abs(y2.commission - 5000 * 12 * 5 * 0.06) < 1e-6);
  assert.equal(y2.cash, compute(p).proforma.operating[1]);
  assert.ok(Math.abs(y2.left - (y2.cash - 172080)) < 1e-6);
  assert.deepEqual(c.short.map((y) => y.year), [2, 4]);
  assert.ok(Math.abs(c.need - c.years.reduce((s, y) => s + y.need, 0)) < 1e-6);
});

test("a deal's own numbers win over the criteria's, and the headline figures never move", () => {
  setCriteria({ releasing: { monthsEmpty: 3 } });
  const p = sampleProperty();
  const before = JSON.stringify(compute(p));
  assert.equal(releasingTerms(p).monthsEmpty, 3);
  p.releasing = { monthsEmpty: 1, improvementsPerSF: 0, commission: 0, leaseYears: 5 };
  assert.equal(cost(p).years[1].need, 5000);
  assert.equal(JSON.stringify(compute(p)), before);
});

test('the edges: ended already is year 1, past the hold and undated are out, no SF is said', () => {
  const p = sampleProperty();
  const t = (leaseExpires, sf = 100) => ({ name: '', monthlyIncome: 100, sf, leaseExpires });
  p.tenants = [t('2020-01-01'), t('2027-12-28'), t('2027-12-29', 0), t('2031-12-29'), t('')];
  const c = cost(p);
  assert.deepEqual(c.years.map((y) => y.tenants.length), [2, 1, 0, 0, 0]);
  assert.equal(c.undated, 1);
  assert.equal(c.unsized, 1);
  assert.equal(cost({ ...p, tenants: [] }).need, 0);
});
