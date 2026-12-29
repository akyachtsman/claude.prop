// cash.js — the cash a purchase takes: the fees line by line, what is due at
// closing, and whether the total fits the cash there is to invest (Buying
// criteria). Pure (no DOM, no storage).
//
// The lines are kept on the deal as `offer.feeLines`, absent until filled in;
// `offer.fees` stays the one typed number, and is the "Other" line beside them.

import * as fmt from './format.js';
import { criteria } from './criteria.js';
import { escrowOf } from './escrow.js';

/** [key, label, 'pct' of the loans | 'money'] */
export const FEE_LINES = [
  ['points', 'Lender points %', 'pct'],
  ['lender', 'Lender fees $', 'money'],
  ['title', 'Title and escrow $', 'money'],
  ['inspections', 'Inspections $', 'money'],
  ['reserves', 'Lender reserves $', 'money'],
];

/** The lines with every one present, 0 when not set. */
export const feeLinesOf = (offer) => Object.fromEntries(FEE_LINES.map(([key]) => [key, Number((offer.feeLines || {})[key]) || 0]));
/** Whether the fees are more than the one typed number. */
export const isItemised = (offer) => Object.values(feeLinesOf(offer)).some((v) => v > 0);

/** All the fees in dollars, on this much borrowed. */
export function feesTotal(offer, borrowed) {
  const lines = feeLinesOf(offer);
  return FEE_LINES.reduce((sum, [key, , kind]) => sum + (kind === 'pct' ? lines[key] * borrowed : lines[key]), Number(offer.fees) || 0);
}

/** What the purchase takes, from the deal and its compute() result: { down,
 *  fees, closing, deposit, toBring, improvements, total }. The deposit counts
 *  once one is typed in Escrow. `total` is the app's All-In Cost. */
export function cashNeeded(p, m) {
  const { deposit } = escrowOf(p);
  const closing = m.downPayment + m.fees;
  return { down: m.downPayment, fees: m.fees, closing, deposit, toBring: closing - deposit, improvements: m.allInCost - closing, total: m.allInCost };
}

/** Your part of `total`, to the cent, when the deal is split with partners (`prop.split`, js/split.js), else all of it. */
export const ownCash = (p, total) => (p.split ? Math.round(total * p.split.cash * 100) / 100 : total);

/** What a deal needs, or `own` of it with partners, against the cash to invest:
 *  { ok, over, text }, or null when the criteria name none or the deal takes none yet. */
export function cashFit(needed, own = needed) {
  const have = criteria().cashToInvest;
  if (!(have > 0) || !(needed > 0)) return null;
  const over = own - have;
  return { ok: over <= 0, over, text: over <= 0 ? 'Fits your cash' : `${fmt.money(over)} over your cash` };
}
