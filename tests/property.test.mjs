import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newProperty, newTenant, isBlankTenant, USUAL_TENANTS, sameListing, updateFromListing, normalizeLoans, wholeDeal, emptyLoan2, applyEstimates, ESTIMATES, STAGES, stageOf, nextStep, isLate, isActive, isArchived } from '../js/property.js';
import { compute } from '../js/model.js';
import { afterTax } from '../js/aftertax.js';
import { offerForTarget, mostToPay } from '../js/most.js';
import { setCriteria, verdict } from '../js/criteria.js';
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
      p.offer.offerPrice = offerForTarget(p, kind, target);
      assert.ok(Math.abs(compute(p)[kind] - target) < 1e-5, `${kind} ${target} with ${JSON.stringify(loans)}`);
    }
  }
});

test('offerForTarget: a tax on "use default" moves with the offer, so the target is met and Most you can pay agrees', () => {
  const p = demoProperties()[0], tax = p.expenses.find((e) => e.key === 'taxes');
  tax.useDefault = true; tax.amount = 14400;
  const offer = offerForTarget(p, 'cap', 0.08);
  assert.equal(offer, 1173912);                                // (114,000 of rent - 6,000) / (8% + 1.2% tax), less $1 for the whole-dollar tax
  assert.equal(p.offer.offerPrice, 1200000, 'the deal itself is not changed');
  p.offer.offerPrice = offer; applyEstimates(p, ['taxes']);
  assert.equal(tax.amount, 14087);
  assert.ok(compute(p).cap >= 0.08 && compute(p).cap < 0.08001);
  setCriteria({ minCap: 0.08, minDscr: 0 });
  assert.equal(mostToPay(p).price, Math.floor(offer / 100) * 100);
  setCriteria(null);
});

test('years 2 to 10: income grows, a loan payment does not, and it stops once the loan is paid off', () => {
  const p = demoProperties()[0];
  p.loans[1] = { ltv: 0.1, rate: 0.08, termYears: 3.5, type: 'CONV' };
  const m = compute(p), { noi, debt, operating } = m.proforma, g = 1 + p.assumptions.cashflowAppr;
  const [first, second] = m.loans.map((l) => l.payment * 12);
  noi.forEach((v, i) => assert.ok(Math.abs(v - m.noi * g ** i) < 0.01));
  [1, 1, 1, 0.5, 0, 0].forEach((share, i) => assert.ok(Math.abs(debt[i] - first - second * share) < 0.01, `year ${i + 1}`));
  operating.forEach((v, i) => assert.ok(Math.abs(v - (noi[i] - debt[i])) < 0.01));
  assert.equal(operating[0], m.noiDebtService, 'year 1 is the headline cash flow');
  p.loans[1] = { ltv: 0.1, rate: 0.08, termYears: 3, type: 'IO' };
  assert.equal(new Set(compute(p).proforma.debt).size, 1, 'interest only never pays itself off');
});

test('a loan with no years is unknown, not free: what depends on it has no number', () => {
  const p = demoProperties()[0];
  p.loans[0].termYears = 0;
  const m = compute(p);
  assert.equal(m.debtKnown, false);
  ['dscr', 'cashOnCash', 'irr', 'npv', 'noiDebtService', 'totalReturn', 'breakevenOccupancy'].forEach((k) => assert.ok(!Number.isFinite(m[k]), k));
  assert.ok(Math.abs(m.cap - 0.079) < 1e-9, 'CAP needs no loan');
  assert.equal(mostToPay(p).missing, 'A loan is missing its type or years.');
  setCriteria({ minCap: 0.07, minDscr: 1.25 });
  assert.deepEqual(verdict(m), { pass: null, word: 'No verdict', reason: 'A loan is missing its type or years.' }, 'CAP alone does not pass it');
  setCriteria({ minCap: 0.07, minDscr: 0 });
  assert.equal(verdict(m).pass, true, 'no minimum waits on the loan');
  assert.ok(mostToPay(p).price > 0, 'nor does the most you can pay');
  setCriteria({ minCap: 0.09, minDscr: 1.25 });
  assert.equal(verdict(m).pass, false, 'a missed CAP fails it either way');
  setCriteria(null);
  p.loans[0].maturityYears = 5;
  const [due] = compute(p).loans;
  assert.deepEqual([due.hasBalloon, due.balloon], [true, NaN], 'it still comes due, for a sum not known');
  p.loans[0].maturityYears = 0;
  assert.ok(afterTax(p, m).years.every((y) => Number.isNaN(y.interest)), 'its interest is not $0 either');
  p.loans[0].ltv = 0;                                          // nothing borrowed: nothing is missing
  assert.equal(compute(p).debtKnown, true);
});

test('borrowing more than the whole cost has no return on cash, rather than a loss shown as a gain', () => {
  const p = demoProperties()[0];
  p.loans = [{ ltv: 1.1, rate: 0.09, termYears: 25, type: 'CONV' }];
  const m = compute(p);
  assert.ok(m.allInCost < 0 && m.noiDebtService < 0);
  assert.deepEqual([m.cashOnCash, m.returnOnCost], [null, null]);
  setCriteria({ minCap: 0.07, minDscr: 0, minCashOnCash: 0.08 });
  assert.deepEqual([verdict(m).pass, verdict(m).reason], [null, 'The loans cover the whole cost, so there is no cash to earn a return on.']);
  assert.deepEqual([mostToPay(p).price, mostToPay(p).missing], [null, verdict(m).reason], 'and no price is offered on the strength of it');
  setCriteria({ minCap: 0.07, minDscr: 0 });
  assert.equal(verdict(m).pass, true, 'no minimum looks at the cash');
  setCriteria(null);
});

test('offerForTarget: null when no price reaches the target', () => {
  const p = demoProperties()[0];
  assert.equal(offerForTarget(p, 'cap', 0), null);
  assert.equal(offerForTarget(p, 'dscr', 0), null);
  p.loans = [emptyLoan2()];                                    // no debt, so no DSCR
  assert.equal(offerForTarget(p, 'dscr', 1.25), null);
  const blank = newProperty({ id: 'x' });
  assert.equal(offerForTarget(blank, 'cap', 0.08), null);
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
  const mailed = (id, code) => newProperty({ id, info: { source: `https://link.mail.loopnet.com/ls/click?upn=${code}` } });
  assert.equal(sameListing([mailed('a', 'u001.a')], mailed('b', 'u001.b')), null, 'two listings from LoopNet emails');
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
  // the tax follows the offer, not the listing
  const sought = newProperty({ id: 'x', info: { rentableSF: 10 }, offer: { offerPrice: 100000 } });
  sought.offer.offerPrice = 80000;
  assert.equal(updateFromListing(sought, fresh).expenses.find((e) => e.key === 'taxes').amount, 1200, 'an update leaves the tax');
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
