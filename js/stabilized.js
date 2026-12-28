// stabilized.js — the deal once it is full: empty space leased and low rents
// raised to the market's, what that income is on everything put in, and what the
// building would then be worth. Pure (no DOM, no storage). One more set of
// figures beside today's, never in place of them (FR-49).

import { payingTenants } from './leases.js';
import { marketOf } from './markets.js';
import { propertyClass } from './checks.js';

/** Held empty at any time, for a deal with no market to say. */
const USUAL_VACANCY = 0.05;

/** What the market rent is per: 'SF', 'unit' or 'home'. */
export const rentPer = (p) => ({ multifamily: 'unit', residential: 'home' }[propertyClass(p)] || 'SF');

/** The numbers when the deal has none of its own: the linked market's where it
 *  has them. { rent (a month, per rentPer), vacancy, cap, spend }; rent and cap
 *  are 0 with no market figure. */
export function usualTerms(p) {
  const k = marketOf(p) || {};
  return { rent: k.rent || 0, vacancy: k.vacancy ?? USUAL_VACANCY, cap: k.capRate || 0, spend: 0 };
}
/** With the deal's own (kept as `prop.stabilized`, only what differs) over them. */
export const stabilizedTerms = (p) => ({ ...usualTerms(p), ...p.stabilized });

// A month's rent once full: every let space at its own rent or the market's, the
// higher, and every empty one at the market's. A string says what is missing.
function fullRent(p, rent) {
  const rows = payingTenants(p), inPlace = rows.reduce((s, t) => s + t.rent, 0);
  if (rentPer(p) === 'SF') {
    const size = Number(p.info.rentableSF) || 0;
    if (!(size > 0)) return 'Add the rentable SF.';
    if (rows.some((t) => !(t.sf > 0))) return 'Add the SF of every tenant that pays rent.';
    const empty = Math.max(0, size - rows.reduce((s, t) => s + t.sf, 0));
    return { let: rows.reduce((s, t) => s + Math.max(t.rent, t.sf * rent), 0), filled: empty * rent, empty };
  }
  const isHome = rentPer(p) === 'home';
  const units = isHome ? 1 : Number(p.info.units) || 0;
  if (!(units > 0)) return 'Add the number of units (Details).';
  const rented = isHome ? Math.min(1, rows.length) : p.info.unitsRented;
  if (rented === null || rented === undefined) return 'Add the number of units rented (Details).';
  const empty = Math.max(0, units - rented);
  // One row per rented unit: each at its own rent or the market's. Otherwise a row
  // holds several units (or two share one), and only the total can be compared.
  const each = rows.length === rented;
  return { let: each ? rows.reduce((s, t) => s + Math.max(t.rent, rent), 0) : Math.max(inPlace, rented * rent), filled: empty * rent, empty, inTotal: !each && rented > 1 };
}

/** `m` is compute(p). { missing } says what to add first, or
 *  { raised, filled   a year's rent from raising low rents, and from empty space
 *    empty            how much space is empty now, in rentPer()
 *    inTotal          true when rents could only be held against the market in total
 *    rent, held, noi  a year's rent once full, the share held empty, income after expenses
 *    billed           what tenants pay back of the expenses, less the same share held empty
 *    cost             offer, fees, improvements and `spend`
 *    onCost, dscr, cashOnCash
 *    value, gain      at the market CAP, null without one; gain over `cost` } */
export function stabilized(p, m, terms = stabilizedTerms(p)) {
  if (!(terms.rent > 0)) return { missing: 'Type the market rent, or choose a market in Details.' };
  const full = fullRent(p, terms.rent);
  if (typeof full === 'string') return { missing: full };
  const rent = 12 * (full.let + full.filled), away = Math.min(1, terms.vacancy);
  const held = rent * away, billed = m.billed * (1 - away), noi = rent - held + billed - m.includedExpense;
  const cost = m.allInCost + m.loans.reduce((s, l) => s + l.amount, 0) + terms.spend;
  const cash = m.allInCost + terms.spend, value = terms.cap > 0 && noi > 0 ? noi / terms.cap : null;
  return {
    raised: 12 * full.let - m.totalRent, filled: 12 * full.filled, empty: full.empty, inTotal: !!full.inTotal, rent, held, billed, noi, cost,
    onCost: cost > 0 ? noi / cost : null, dscr: m.annualDebt > 0 ? noi / m.annualDebt : null,
    cashOnCash: cash > 0 ? (noi - m.annualDebt) / cash : null, value, gain: value === null ? null : value - cost,
  };
}
