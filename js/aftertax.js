// aftertax.js — the 5-year hold after income tax: depreciation, loan interest,
// the tax they leave and the cash after it. Pure (no DOM, no storage). An
// estimate beside the headline figures, never in them (FR-48).
//
// Each year starts from the pro-forma's own cash flow, so the two always agree.
// Whole years throughout: the first year's part month is not counted.

import { remainingBalance } from './model.js';

export const HOLD_YEARS = 5;

/** The starting numbers, for a deal without its own (kept as `prop.tax`): the
 *  land's share of the price, the share of the building written off in year one,
 *  and whether a loss may be used against other income. */
export const TAX_TERMS = { land: 0.2, writeOff: 0, useLosses: false };
export const taxTerms = (p) => ({ ...TAX_TERMS, ...p.tax });

/** Years the building is written off over: 27.5 for housing, 39 for the rest. */
export const depreciationYears = (p) => (/residential|family|apartment/i.test((p.info && p.info.propertyType) || '') ? 27.5 : 39);

const share = (v) => Math.min(1, Math.max(0, Number(v) || 0));

// Interest a loan charges in year `t`: what is paid less what comes off the balance.
function interest(loan, t) {
  const owed = (months) => remainingBalance(loan, months);
  const left = loan.type === 'IO' ? 12 : Math.min(12, Math.max(0, (Number(loan.termYears) || 0) * 12 - 12 * (t - 1)));
  return left * (loan.payment || 0) - (owed(12 * (t - 1)) - owed(12 * t));
}

/** `m` is compute(p).
 *  years    [{ year, income, interest, depreciation, taxable, tax, cash, after, onCash }]
 *           `taxable` is before earlier losses are used; `tax` below 0 is tax saved;
 *           `onCash` is the after-tax cash on cash, null with no cash in
 *  basis    what is written off: the building's share of the offer, and improvements
 *  life     over how many years
 *  carried  losses still unused after the hold */
export function afterTax(p, m, terms = taxTerms(p)) {
  const life = depreciationYears(p), rate = share(p.assumptions.taxRate);
  const basis = (Number(p.offer.offerPrice) || 0) * (1 - share(terms.land)) + (Number(p.offer.improvements) || 0);
  const first = basis * share(terms.writeOff), yearly = (basis - first) / life;
  let carried = 0;
  const years = m.proforma.operating.slice(0, HOLD_YEARS).map((cash, i) => {
    const income = cash + m.annualDebt;
    const paid = m.loans.reduce((s, l) => s + interest(l, i + 1), 0);
    const depreciation = yearly + (i === 0 ? first : 0);
    const taxable = income - paid - depreciation;
    let taxed = taxable;
    if (!terms.useLosses) {
      const used = Math.min(carried, Math.max(0, taxable));
      carried += Math.max(0, -taxable) - used;
      taxed = Math.max(0, taxable) - used;
    }
    const tax = taxed * rate, after = cash - tax;
    return { year: i + 1, income, interest: paid, depreciation, taxable, tax, cash, after, onCash: m.allInCost > 0 ? after / m.allInCost : null };
  });
  return { years, basis, life, carried };
}
