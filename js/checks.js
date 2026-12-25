// checks.js — the deal checks: pass-or-fail rules beside the headline KPIs,
// each worked out from numbers a deal already carries (no market data). Pure:
// no DOM, no storage. The dashboard's Deal checks dialog lists all that apply;
// Compare and Archive add the ones with a `column`, plus the failed count.
//
// They never change a KPI, the fixed CAP/DSCR benchmark or the Meets/Below pill.

import * as fmt from './format.js';
import { compute } from './model.js';

/** Every threshold, in one place. */
export const BARS = {
  debtYield: 0.09,          // NOI ÷ total loans, at least
  breakevenOccupancy: 0.85, // at most
  rateShock: 0.01,          // added to every loan's rate for the stressed DSCR
  stressedDscr: 1.15,       // at least
  rolloverMonths: 24,       // leases ending within this window…
  rolloverShare: 0.30,      // …carry at most this share of the rent
  leaseYears: 3,            // rent-weighted lease term, at least (longer if a loan matures later)
  largestTenant: 0.50,      // of the rent, at most
  expenseLow: 0.35, expenseHigh: 0.55,   // apartment expenses as a share of income
};

/** 'multifamily' | 'residential' | 'commercial', from the deal's Type. Imports
 *  store the listing site's own wording, so it is matched, not compared; any
 *  other type is commercial. */
export function propertyClass(p) {
  const t = String((p.info && p.info.propertyType) || '');
  if (/multi-?\s?family|apartment/i.test(t)) return 'multifamily';
  if (/residential|single-?\s?family/i.test(t)) return 'residential';
  return 'commercial';
}

const years = (v) => `${v.toFixed(1)} yr`;
const YEAR_MS = 365.25 * 24 * 3600 * 1000;
const none = (missing) => ({ value: null, missing });

const debtOf = (m) => m.loans.reduce((s, l) => s + l.amount, 0);
// A loan with no valid type or no amortization years has no payment, so what the
// debt costs is unknown.
const debtKnown = (m) => m.loans.every((l) => l.amount <= 0 || l.payment !== null);
const UNKNOWN_DEBT = 'A loan is missing its type or years.';
// What a loan check lacks, or null. A deal with no rent yet (a fresh import) is
// unjudged, not failed.
function needsDebt(m) {
  if (!(m.totalRent > 0)) return 'Add rent.';
  if (!(debtOf(m) > 0)) return 'No loan on this deal.';
  return debtKnown(m) ? null : UNKNOWN_DEBT;
}

// Rent-paying rows with their lease end: a Date, or null when none is entered.
const paying = (p) => (p.tenants || []).map((t) => {
  const end = t.leaseExpires ? new Date(t.leaseExpires) : null;
  return { name: String(t.name || '').trim().toLowerCase(), rent: Number(t.monthlyIncome) || 0,
    end: end && Number.isFinite(end.getTime()) ? end : null };
}).filter((t) => t.rent > 0);
const rentOf = (rows) => rows.reduce((s, t) => s + t.rent, 0);

