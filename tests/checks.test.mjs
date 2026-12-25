import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealChecks, checkTally, propertyClass, CHECK_COLUMNS, BARS } from '../js/checks.js';
import { compute } from '../js/model.js';
import { newProperty } from '../js/property.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2026-12-25T00:00:00Z');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

// $1,000,000 offer, 70% loan at 6.5% interest-only (cost 6.5% a year), $10,000 a
// month from two tenants, $20,000 of expenses: NOI $100,000, CAP 10%.
function deal(over = {}) {
  const p = newProperty({ id: 'x', info: { propertyType: 'Retail' }, offer: { offerPrice: 1000000 } });
  p.loans[0] = { ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' };
  p.tenants[0] = { name: 'A', sf: 1000, monthlyIncome: 5000, leaseExpires: '2032-12-25', leaseOptions: '' };
  p.tenants[1] = { name: 'B', sf: 1000, monthlyIncome: 5000, leaseExpires: '2030-12-25', leaseOptions: '' };
  p.expenses.forEach((e) => { e.amount = 0; e.useDefault = false; });
  p.expenses[0].amount = 20000;
  return Object.assign(p, over);
}
const run = (p) => Object.fromEntries(dealChecks(p, compute(p), NOW).map((c) => [c.key, c]));

test('a sound commercial deal passes all seven checks, with the hand-worked figures', () => {
  const p = deal(), c = run(p);
  assert.deepEqual(Object.keys(c), ['leverage', 'debtYield', 'breakeven', 'stressedDscr', 'rollover', 'leaseTerm', 'largestTenant']);
  near(c.leverage.value, 0.10); near(c.leverage.barValue, 0.065);
  near(c.debtYield.value, 100000 / 700000);
  near(c.breakeven.value, (20000 + 45500) / 120000);
  near(c.stressedDscr.value, (114000 - 20000) / (700000 * 0.075));   // 5% collection loss, 7.5%
  assert.equal(c.rollover.value, 0);
  near(c.leaseTerm.value, 5, 0.01);
  near(c.largestTenant.value, 0.5);
  assert.deepEqual(checkTally(Object.values(c)), { passed: 7, failed: 0, judged: 7 });
});

test('the stressed DSCR raises both loans, and never changes the deal', () => {
  const p = deal();
  p.loans[1] = { ltv: 0.1, rate: 0.09, termYears: 25, maturityYears: 0, type: 'IO' };
  near(run(p).stressedDscr.value, 94000 / (700000 * 0.075 + 100000 * 0.10));
  assert.equal(p.loans[0].rate, 0.065);
  assert.equal(p.loans[1].rate, 0.09);
});

test('negative leverage fails when CAP is under the yearly loan cost', () => {
  const p = deal(); p.expenses[0].amount = 60000;   // NOI $60,000, CAP 6%
  assert.equal(run(p).leverage.pass, false);
});

test('a cash deal has no loan checks, and an unknown loan type is not guessed', () => {
  const cash = deal(); cash.loans[0].ltv = 0;
  for (const k of ['leverage', 'debtYield', 'stressedDscr']) {
    assert.equal(run(cash)[k].pass, null);
    assert.equal(run(cash)[k].missing, 'No loan on this deal.');
  }
  const odd = deal(); odd.loans[0].type = 'ARM';
  assert.equal(run(odd).leverage.pass, null);
  assert.equal(run(odd).stressedDscr.pass, null);
  const noYears = deal(); noYears.loans[0] = { ...noYears.loans[0], type: 'CONV', termYears: 0 };
  for (const k of ['leverage', 'debtYield', 'breakeven', 'stressedDscr']) assert.equal(run(noYears)[k].pass, null, k);
});

test('a deal with a price and a loan but no rent yet is unjudged, not failed', () => {
  const p = deal(); p.tenants.forEach((t) => { t.monthlyIncome = 0; });
  const checks = Object.values(run(p));
  assert.equal(checkTally(checks).judged, 0);
  assert.ok(checks.every((c) => c.missing === 'Add rent.'));
});

test('leases: the 24-month window, ended leases, and missing dates', () => {
  const p = deal();
  p.tenants[1].leaseExpires = '2028-12-25'; assert.equal(run(p).rollover.value, 0.5);   // on the last day
  p.tenants[1].leaseExpires = '2028-12-26'; assert.equal(run(p).rollover.value, 0);
  p.tenants[1].leaseExpires = '2020-01-01';
  assert.equal(run(p).rollover.value, 0.5);
  near(run(p).leaseTerm.value, 3, 0.01);          // an ended lease has 0 years left, not a negative
  p.tenants[1].leaseExpires = '';
  assert.equal(run(p).rollover.pass, null);       // could be either
  assert.equal(run(p).leaseTerm.missing, 'Add every lease end date.');
  p.tenants[0].leaseExpires = '2027-06-01';
  assert.equal(run(p).rollover.pass, false);      // already over the limit without it
});

test('the lease term must outlast the first loan to mature', () => {
  const p = deal(); p.loans[0].maturityYears = 7;
  assert.equal(run(p).leaseTerm.barValue, 7);
  assert.equal(run(p).leaseTerm.pass, false);
  p.loans[0].maturityYears = 2;
  assert.equal(run(p).leaseTerm.barValue, BARS.leaseYears);
  p.loans[0] = { ...p.loans[0], termYears: 5, maturityYears: 7 };   // interest-only: still owed in full at year 7
  assert.equal(run(p).leaseTerm.barValue, 7);
  p.loans[0].type = 'CONV';                                         // paid off by year 5: nothing falls due
  assert.equal(run(p).leaseTerm.barValue, BARS.leaseYears);
});

test('one tenant across two rows counts once; unnamed rows stay separate; vacant rows are ignored', () => {
  const p = deal(); p.tenants[1].name = ' a ';
  assert.equal(run(p).largestTenant.value, 1);
  p.tenants[0].name = ''; p.tenants[1].name = '';
  assert.equal(run(p).largestTenant.value, 0.5);
  p.tenants[2] = { name: 'vacant', sf: 500, monthlyIncome: 0, leaseExpires: '', leaseOptions: '' };
  assert.equal(run(p).leaseTerm.pass, true);
});

test('each property class gets its own checks', () => {
  for (const [type, cls] of [['Multifamily', 'multifamily'], ['Multi-Family', 'multifamily'], ['Apartments', 'multifamily'],
    ['Residential', 'residential'], ['Office', 'commercial'], ['Land', 'commercial'], [undefined, 'commercial']]) {
    assert.equal(propertyClass({ info: { propertyType: type } }), cls);
  }
  const mf = deal(); mf.info.propertyType = 'Multifamily';
  assert.deepEqual(Object.keys(run(mf)), ['leverage', 'debtYield', 'breakeven', 'stressedDscr', 'expenses']);
  assert.equal(run(mf).expenses.pass, false);     // 16.7% of income: understated
  mf.expenses[0].amount = 48000; assert.equal(run(mf).expenses.pass, true);
  mf.expenses[0].amount = 72000; assert.equal(run(mf).expenses.pass, false);
  const home = deal(); home.info.propertyType = 'Residential';
  assert.equal(Object.keys(run(home)).length, 4);
});

test('an empty property judges nothing and prints no NaN', () => {
  const p = newProperty({ id: 'e' });
  const checks = dealChecks(p, compute(p), NOW);
  assert.equal(checkTally(checks).judged, 0);
  for (const c of checks) assert.doesNotMatch(c.text + c.bar + c.missing, /NaN|Infinity|undefined|null/);
  for (const [, sel] of CHECK_COLUMNS) assert.equal(sel(compute(p), p), null);
});

test('Compare columns: failed count, leverage spread, debt yield, stressed DSCR', () => {
  const p = sampleProperty(), m = compute(p);
  const col = Object.fromEntries(CHECK_COLUMNS.map(([label, sel, f]) => [label, f(sel(m, p))]));
  assert.deepEqual(Object.keys(col), ['Checks Failed', 'CAP − Loan Cost', 'Debt Yield', 'DSCR at +1 pt']);
  assert.equal(col['Checks Failed'], '7');
  assert.equal(col['CAP − Loan Cost'], '-2.75%');
  assert.equal(col['Debt Yield'], '7.05%');
});
