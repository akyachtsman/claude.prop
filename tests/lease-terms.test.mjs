import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { billedBack, hasLeaseTerms } from '../js/lease-terms.js';
import { compute } from '../js/model.js';
import { mostToPay, atOffer } from '../js/most.js';
import { ownedProperty } from '../js/owned.js';
import { stabilized } from '../js/stabilized.js';
import { releasingCost } from '../js/releasing.js';
import { setCriteria, verdict } from '../js/criteria.js';
import { sampleProperty } from '../js/sample.js';

afterEach(() => setCriteria(null));
const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const withTenants = (...terms) => { const p = sampleProperty(); terms.forEach((t, i) => Object.assign(p.tenants[i], t)); return p; };

test('nothing typed in changes nothing, to the last digit', () => {
  const plain = compute(sampleProperty());
  assert.equal(plain.billed, 0);
  assert.equal(hasLeaseTerms(sampleProperty()), false);
  // The deal's own rate typed on every lease is the same thing.
  const same = compute(withTenants({ increase: 0.03 }, { increase: 0.03 }, { increase: 0.03 }));
  assert.equal(sampleProperty().assumptions.cashflowAppr, 0.03);
  same.proforma.operating.forEach((v, i) => near(v, plain.proforma.operating[i], 1e-6));
});

test('by hand: a flat $30,000 lease loses the 3% the deal gives it', () => {
  const plain = compute(sampleProperty()), m = compute(withTenants({ increase: 0 }));
  assert.equal(m.noi, plain.noi);                       // year 1 is today's rent
  near(m.proforma.operating[0], plain.proforma.operating[0]);
  near(m.proforma.operating[1], plain.proforma.operating[1] - 900);
  near(m.proforma.operating[4], plain.proforma.operating[4] - 30000 * (1.03 ** 4 - 1));
  assert.ok(m.irr < plain.irr && m.npv < plain.npv);
  assert.ok(compute(withTenants({ increase: 0.05 })).irr > plain.irr);
});

test('by hand: 2,679 of 11,562 SF pays its share of $23,373', () => {
  const p = withTenants({ pays: 'share' }), m = compute(p), plain = compute(sampleProperty());
  near(m.billed, 23373 * 2679 / 11562);                 // insurance and taxes, the ones in NOI
  near(m.noi, plain.noi + m.billed);
  near(m.noiLessCollection, plain.noiLessCollection + m.billed * 0.95);
  near(compute(withTenants({ pays: 'share', billCap: 3000 })).billed, 3000);
  const owned = ownedProperty({ ...p, track: { stage: 'Closed' } });
  near(owned.plan.income, m.noiLessCollection);
});

test('only what the building really carries is billed, and only to a tenant that pays rent on known space', () => {
  const p = withTenants({ pays: 'share' }, { pays: 'share', sf: 0 }, {}, { pays: 'share' });
  p.expenses.forEach((e) => { if (e.key === 'taxes') e.included = false; });
  const bills = billedBack(p);
  near(bills[0], 9073 * 2679 / 11562);
  assert.deepEqual(bills.slice(1), [0, 0, 0]);          // no SF, no terms, no rent
  p.expenses.push({ key: 'custom-1', amount: 5000, included: true });
  assert.deepEqual(billedBack(p), bills);
});

test('the most you can pay still sits on the minimum, capped or not', () => {
  const share = (cap) => withTenants(...[0, 1, 2].map(() => ({ pays: 'share', ...(cap ? { billCap: cap } : {}) })));
  for (const cap of [0, 1500, 4000, 9000]) {
    for (const criteria of [null, { minCap: 0, minDscr: 1.3 }, { minCap: 0, minDscr: 0, minCashOnCash: 0.08 }, { minCap: 0, minDscr: 0, minIrr: 0.1 }]) {
      setCriteria(criteria);
      const p = share(cap); p.expenses.forEach((e) => { if (e.key === 'taxes') e.useDefault = true; });
      const { price } = mostToPay(p);
      assert.equal(verdict(compute(atOffer(p, price))).pass, true, `cap ${cap}, ${JSON.stringify(criteria)}`);
      assert.equal(verdict(compute(atOffer(p, price + 300))).pass, false, `cap ${cap}, ${JSON.stringify(criteria)}`);
    }
  }
});

test('by hand: a billing cap is the same dollars every year, and a bill below it grows into it', () => {
  const plain = compute(sampleProperty());
  const added = (cap) => compute(withTenants({ pays: 'share', billCap: cap })).proforma.operating.map((v, i) => v - plain.proforma.operating[i]);
  added(5000).forEach((v) => near(v, 5000));            // its share, $5,416, is over the cap from the start
  const today = 23373 * 2679 / 11562;
  added(5800).forEach((v, i) => near(v, Math.min(5800, today * 1.03 ** i)));
});

test('a minimum that only a cap brings into play is still found, however high the price', () => {
  const p = sampleProperty();
  p.info.rentableSF = 10000;
  p.tenants = [{ name: 'One', sf: 10000, monthlyIncome: 4000, pays: 'share', billCap: 25000 }];
  p.loans = [{ ltv: 0.7, rate: 0.02, termYears: 25, maturityYears: 0, type: 'IO' }];
  p.assumptions.cashflowAppr = 0; p.assumptions.capitalAppr = 0.05;
  p.expenses.forEach((e) => { if (e.key === 'taxes') e.useDefault = true; });
  setCriteria({ minCap: 0, minDscr: 0, minIrr: 0.1 });
  const { price } = mostToPay(p);
  assert.ok(price > 1e6, String(price));
  assert.equal(verdict(compute(atOffer(p, price))).pass, true);
  assert.equal(verdict(compute(atOffer(p, price * 1.01))).pass, false);
});

test('empty space pays nothing back: once full, and while a space is re-leased', () => {
  const plain = sampleProperty(), shared = withTenants({ pays: 'share' });
  const bill = 23373 * 2679 / 11562, full = { rent: 1, vacancy: 0.05, cap: 0.08, spend: 0 };
  const once = (p) => stabilized(p, compute(p), full);
  near(once(shared).billed, bill * 0.95);
  near(once(shared).noi - once(plain).noi, bill * 0.95);
  const terms = { monthsEmpty: 6, improvementsPerSF: 20, commission: 0.06, leaseYears: 5 };
  const lost = (p) => releasingCost(p, compute(p), terms, new Date('2026-12-28')).years.reduce((s, y) => s + y.lostRent, 0);
  near(lost(shared) - lost(plain), bill / 2);
});
