// owned.js — the properties you own: the deals marked Closed, added together, and
// each held against the numbers it was bought on. Pure (no DOM, no storage). The
// deal's page is the plan; what really happened is on the deal as `owned`:
// { boughtOn, valueToday, rent, expenses }, absent until typed in.

import { compute, remainingBalance } from './model.js';
import { payingTenants, monthsOn, byLeaseEnd } from './leases.js';
import { escrowOf } from './escrow.js';
import { stageOf, isActive } from './property.js';

export const isOwned = (p) => isActive(p) && stageOf(p) === 'Closed';
/** The day it was bought: typed in, else the escrow's closing date, else ''. */
export const boughtOn = (p) => (p.owned && p.owned.boughtOn) || escrowOf(p).dates.closing || '';

const wholeMonths = (from, to) => Math.max(0, (to.getUTCFullYear() - from.getUTCFullYear()) * 12
  + to.getUTCMonth() - from.getUTCMonth() - (to.getUTCDate() < from.getUTCDate() ? 1 : 0));
const share = (a, b) => (b > 0 ? a / b : null);
const sum = (rows, of) => rows.reduce((s, r) => s + of(r), 0);

/** One owned property. Income is after collection loss and expenses, before the loans.
 *  value, debt (still owed today), equity, debtService (a year), income, afterDebt,
 *  dscr     on the actual rent and expenses when both are typed in, else the plan
 *  plan     { rent, expenses, income, dscr } as the deal's page has it
 *  actual   the same from what was typed in, or null
 *  loansDue [{ loan, year, balance, past }], none without the day it was bought */
export function ownedProperty(p, now = new Date()) {
  const m = compute(p), o = p.owned || {};
  const start = boughtOn(p) ? new Date(boughtOn(p)) : null;
  const months = start ? wholeMonths(start, now) : 0;
  const typed = Number.isFinite(o.rent) && Number.isFinite(o.expenses);
  const sheet = (rent, expenses) => ({ rent, expenses, income: rent - expenses, dscr: share(rent - expenses, m.annualDebt) });
  const plan = sheet(m.rentLessCollection, m.includedExpense);
  const actual = typed ? sheet(o.rent, o.expenses) : null;
  const value = o.valueToday > 0 ? o.valueToday : Number(p.offer.offerPrice) || 0;
  const debt = sum(m.loans, (l) => remainingBalance(l, months));
  const { income, dscr } = actual || plan;
  return {
    p, start, value, debt, equity: value - debt, debtService: m.annualDebt, income, afterDebt: income - m.annualDebt, dscr, plan, actual,
    loansDue: !start ? [] : m.loans.map((l, i) => ({ l, loan: i + 1 })).filter(({ l }) => l.hasBalloon).map(({ l, loan }) => {
      const due = monthsOn(start, Math.round(l.maturityYears * 12));
      return { loan, year: due.getUTCFullYear(), balance: l.balloon, past: due < now };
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
