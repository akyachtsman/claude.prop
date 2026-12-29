import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitAnswer, splitDeal, splitTerms } from '../js/split.js';
import { exitTerms, sale } from '../js/exit.js';
import { cashFit, ownCash } from '../js/cash.js';
import { setCriteria } from '../js/criteria.js';
import { buildReport, partsFor, startingPicks } from '../js/report.js';
import { compute } from '../js/model.js';
import { sampleProperty } from '../js/sample.js';

const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
// $1,000,000 all cash, $100,000 a year, sold for $1,400,000 after 5 years at no cost.
const plain = (over = {}) => ({
  info: {}, offer: { offerPrice: 1000000, fees: 0, improvements: 0 }, expenses: [], loans: [],
  tenants: [{ sf: 1000, monthlyIncome: 100000 / 12 }], assumptions: { cashflowAppr: 0, capitalAppr: 0 },
  exit: { cap: 1 / 14, selling: 0 }, ...over,
});
const split = (p, terms) => splitDeal(p, compute(p), { ...splitTerms(p), ...terms });
const TEN = { cash: 0.1, pref: 0.08, profit: 0.3 };

test('the example arash was given: 10% of the cash, 8% preferred, 30% above it', () => {
  const s = split(plain(), TEN);
  near(s.rows[0].you, -100000); near(s.rows[0].partners, -900000);
  for (const r of s.rows.slice(1, 6)) { near(r.whole, 100000); near(r.you, 8000 + 6000); near(r.partners, 72000 + 14000); }
  near(s.rows[6].you, 100000 + 120000); near(s.rows[6].partners, 900000 + 280000);
  near(s.whole.profit, 900000); near(s.you.profit, 190000); near(s.partners.profit, 710000);
  near(s.whole.irr, 0.1584, 5e-5); near(s.you.irr, 0.2784, 5e-5); near(s.partners.irr, 0.1424, 5e-5);
  assert.equal(splitAnswer(s), 'You get $190,000 of the $900,000 profit, $100,000 more than 10% of it.');
});

test('a year short of the preferred return is made up before any later split', () => {
  // 12% on $1,000,000 is $120,000; $100,000 a year leaves $20,000 owed each year, $100,000 by the sale.
  const s = split(plain(), { ...TEN, pref: 0.12 });
  for (const r of s.rows.slice(1, 6)) near(r.you, 10000);
  near(s.rows[6].you, 0.1 * 1100000 + 0.3 * 300000);
  assert.equal(s.short, 0);
  // Sold for $50,000, with $100,000 of preferred return and the $1,000,000 still owed: all of it goes by cash put in.
  const poor = split(plain({ exit: { cap: 2, selling: 0 } }), { ...TEN, pref: 0.12 });
  near(poor.rows[6].you, 5000); near(poor.short, 1050000);
  assert.match(splitAnswer(poor), /^The deal loses \$450,000\. You lose \$45,000\. The sale is \$1,050,000 short of returning the cash with the preferred return, so none of it is split\.$/);
});

test('a year that loses money is paid in by share of the cash, earns the preferred return, and comes back', () => {
  // $1,000,000, half borrowed at 22% interest only: $110,000 of interest on $100,000 of income.
  const p = plain({ loans: [{ ltv: 0.5, rate: 0.22, termYears: 25, type: 'IO' }], exit: { year: 2, cap: 0.05, selling: 0 } });
  const s = split(p, { cash: 0.2, pref: 0.1, profit: 0.5 });
  near(s.rows[1].you, -2000); near(s.rows[2].you, -2000); near(s.you.added, 4000);
  // Sale: $2,000,000 less $500,000. Owed 50,000 + 51,000, put in 520,000; the rest is halved.
  near(s.rows[3].you, 0.2 * 621000 + 0.5 * 879000);
});

test('whatever the terms, the two sides add up to the sale in Sell or refinance', () => {
  for (const p of [plain(), sampleProperty(), { ...sampleProperty(), exit: { year: 9, cap: 0.03 } }, plain({ exit: { cap: 5 } })]) {
    const m = compute(p), sold = sale(p, m).years[exitTerms(p).year - 1];
    for (const terms of [TEN, { cash: 0, pref: 0, profit: 0.2 }, { cash: 0.5, pref: 0.2, profit: 0 }, { cash: 1, pref: 0.08, profit: 0.8 }]) {
      const s = split(p, terms);
      near(s.you.profit + s.partners.profit, sold.profit); near(s.whole.profit, sold.profit);
      s.rows.forEach((r) => near(r.you + r.partners, r.whole));
      if (sold.irr !== null) near(s.whole.irr, sold.irr, 1e-6);
    }
  }
});

test('the profit share left blank follows the cash: everyone earns what the deal earns', () => {
  const s = split(sampleProperty(), { cash: 0.25 });
  near(s.you.profit, s.whole.profit * 0.25); near(s.you.irr, s.whole.irr, 1e-6); near(s.partners.irr, s.whole.irr, 1e-6);
  assert.doesNotMatch(splitAnswer(s), /than/);
});

