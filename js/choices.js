// choices.js — hold, sell or refinance a building you own, today (FR-63). Pure (no
// DOM, no storage). From one row of js/owned.js, so its value, its debt and its
// income are the ones Owned already shows; nothing is typed in or saved for it.
// js/exit.js asks the same of a deal in a later year of its pro-forma.

import { propertyClass } from './checks.js';
import { exitTerms, newLoan } from './exit.js';
import { marketData, todaysLoan } from './markets.js';

/** What selling and a new loan cost today: the deal's own Sell or refinance numbers
 *  over the usual ones, but today's rate and years for its type (the Markets page). */
export function todaysTerms(p) {
  const { rate, years } = todaysLoan(propertyClass(p), marketData().conditions);
  return { ...exitTerms(p), rate, termYears: years };
}

/** `r` is ownedProperty(p). Each is null when it cannot be worked out:
 *  earns  a year's income after debt as a share of the equity; null with no equity, or a loan's payment unknown
 *  sell   { costs, net }: the value less the cost of selling and the debt
 *  refi   js/exit.js newLoan(), with `rate` and `after`, a year's income after its payments */
export function choices(r, terms = todaysTerms(r.p)) {
  const priced = r.value > 0, costs = r.value * terms.selling;
  const loan = priced && Number.isFinite(terms.rate) && terms.termYears > 0 ? newLoan({ value: r.value, income: r.income, owed: r.debt }, terms) : null;
  return {
    earns: r.equity > 0 && Number.isFinite(r.afterDebt) ? r.afterDebt / r.equity : null,
    sell: priced ? { costs, net: r.value - costs - r.debt } : null,
    refi: loan && { ...loan, rate: terms.rate, after: r.income - loan.payment },
  };
}
