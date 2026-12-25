import test from 'node:test';
import assert from 'node:assert/strict';
import { leaseSummary } from '../js/leases.js';
import { lenderView } from '../js/lender.js';
import { compute } from '../js/model.js';
import { toCsv } from '../js/csv.js';
import { shortDate, moneyField, numberField } from '../js/format.js';
import { demoProperties } from '../js/sample.js';

const NOW = new Date('2026-06-30T00:00:00Z');
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
function deal(tenants, over = {}) {
  const p = demoProperties()[0];
  return { ...p, info: { ...p.info, rentableSF: 10000 }, tenants, ...over };
}
const tenant = (name, monthlyIncome, sf, leaseExpires) => ({ name, monthlyIncome, sf, leaseExpires });

test('lease summary: occupancy, what ends when, and the running total', () => {
  const p = deal([tenant('A', 1000, 2000, '2026-12-31'), tenant('B', 3000, 5000, '2028-06-30'), tenant('Empty', 0, 3000, '')],
    { loans: [{ ltv: 0.6, rate: 0.06, termYears: 25, maturityYears: 5, type: 'CONV' }] });
  const s = leaseSummary(p, compute(p), NOW);
  near(s.occupancy, 0.7);
  near(s.within12, 0.25);
  near(s.averageYears, 0.25 * (184 / 365.25) + 0.75 * (731 / 365.25), 1e-3);
  assert.equal(s.loanDue, 5);
  assert.equal(s.beforeLoanDue, 1);
  assert.deepEqual(s.years.map((y) => [y.year, y.tenants, y.rent, y.running]), [[2026, ['A'], 12000, 0.25], [2028, ['B'], 36000, 1]]);
});

test('lease summary: an undated lease, no rent, no loan due', () => {
  const p = deal([tenant('A', 1000, 2000, ''), tenant('', 1000, 2000, '2027-01-01')], { loans: [] });
  const s = leaseSummary(p, compute(p), NOW);
  assert.equal(s.averageYears, null);
  assert.equal(s.undated, 1);
  assert.equal(s.beforeLoanDue, null);
  assert.deepEqual(s.years.map((y) => y.year), [2027, null]);
  const bare = deal([]);
  assert.deepEqual([leaseSummary(bare, compute(bare), NOW).occupancy, leaseSummary(bare, compute(bare), NOW).within12], [null, null]);
});

test('lender view: the largest loan really covers the DSCR asked for, second loan included', () => {
  for (const second of [0, 0.1]) {
    const p = demoProperties()[0];
    p.loans = [{ ltv: 0.5, rate: 0.065, termYears: 25, maturityYears: 10, type: 'CONV' }, { ltv: second, rate: 0.08, termYears: 20, type: 'IO' }];
    const v = lenderView(p, compute(p), 1.4);
    const sized = { ...p, loans: [{ ...p.loans[0], ltv: v.maxLoan / p.offer.offerPrice }, p.loans[1]] };
    near(compute(sized).dscr, 1.4, 1e-6);
    near(v.room, v.maxLoan - p.offer.offerPrice * 0.5, 0.01);
    assert.equal(v.due.length, 1);
  }
});

test('lender view: no loan, and no minimum set', () => {
  const p = demoProperties()[0];
  p.loans = [{ ltv: 0, rate: 0.065, termYears: 25, type: 'CONV' }];
  const v = lenderView(p, compute(p), 0);
  assert.equal(v.need, 1.25);
  assert.equal(v.debtYield, null);
  assert.deepEqual(v.due, []);
});

test('CSV: quoting, blanks, unrounded numbers, and no formulas from typed text', () => {
  assert.equal(toCsv([['A, "B"', null, NaN, 0.0512345678], ['=SUM(A1)', -5, '-x', '']]), '"A, ""B""",,,0.051235\r\n\'=SUM(A1),-5,\'-x,\r\n');
});

test('field and date text', () => {
  assert.equal(moneyField('1300000'), '$1,300,000');
  assert.equal(moneyField('12.5'), '$12.50');
  assert.equal(moneyField('-20'), '-$20');
  assert.equal(moneyField(''), '');
  assert.equal(numberField('11562'), '11,562');
  assert.equal(shortDate('2020-06-04'), 'Jun 4, 2020');
  assert.equal(shortDate(''), '—');
  assert.equal(shortDate(`${new Date().getFullYear()}-06-04`), 'Jun 4');
});
