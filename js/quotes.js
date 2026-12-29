// quotes.js — lenders' quotes for Loan 1, kept on the deal as `prop.quotes`
// (absent until one is saved), and the deal's figures on each. Pure (no DOM, no
// storage). A quote is a full set of Loan 1 terms with its points and lender fees.

import { HOLD_YEARS, compute, irr, loanPayment, remainingBalance } from './model.js';
import { feeLinesOf } from './cash.js';

export const MAX_QUOTES = 4;

const NUMBERS = ['ltv', 'rate', 'termYears', 'maturityYears', 'points', 'fees'];
const num = (v) => Number(v) || 0;
const clean = (q) => ({ lender: String(q.lender || ''), type: q.type, ...Object.fromEntries(NUMBERS.map((k) => [k, num(q[k])])) });

export const quotesOf = (p) => (Array.isArray(p.quotes) ? p.quotes : []).filter(Boolean).map(clean);

// Points are kept as a share of all the loans (js/cash.js); a quote's are on Loan 1 alone.
const ltvOf = (loans) => loans.reduce((s, l) => s + num(l.ltv), 0);

/** The deal's own Loan 1, in a quote's shape. */
export function loanToday(p) {
  const ln = p.loans[0], lines = feeLinesOf(p.offer);
  return clean({ ...ln, points: num(ln.ltv) > 0 ? lines.points * ltvOf(p.loans) / ln.ltv : 0, fees: lines.lender });
}

/** Whether two sets of terms are the same loan, whoever offers it. */
export const sameTerms = (a, b) => a.type === b.type && NUMBERS.every((k) => Math.abs(a[k] - b[k]) < 1e-9);

/** { loans, offer } of the deal with `q` as its Loan 1. The points and lender fees
 *  are the quote's, for all the loans; every other fee stays. A quote that borrows
 *  nothing, on a deal with no Loan 1, leaves the points (they are Loan 2's). */
export function onQuote(p, q) {
  const { ltv, rate, termYears, maturityYears, type } = q;
  const loans = [{ ...p.loans[0], ltv, rate, termYears, maturityYears, type }, ...p.loans.slice(1)];
  const { feeLines, ...offer } = p.offer;
  const lines = { ...feeLinesOf(p.offer), points: ltv > 0 ? q.points * ltv / ltvOf(loans) : num(p.loans[0].ltv) > 0 ? 0 : feeLinesOf(p.offer).points, lender: q.fees };
  return { loans, offer: Object.values(lines).some((v) => v > 0) ? { ...offer, feeLines: lines } : offer };
}

/** What the loan costs a year with its points and fees counted, as a rate, over 5
 *  years or until it comes due or is paid off, if sooner; null when it cannot be told. */
function rateWithFees(loan, upfront) {
  const years = Math.min(HOLD_YEARS, loan.maturityYears || HOLD_YEARS, loan.type === 'CONV' ? loan.termYears : HOLD_YEARS);
  const months = Math.round(years * 12), pay = loanPayment(loan);
  if (months < 1 || pay === null || !(loan.amount > upfront)) return null;
  const flows = [upfront - loan.amount, ...Array(months).fill(pay)];
  flows[months] += remainingBalance(loan, months);
  const monthly = irr(flows);
  return monthly === null ? null : monthly * 12;
}

/** The deal's figures on the loan `q`; null for each that needs a term still missing. */
export function quoteFigures(p, q) {
  const m = compute({ ...p, ...onQuote(p, q) }), loan = m.loans[0];
  if (!(loan.amount > 0) || Number.isNaN(loan.payment)) return { amount: loan.amount, payment: null, dscr: null, cash: null, cashOnCash: null, cost: null, balloon: null };
  return {
    amount: loan.amount, payment: loan.payment, dscr: m.dscr, cash: m.allInCost, cashOnCash: m.cashOnCash,
    cost: rateWithFees(loan, q.points * loan.amount + q.fees), balloon: loan.balloon,
  };
}

/** Which of `values` are the best, as shown to `digits` decimals ('up': the highest);
 *  none when fewer than two are known or all are equal. */
export function bestOf(values, better, digits) {
  const shown = values.map((v) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null)), known = shown.filter((v) => v !== null);
  const best = better === 'up' ? Math.max(...known) : Math.min(...known);
  const any = known.length > 1 && known.some((v) => v !== best);
  return shown.map((v) => any && v === best);
}
