import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sale, refinance, exitTerms, usualExit } from '../js/exit.js';
import { compute, remainingBalance, loanPayment } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
// $1,000,000, half borrowed interest only at 6%, $100,000 of income, worth 2% more a year.
const plain = (over = {}) => ({
  info: {}, offer: { offerPrice: 1000000, fees: 0, improvements: 0 }, expenses: [],
  loans: [{ ltv: 0.5, rate: 0.06, termYears: 25, type: 'IO' }],
  tenants: [{ sf: 1000, monthlyIncome: 100000 / 12 }], assumptions: { cashflowAppr: 0, capitalAppr: 0.02 }, ...over,
});
const sold = (p, terms) => sale(p, compute(p), { ...exitTerms(p), ...terms });
const refi = (p, terms) => refinance(p, compute(p), { ...exitTerms(p), ...terms });

test('a sale by hand: the price, less 6% and the loan, and every year of cash flow', () => {
  const [one, two] = sold(plain()).years;
  near(one.price, 1020000); near(one.costs, 61200); near(one.owed, 500000); near(one.net, 458800);
  near(one.profit, 70000 + 458800 - 500000);          // $28,800 on $500,000 for a year
  near(one.irr, 0.0576, 1e-6);
  near(two.price, 1040400); near(two.net, 477976); near(two.profit, 117976);
  near(-500000 + 70000 / (1 + two.irr) + 547976 / (1 + two.irr) ** 2, 0, 0.1);
});

test('a CAP prices that year\'s NOI instead of the growth rate; no income has no price', () => {
  near(sold(plain(), { cap: 0.08 }).years[4].price, 1250000);
  const empty = sold(plain({ tenants: [] }), { cap: 0.08 });
  empty.years.forEach((y) => assert.equal(y.price, null));
  assert.equal(empty.best, null);
  assert.match(refi(plain({ tenants: [] }), { cap: 0.08 }).missing, /no income/);
});

test('the sample: the loan is what is still owed, and the price is the pro-forma\'s own growth', () => {
  const p = sampleProperty(), m = compute(p), { years, best } = sold(p);
  years.forEach((y) => {
    near(y.owed, remainingBalance(m.loans[0], 12 * y.year)); near(y.price, 1300000 * 1.02 ** y.year);
    near(y.profit, y.net - m.allInCost + m.proforma.operating.slice(0, y.year).reduce((s, v) => s + v, 0));
  });
  near(years[4].net, 497059, 1); near(years[4].irr, 0.0600, 1e-4);
  assert.equal(best, 10);
  assert.ok(years[0].profit < 0 && years[0].irr < 0);
});

test('the best year is the highest IRR, not the last', () => {
  assert.equal(sold(plain({ assumptions: { cashflowAppr: 0, capitalAppr: 0 } }), { selling: 0 }).best, 1);
  // Bought under the market: the gain is there from the first year.
  assert.equal(sold(plain(), { cap: 0.08 }).best, 1);
});

test('a refinance by hand: sized by the value, or by the income when that carries less', () => {
  const byValue = refi(plain(), { year: 1, ltv: 0.6, rate: 0, termYears: 25, costs: 0.01 });
  near(byValue.loan, 612000); assert.equal(byValue.sizedBy, 'value');
  near(byValue.costs, 6120); near(byValue.out, 612000 - 6120 - 500000);
  near(byValue.payment, 24480); near(byValue.dscr, 100000 / 24480, 1e-6);
  near(byValue.before, 70000); near(byValue.after, 75520); near(byValue.left, 500000 - 105880);
  const byIncome = refi(plain(), { year: 1, ltv: 1, rate: 0.12, termYears: 25, costs: 0 });
  assert.equal(byIncome.sizedBy, 'income'); near(byIncome.dscr, 1.25, 1e-6);
  near(byIncome.payment, 80000); near(byIncome.payment, 12 * loanPayment({ amount: byIncome.loan, rate: 0.12, termYears: 25, type: 'CONV' }));
});

test('a loan paid off before the new one costs nothing more, before or after it', () => {
  const short = plain({ loans: [{ ltv: 0.1, rate: 0.06, termYears: 3, type: 'CONV' }] }), { owed, before, out, loan } = refi(short, { year: 5, costs: 0 });
  near(owed, 0); near(before, 100000); near(out, loan);
  near(refi(short, { year: 3 }).before, 100000 - 12 * loanPayment({ ...short.loans[0], amount: 100000 }));
  near(sold(short).years[4].profit, sold(short).years[4].net - 900000 + 500000 - 36 * loanPayment({ ...short.loans[0], amount: 100000 }));
});

test('the sample cannot refinance its way out: the new loan is short of the old one', () => {
  const r = refi(sampleProperty());
  assert.equal(r.sizedBy, 'income'); assert.ok(r.out < 0); near(r.dscr, 1.25, 1e-6);
  near(r.left, compute(sampleProperty()).allInCost - r.out);
});

test('collection loss counts against the new loan, as it does in DSCR', () => {
  const lossy = plain({ assumptions: { cashflowAppr: 0, capitalAppr: 0.02, collectionLoss: 0.1 } });
  near(refi(lossy, { ltv: 1, rate: 0.12 }).payment, 90000 / 1.25);
  // A lease rising 10% a year: the loss is a tenth of that year's rent, not of today's.
  lossy.tenants[0].increase = 0.1; lossy.loans = [];
  const r = refi(lossy, { year: 10, ltv: 1, rate: 0.2 });
  assert.equal(r.sizedBy, 'income'); near(r.payment, 100000 * 1.1 ** 9 * 0.9 / 1.25);
  // The same with the whole deal rising 10%: the expenses grow too, and the loss is still on the rent.
  const costly = plain({ loans: [], expenses: [{ key: 'misc', amount: 50000, included: true }], assumptions: { cashflowAppr: 0.1, capitalAppr: 0.02, collectionLoss: 0.1 } });
  near(refi(costly, { year: 10, ltv: 1, rate: 0.2 }).payment, (50000 - 10000) * 1.1 ** 9 / 1.25);
});

test('the deal\'s own numbers go over the usual ones, and nothing typed in is never NaN', () => {
  assert.deepEqual(exitTerms({ exit: { year: 3 } }), { ...usualExit(), year: 3 });
  const blank = plain({ offer: { offerPrice: 0 }, tenants: [], loans: [], assumptions: {} });
  assert.equal(sold(blank).years[0].price, null);
  assert.match(refi(blank).missing, /offer price/);
  assert.match(refi(plain(), { termYears: 0 }).missing, /years/);
  const none = refi(plain({ tenants: [] }));      // no income: no loan
  assert.equal(none.loan, 0); assert.equal(none.dscr, null);
});
