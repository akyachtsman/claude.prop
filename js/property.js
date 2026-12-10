// property.js — the shape of a property record, in one place. Pure (no DOM, no
// storage), so the app's "+ Add property", the LoopNet import (js/importparse.js)
// and the Loan 2 backfill all build the same record, and Node tests can import it.
//
// The import-listing Edge Function (supabase/functions/import-listing) still
// carries its own copy of this shape: it runs on Deno, server side, and changing
// it means a redeploy, so it is kept in step by hand.

/** The second financing slot every property carries: 0% LTV, so it adds $0 of
 *  debt and changes no KPI until it is filled in (S33; S5 holds). */
export function emptyLoan2() {
  return { ltv: 0, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' };
}

/** A new property: every field present and empty, Loan 1 at the default terms,
 *  Loan 2 empty, four blank tenant rows and the nine expense rows (tax and
 *  insurance on their "use default" estimate). `info` and `offer` are merged
 *  over the empty ones; `insurance` and `taxes` are those two rows' amounts. */
export function newProperty({ id, name = 'New property', info = {}, offer = {}, insurance = 0, taxes = 0, photos = [] } = {}) {
  return {
    id, schemaVersion: 1, name, archived: false,
    info: {
      propertyType: 'Commercial', askingPrice: 0, rentableSF: 0, lotSize: '', yearBuilt: '', zoning: '',
      hvacAge: '', roofAge: '', parking: '', ceilingHeight: '', appraisedValue: 0, apn: '', bedrooms: '',
      baths: '', subtype: '', broker: '', source: '', photosLink: '', description: '',
      ...info,
    },
    targets: { desiredCap: 0, desiredDscr: 0 },   // empty: the pills check the fixed benchmark
    offer: { offerPrice: 0, fees: 0, improvements: 0, ...offer },
    locked: false,   // dashboard-wide edit lock — see js/views/dashboard.js paintDashLock()
    loans: [{ ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'CONV' }, emptyLoan2()],
    tenants: Array.from({ length: 4 }, () => ({ name: '', sf: 0, monthlyIncome: 0, leaseExpires: '', leaseOptions: '' })),
    expenses: [
      { key: 'insurance', label: 'Insurance', amount: insurance, included: true, estimated: true, useDefault: true },
      { key: 'taxes', label: 'Property taxes', amount: taxes, included: true, estimated: true, useDefault: true },
      { key: 'cam', label: 'CAM', amount: 0, included: false, estimated: false },
      { key: 'hoa', label: 'HOA', amount: 0, included: false, estimated: false },
      { key: 'utilities', label: 'Utilities', amount: 0, included: true, estimated: false },
      { key: 'management', label: 'Management', amount: 0, included: true, estimated: false },
      { key: 'maintenance', label: 'Maintenance', amount: 0, included: true, estimated: false },
      { key: 'landscaping', label: 'Landscaping', amount: 0, included: true, estimated: false },
      { key: 'cleaning', label: 'Cleaning', amount: 0, included: false, estimated: false },
    ],
    assumptions: { minOppCostEquity: 0.15, taxRate: 0.28, collectionLoss: 0.05, cashflowAppr: 0.02, capitalAppr: 0.02 },
    media: { photos },   // image URLs shown in the Photos gallery
  };
}

/** Every property gets a Loan 2 slot (S33), a secondary financing option edited
 *  beside Loan 1 in the Offer & Debt Service card (the reference workbook's
 *  Finance Amount 1/2 columns). A deal saved with only one loan (the sample,
 *  older or imported properties) gets emptyLoan2() appended, which is a no-op on
 *  every KPI, so S5 fidelity is unaffected. Mutates `p`. */
export function normalizeLoans(p) {
  if (!Array.isArray(p.loans)) p.loans = [];
  while (p.loans.length < 2) p.loans.push(emptyLoan2());
}

// Active vs. archived. `archived: true` hides a property from the Properties
// list, Compare and the dashboard switcher; it lives on only in the Archive view
// until restored. Absent or false = active (the fixtures carry no flag).
export const isActive = (p) => !p.archived;
export const isArchived = (p) => !!p.archived;
