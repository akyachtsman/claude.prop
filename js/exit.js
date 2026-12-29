// exit.js — selling the building in a chosen year, or putting a new loan on it
// then. Pure (no DOM, no storage). One more set of figures beside the pro-forma,
// never in it: the pro-forma counts growth each year and hands the equity back,
// this pays off the loans out of a price (FR-53). Before tax throughout.

import { irr, loanPayment, remainingBalance } from './model.js';
import { criteria, UNKNOWN_DEBT } from './criteria.js';
import { ownGrowth } from './lease-terms.js';

export const EXIT_YEARS = 10;
const LENDER_DSCR = 1.25;
/** The coverage a new lender asks for: the buying criteria's, or 1.25 when they name none. */
export const lenderNeeds = () => (criteria().minDscr > 0 ? criteria().minDscr : LENDER_DSCR);

/** The numbers when the deal has none of its own. `cap` 0 means the price follows
 *  the deal's own growth rate; the new loan starts as a new deal's would. */
export function usualExit() {
  const { ltv, rate, termYears } = criteria().loan;
  return { year: 5, cap: 0, selling: 0.06, ltv, rate, termYears, costs: 0.02 };
}
/** With the deal's own (kept as `prop.exit`, only what differs) over them. */
export const exitTerms = (p) => ({ ...usualExit(), ...p.exit });

const sum = (list) => list.reduce((s, v) => s + v, 0);

// Year `t` of the pro-forma: its NOI, what the building is worth at the end of it
// (null when a CAP is asked for and there is no income), and what the loans leave owing.
function at(p, m, t, cap) {
  const noi = m.proforma.operating[t - 1] + m.annualDebt;
  const grown = (Number(p.offer.offerPrice) || 0) + sum(m.proforma.apprYear.slice(0, t));
  return {
    noi, value: cap > 0 ? (noi > 0 ? noi / cap : null) : grown,
    owed: sum(m.loans.map((l) => remainingBalance(l, 12 * t))),
  };
}

/** Sold at the end of each year 1 to 10. `m` is compute(p).
 *  years  [{ year, price, costs, owed, net, profit, irr }]: `net` is what is left
 *         after the selling costs and the loans; `profit` is that and every year's
 *         cash flow, less the cash put in. All null when there is no price.
 *  best   the year with the highest IRR, null when none has one */
export function sale(p, m, terms = exitTerms(p)) {
  const years = Array.from({ length: EXIT_YEARS }, (_, i) => {
    const year = i + 1, { value: price, owed } = at(p, m, year, terms.cap);
    if (!(price > 0)) return { year, price: null, costs: null, owed, net: null, profit: null, irr: null };
    const costs = price * terms.selling, net = price - costs - owed;
    const flows = [-m.allInCost, ...m.proforma.operating.slice(0, year)];
    flows[year] += net;
    return { year, price, costs, owed, net, profit: sum(flows), irr: irr(flows) };
  });
  const best = years.reduce((b, y) => (y.irr !== null && (!b || y.irr > b.irr) ? y : b), null);
  return { years, best: best && best.year };
}

// A year of payments on each dollar of the new loan.
const yearsPayment = ({ rate, termYears }) => 12 * loanPayment({ amount: 1, rate, termYears, type: 'CONV' });

/** The loan a building worth `value` with `income` (after collection loss) gets, and
 *  the cash left after its costs and the `owed` it pays off; refinance() names each part. */
export function newLoan({ value, income, owed }, terms) {
  const perDollar = yearsPayment(terms), need = lenderNeeds();
  const byValue = value * terms.ltv, byIncome = Math.max(0, income / need / perDollar);
  const loan = Math.min(byValue, byIncome), costs = loan * terms.costs, payment = loan * perDollar;
  return { loan, sizedBy: byIncome < byValue ? 'income' : 'value', need, costs, out: loan - costs - owed, payment, dscr: payment > 0 ? income / payment : null };
}

/** A new loan at the end of `terms.year`, paying off the old ones. { missing } says
 *  what to add first, or
 *  { value, owed    what the building is worth then, and what the old loans leave owing
 *    loan, sizedBy  the smaller of what the value and the income allow; 'value' or 'income'
 *    need           the coverage the income is held to
 *    costs, out     its costs, and the cash left after them and the old loans (below 0: to pay in)
 *    payment, dscr  a year's payments, and the coverage they leave
 *    before, after  a year's cash flow with the old loans, and with the new one
 *    left           your cash still in the deal: what went in, less `out` } */
export function refinance(p, m, terms = exitTerms(p)) {
  if (!m.debtKnown) return { missing: UNKNOWN_DEBT };
  const { noi, value, owed } = at(p, m, terms.year, terms.cap);
  if (!(value > 0)) return { missing: terms.cap > 0 ? 'There is no income to price at a CAP. Clear it to use the growth rate.' : 'Add an offer price.' };
  if (!(yearsPayment(terms) > 0)) return { missing: 'Type how many years the new loan is paid off over.' };
  // A lender counts income after collection loss, as DSCR does: a share of that year's
  // rent and bills, grown as the pro-forma grows them (the deal's rate, or the lease's own).
  const growth = Number(p.assumptions.cashflowAppr) || 0;
  const billed = (m.totalRent + m.billed) * (1 + growth) ** (terms.year - 1) + ownGrowth(p, terms.year, growth);
  const income = noi - billed * (Number(p.assumptions.collectionLoss) || 0), n = newLoan({ value, income, owed }, terms);
  return { value, owed, ...n, before: noi - m.annualDebt, after: noi - n.payment, left: m.allInCost - n.out };
}
