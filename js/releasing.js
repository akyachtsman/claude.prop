// releasing.js — what it costs when a lease ends inside the 5-year hold: the
// months the space sits empty, the work a new tenant asks for and the broker's
// commission, against the deal's own cash flow each year. Pure. Beside the
// headline figures, never in them (FR-41).

import { criteria } from './criteria.js';
import { payingTenants, monthsOn } from './leases.js';
import { billedBack } from './lease-terms.js';
import { HOLD_YEARS } from './model.js';

/** The deal's own numbers where it has some, else the ones in Buying criteria:
 *  { monthsEmpty, improvementsPerSF, commission, leaseYears }. */
export const releasingTerms = (p) => ({ ...criteria().releasing, ...p.releasing });

/** `m` is compute(p). Everything is at today's rent, and falls in the year the
 *  lease ends; a lease that has already ended falls in year 1.
 *  years      [{ year, ends, tenants, lostRent, improvements, commission, need, cash, left }]
 *             `cash` is the year's cash flow after debt, `left` what remains of it
 *             `lostRent` includes what the tenant pays back of the expenses
 *  need       the total over the hold
 *  short      the years the cash flow does not cover
 *  undated    rent-paying leases with no end date, left out
 *  unsized    leases ending in the hold with no SF, so no improvements counted */
export function releasingCost(p, m, terms = releasingTerms(p), now = new Date()) {
  const rows = payingTenants(p), bills = billedBack(p);
  const ends = Array.from({ length: HOLD_YEARS + 1 }, (_, i) => monthsOn(now, 12 * i));
  const years = ends.slice(1).map((end, i) => {
    const at = rows.filter((t) => t.end && t.end <= end && (i === 0 || t.end > ends[i]));
    const sum = (of) => at.reduce((s, t) => s + of(t), 0);
    const lostRent = sum((t) => (t.rent + bills[t.row] / 12) * terms.monthsEmpty);
    const improvements = sum((t) => t.sf * terms.improvementsPerSF);
    const commission = sum((t) => t.rent * 12 * terms.leaseYears * terms.commission);
    const need = lostRent + improvements + commission;
    const cash = m.proforma.operating[i];
    return { year: i + 1, ends: end, tenants: at.map((t) => t.name || 'Unnamed tenant'), lostRent, improvements, commission, need, cash, left: cash - need };
  });
  return {
    years,
    need: years.reduce((s, y) => s + y.need, 0),
    short: years.filter((y) => y.need > 0 && y.left < 0),
    undated: rows.filter((t) => !t.end).length,
    unsized: rows.filter((t) => t.end && t.end <= ends[HOLD_YEARS] && !(t.sf > 0)).length,
  };
}
