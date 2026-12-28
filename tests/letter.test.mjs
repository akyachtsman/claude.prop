import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letterOf, letterText, wantsLetter } from '../js/letter.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date(2026, 11, 28, 12);
const deal = (over = {}) => ({ ...sampleProperty(), ...over });
const write = (p, over) => letterText(p, { ...letterOf(p), ...over }, NOW);

test('the letter carries the deal: address, price, deposit, days and dates', () => {
  const p = deal({ escrow: { deposit: 25000 } });
  p.info = { ...p.info, address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991', apn: '52-324-011' };
  const text = write(p, { buyer: 'Blue Door LLC', seller: 'A. Owner', inspectionDays: 1 });
  for (const part of ['December 28, 2026', 'To: A. Owner', 'Property: 715 Plumas St, Yuba City, CA 95991 (parcel 52-324-011)',
    'Blue Door LLC would like to buy', '1. Price. $1,300,000, paid in full', '2. Deposit. $25,000, paid into escrow', 'The buyer has 1 day after',
    'within 45 days after', '5. Closing. Within 60 days', 'Please reply by January 7, 2027.', 'does not bind either side']) assert.ok(text.includes(part), part);
});

test('what is not known yet still reads as a letter', () => {
  const p = deal({ name: 'Corner Shops' });
  p.info = { ...p.info, address: '', city: '', state: '', zip: '', apn: '' };
  p.offer = { ...p.offer, offerPrice: 0 };
  const text = write(p);
  for (const part of ['To: The seller', 'Property: Corner Shops\n', 'The buyer would like', 'Price. To be agreed', 'Deposit. An amount to be agreed']) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /undefined|null|NaN|—/);
});

test('without a loan it says so, and drops the way out', () => {
  const text = write(deal(), { financing: false });
  assert.ok(text.includes('The purchase does not depend on a loan.'));
  assert.ok(!text.includes('getting a loan'));
});

test("the deal's own numbers win, and the letter is for before the contract", () => {
  assert.equal(letterOf(deal({ escrow: { deposit: 25000 }, letter: { deposit: 10000 } })).deposit, 10000);
  const at = (stage) => wantsLetter(deal({ track: { stage } }));
  assert.deepEqual(['Screening', 'Offer made', 'Under contract', 'Closed', 'Passed'].map(at), [true, true, false, false, false]);
});
