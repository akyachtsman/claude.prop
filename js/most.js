// most.js — the most you can pay: the highest offer at which a deal still clears
// every minimum in the buying criteria (js/criteria.js). Pure (no DOM, no storage).
//
// Each minimum is a straight line in the offer price: loans scale with it, and so
// does property tax while its "use default" is on, while rent and the other
// expenses stand still. So each one's limit comes from two compute() results, and
// the lowest limit is the answer. A cap on what a tenant can be billed bends the
// line, so those deals are searched instead. The deal is then judged at that price by the
// same verdict() every screen uses, so the two can never disagree. A Target CAP or DSCR
// (offerForTarget) is the same sum with one minimum, so typing your own minimum there
// lands on the same price.

import { compute } from './model.js';
import { criteria, verdict, waiting, UNKNOWN_DEBT } from './criteria.js';
import { applyEstimates } from './property.js';
import { paysShare } from './lease-terms.js';

const STEP = 100;            // the answer is rounded down to a price a person would write
const FAR = 1e6;             // any second price: the lines are straight

/** The deal as it would stand at another offer. */
export function atOffer(p, offerPrice) {
  return applyEstimates({ ...p, offer: { ...p.offer, offerPrice }, expenses: (p.expenses || []).map((e) => ({ ...e })) }, ['taxes']);
}

// What is left over a minimum, in dollars: zero is exactly on the bar.
const presentValue = (series, rate) => series.reduce((s, c, t) => s + c / (1 + rate) ** t, 0);
const SURPLUS = [
  { key: 'cap', min: 'minCap', label: 'CAP', left: (m, min, price) => m.noi - min * price },
  { key: 'dscr', min: 'minDscr', label: 'DSCR', left: (m, min) => m.noiLessCollection - min * m.annualDebt },
  { key: 'cashOnCash', min: 'minCashOnCash', label: 'cash on cash', left: (m, min) => m.noiDebtService - min * m.allInCost },
  { key: 'irr', min: 'minIrr', label: 'IRR', left: (m, min) => presentValue(m.proforma.h5.combined, min) },
];

// The highest price at which a line that a cap bends is still above zero; null when
// paying more never breaks it. It can climb first, but once it falls it keeps falling.
function searched(left) {
  let low = 0, high = FAR;
  const falling = (price) => left(price) < left(price * 0.99);
  while ((left(high) > 0 || !falling(high)) && high < 1e12) high *= 4;
  if (left(high) > 0 || !falling(high)) return null;
  if (!(left(0) > 0)) {   // below zero at no price at all: start from its top
    for (let from = 0, to = high, i = 0; i < 80; i += 1) {
      const a = from + (to - from) / 3, b = to - (to - from) / 3;
      if (left(a) < left(b)) from = a; else to = b;
      low = from;
    }
    if (!(left(low) > 0)) return 0;
  }
  for (let i = 0; i < 50; i += 1) { const mid = (low + high) / 2; if (left(mid) > 0) low = mid; else high = mid; }
  return low;
}

// The price at which one minimum is exactly met, or null when paying more never breaks it.
function limitOf(p, { left }, min) {
  const at = (price) => left(compute(atOffer(p, price)), min, price);
  if ((p.tenants || []).some((t) => paysShare(t) && t.billCap > 0)) return searched(at);
  const start = at(0), fall = (start - at(FAR)) / FAR;
  return fall > 0 ? start / fall : null;
}

/** Goal-seek: the offer, in whole dollars, at which the deal's 'cap' or 'dscr' becomes
 *  `target`; null when no price does. */
export function offerForTarget(p, kind, target) {
  if (!(target > 0)) return null;
  const limit = limitOf(p, SURPLUS.find((s) => s.key === kind), target);
  // An estimated tax is a whole dollar amount, so the exact limit can miss by a few dollars.
  for (let price = Math.floor(limit) + 1, tries = 0; price > 0 && tries < 50; price -= 1, tries += 1) {
    if (compute(atOffer(p, price))[kind] >= target) return price;
  }
  return null;
}

const none = (missing) => ({ price: null, limit: '', missing });

/** { price, limit, missing }: the highest offer that meets the criteria, rounded
 *  down to $100, and the minimum that sets it. price is null when there is none,
 *  and `missing` says why. */
export function mostToPay(p) {
  const set = SURPLUS.filter((s) => criteria()[s.min] > 0);
  if (!set.length) return none('Set a minimum in Buying criteria.');
  if (!(compute(p).totalRent > 0)) return none('Add rent to see it.');
  const waits = waiting(compute(atOffer(p, FAR)));
  if (waits === UNKNOWN_DEBT) return none(waits);
  let lowest = null;
  for (const line of set) {
    const at = limitOf(p, line, criteria()[line.min]);
    if (at !== null && (!lowest || at < lowest.at)) lowest = { at, label: line.label };   // null: paying more never breaks this one
  }
  if (!lowest) return none('No price breaks your minimums.');
  // Tax is a whole dollar amount, so the exact limit can miss by a few dollars, either way.
  for (let price = Math.floor(lowest.at / STEP) * STEP + STEP, tries = 0; price > 0 && tries < 4; price -= STEP, tries += 1) {
    if (verdict(compute(atOffer(p, price))).pass) return { price, limit: lowest.label, missing: '' };
  }
  return none(waits || 'No price meets your criteria.');
}

/** How a price sits against asking: "31% below asking", '' without both. */
export function againstAsking(price, asking) {
  if (!(price > 0) || !(asking > 0)) return '';
  const gap = Math.round((price / asking - 1) * 100);
  return gap === 0 ? 'About the asking price' : `${Math.abs(gap)}% ${gap < 0 ? 'below' : 'above'} asking`;
}
