import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mostToPay, atOffer, againstAsking } from '../js/most.js';
import { mostForListing, coverage } from '../js/prospects.js';
import { compute } from '../js/model.js';
import { setCriteria, verdict } from '../js/criteria.js';
import { sampleProperty, demoProperties } from '../js/sample.js';

afterEach(() => setCriteria(null));
const passesAt = (p, price) => verdict(compute(atOffer(p, price))).pass;

test('the sample by hand: $66,627 of NOI at an 8% CAP is $832,837, so $832,800', () => {
  assert.deepEqual(mostToPay(sampleProperty()), { price: 832800, limit: 'CAP', missing: '' });
});

test('whichever minimum bites, the price passes and $200 more does not', () => {
  const cases = [
    [null, 'CAP'], [{ minCap: 0.05, minDscr: 1.4 }, 'DSCR'],
    [{ minCap: 0, minDscr: 0, minCashOnCash: 0.08 }, 'cash on cash'], [{ minCap: 0, minDscr: 0, minIrr: 0.1 }, 'IRR'],
  ];
  for (const [saved, limit] of cases) {
    setCriteria(saved);
    for (const p of [sampleProperty(), ...demoProperties()]) {
      // fees, improvements and a second, interest-only loan as well
      const q = { ...p, offer: { ...p.offer, fees: 9000, improvements: 21000 }, loans: [p.loans[0], { ltv: 0.1, rate: 0.09, termYears: 20, type: 'IO' }] };
      assert.equal(mostToPay(p).limit, limit, p.name);   // the second loan can make another one bite first
      for (const deal of [p, q]) {
        const r = mostToPay(deal);
        assert.equal(passesAt(deal, r.price), true);
        assert.equal(passesAt(deal, r.price + 200), false);
      }
    }
  }
});

test('property tax on "use default" follows the price; a typed tax stands still', () => {
  const p = sampleProperty();
  const tax = p.expenses.find((e) => e.key === 'taxes');
  tax.useDefault = true;
  const { price } = mostToPay(p);
  // (90,000 - 9,073) / (8% + 1.2% tax)
  assert.equal(price, Math.floor(80927 / 0.092 / 100) * 100);
  assert.equal(tax.amount, 14300, 'the deal itself is not changed');
  assert.equal(atOffer(p, 1000000).expenses.find((e) => e.key === 'taxes').amount, 12000);
});

test('no answer says why: no rent, no minimums, losing money at any price', () => {
  const p = sampleProperty();
  assert.deepEqual(mostToPay({ ...p, tenants: [] }), { price: null, limit: '', missing: 'Add rent to see it.' });
  const sinking = { ...p, expenses: [{ key: 'misc', label: 'Misc', amount: 200000, included: true }] };
  assert.equal(mostToPay(sinking).missing, 'No price meets your criteria.');
  setCriteria({ minCap: 0, minDscr: 0 });
  assert.equal(mostToPay(p).missing, 'Set a minimum in Buying criteria.');
  setCriteria({ minCap: 0, minDscr: 1.25 });
  assert.equal(mostToPay({ ...p, loans: [] }).missing, 'No price breaks your minimums.');
});

test('a listing: the seller\u2019s income at the harder of the two minimums', () => {
  assert.equal(mostForListing({ price: 1500000, cap_rate: 0.06 }), 1125000);          // 90,000 / 8%
  setCriteria({ minCap: 0.05 });
  const price = mostForListing({ price: '1500000', cap_rate: '0.06' });               // the API answers numbers as text
  assert.ok(Math.abs(coverage(90000 / price) - 1.25) < 0.001, 'DSCR sets it now');
  setCriteria({ minCap: 0, minDscr: 0 });
  assert.equal(mostForListing({ price: 1500000, cap_rate: 0.06 }), null);
  setCriteria(null);
  assert.equal(mostForListing({ price: null, cap_rate: 0.06 }), null);
  assert.equal(mostForListing({ price: 1500000, cap_rate: null }), null);
});

test('against asking, in words', () => {
  assert.equal(againstAsking(690000, 1000000), '31% below asking');
  assert.equal(againstAsking(1250000, 1000000), '25% above asking');
  assert.equal(againstAsking(1001000, 1000000), 'About the asking price');
  assert.equal(againstAsking(null, 1000000), '');
  assert.equal(againstAsking(690000, 0), '');
});
