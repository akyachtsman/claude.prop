import test from 'node:test';
import assert from 'node:assert/strict';
import { choices, todaysTerms } from '../js/choices.js';
import { refinance, exitTerms } from '../js/exit.js';
import { DEFAULT_CONDITIONS, setMarketData } from '../js/markets.js';
import { compute, loanPayment } from '../js/model.js';
import { ownedProperty } from '../js/owned.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2026-12-29T00:00:00Z');
const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
// The worked example given to the owner: worth $2,000,000, $1,100,000 owed, $150,000 of
// income before loans, $96,000 a year of payments.
const example = (over = {}) => ({
  info: { propertyType: 'Retail' }, track: { stage: 'Closed' }, offer: { offerPrice: 2000000, fees: 0, improvements: 0 }, expenses: [], tenants: [],
  assumptions: {}, loans: [{ ltv: 0.55, rate: 96000 / 1100000, termYears: 25, type: 'IO' }], owned: { rent: 190000, expenses: 40000 }, ...over,
});
const of = (p) => choices(ownedProperty(p, NOW));

test('the worked example, by hand', () => {
  const { earns, sell, refi } = of(example());
  near(earns, 0.06, 1e-9);
  assert.deepEqual([sell.costs, sell.net], [120000, 780000]);
  near(refi.loan, 1400000); assert.equal(refi.sizedBy, 'value');
  near(refi.costs, 28000); near(refi.out, 272000);
  near(refi.payment, 115437, 1); near(refi.after, 34563, 1);
  assert.equal(refi.rate, 0.0669);
});

test('income too thin for the share of value sizes the loan, and a short one is money to pay in', () => {
  const { refi } = of(example({ owned: { rent: 100000, expenses: 40000 } }));
  assert.equal(refi.sizedBy, 'income');
  near(refi.dscr, 1.25, 1e-9); near(refi.after, 60000 - 48000);
  assert.ok(refi.out < 0); near(refi.out, refi.loan * 0.98 - 1100000);
  const none = of(example({ owned: { rent: 30000, expenses: 40000 } })).refi;
  assert.deepEqual([none.loan, none.out, none.after], [0, -1100000, -10000]);
});

test('value typed in and what is still owed are the ones on Owned; no equity earns nothing to speak of', () => {
  const p = { ...sampleProperty(), track: { stage: 'Closed' }, owned: { boughtOn: '2025-09-22', valueToday: 1450000 } };
  const r = ownedProperty(p, NOW), c = choices(r);
  near(c.sell.net, 1450000 * 0.94 - r.debt); near(c.earns, r.afterDebt / r.equity, 1e-12);
  assert.equal(of(example({ owned: { valueToday: 1100000 } })).earns, null);
  assert.equal(choices({ ...r, afterDebt: NaN }).earns, null);      // a loan with no years: its payment is not known
  const empty = of(example({ offer: { offerPrice: 0 } }));
  assert.deepEqual(empty, { earns: null, sell: null, refi: null });
});

test('the rate and years are today\'s for the type; the rest is the deal\'s own Sell or refinance', () => {
  const own = example({ exit: { selling: 0.04, ltv: 0.6, costs: 0.01, rate: 0.09, year: 8 } });
  assert.deepEqual([of(own).sell.costs, of(own).refi.rate], [80000, 0.0669]);
  near(of(own).refi.out, 1200000 * 0.99 - 1100000);
  assert.equal(todaysTerms({ ...own, exit: { termYears: 20 } }).termYears, 25);   // a later year's loan, not today's
  const homes = todaysTerms({ ...own, info: { propertyType: 'Multifamily' } });
  assert.deepEqual([homes.rate, homes.termYears], [0.0676, 30]);
  try {
    setMarketData({ conditions: { ...DEFAULT_CONDITIONS, commercialLoan: 0.05 } });
    near(of(example()).refi.payment, 1400000 * 12 * loanPayment({ amount: 1, rate: 0.05, termYears: 25, type: 'CONV' }));
    setMarketData({ conditions: { ...DEFAULT_CONDITIONS, commercialLoan: null } });
    assert.equal(of(example()).refi, null);      // no rate entered: said, not guessed
    assert.ok(of(example()).sell);
  } finally { setMarketData(null); }
});

test('the same building, loan and income give the figures Sell or refinance gives', () => {
  const p = example({ owned: {}, tenants: [{ sf: 1, monthlyIncome: 12500 }], assumptions: { capitalAppr: 0, cashflowAppr: 0, collectionLoss: 0.05 } });
  const then = refinance(p, compute(p), { ...exitTerms(p), year: 1, rate: 0.0669 }), today = of(p).refi;
  for (const k of ['loan', 'sizedBy', 'costs', 'out', 'payment', 'dscr']) assert.equal(typeof then[k] === 'number' ? Math.round(then[k] * 100) : then[k], typeof today[k] === 'number' ? Math.round(today[k] * 100) : today[k], k);
});
