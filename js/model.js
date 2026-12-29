// model.js — the fidelity core. Pure calc engine mirroring workbook-model.md
// with the owner-approved corrections (its fidelity note 3):
//   (a) YR-1 cashflow subtracts BOTH loans' payments.
//   (b) NPV = -allInCost + Σ(t=1..5) CFₜ/(1+WACC)ᵗ  (initial undiscounted).
//   (c) From YR 2 only NOI grows; a loan's payments are fixed and end with it.
// No DOM, no storage, no globals. compute(property) → metrics.

import { feesTotal } from './cash.js';
import { billedBack, ownGrowth } from './lease-terms.js';

export const HOLD_YEARS = 5;   // the headline hold; the after-tax, re-leasing and loan-quote sums run over it too
const MAX_YEARS = 10;

/** Safe divide: null on divide-by-zero / non-finite (renders as "—"). */
function div(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  const r = a / b;
  return Number.isFinite(r) ? r : null;
}

function num(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** Monthly payment for one loan. CONV = amortizing; IO = interest-only;
 *  anything else → null (surfaced as an error, never a wrong number). */
export function loanPayment({ amount, rate, termYears, type }) {
  const p = num(amount), r = num(rate) / 12, n = num(termYears) * 12;
  if (type === 'IO') return p * r;
  if (type === 'CONV') {
    if (r === 0) return n > 0 ? p / n : null;
    if (n <= 0) return null;
    return (p * r) / (1 - Math.pow(1 + r, -n));
  }
  return null; // invalid type
}

/** Outstanding principal after `monthsPaid` payments on an amortizing loan —
 *  i.e. the balloon that comes due if the note matures before it fully
 *  amortizes. Payment is unaffected (it is sized off the amortization term);
 *  this only reports what is still owed at maturity. IO loans never amortize,
 *  so the whole principal balloons. Returns 0 once fully amortized. */
export function remainingBalance({ amount, rate, termYears, type }, monthsPaid) {
  const p = num(amount), r = num(rate) / 12, n = num(termYears) * 12, k = num(monthsPaid);
  if (p <= 0) return 0;
  if (k <= 0) return p;
  if (type === 'IO') return p;            // interest-only: principal never reduces
  if (type !== 'CONV' || !(n > 0)) return p;   // unknown type or years: assume no amortization
  if (k >= n) return 0;                   // fully paid off by maturity
  if (r === 0) return p * (1 - k / n);    // zero-interest: linear paydown
  // Balance_k = P(1+r)^k − PMT · ((1+r)^k − 1)/r
  const pmt = loanPayment({ amount: p, rate, termYears, type });
  const g = Math.pow(1 + r, k);
  return Math.max(0, p * g - pmt * (g - 1) / r);
}

/** Internal rate of return via bisection on the full series [initial, CF1..CFn].
 *  Returns null when the series never crosses zero (no real IRR). */
export function irr(series) {
  // IRR is undefined without an initial outflow and at least one inflow.
  if (!(series[0] < 0)) return null;
  if (!series.slice(1).some((c) => c > 0)) return null;
  const npvAt = (rate) => series.reduce((s, cf, i) => s + cf / Math.pow(1 + rate, i), 0);
  const lo0 = -0.9999, hi0 = 10;
  const fLo = npvAt(lo0), fHi = npvAt(hi0);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo === 0 || fHi === 0 || fLo * fHi > 0) return null;
  let lo = lo0, hi = hi0, fLoCur = fLo;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2, f = npvAt(mid);
    if (Math.abs(f) < 1e-6) return mid;
    // Track the sign at the *moving* low end, not the fixed endpoint, so the
    // bracket stays valid even if the series isn't strictly monotonic.
    if (fLoCur * f < 0) hi = mid; else { lo = mid; fLoCur = f; }
  }
  return (lo + hi) / 2;
}

/** The months of year `t` (1 is the first) in which a loan is still being paid. */
export const monthsPaid = (loan, t) => (loan.type === 'CONV' && num(loan.termYears) > 0 ? Math.min(12, Math.max(0, num(loan.termYears) * 12 - 12 * (t - 1))) : 12);

