import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProperty, newTenant, isBlankTenant, USUAL_TENANTS, sameListing, updateFromListing, normalizeLoans, wholeDeal, emptyLoan2, applyEstimates, ESTIMATES, STAGES, stageOf, nextStep, isLate, isActive, isArchived } from '../js/property.js';
import { compute, offerForTarget } from '../js/model.js';
import { KPIS } from '../js/kpis.js';
import { sampleProperty, demoProperties } from '../js/sample.js';

test('newProperty builds a full, empty record', () => {
  const p = newProperty({ id: 'p-1' });
  assert.equal(p.id, 'p-1');
  assert.equal(p.name, 'New property');
  assert.equal(p.archived, false);
  assert.equal(p.info.propertyType, 'Commercial');
  assert.equal(p.loans.length, 2);
  assert.deepEqual(p.loans[1], emptyLoan2());
  assert.deepEqual(p.tenants, Array.from({ length: USUAL_TENANTS }, newTenant));
  assert.ok(p.tenants.every(isBlankTenant));
  assert.equal(isBlankTenant({ ...newTenant(), leaseOptions: '1 x 5' }), false);
  assert.deepEqual(p.expenses.map((e) => e.key),
    ['insurance', 'taxes', 'cam', 'hoa', 'utilities', 'management', 'maintenance', 'landscaping', 'cleaning', 'misc']);
  assert.equal(stageOf(p), STAGES[0]);
  assert.equal(stageOf({}), STAGES[0]);   // a deal from before stages
  assert.deepEqual(p.media, { photos: [] });
});

