// owned.js — the properties you own: the deals marked Closed, added together, and
// each held against the numbers it was bought on. Pure (no DOM, no storage). The
// plan, the price paid and the loans are the deal as it closed (js/plan.js); the
// leases are its page as it is now. What really happened is on the deal as
// `owned`: { boughtOn, valueToday, rent, expenses }, absent until typed in.

import { compute, remainingBalance } from './model.js';
import { payingTenants, monthsOn, byLeaseEnd } from './leases.js';
import { escrowOf } from './escrow.js';
import { planned } from './plan.js';
import { stageOf, isActive } from './property.js';
import { soldOf } from './exchange.js';

export const isOwned = (p) => isActive(p) && stageOf(p) === 'Closed' && !soldOf(p).on;
/** The day it was bought: typed in, else the escrow's closing date, else ''. */
export const boughtOn = (p) => (p.owned && p.owned.boughtOn) || escrowOf(p).dates.closing || '';

const wholeMonths = (from, to) => Math.max(0, (to.getUTCFullYear() - from.getUTCFullYear()) * 12
  + to.getUTCMonth() - from.getUTCMonth() - (to.getUTCDate() < from.getUTCDate() ? 1 : 0));
const share = (a, b) => (b > 0 ? a / b : null);
const sum = (rows, of) => rows.reduce((s, r) => s + of(r), 0);

/** One owned property. Income is after collection loss and expenses, before the loans.
 *  value, debt (still owed today), equity, debtService (a year, on the loans not
 *  yet paid off), income, afterDebt,
 *  dscr     on the actual rent and expenses when both are typed in, else the plan
 *  plan     { rent, expenses, income, dscr } as the deal stood at closing, every loan paying
 *  actual   the same from what was typed in, or null
 *  loansDue [{ loan, due, year, balance, past }], `due` a Date, none without the day it was bought */
export function ownedProperty(p, now = new Date()) {
  const bought = planned(p), m = compute(bought), o = p.owned || {};
  const start = boughtOn(p) ? new Date(boughtOn(p)) : null;
  const months = start ? wholeMonths(start, now) : 0;
  const typed = Number.isFinite(o.rent) && Number.isFinite(o.expenses);
  const owed = m.loans.map((l) => remainingBalance(l, months));
  const debt = owed.reduce((s, v) => s + v, 0);
  const debtService = m.loans.reduce((s, l, i) => s + (owed[i] > 0 ? (l.payment || 0) * 12 : 0), 0);
  const sheet = (rent, expenses, loans) => ({ rent, expenses, income: rent - expenses, dscr: share(rent - expenses, loans) });
  const plan = sheet(m.rentLessCollection + m.billedLessCollection, m.includedExpense, m.annualDebt);
  const actual = typed ? sheet(o.rent, o.expenses, debtService) : null;
  const value = o.valueToday > 0 ? o.valueToday : Number(bought.offer.offerPrice) || 0;
  const { income } = actual || plan;
  return {
    p, start, value, debt, equity: value - debt, debtService, income, afterDebt: income - debtService, dscr: share(income, debtService), plan, actual,
    loansDue: !start ? [] : m.loans.map((l, i) => ({ l, loan: i + 1 })).filter(({ l }) => l.hasBalloon).map(({ l, loan }) => {
      const due = monthsOn(start, Math.round(l.maturityYears * 12));
      return { loan, due, year: due.getUTCFullYear(), balance: l.balloon, past: due < now };
    }),
    undatedLoans: start ? 0 : m.loans.filter((l) => l.hasBalloon).length,
  };
}

/** All of them: { rows, value, debt, equity, afterDebt, dscr, loansDue, undatedLoans, leases }.
 *  dscr is every property's income over every loan payment, not an average of ratios. */
export function portfolio(deals, now = new Date()) {
  const rows = deals.map((p) => ownedProperty(p, now));
  return {
    rows,
    value: sum(rows, (r) => r.value), debt: sum(rows, (r) => r.debt), equity: sum(rows, (r) => r.equity), afterDebt: sum(rows, (r) => r.afterDebt),
    dscr: share(sum(rows, (r) => r.income), sum(rows, (r) => r.debtService)),
    loansDue: rows.flatMap((r) => r.loansDue.map((d) => ({ ...d, p: r.p }))).sort((a, b) => a.year - b.year),
    undatedLoans: sum(rows, (r) => r.undatedLoans),
    leases: byLeaseEnd(deals.flatMap((p) => payingTenants(p).map((t) => ({ ...t, name: `${t.name || 'Unnamed tenant'} (${p.name || 'Untitled property'})` })))),
  };
}