test('with no partner in it, the partners\' side is nothing at all', () => {
  const p = sampleProperty(); p.offer.offerPrice = 612294;
  split(p, { cash: 1, pref: 0.08, profit: 1 }).rows.forEach((r) => assert.equal(r.partners, 0));
});

test('no cash of your own is not a blank: there is a part of the profit and no return on nothing', () => {
  const s = split(plain(), { cash: 0, pref: 0.08, profit: 0.2 });
  near(s.you.cashIn, 0); near(s.you.profit, 5 * 4000 + 80000); assert.equal(s.you.irr, null);
  assert.equal(splitAnswer(s), 'You get $100,000 of the $900,000 profit.');
});

test('a loss and a gain are each said as one, whichever side they fall on', () => {
  const says = (cap, terms) => splitAnswer(split(plain({ exit: { cap, selling: 0 } }), terms));
  assert.match(says(2, { cash: 0, pref: 0.2, profit: 0.2 }), /^The deal loses \$450,000\. You neither make nor lose\./);
  assert.match(says(2, { cash: 0, pref: 0.08, profit: 0.2 }), /^The deal loses \$450,000\. You still make \$20,000\./);
  assert.match(says(0.12, { cash: 0.5, pref: 0, profit: 0 }), /^You lose \$83,333 on a deal that makes \$333,333\./);
});

test('what is missing is said, and nothing is worked out', () => {
  assert.match(split(plain(), {}).missing, /your share of the cash/);
  assert.match(split(plain({ offer: { offerPrice: 0 }, exit: {} }), TEN).missing, /takes no cash/);
  assert.match(split(plain({ tenants: [] }), TEN).missing, /no income/);
});

test('only your share is held against your cash', () => {
  const p = plain();
  assert.equal(ownCash(p, 1000000), 1000000);
  p.split = TEN; near(ownCash(p, 1000000), 100000);
  p.split = { ...TEN, cash: 0 }; assert.equal(cashFit(1000000, ownCash(p, 1000000)), null);   // no cash to invest is named
  setCriteria({ cashToInvest: 50000 });
  assert.equal(cashFit(1000000, ownCash(p, 1000000)).ok, true);                                // none of yours always fits
  p.split = TEN; assert.equal(cashFit(1000000, ownCash(p, 1000000)).text, '$50,000 over your cash');
  setCriteria({ cashToInvest: 7000 }); p.split = { ...TEN, cash: 0.07 };
  assert.equal(cashFit(100000, ownCash(p, 100000)).text, 'Fits your cash');                      // 7% of it to the cent, not a hair over
  setCriteria();
});

test('a saved split moves no figure, and is on the report only when ticked', () => {
  const p = sampleProperty(), before = compute(p), make = (picks) => buildReport(p, { ...startingPicks(), ...picks });
  assert.ok(!make({ split: true }).sections.some((s) => s.key === 'split'));   // nothing saved, nothing to show
  p.split = TEN;
  assert.deepEqual(compute(p), before);
  assert.ok(partsFor(p).some((x) => x.key === 'split'));
  assert.ok(!partsFor({ ...p, tenants: [], expenses: [], exit: { cap: 0.08 } }).some((x) => x.key === 'split'));   // no price, so no tick for it
  assert.ok(!JSON.stringify(make({})).includes('partners'));
  const part = make({ split: true }).sections.find((s) => s.key === 'split');
  assert.equal(part.heading, 'Split with partners');
  assert.deepEqual(part.table.heads, ['', 'Whole deal', 'Me', 'Partners']);
  assert.deepEqual(part.table.rows[0].cells, ['Put in at closing', '-$355,030', '-$35,503', '-$319,527']);
  assert.match(part.notes[2], /loses money is paid in by share of the cash/);   // its loans cost more than it earns
  assert.equal(buildReport({ ...plain(), split: TEN }, { split: true }).sections[0].notes.length, 2);
  assert.match(part.notes[0], /I put in 10% of the cash and partners 90%.*a preferred return of 8%.*I get 30%/);
  assert.match(part.notes[1], /The sale is \$22,754 short of returning the cash with the preferred return, so none of it is split\. Before tax\.$/);
});

test('a loan with no years to pay it off is named, never split as if it were free', () => {
  const p = plain({ loans: [{ type: 'CONV', ltv: 0.5, rate: 0.065 }], split: TEN });
  assert.deepEqual(split(p, TEN), { missing: 'A loan is missing its type or years.' });
  assert.ok(!partsFor(p).some((x) => x.key === 'split'));
});

test('each year split is the Pro-Forma card\'s, a loan paid off along the way included', () => {
  const p = plain({ loans: [{ type: 'CONV', ltv: 0.5, rate: 0.065, termYears: 3 }], assumptions: { cashflowAppr: 0.02, capitalAppr: 0.02 } });
  const s = split(p, TEN), { noi, debt } = compute(p).proforma;
  s.rows.slice(1, -1).forEach((r, i) => { near(r.whole, noi[i] - debt[i]); near(r.you + r.partners, r.whole); });
  near(debt[3], 0); assert.ok(debt[0] > 0);
});