test('newProperty merges info and offer, and estimates tax and insurance from them', () => {
  const p = newProperty({ id: 'x', name: 'Y', info: { askingPrice: 5, zoning: 'C1', rentableSF: 1000, propertyType: 'Office' }, offer: { offerPrice: 100000 }, photos: ['https://a/b.jpg'] });
  assert.equal(p.info.askingPrice, 5);
  assert.equal(p.info.zoning, 'C1');
  assert.equal(p.info.parking, '');
  assert.deepEqual(p.offer, { offerPrice: 100000, fees: 0, improvements: 0 });
  assert.equal(p.expenses[0].amount, 650);    // 1,000 SF × the Office rate, $0.65
  assert.equal(p.expenses[1].amount, 1200);   // 1.2% of the offer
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

test('applyEstimates re-prices only the rows on "use default", at the rate the formula names', () => {
  const p = newProperty({ id: 'x', info: { rentableSF: 10000, propertyType: 'Warehouse' }, offer: { offerPrice: 500000 } });
  p.expenses[0].amount = 10000;                                // an import priced at a flat $1.00/SF
  p.expenses[1].amount = 4321; p.expenses[1].useDefault = false;   // a typed actual
  applyEstimates(p);
  assert.equal(p.expenses[0].amount, 3000);
  assert.equal(ESTIMATES.insurance.formula(p), 'SF × $0.30/SF');
  assert.equal(p.expenses[1].amount, 4321);
  assert.equal(ESTIMATES.taxes.formula(p), 'Offer × 1.2%');
  const before = sampleProperty(), after = applyEstimates(sampleProperty());
  assert.deepEqual(after, before);                             // real figures are never touched
});

test('offerForTarget: the offer it returns really gives the target, whatever the loans', () => {
  const conv = { ltv: 0.65, rate: 0.068, termYears: 25, type: 'CONV' };
  const io = { ltv: 0.65, rate: 0.068, termYears: 25, type: 'IO' };
  const second = { ltv: 0.15, rate: 0.09, termYears: 20, type: 'IO' };
  for (const loans of [[conv, emptyLoan2()], [io, emptyLoan2()], [conv, second], [io, second], [{ ...conv, rate: 0 }]]) {
    const p = demoProperties()[0];
    p.loans = loans;
    for (const [kind, target] of [['cap', 0.08], ['dscr', 1.25], ['dscr', 2]]) {
      p.offer.offerPrice = offerForTarget(p, kind, target, compute(p));
      assert.ok(Math.abs(compute(p)[kind] - target) < 1e-9, `${kind} ${target} with ${JSON.stringify(loans)}`);
    }
  }
});

test('offerForTarget: null when no price reaches the target', () => {
  const p = demoProperties()[0], m = compute(p);
  assert.equal(offerForTarget(p, 'cap', 0, m), null);
  assert.equal(offerForTarget(p, 'dscr', 0, m), null);
  p.loans = [emptyLoan2()];                                    // no debt, so no DSCR
  assert.equal(offerForTarget(p, 'dscr', 1.25, compute(p)), null);
  const blank = newProperty({ id: 'x' });
  assert.equal(offerForTarget(blank, 'cap', 0.08, compute(blank)), null);
});

test('KPIS: every entry reads a field compute() returns', () => {
  const m = compute(sampleProperty());
  assert.equal(KPIS.length, 15);
  for (const k of KPIS) {
    assert.ok(k.key in m, k.key);
    assert.match(k.format(m[k.key]), /\d/, k.key);
    assert.ok(k.label && k.note && k.formula, k.key);
  }
  assert.equal(KPIS.filter((k) => k.better).length, 15);       // the Compare columns after Asking
});

test('sameListing — finds a deal by id or by its listing address, however the link is written', () => {
  const held = newProperty({ id: 'x', info: { source: 'https://www.crexi.com/properties/123/plaza?utm=a' } });
  const list = [newProperty({ id: 'blank' }), held];
  assert.equal(sameListing(list, newProperty({ id: 'y', info: { source: 'http://crexi.com/properties/123/plaza/#top' } })), held);
  assert.equal(sameListing(list, newProperty({ id: 'y', info: { source: 'https://www.crexi.com/properties/123/renamed-plaza' } })), held, 'a renamed listing');
  assert.equal(sameListing(list, newProperty({ id: 'y', info: { source: 'https://www.crexi.com/properties/1234/plaza' } })), null);
  assert.equal(sameListing(list, newProperty({ id: 'x' })), held);
  assert.equal(sameListing(list, newProperty({ id: 'z' })), null, 'two deals with no listing never match');
});

test('updateFromListing — refreshes the listing, keeps the work', () => {
  const deal = newProperty({ id: 'x', name: 'My name', info: { askingPrice: 100, rentableSF: 10, zoning: 'C1', photosLink: 'album', propertyType: 'Retail' }, offer: { offerPrice: 90000 }, photos: ['mine', 'old'] });
  deal.tenants[0].name = 'Bakery';
  deal.expenses.find((e) => e.key === 'taxes').useDefault = false;
  deal.expenses.find((e) => e.key === 'taxes').amount = 777;
  deal.updatedAt = 'v1';
  const fresh = newProperty({ id: 'other', name: 'Listing name', info: { askingPrice: 200, rentableSF: 20, zoning: '', photosLink: 'listing', propertyType: 'Retail' }, offer: { offerPrice: 200 }, photos: ['old', 'new'] });
  const up = updateFromListing(deal, fresh);
  assert.deepEqual([up.id, up.name, up.updatedAt, up.offer.offerPrice, up.tenants[0].name], ['x', 'My name', 'v1', 90000, 'Bakery']);
  assert.deepEqual([up.info.askingPrice, up.info.rentableSF, up.info.zoning, up.info.photosLink], [200, 20, 'C1', 'album']);
  assert.deepEqual(up.media.photos, ['old', 'new', 'mine']);
  assert.equal(up.expenses.find((e) => e.key === 'taxes').amount, 777, 'a typed expense stays');
  assert.equal(up.expenses.find((e) => e.key === 'insurance').amount, 20, 'an estimate follows the new size');
  assert.equal(deal.info.askingPrice, 100, 'the original is untouched');
  const untyped = newProperty({ id: 'x', info: { rentableSF: 10 } });
  assert.equal(updateFromListing(deal, untyped).info.propertyType, 'Retail', 'a listing that names no type leaves it');
  // a Target CAP/DSCR moves the offer and leaves the estimated tax: so does an update
  const sought = newProperty({ id: 'x', info: { rentableSF: 10 }, offer: { offerPrice: 100000 } });
  sought.offer.offerPrice = 80000;
  assert.equal(updateFromListing(sought, fresh).expenses.find((e) => e.key === 'taxes').amount, 1200, 'the tax the target was solved against stays');
});

test('nextStep and isLate — blank when not set, late only once the day has passed', () => {
  assert.deepEqual(nextStep({}), { text: '', date: '' });
  assert.deepEqual(nextStep({ track: { next: ' Call ', nextDate: '2026-03-01' } }), { key: 'next', text: 'Call', date: '2026-03-01' });
  const now = new Date(2026, 2, 1, 23, 0);
  assert.deepEqual(['2026-02-28', '2026-03-01', '2026-03-02', ''].map((d) => isLate(d, now)), [true, false, false, false]);
});

test('wholeDeal fills the parts a deal lacks and leaves a complete one alone', () => {
  const sample = sampleProperty();
  assert.equal(wholeDeal(sample), sample);
  for (const bare of [{ id: 'x', name: 'Old', info: {} }, { id: 'x', name: 'Old', info: null, offer: null, loans: null, tenants: [null], expenses: 'none', assumptions: null }]) {
    const p = wholeDeal(bare);
    assert.equal(p.name, 'Old');
    assert.equal(p.offer.offerPrice, 0);
    assert.ok(p.expenses.length && p.expenses.every((e) => e.amount === 0 && !e.useDefault));
    assert.ok(Array.isArray(p.loans) && Array.isArray(p.tenants) && p.tenants.every(Boolean));
    assert.equal(compute(p).cap, null);
  }
});
