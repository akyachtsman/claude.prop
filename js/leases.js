// leases.js — what a deal's leases say: who pays rent, when it ends, and how
// much of the building is let. Pure. The deal checks (js/checks.js) and the
// dashboard's lease figures both read these, so they can never disagree.

const YEAR_MS = 365.25 * 24 * 3600 * 1000;

/** The rent-paying rows: { row, name, rent, sf, end }, `row` the tenant's place on
 *  the deal (it stays put when another stops paying), `end` a Date or null when no
 *  usable lease end is entered. */
export function payingTenants(p) {
  return (p.tenants || []).map((t, row) => {
    const end = t.leaseExpires ? new Date(t.leaseExpires) : null;
    return { row, name: String(t.name || '').trim(), rent: Number(t.monthlyIncome) || 0, sf: Number(t.sf) || 0,
      end: end && Number.isFinite(end.getTime()) ? end : null };
  }).filter((t) => t.rent > 0);
}
export const rentOf = (rows) => rows.reduce((s, t) => s + t.rent, 0);

/** `now` plus a number of months. */
export function monthsOn(now, months) {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/** Share of the rent on leases ending by `date` (one already ended counts);
 *  null with no rent. Undated leases count as not ending. */
export function shareEndingBy(rows, date) {
  return rows.length ? rentOf(rows.filter((t) => t.end && t.end <= date)) / rentOf(rows) : null;
}

/** Years of lease left, weighted by rent; null with no rent or an undated lease. */
export function averageYearsLeft(rows, now) {
  if (!rows.length || rows.some((t) => !t.end)) return null;
  return rows.reduce((s, t) => s + t.rent * Math.max(0, (t.end - now) / YEAR_MS), 0) / rentOf(rows);
}

/** Years to the first loan that comes due with money still owed, or null. */
export function firstLoanDue(m) {
  const due = m.loans.filter((l) => l.hasBalloon).map((l) => l.maturityYears);
  return due.length ? Math.min(...due) : null;
}

/** Paying rows by the year the lease ends: [{ year, tenants, sf, rent, share, running }],
 *  rent per year; undated ones last with year null. */
export function byLeaseEnd(rows) {
  const total = rentOf(rows);
  const byYear = new Map();
  rows.forEach((t) => {
    const year = t.end ? t.end.getUTCFullYear() : null;
    byYear.set(year, [...(byYear.get(year) || []), t]);
  });
  let running = 0;
  return [...byYear.keys()].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)).map((year) => {
    const at = byYear.get(year);
    const share = rentOf(at) / total;
    running += share;
    return { year, tenants: at.map((t) => t.name || 'Unnamed tenant'), sf: at.reduce((s, t) => s + t.sf, 0), rent: rentOf(at) * 12, share, running };
  });
}

/** Everything the dashboard shows about a deal's leases. `m` is compute(p).
 *  occupancy      let SF ÷ rentable SF, or null
 *  averageYears   see averageYearsLeft
 *  within12       share of rent ending within 12 months
 *  loanDue        years to the first loan that comes due, or null
 *  beforeLoanDue  share of rent ending before then, or null
 *  undated        how many rent-paying rows have no end date
 *  years          see byLeaseEnd */
export function leaseSummary(p, m, now = new Date()) {
  const rows = payingTenants(p);
  const rentable = Number(p.info && p.info.rentableSF) || 0;
  const loanDue = firstLoanDue(m);
  return {
    occupancy: rentable > 0 && rows.length ? rows.reduce((s, t) => s + t.sf, 0) / rentable : null,
    averageYears: averageYearsLeft(rows, now),
    within12: shareEndingBy(rows, monthsOn(now, 12)),
    loanDue,
    beforeLoanDue: loanDue === null ? null : shareEndingBy(rows, monthsOn(now, Math.round(loanDue * 12))),
    undated: rows.filter((t) => !t.end).length,
    years: byLeaseEnd(rows),
  };
}
