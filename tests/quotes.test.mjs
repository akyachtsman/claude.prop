import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotesOf, loanToday, sameTerms, onQuote, quoteFigures, bestOf } from '../js/quotes.js';
import { compute } from '../js/model.js';
import { emptyLoan2 } from '../js/property.js';
import { sampleProperty } from '../js/sample.js';

const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const deal = (over = {}) => ({ ...sampleProperty(), offer: { offerPrice: 1000000, fees: 2000, improvements: 0 },
  loans: [{ ltv: 0.7, rate: 0.06, termYears: 25, maturityYears: 10, type: 'CONV' }, emptyLoan2()], ...over });
const quote = (over = {}) => ({ lender: 'Harbor', ltv: 0.6, rate: 0.05, termYears: 25, maturityYears: 0, type: 'IO', points: 0, fees: 0, ...over });

test('by hand: $600,000 interest only at 5% with a point and $4,000 costs $2,500 a month and $412,000 in cash', () => {
  const p = deal(), f = quoteFigures(p, quote({ points: 0.01, fees: 4000 }));
  near(f.amount, 600000); near(f.payment, 2500); near(f.cash, 400000 + 2000 + 6000 + 4000);
  near(f.dscr, compute(p).noiLessCollection / 30000);
  // $590,000 received, $2,500 a month, $600,000 back after 60 months: 5.39% a year
  near(f.cost, 0.0539, 0.0001);
});

test("a loan with no costs has its own rate, and the deal's own loan its own figures", () => {
  const p = deal(), m = compute(p), f = quoteFigures(p, loanToday(p));
  near(f.cost, 0.06, 1e-7);
  assert.equal(f.dscr, m.dscr); assert.equal(f.cash, m.allInCost); assert.equal(f.balloon, m.loans[0].balloon);
});

test('costs weigh more on a loan that comes due sooner', () => {
  const rate = (maturityYears) => quoteFigures(deal(), quote({ points: 0.02, maturityYears })).cost;
  assert.ok(rate(2) > rate(5));
  near(rate(5), rate(10), 1e-9);
});

test('a quote with no payable terms shows no figures, never a wrong one', () => {
  assert.deepEqual(quoteFigures(deal(), quote({ type: 'CONV', termYears: 0 })), { amount: 600000, payment: null, dscr: null, cash: null, cashOnCash: null, cost: null, balloon: null });
  assert.equal(quoteFigures(deal(), quote({ ltv: 0 })).dscr, null);
  assert.equal(quoteFigures(deal(), quote({ fees: 700000 })).cost, null);
});

test('using a quote gives exactly the figures it was compared on, and keeps the other fees and Loan 2', () => {
  const p = deal({ loans: [{ ltv: 0.5, rate: 0.06, termYears: 25, maturityYears: 0, type: 'CONV' }, { ...emptyLoan2(), ltv: 0.2 }],
    offer: { offerPrice: 1000000, fees: 2000, improvements: 0, feeLines: { points: 0.03, title: 6000 } } });
  const q = quote({ points: 0.01, fees: 4000 }), used = { ...p, ...onQuote(p, q) };
  // One point on the $600,000 quoted, none on Loan 2's $200,000.
  near(compute(used).fees, 2000 + 6000 + 6000 + 4000);
  assert.equal(quoteFigures(p, q).cash, compute(used).allInCost);
  assert.deepEqual(used.loans[1], p.loans[1]);
  assert.ok(sameTerms(loanToday(used), q));
  assert.ok(!sameTerms(loanToday(p), q));
  assert.equal(p.loans[0].ltv, 0.5);
});

test('a quote with no costs leaves a deal without fee lines without them', () => {
  assert.equal('feeLines' in onQuote(deal(), quote()).offer, false);
});

test('the best is judged as shown: ties share it, and one value or all equal have none', () => {
  assert.deepEqual(bestOf([1.2, 1.4, 1.401, null], 'up', 2), [false, true, true, false]);
  assert.deepEqual(bestOf([5, 3], 'down', 0), [false, true]);
  assert.deepEqual(bestOf([3, null], 'up', 0), [false, false]);
  assert.deepEqual(bestOf([3, 3.001], 'up', 2), [false, false]);
  assert.deepEqual(bestOf([null, null], 'up', 2), [false, false]);
});

test('a deal with no quotes, or a broken one from a file, reads safely', () => {
  assert.deepEqual(quotesOf({}), []);
  assert.deepEqual(quotesOf({ quotes: 'x' }), []);
  assert.deepEqual(quotesOf({ quotes: [{ lender: 'A', rate: '0.06', type: 'IO' }] }), [{ lender: 'A', type: 'IO', ltv: 0, rate: 0.06, termYears: 0, maturityYears: 0, points: 0, fees: 0 }]);
});

test('a deal with no Loan 1 keeps the points on its other loan', () => {
  const p = sampleProperty();
  p.loans = [{ ...p.loans[0], ltv: 0 }, { ltv: 0.1, rate: 0.09, termYears: 20, type: 'IO' }];
  p.offer.feeLines = { points: 0.02 };
  assert.equal(compute({ ...p, ...onQuote(p, loanToday(p)) }).fees, compute(p).fees);
});
