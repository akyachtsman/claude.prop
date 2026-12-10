import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProperty, normalizeLoans, emptyLoan2, isActive, isArchived } from '../js/property.js';
import { compute, dealVerdict } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

test('newProperty builds a full, empty record', () => {
  const p = newProperty({ id: 'p-1' });
  assert.equal(p.id, 'p-1');
  assert.equal(p.name, 'New property');
  assert.equal(p.archived, false);
  assert.equal(p.locked, false);
  assert.equal(p.info.propertyType, 'Commercial');
  assert.equal(p.loans.length, 2);
  assert.deepEqual(p.loans[1], emptyLoan2());
  assert.equal(p.tenants.length, 4);
  assert.deepEqual(p.expenses.map((e) => e.key),
    ['insurance', 'taxes', 'cam', 'hoa', 'utilities', 'management', 'maintenance', 'landscaping', 'cleaning']);
  assert.deepEqual(p.media, { photos: [] });
});

test('newProperty merges info and offer, and sets the two default rows', () => {
  const p = newProperty({ id: 'x', name: 'Y', info: { askingPrice: 5, zoning: 'C1' }, offer: { offerPrice: 5 }, insurance: 7, taxes: 9, photos: ['https://a/b.jpg'] });
  assert.equal(p.info.askingPrice, 5);
  assert.equal(p.info.zoning, 'C1');
  assert.equal(p.info.rentableSF, 0);
  assert.deepEqual(p.offer, { offerPrice: 5, fees: 0, improvements: 0 });
  assert.equal(p.expenses[0].amount, 7);
  assert.equal(p.expenses[1].amount, 9);
  assert.deepEqual(p.media.photos, ['https://a/b.jpg']);
});

test('records never share nested objects', () => {
  const a = newProperty({ id: 'a' }), b = newProperty({ id: 'b' });
  a.tenants[0].name = 'changed'; a.loans[1].ltv = 0.5; a.expenses[0].amount = 1;
  assert.equal(b.tenants[0].name, '');
  assert.equal(b.loans[1].ltv, 0);
  assert.equal(b.expenses[0].amount, 0);
});

test('normalizeLoans backfills a no-op Loan 2 and leaves S5 unchanged', () => {
  const p = sampleProperty();
  assert.equal(p.loans.length, 1);
  const before = compute(p);
  normalizeLoans(p);
  assert.equal(p.loans.length, 2);
  const after = compute(p);
  assert.equal(after.cap, before.cap);
  assert.equal(after.dscr, before.dscr);
  assert.equal(after.npv, before.npv);
  normalizeLoans(p);
  assert.equal(p.loans.length, 2);   // idempotent
  const noLoans = {};
  normalizeLoans(noLoans);
  assert.equal(noLoans.loans.length, 2);
});

test('isActive / isArchived read the archived flag (absent = active)', () => {
  assert.equal(isActive({}), true);
  assert.equal(isArchived({}), false);
  assert.equal(isActive({ archived: true }), false);
  assert.equal(isArchived({ archived: true }), true);
});

test('dealVerdict: both met, one short, one missing, none', () => {
  assert.equal(dealVerdict({ cap: 0.09, dscr: 1.3 }), true);
  assert.equal(dealVerdict({ cap: 0.07, dscr: 1.3 }), false);
  assert.equal(dealVerdict({ cap: 0.09, dscr: 1.0 }), false);
  assert.equal(dealVerdict({ cap: 0.09, dscr: null }), true);
  assert.equal(dealVerdict({ cap: null, dscr: 1.0 }), false);
  assert.equal(dealVerdict({ cap: null, dscr: null }), null);
});
