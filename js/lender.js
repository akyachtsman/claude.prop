// lender.js — the deal as a lender sizes it. Pure.

import { loanPayment } from './model.js';

const LENDER_DSCR = 1.25;

/** `m` is compute(p); `minDscr` the coverage the lender wants (0: 1.25).
 *  loan      all debt on the deal       ltv, debtYield, dscr   against it
 *  maxLoan   the largest Loan 1 that still covers `minDscr` on its own rate,
 *            amortization and type, after Loan 2's payments; null without income
 *            or a payable Loan 1
 *  room      maxLoan − Loan 1 today (negative: over-borrowed)
 *  due       [{ loan, years, balance }], each loan that comes due before it is paid off */
export function lenderView(p, m, minDscr) {
  const need = minDscr > 0 ? minDscr : LENDER_DSCR;
  const loan = m.loans.reduce((s, l) => s + l.amount, 0);
  const offer = Number(p.offer && p.offer.offerPrice) || 0;
  const [first, ...rest] = m.loans;
  const perDollar = first ? loanPayment({ ...p.loans[0], amount: 1 }) * 12 : 0;
  const others = rest.reduce((s, l) => s + (l.payment || 0) * 12, 0);
  const maxLoan = perDollar > 0 && m.debtKnown && m.noiLessCollection > 0 ? Math.max(0, (m.noiLessCollection / need - others) / perDollar) : null;
  return {
    need, loan,
    ltv: offer > 0 ? loan / offer : null,
    debtYield: loan > 0 ? m.noi / loan : null,
    dscr: m.dscr, maxLoan,
    room: maxLoan === null ? null : maxLoan - first.amount,
    due: m.loans.map((l, i) => ({ loan: i + 1, years: l.maturityYears, balance: l.balloon, has: l.hasBalloon })).filter((l) => l.has),
  };
}
