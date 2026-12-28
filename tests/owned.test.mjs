import test from 'node:test';
import assert from 'node:assert/strict';
import { isOwned, boughtOn, ownedProperty, portfolio } from '../js/owned.js';
import { compute, remainingBalance } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2028-12-30T00:00:00Z');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const deal = (over = {}) => ({ ...sampleProperty(), track: { stage: 'Closed' }, ...over });

test('owned is Closed and not archived; the day it was bought falls back to the closing date', () => {
  assert.equal(isOwned(deal()), true);
  assert.equal(isOwned(deal({ archived: true })), false);
  assert.equal(isOwned(deal({ track: { stage: 'Under contract' } })), false);
  assert.equal(boughtOn(deal({ escrow: { dates: { closing: '2026-12-30' } } })), '2026-12-30');
  assert.equal(boughtOn(deal({ escrow: { dates: { closing: '2026-12-30' } }, owned: { boughtOn: '2027-01-05' } })), '2027-01-05');
});

test('one property: what is owed after two years, the loan due, and the plan until actuals are typed in', () => {
  const p = deal({ owned: { boughtOn: '2026-12-30' } });
  const m = compute(p), r = ownedProperty(p, NOW);
  near(r.debt, remainingBalance(m.loans[0], 24));
  assert.equal(r.value, 1300000);
  near(r.equity, r.value - r.debt);
  assert.deepEqual(r.loansDue.map((d) => [d.loan, d.year, d.past]), [[1, 2036, false]]);
  near(r.loansDue[0].balance, m.loans[0].balloon);
  assert.equal(r.actual, null);
  near(r.dscr, m.dscr);                                  // the same DSCR the deal's page shows
  near(r.afterDebt, m.noiLessCollection - m.annualDebt);
  const bare = ownedProperty(deal(), NOW);               // no date: nothing repaid, nothing dated
  near(bare.debt, m.loans[0].amount);
  assert.deepEqual([bare.loansDue.length, bare.undatedLoans], [0, 1]);
});

test('a loan that has paid itself off costs nothing more; the plan keeps the payments it was bought on', () => {
  const [first] = sampleProperty().loans;
  const p = deal({ loans: [{ ...first, termYears: 1, maturityYears: 0 }, { ...first, ltv: 0.1, termYears: 25, maturityYears: 0 }], owned: { boughtOn: '2020-01-01', rent: 96000, expenses: 20000 } });
  const m = compute(p), r = ownedProperty(p, NOW);
  assert.ok(r.debt > 0 && r.debt < m.loans[1].amount);   // only the second is still owed
  near(r.debtService, m.loans[1].payment * 12);
  near(r.afterDebt, 76000 - r.debtService);
  near(r.dscr, 76000 / r.debtService);
  near(r.plan.dscr, m.dscr);
  const clear = ownedProperty({ ...p, loans: [p.loans[0]] }, NOW);
  assert.deepEqual([clear.debt, clear.debtService, clear.afterDebt, clear.dscr], [0, 0, 76000, null]);
});

test('actual rent and expenses take over, and need both', () => {
  const r = ownedProperty(deal({ owned: { rent: 96000, expenses: 20000, valueToday: 1500000 } }), NOW);
  assert.equal(r.actual.income, 76000);
  near(r.afterDebt, 76000 - r.debtService);
  near(r.dscr, 76000 / r.debtService);
  assert.equal(r.value, 1500000);
  assert.equal(ownedProperty(deal({ owned: { rent: 96000, expenses: null } }), NOW).actual, null);
  assert.equal(ownedProperty(deal({ owned: { rent: 0, expenses: 0 } }), NOW).actual.income, 0);
});

test('together: sums, one DSCR over all the payments, leases across buildings', () => {
  const a = deal({ id: 'a', name: 'A' }), b = deal({ id: 'b', name: 'B', loans: [], owned: { boughtOn: '2026-01-01' } });
  const all = portfolio([a, b], NOW), [ra, rb] = all.rows;
  near(all.value, 2600000);
  near(all.dscr, (ra.income + rb.income) / ra.debtService);
  assert.equal(rb.dscr, null);
  assert.deepEqual(all.leases.map((y) => [y.year, y.tenants.length]), [[2028, 4], [2030, 2]]);
  assert.match(all.leases[1].tenants[1], /\(B\)$/);
  assert.equal(portfolio([b], NOW).dscr, null);
});
