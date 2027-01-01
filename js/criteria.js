// criteria.js — what a deal is judged against, and what a new deal starts from:
// the person's own numbers, or DEFAULTS until they set some. Pure (no DOM, no
// storage): app.js loads the saved ones from the store with setCriteria() before
// each render, and everything that judges a deal reads verdict().

import * as fmt from './format.js';

/** A minimum of 0 (or blank) is not checked, nor is `cashToInvest`, which a deal's
 *  cash is held against (js/cash.js) outside the verdict. `loan` is Loan 1 of a new deal and
 *  `assumptions` its assumptions; `releasing` is what a lease ending costs, on
 *  any deal without its own numbers (js/releasing.js). The Target CAP/DSCR controls are not here:
 *  they move the offer, they are not a bar. */
export const DEFAULTS = {
  minCap: 0.08, minDscr: 1.25, minCashOnCash: 0, minIrr: 0, cashToInvest: 0,
  loan: { ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0 },
  assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
  releasing: { monthsEmpty: 6, improvementsPerSF: 20, commission: 0.06, leaseYears: 5 },
};

// Saved values over the defaults, taking only known keys that hold a number.
function merged(base, over) {
  return Object.fromEntries(Object.entries(base).map(([k, d]) => {
    const v = over && over[k];
    return [k, typeof d === 'object' ? merged(d, v) : Number.isFinite(v) ? v : d];
  }));
}

let current = DEFAULTS;
/** Use these saved criteria from now on (null: the defaults). */
export function setCriteria(saved) { current = criteriaIn(saved); }
/** The criteria in these saved settings, the defaults where there are none. */
export const criteriaIn = (saved) => merged(DEFAULTS, saved);
export const criteria = () => current;

// The checks a verdict is made of: a compute() metric against a criterion.
const TESTS = [
  { key: 'cap', min: 'minCap', label: 'CAP', format: fmt.percent2 },
  { key: 'dscr', min: 'minDscr', label: 'DSCR', format: fmt.ratio, debt: true },
  { key: 'cashOnCash', min: 'minCashOnCash', label: 'Cash on cash', format: fmt.percent2, debt: true },
  { key: 'irr', min: 'minIrr', label: 'IRR', format: fmt.percent2, debt: true },
];

/** What a figure that needs the loan payments says while compute()'s `debtKnown` is false. */
export const UNKNOWN_DEBT = 'A loan is missing its type or years.';
/** And a return on cash, when the loans leave none to put in. */
export const NO_CASH_IN = 'The loans cover the whole cost, so there is no cash to earn a return on.';

/** One metric against its minimum: true, false, or null when there is no minimum
 *  or the deal has no such number yet. */
export function meets(m, key) {
  const min = current[TESTS.find((t) => t.key === key).min];
  return min > 0 && Number.isFinite(m[key]) ? m[key] >= min : null;
}

/** "min 8.00%", or '' when that metric has no minimum. */
export function minText(key) {
  const t = TESTS.find((x) => x.key === key);
  return current[t.min] > 0 ? `min ${t.format(current[t.min])}` : '';
}

/** The whole deal: { pass, word, reason }. pass is true when every minimum that
 *  can be judged is met, false when any is missed, null when none can be judged, or when a
 *  minimum has no number because of the loans (waiting(), below). `reason` names each miss
 *  ("CAP 5.13%, needs 8.00%"), or what is missing. */
export function verdict(m) {
  const judged = TESTS.map((t) => ({ t, ok: meets(m, t.key) })).filter((x) => x.ok !== null);
  const missed = judged.filter((x) => !x.ok);
  const waits = missed.length ? '' : waiting(m);
  const pass = judged.length && !waits ? !missed.length : null;
  return {
    pass,
    word: pass === null ? 'No verdict' : pass ? 'Meets criteria' : 'Below criteria',
    reason: waits || missed.map(({ t }) => `${t.label} ${t.format(m[t.key])}, needs ${t.format(current[t.min])}`).join(' · '),
  };
}

/** Why the loans keep a minimum that is set from being judged; '' when they do not. */
export function waiting(m) {
  const unjudged = TESTS.filter((t) => t.debt && current[t.min] > 0 && !Number.isFinite(m[t.key])).map((t) => t.key);
  if (unjudged.length && m.debtKnown === false) return UNKNOWN_DEBT;
  return m.allInCost <= 0 && m.annualDebt > 0 && unjudged.some((k) => k !== 'dscr') ? NO_CASH_IN : '';
}

/** A new deal on the person's usual loan and assumptions. Mutates and returns `p`. */
export function applyDefaults(p) {
  Object.assign(p.loans[0], current.loan);
  Object.assign(p.assumptions, current.assumptions);
  return p;
}
