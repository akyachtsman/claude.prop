import test from 'node:test';
import assert from 'node:assert/strict';
import { keepPlan, planned } from '../js/plan.js';
import { ownedProperty, portfolio } from '../js/owned.js';
import { compute } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2028-12-30T00:00:00Z');
const at = (stage, over = {}) => ({ ...sampleProperty(), track: { stage }, ...over });
const priced = (p, offerPrice) => ({ ...p, offer: { ...p.offer, offerPrice } });

test('closing takes the copy, a later edit leaves it, a move off Closed drops it', () => {
  const open = at('Under contract');
  assert.equal(keepPlan(open, open), open);
  const closed = keepPlan(at('Closed'), open);
  assert.equal(closed.plan.offer.offerPrice, 1300000);
  const edited = keepPlan(priced(closed, 1500000), closed);
  assert.deepEqual([edited.offer.offerPrice, edited.plan.offer.offerPrice], [1500000, 1300000]);
  const reopened = keepPlan({ ...edited, track: { stage: 'Under contract' } }, edited);
  assert.equal('plan' in reopened, false);
  assert.equal(keepPlan({ ...reopened, track: { stage: 'Closed' } }, reopened).plan.offer.offerPrice, 1500000);
});

test('a deal closed before plans were kept is copied as it was before the change; Undo keeps the plan', () => {
  const old = at('Closed');
  const edited = keepPlan(priced(old, 1500000), old);
  assert.equal(edited.plan.offer.offerPrice, 1300000);
  assert.equal(keepPlan(old, edited).plan, edited.plan);          // the state before the edit, put back
  assert.equal(keepPlan(priced(old, 1), null).plan.offer.offerPrice, 1);   // new here: its own numbers
});

test('the plan is a copy, and gives the very figures the deal closed on', () => {
  const p = keepPlan(at('Closed'), at('Under contract')), was = compute(sampleProperty());
  p.tenants[0].name = 'Someone else';
  assert.notEqual(p.plan.tenants[0].name, 'Someone else');
  const { offer, noi, dscr, allInCost, priceSF, cashOnCash } = compute(planned({ ...p, info: {}, tenants: [], expenses: [], loans: [], assumptions: {} }));
  assert.deepEqual({ offer, noi, dscr, allInCost, priceSF, cashOnCash },
    { offer: was.offer, noi: was.noi, dscr: was.dscr, allInCost: was.allInCost, priceSF: was.priceSF, cashOnCash: was.cashOnCash });
});

test('Owned: the plan, what was paid and the loans hold still; the leases follow the page', () => {
  const closed = keepPlan(at('Closed', { owned: { boughtOn: '2026-12-30', rent: 96000, expenses: 20000 } }), null);
  const before = ownedProperty(closed, NOW);
  const after = ownedProperty(keepPlan({ ...priced(closed, 1500000), tenants: [], expenses: [] }, closed), NOW);
  assert.deepEqual(after.plan, before.plan);
  assert.equal(after.value, 1300000);
  assert.deepEqual([after.debt, after.debtService, after.dscr, after.loansDue], [before.debt, before.debtService, before.dscr, before.loansDue]);
  assert.deepEqual([portfolio([closed], NOW).leases.length, portfolio([after.p], NOW).leases.length], [2, 0]);
  assert.equal(ownedProperty(at('Closed'), NOW).plan.income, before.plan.income);   // none kept yet: the page
});

test('a closed deal with parts missing is copied whole, so its plan can be worked out', () => {
  const { loans, ...bare } = at('Closed', { tenants: [null] });
  const saved = keepPlan({ ...bare, loans: [], tenants: [] }, bare);
  assert.deepEqual(saved.plan.tenants, []);
  assert.ok(Array.isArray(saved.plan.loans));
  assert.doesNotThrow(() => compute(planned(saved)));
});