// Each check: key, label, why (one line for the dialog), and
//   measure(p, m, now) → { value, bar, missing? }  value null = can't be judged
//   better   'up' = at least the bar, 'down' = at most it, 'range' = within it
//   show     the value as text; barText, the bar as text
//   only     the property class it applies to (absent = every deal)
//   column   its Compare header, when it is a column there (columnValue: what
//            that column shows, when not the value itself)
export const CHECKS = [
  { key: 'leverage', label: 'Borrowing helps the return', better: 'up', column: 'CAP − Loan Cost',
    why: 'CAP against the yearly loan payments as a share of the loan. When CAP is lower, each borrowed dollar lowers the cash return.',
    columnValue: (r) => r.value - r.barValue,
    measure: (p, m) => {
      const missing = needsDebt(m);
      return missing ? none(missing) : { value: m.cap, bar: m.annualDebt / debtOf(m) };
    },
    show: (v) => `CAP ${fmt.percent2(v)}`, barText: (b) => `at least the ${fmt.percent2(b)} loan cost` },
  { key: 'debtYield', label: 'Debt yield', better: 'up', column: 'Debt Yield',
    why: 'NOI ÷ total loans: what a lender would earn on its money if it took the building back.',
    measure: (p, m) => {
      const missing = needsDebt(m);
      return missing ? none(missing) : { value: m.noi / debtOf(m), bar: BARS.debtYield };
    },
    show: fmt.percent2, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'breakeven', label: 'Breakeven occupancy', better: 'down',
    why: 'The share of rent needed to pay expenses and loans. The lower it is, the more vacancy the deal survives.',
    measure: (p, m) => {
      if (m.breakevenOccupancy === null) return none('Add rent.');
      return debtKnown(m) ? { value: m.breakevenOccupancy, bar: BARS.breakevenOccupancy } : none(UNKNOWN_DEBT);
    },
    show: fmt.percent2, barText: (b) => `at most ${fmt.percent2(b)}` },
  { key: 'stressedDscr', label: 'Survives a rate rise', better: 'up', column: 'DSCR at +1 pt',
    why: 'DSCR with every loan rate 1 point higher.',
    measure: (p, m) => {
      const missing = needsDebt(m);
      if (missing) return none(missing);
      const loans = p.loans.map((l) => ({ ...l, rate: (Number(l.rate) || 0) + BARS.rateShock }));
      return { value: compute({ ...p, loans }).dscr, bar: BARS.stressedDscr };
    },
    show: fmt.ratio, barText: (b) => `at least ${fmt.ratio(b)}` },
  { key: 'rollover', label: 'Leases ending within 2 years', better: 'down', only: 'commercial',
    why: 'Their share of the rent. A lease that has already ended counts.',
    measure: (p, m, now) => {
      const rows = paying(p);
      if (!rows.length) return none('Add rent.');
      const limit = new Date(now); limit.setUTCMonth(limit.getUTCMonth() + BARS.rolloverMonths);
      const value = rentOf(rows.filter((t) => t.end && t.end <= limit)) / rentOf(rows);
      // An undated lease could only raise the share, so a fail stands without it.
      if (value <= BARS.rolloverShare && rows.some((t) => !t.end)) return none('Add every lease end date.');
      return { value, bar: BARS.rolloverShare };
    },
    show: fmt.percent, barText: (b) => `at most ${fmt.percent(b)}` },
  { key: 'leaseTerm', label: 'Average lease left', better: 'up', only: 'commercial',
    why: 'Weighted by rent. It should also outlast the first loan to come due, so there is income to refinance on.',
    measure: (p, m, now) => {
      const rows = paying(p);
      if (!rows.length) return none('Add rent.');
      if (rows.some((t) => !t.end)) return none('Add every lease end date.');
      const value = rows.reduce((s, t) => s + t.rent * Math.max(0, (t.end - now) / YEAR_MS), 0) / rentOf(rows);
      // Interest-only principal falls due at maturity whatever the amortization field says.
      const due = m.loans.filter((l) => l.hasBalloon || (l.type === 'IO' && l.amount > 0 && l.maturityYears > 0)).map((l) => l.maturityYears);
      return { value, bar: Math.max(BARS.leaseYears, due.length ? Math.min(...due) : 0) };
    },
    show: years, barText: (b) => `at least ${years(b)}` },
  { key: 'largestTenant', label: 'Largest tenant', better: 'down', only: 'commercial',
    why: 'Their share of the rent. Rows with the same tenant name count as one tenant.',
    measure: (p) => {
      const rows = paying(p);
      if (!rows.length) return none('Add rent.');
      const by = new Map();
      rows.forEach((t, i) => { const k = t.name || `row ${i}`; by.set(k, (by.get(k) || 0) + t.rent); });
      return { value: Math.max(...by.values()) / rentOf(rows), bar: BARS.largestTenant };
    },
    show: fmt.percent, barText: (b) => `at most ${fmt.percent(b)}` },
  { key: 'expenses', label: 'Expenses look real', better: 'range', only: 'multifamily',
    why: 'Expenses as a share of income. Below the range they are probably understated; above it the building is costly to run.',
    measure: (p, m) => (m.expenseRatio === null ? none('Add rent.') : { value: m.expenseRatio, bar: [BARS.expenseLow, BARS.expenseHigh] }),
    show: fmt.percent2, barText: ([lo, hi]) => `${fmt.percent(lo)} to ${fmt.percent(hi)}` },
];

function passes(better, value, bar) {
  if (better === 'range') return value >= bar[0] && value <= bar[1];
  return better === 'up' ? value >= bar : value <= bar;
}

/** The checks that apply to a deal, judged: { key, label, why, value,
 *  barValue, text, bar, pass, missing }. `m` is compute(p). pass is null when
 *  the deal lacks what the check needs, and `missing` says what. */
export function dealChecks(p, m, now = new Date()) {
  const cls = propertyClass(p);
  return CHECKS.filter((c) => !c.only || c.only === cls).map((c) => {
    const { value, bar, missing } = c.measure(p, m, now);
    const known = Number.isFinite(value);
    return { key: c.key, label: c.label, why: c.why, value: known ? value : null, barValue: known ? bar : null,
      text: known ? c.show(value) : '—', bar: known ? c.barText(bar) : '',
      pass: known ? passes(c.better, value, bar) : null, missing: known ? '' : missing || 'Not enough data.' };
  });
}

/** { passed, failed, judged } over dealChecks(); a check without data is in none. */
export function checkTally(checks) {
  const passed = checks.filter((c) => c.pass === true).length;
  const failed = checks.filter((c) => c.pass === false).length;
  return { passed, failed, judged: passed + failed };
}

// One evaluation per compute() result: Compare reads five cells from it.
const memo = new WeakMap();
const checksFor = (p, m) => { if (!memo.has(m)) memo.set(m, dealChecks(p, m)); return memo.get(m); };

/** Compare and Archive columns, in METRICS form: [label, selector, formatter, direction]. */
export const CHECK_COLUMNS = [
  ['Checks Failed', (m, p) => { const t = checkTally(checksFor(p, m)); return t.judged ? t.failed : null; }, fmt.integer, 'down'],
  ...CHECKS.filter((c) => c.column).map((c) => [c.column, (m, p) => {
    const r = checksFor(p, m).find((x) => x.key === c.key);
    return r.value === null ? null : c.columnValue ? c.columnValue(r) : r.value;
  }, c.columnValue ? fmt.percent2 : c.show, c.better]),
];
