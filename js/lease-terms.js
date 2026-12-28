// lease-terms.js — what a lease says beyond its rent: its own yearly increase,
// and whether the tenant pays its share of the building's taxes, insurance and
// upkeep. Pure (no DOM, no storage, no imports): compute() reads it.
//
// Kept on the tenant, each absent until typed in, and a deal without any computes
// exactly as before:
//   increase   yearly, as a ratio; 0 is a flat rent, absent follows the deal's rate
//   pays       'share' when the tenant pays its share, absent when the owner pays
//   billCap    the most that can be billed to it in a year, absent for no cap

/** The expenses a tenant can be billed for. The rest (management, utilities,
 *  misc, lines the owner added) stay the owner's. */
const BILLABLE = ['taxes', 'insurance', 'cam', 'hoa', 'maintenance', 'landscaping', 'cleaning'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const known = (v) => typeof v === 'number' && Number.isFinite(v);

/** Whether the tenant pays its share; one that pays no rent is billed nothing. */
export const paysShare = (t) => t.pays === 'share' && num(t.monthlyIncome) > 0;
export const hasOwnIncrease = (t) => known(t.increase);
/** Whether any lease on the deal has terms of its own. */
export const hasLeaseTerms = (p) => (p.tenants || []).some((t) => hasOwnIncrease(t) || t.pays === 'share');

/** A year's bill to each tenant, in order: its share by SF of what the building
 *  spends on the billable expenses counted in NOI, up to its cap. A tenant with
 *  no SF has no share. `grown` is how much those expenses have grown since today. */
export function billedBack(p, grown = 1) {
  const tenants = p.tenants || [];
  const shared = (p.expenses || []).reduce((s, e) => s + (e.included && BILLABLE.includes(e.key) ? num(e.amount) : 0), 0);
  const size = Math.max(num(p.info && p.info.rentableSF), tenants.reduce((s, t) => s + num(t.sf), 0));
  return tenants.map((t) => {
    if (!paysShare(t) || !(num(t.sf) > 0)) return 0;
    const bill = shared * grown * (num(t.sf) / size);
    return t.billCap > 0 ? Math.min(bill, t.billCap) : bill;
  });
}

/** What the leases' own terms add to year `t` (1 is today) over growing everything
 *  at the deal's one rate: rents at their own increase, and bills held at a cap
 *  that stays the same every year. Below 0 when they grow slower; 0 with none typed. */
export function ownGrowth(p, t, rate) {
  const grown = (1 + rate) ** (t - 1), total = (bills) => bills.reduce((s, v) => s + v, 0);
  const rents = (p.tenants || []).filter(hasOwnIncrease)
    .reduce((s, x) => s + num(x.monthlyIncome) * 12 * ((1 + x.increase) ** (t - 1) - grown), 0);
  return rents + total(billedBack(p, grown)) - total(billedBack(p)) * grown;
}
