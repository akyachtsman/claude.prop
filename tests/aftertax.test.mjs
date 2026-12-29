import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterTax, taxTerms, depreciationYears } from '../js/aftertax.js';
import { compute, remainingBalance } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const run = (p, terms) => afterTax(p, compute(p), { ...taxTerms(p), ...terms });
// $1,000,000, no loan, $100,000 of income that does not grow, taxed at 30%.
const plain = (over = {}) => ({
  info: { propertyType: 'Retail' }, offer: { offerPrice: 1000000, fees: 0, improvements: 0 }, loans: [], expenses: [],
  tenants: [{ sf: 1000, monthlyIncome: 100000 / 12 }], assumptions: { taxRate: 0.3, cashflowAppr: 0 }, ...over,
});

test('by hand: $800,000 of building over 39 years leaves $23,846 of tax on $100,000', () => {
  const { years, basis, life, carried } = run(plain());
  assert.equal(basis, 800000); assert.equal(life, 39); assert.equal(carried, 0);
  years.forEach((y) => {
    near(y.depreciation, 20512.82); near(y.taxable, 79487.18); near(y.tax, 23846.15);
    near(y.after, 76153.85); near(y.onCash, 0.0761538, 1e-6);
  });
});

test('housing is written off over 27.5 years, and improvements with the building', () => {
  for (const type of ['Multifamily', 'Residential']) assert.equal(depreciationYears({ info: { propertyType: type } }), 27.5);
  for (const type of ['Commercial', 'Office', '']) assert.equal(depreciationYears({ info: { propertyType: type } }), 39);
  assert.equal(run(plain({ offer: { offerPrice: 1000000, improvements: 50000 } })).basis, 850000);
  assert.equal(run(plain(), { land: 1 }).basis, 0);
});

test('a loan is only its interest: payments less what comes off the balance', () => {
  const p = sampleProperty(), m = compute(p), { years } = run(p);
  const paidDown = m.loans.reduce((s, l) => s + l.amount - remainingBalance(l, 60), 0);
  near(years.reduce((s, y) => s + y.interest, 0), 5 * m.annualDebt - paidDown);
  years.forEach((y, i) => { assert.equal(y.cash, m.proforma.operating[i]); near(y.income - m.annualDebt, y.cash); near(y.income, m.noi * (1 + p.assumptions.cashflowAppr) ** i); });
  // Interest only, and a loan paid off after three years.
  near(run(plain({ loans: [{ ltv: 0.5, rate: 0.06, termYears: 25, type: 'IO' }] })).years[4].interest, 30000);
  const short = run(plain({ loans: [{ ltv: 0.1, rate: 0.06, termYears: 3, type: 'CONV' }] })).years;
  assert.ok(short[2].interest > 0); near(short[3].interest, 0); near(short[4].interest, 0);
});

test('a loss waits for a profit, once, unless it can be used now', () => {
  const waiting = run(plain(), { writeOff: 0.2 });       // $160,000 at once, $16,410 a year
  near(waiting.years[0].taxable, 100000 - 160000 - 16410.26); assert.equal(waiting.years[0].tax, 0);
  near(waiting.years[1].tax, (83589.74 - 76410.26) * 0.3);
  near(waiting.years[2].tax, 83589.74 * 0.3);
  assert.equal(waiting.carried, 0);
  const now = run(plain(), { writeOff: 0.2, useLosses: true });
  near(now.years[0].tax, -76410.26 * 0.3); near(now.years[0].after, 122923.08);
  assert.equal(now.carried, 0);
  const total = (r) => r.years.reduce((s, y) => s + y.tax, 0);
  near(total(waiting), total(now));
  near(run(sampleProperty()).carried, 58680, 1);
});

test('nothing typed in is never NaN', () => {
  const p = plain({ offer: { offerPrice: 0 }, tenants: [], assumptions: {} });
  const { years } = run(p);
  years.forEach((y) => { assert.equal(y.after, 0); assert.equal(y.onCash, null); });
});
