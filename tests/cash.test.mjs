import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { feesTotal, isItemised, cashNeeded, cashFit } from '../js/cash.js';
import { cashForListing } from '../js/prospects.js';
import { compute } from '../js/model.js';
import { mostToPay, atOffer } from '../js/most.js';
import { setCriteria, verdict } from '../js/criteria.js';
import { sampleProperty } from '../js/sample.js';

afterEach(() => setCriteria(null));
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const deal = (offer, over = {}) => ({ ...sampleProperty(), offer: { offerPrice: 1000000, fees: 0, improvements: 0, ...offer }, loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, type: 'CONV' }], ...over });
const LINES = { points: 0.01, title: 6000, inspections: 4000, reserves: 5000 };

test('by hand: $300,000 down, 1 point on $700,000 and $15,000 of fees is $322,000 at closing', () => {
  const p = deal({ feeLines: LINES, improvements: 20000 }, { escrow: { deposit: 25000 } });
  const c = cashNeeded(p, compute(p));
  near(c.down, 300000); near(c.fees, 22000); near(c.closing, 322000); near(c.toBring, 297000);
  near(c.improvements, 20000); near(c.total, 342000);
  near(c.total, compute(p).allInCost);
});

test('the typed fees are one more line, and a deal without lines is as before', () => {
  assert.equal(feesTotal({ fees: 9000 }, 700000), 9000);
  assert.equal(isItemised({ fees: 9000 }), false);
  near(feesTotal({ fees: 9000, feeLines: LINES }, 700000), 31000);
  assert.equal(isItemised({ feeLines: { points: 0 } }), false);
  near(compute(sampleProperty()).allInCost, 355030);
});

test('points follow the loans, so the most you can pay still sits on the minimum', () => {
  setCriteria({ minCap: 0, minDscr: 0, minCashOnCash: 0.08 });
  const p = { ...sampleProperty(), offer: { offerPrice: 1300000, fees: 0, improvements: 0, feeLines: { points: 0.02, title: 6000 } } };
  const { price } = mostToPay(p);
  assert.equal(verdict(compute(atOffer(p, price))).pass, true);
  assert.equal(verdict(compute(atOffer(p, price + 200))).pass, false);
});

test('cash is held against the criteria only once some is set', () => {
  assert.equal(cashFit(100), null);
  setCriteria({ cashToInvest: 300000 });
  assert.deepEqual(cashFit(300000), { ok: true, over: 0, text: 'Fits your cash' });
  assert.deepEqual(cashFit(342000), { ok: false, over: 42000, text: '$42,000 over your cash' });
  assert.equal(cashFit(0), null);
  assert.equal(verdict(compute(deal({}))).reason.includes('cash'), false);
});

test('a listing takes its price less the usual loan', () => {
  near(cashForListing({ price: 1200000 }), 360000);
  assert.equal(cashForListing({ price: null }), null);
});