/** Compute every derived metric for a Property. */
export function compute(property) {
  const p = property || {};
  const info = p.info || {}, offer = p.offer || {}, a = p.assumptions || {};
  const loans = p.loans || [], tenants = p.tenants || [], expenses = p.expenses || [];

  const offerPrice = num(offer.offerPrice);
  const collectionLoss = num(a.collectionLoss);
  const taxRate = num(a.taxRate);
  const minOpp = num(a.minOppCostEquity);

  // Financing
  const loanCalc = loans.map((ln) => {
    const amount = offerPrice * num(ln.ltv);
    // A loan with no amortization years (or no valid type) has no payment to work out. It
    // is not free: its payment is unknown (NaN), and so is everything worked out from it,
    // which shows as "—". Never read it as `payment || 0`.
    const payment = loanPayment({ ...ln, amount }) ?? (amount > 0 ? NaN : 0);
    // A commercial note often matures (comes due) before its amortization term
    // ends, leaving a balloon that must be refinanced or paid. This is
    // reported for context only — it does not change the payment, DSCR, or NPV
    // (a refinance is cash-neutral at maturity).
    const maturityYears = num(ln.maturityYears);
    const hasBalloon = amount > 0 && maturityYears > 0 && (ln.type === 'IO' || !(maturityYears >= num(ln.termYears) && num(ln.termYears) > 0));   // no years: due all the same, balance unknown
    const balloon = !hasBalloon ? null : Number.isNaN(payment) ? NaN : remainingBalance({ ...ln, amount }, maturityYears * 12);
    return { ...ln, amount, payment, maturityYears, hasBalloon, balloon };
  });
  const annualDebt = loanCalc.reduce((s, l) => s + l.payment, 0) * 12;
  const debtKnown = !Number.isNaN(annualDebt);
  const financeTotal = loanCalc.reduce((s, l) => s + num(l.amount), 0);
  const downPayment = offerPrice - financeTotal;
  const fees = feesTotal(offer, financeTotal);   // the typed number and any lines beside it
  const allInCost = downPayment + fees + num(offer.improvements);

  // Income
  const totalMonthlyRent = tenants.reduce((s, t) => s + num(t.monthlyIncome), 0);
  const totalRent = totalMonthlyRent * 12;
  const totalTenantSF = tenants.reduce((s, t) => s + num(t.sf), 0);
  const avgRentPerSF = div(totalMonthlyRent, totalTenantSF);
  const rentLessCollection = totalRent * (1 - collectionLoss);
  const tenantRentPerSF = tenants.map((t) => div(num(t.monthlyIncome), num(t.sf)));

  // Expenses
  const includedExpense = expenses.reduce((s, e) => s + (e.included ? num(e.amount) : 0), 0);
  const allExpense = expenses.reduce((s, e) => s + num(e.amount), 0);
  // What tenants pay back of those expenses, on leases that say so (else 0); a
  // tenant that does not pay its rent does not pay its bill either.
  const billed = billedBack(property).reduce((s, v) => s + v, 0);
  const billedLessCollection = billed * (1 - collectionLoss);
  const noi = totalRent + billed - includedExpense;
  const noiLessCollection = rentLessCollection + billedLessCollection - includedExpense;
  const expensePctOfNoi = expenses.map((e) => div(num(e.amount), noi));

  // Headline metrics
  const cap = div(noi, offerPrice);
  const dscr = annualDebt <= 0 ? null : div(noiLessCollection, annualDebt);
  const noiDebtService = noi - annualDebt;
  // No return on cash when none goes in (loans over the price): a loss would read as a gain.
  const onCash = (v) => (allInCost > 0 ? div(v, allInCost) : null);
  const cashOnCash = onCash(noiDebtService);
  const returnOnCost = onCash(noi);
  const onePctRule = totalMonthlyRent - offerPrice * 0.01;
  const wacc = loanCalc.reduce((s, l) => s + num(l.ltv) * num(l.rate) * (1 - taxRate), 0)
    + (1 - loanCalc.reduce((s, l) => s + num(l.ltv), 0)) * minOpp;
  // Breakeven occupancy: the share of gross income needed just to cover
  // included expenses + debt service — a risk lens distinct from DSCR (DSCR
  // only measures NOI's cushion over debt; this measures cushion over debt
  // AND opex together, i.e. how far collections can fall before cash flow
  // goes negative).
  const breakevenOccupancy = div(includedExpense + annualDebt, totalRent + billed);
  // Total expense ratio: included expenses as a share of gross income — the
  // headline counterpart to the per-line expensePctOfNoi breakdown below.
  const expenseRatio = div(includedExpense, totalRent + billed);
  // Price per rentable SF — the standard broker comp metric; uses the
  // property's total rentable SF (not just currently-leased tenant SF), so it
  // stays meaningful even on a partly-vacant building.
  const priceSF = div(offerPrice, num(info.rentableSF));

  // Pro-forma projections (corrections a and c). The 5-year hold is the headline; the 10-year hold is a
  // forward projection using the same assumptions, with the return of equity
  // deferred to the final held year.
  const cfAppr = num(a.cashflowAppr), capAppr = num(a.capitalAppr);
  // Per year 1..MAX_YEARS: NOI, the loan payments, operating cashflow (what is left of
  // one after the other, no equity return) and appreciation. Only NOI grows: a payment is
  // fixed, and stops once the loan is paid off. A lease with its own yearly increase grows
  // at that instead of the deal's rate, and a billing cap does not grow.
  const years = Array.from({ length: MAX_YEARS }, (_, i) => i + 1);
  const noiYear = years.map((t) => noi * (1 + cfAppr) ** (t - 1) + ownGrowth(property, t, cfAppr));
  const debtYear = years.map((t) => loanCalc.reduce((s, l) => s + l.payment * monthsPaid(l, t), 0));
  const operating = noiYear.map((v, i) => v - debtYear[i]);
  const apprYear = [];
  { let acc = 0;
    for (let t = 1; t <= MAX_YEARS; t++) { const inc = (offerPrice + acc) * capAppr; apprYear.push(inc); acc += inc; } }

  // One hold scenario for horizon H: series indexed 0..H (index 0 = initial
  // outflow), equity (all-in cost) returned in the final year H. Correction b:
  // NPV leaves the initial investment undiscounted.
  function holdScenario(H) {
    const cashflow = [-allInCost], appreciation = [0], combined = [-allInCost];
    for (let t = 1; t <= H; t++) {
      const cf = operating[t - 1] + (t === H ? allInCost : 0);
      const ap = apprYear[t - 1];
      cashflow.push(cf); appreciation.push(ap); combined.push(cf + ap);
    }
    const npv = -allInCost + combined.slice(1).reduce((s, c, i) => s + c / Math.pow(1 + wacc, i + 1), 0);
    return { cashflow, appreciation, combined, npv,
      totalReturn: combined.reduce((s, c) => s + c, 0), irr: irr(combined) };
  }
  const h5 = holdScenario(HOLD_YEARS), h10 = holdScenario(MAX_YEARS);
  return {
    // financing
    loans: loanCalc, debtKnown, annualDebt, downPayment, fees, allInCost,
    // income
    totalMonthlyRent, totalRent, totalTenantSF, avgRentPerSF, rentLessCollection,
    tenantRentPerSF,
    // expenses
    includedExpense, allExpense, expensePctOfNoi, billed, billedLessCollection,
    // headline (the 5-year hold: KPI strip, EXPECTED, S5 fidelity)
    noi, noiLessCollection, cap, dscr, noiDebtService, cashOnCash, returnOnCost,
    onePctRule, wacc, irr: h5.irr, npv: h5.npv, totalReturn: h5.totalReturn,
    breakevenOccupancy, expenseRatio, priceSF,
    // proforma: per-year series + both hold horizons
    proforma: { noi: noiYear, debt: debtYear, operating, apprYear, h5, h10 },
  };
}

export function onePctVerdict(onePctRule) {
  if (onePctRule === null || onePctRule === undefined) return null;
  return onePctRule >= 0;
}
