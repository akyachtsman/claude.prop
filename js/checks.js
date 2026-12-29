// checks.js — the deal checks: pass-or-fail rules beside the headline KPIs, in
// groups: the deal's own numbers, today's rates (js/markets.js conditions), that
// market's figures once a market is chosen for the deal, and what is around its
// address once that has been looked up (js/around.js). Pure:
// no DOM, no storage. The dashboard's Deal checks dialog lists all that apply;
// Compare and Archive add the ones with a `column`, plus the share that passed.
//
// They never change a KPI, the buying criteria (js/criteria.js) or the verdict.

import * as fmt from './format.js';
import { compute } from './model.js';
import { payingTenants as paying, rentOf, shareEndingBy, averageYearsLeft, firstLoanDue, monthsOn } from './leases.js';
import { CHECK_RING, aboutPeople, aroundOf, livesOnNeighbours, peopleWords } from './around.js';
import { MARKET_BARS, loanCost, marketData, marketOf, todaysLoan } from './markets.js';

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
  cashSpread: 0.03,         // cash on cash over the 10-year Treasury, at least
  refiShock: 0.01,          // added to today's loan rate for the refinance check
  refiDscr: 1.25,           // the DSCR a new lender would want
  repairsPerUnit: 250,      // apartment maintenance a unit a year, at least
  rentHigh: 1.05,           // in-place rent against the market's, at most…
  rentRoom: 0.85,           // …and below this there is room to raise it
  costBand: 0.20,           // tax and insurance within this share of the market's
  homeRentBand: 0.10,       // a home's rent within this share of the market's
  buyersMonths: 5,          // months of homes for sale that favour a buyer, at least
  peopleNearby: 25000,      // living within CHECK_RING miles of a shop, at least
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

const ADD_RATE = "Add today's rates on the Markets page.";
const ADD_FIGURE = 'Add this figure to the market.';
const isKnown = (v) => Number.isFinite(v);
const expense = (p, key) => Number((p.expenses.find((e) => e.key === key) || {}).amount) || 0;
const units = (p) => Number(p.info.units) || 0;
const unitsRented = (p) => p.info.unitsRented ?? null;   // 0 is a known, empty building
const ADD_RENTED = 'Add the number of units rented (Details).';
// The space that pays rent; null until every tenant in it has its SF, because a
// missing one would inflate the rent per SF and understate what is leased.
function tenantSF(p) {
  const rows = paying(p);
  return rows.length && rows.every((t) => t.sf > 0) ? rows.reduce((s, t) => s + t.sf, 0) : null;
}
const isApartments = (p) => propertyClass(p) === 'multifamily';
// Price a unit for apartments, a square foot for everything else.
function unitPrice(p, m) {
  if (!isApartments(p)) return m.priceSF ? { value: m.priceSF } : none('Add the offer price and rentable SF.');
  return units(p) > 0 && Number(p.offer.offerPrice) > 0 ? { value: p.offer.offerPrice / units(p) } : none('Add the offer price and the number of units (Details).');
}
const perUnit = (v) => (v >= 1000 ? fmt.money(v) : fmt.moneyCents(v));

// Each check: key, label, why (one line for the dialog), and
//   measure(p, m, now, { c, k }) → { value, bar, missing? }  value null = can't
//            be judged; c = today's conditions, k = the deal's market
//   group    absent = the deal's own numbers; 'rates' = today's conditions;
//            'market' = needs a market, and is left out until the deal has one
//   better   'up' = at least the bar, 'down' = at most it, 'range' = within it
//   show     the value as text; barText(bar, value), the bar as text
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
      const value = shareEndingBy(rows, monthsOn(now, BARS.rolloverMonths));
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
      const value = averageYearsLeft(rows, now);
      return { value, bar: Math.max(BARS.leaseYears, firstLoanDue(m) || 0) };
    },
    show: years, barText: (b) => `at least ${years(b)}` },
  { key: 'largestTenant', label: 'Largest tenant', better: 'down', only: 'commercial',
    why: 'Their share of the rent. Rows with the same tenant name count as one tenant.',
    measure: (p) => {
      const rows = paying(p);
      if (!rows.length) return none('Add rent.');
      const by = new Map();
      rows.forEach((t, i) => { const k = t.name.toLowerCase() || `row ${i}`; by.set(k, (by.get(k) || 0) + t.rent); });
      return { value: Math.max(...by.values()) / rentOf(rows), bar: BARS.largestTenant };
    },
    show: fmt.percent, barText: (b) => `at most ${fmt.percent(b)}` },
  { key: 'expenses', label: 'Expenses look real', better: 'range', only: 'multifamily',
    why: 'Expenses as a share of income. Below the range they are probably understated; above it the building is costly to run.',
    measure: (p, m) => (m.expenseRatio === null ? none('Add rent.') : { value: m.expenseRatio, bar: [BARS.expenseLow, BARS.expenseHigh] }),
    show: fmt.percent2, barText: ([lo, hi]) => `${fmt.percent(lo)} to ${fmt.percent(hi)}` },
  { key: 'repairs', label: 'Repairs are budgeted', better: 'up', only: 'multifamily',
    why: 'The Maintenance expense a unit a year. A smaller budget usually means repairs were put off.',
    measure: (p) => (units(p) > 0 ? { value: expense(p, 'maintenance') / units(p), bar: BARS.repairsPerUnit } : none('Add the number of units (Details).')),
    show: (v) => `${fmt.money(v)} a unit`, barText: (b) => `at least ${fmt.money(b)}` },

  { key: 'capSpread', group: 'rates', label: 'Pays more than Treasuries', better: 'up',
    why: 'CAP against the 10-year Treasury plus 2 points, the least that pays for taking property risk.',
    measure: (p, m, now, { c }) => {
      if (!(m.totalRent > 0) || m.cap === null) return none('Add rent.');
      return isKnown(c.treasury10) ? { value: m.cap, bar: c.treasury10 + MARKET_BARS.yieldSpread } : none(ADD_RATE);
    },
    show: (v) => `CAP ${fmt.percent2(v)}`, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'cashSpread', group: 'rates', label: 'Your cash beats Treasuries', better: 'up',
    why: 'Cash on cash against the 10-year Treasury plus 3 points, because your cash takes the first loss.',
    measure: (p, m, now, { c }) => {
      if (!(m.totalRent > 0) || m.cashOnCash === null || !(m.allInCost > 0)) return none('Add rent and your cash in.');
      if (!debtKnown(m)) return none(UNKNOWN_DEBT);
      return isKnown(c.treasury10) ? { value: m.cashOnCash, bar: c.treasury10 + BARS.cashSpread } : none(ADD_RATE);
    },
    show: fmt.percent2, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'refinance', group: 'rates', label: 'Can be refinanced', better: 'up',
    why: "The loan today's income supports at 1.25 DSCR and 1 point over today's rate, against what falls due before the loans are paid off. With two due dates, the harder one counts.",
    measure: (p, m, now, { c }) => {
      const missing = needsDebt(m);
      if (missing) return none(missing);
      const dates = m.loans.filter((l) => l.balloon > 0).map((l) => l.maturityYears);
      if (!dates.length) return none('No loan falls due early.');
      const today = todaysLoan(propertyClass(p), c);
      if (!isKnown(today.rate)) return none(ADD_RATE);
      // On each date, everything that has come due by then is on new loans, and a
      // loan still running takes its payments out of the income first.
      const cost = loanCost({ ...today, rate: today.rate + BARS.refiShock });
      const on = dates.map((at) => {
        const isDue = (l) => l.balloon > 0 && l.maturityYears <= at;
        const paidOff = (l) => l.type === 'CONV' && Number(l.termYears) <= at;
        const staying = m.loans.reduce((s, l) => s + (isDue(l) || paidOff(l) ? 0 : (l.payment || 0) * 12), 0);
        return {
          value: Math.max(0, (m.noiLessCollection / BARS.refiDscr - staying) / cost),
          bar: m.loans.reduce((s, l) => s + (isDue(l) ? l.balloon : 0), 0),
        };
      });
      return on.reduce((worst, r) => (r.value - r.bar < worst.value - worst.bar ? r : worst));
    },
    show: (v) => `supports ${fmt.money(v)}`,
    barText: (b, v) => `at least the ${fmt.money(b)} due${v < b ? ` (${fmt.money(b - v)} short)` : ''}` },

  { key: 'marketCap', group: 'market', label: 'CAP beats the market', better: 'up', column: 'CAP − Market',
    why: 'Below the market cap rate you are paying more than others do for the same income.',
    columnValue: (r) => r.value - r.barValue,
    measure: (p, m, now, { k }) => {
      if (!(m.totalRent > 0) || m.cap === null) return none('Add rent.');
      return isKnown(k.capRate) ? { value: m.cap, bar: k.capRate } : none(ADD_FIGURE);
    },
    show: (v) => `CAP ${fmt.percent2(v)}`, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'marketPrice', group: 'market', label: 'Price is in line', better: 'down',
    why: 'Price a square foot, or a unit for apartments, against what is typical.',
    measure: (p, m, now, { k }) => (isKnown(k.price) ? { ...unitPrice(p, m), bar: k.price } : none(ADD_FIGURE)),
    show: perUnit, barText: (b) => `at most ${perUnit(b)}` },
  { key: 'buildCost', group: 'market', label: 'Cheaper than building', better: 'down',
    why: 'At 80% of the cost to build or less, nobody can profitably build a competitor next door.',
    measure: (p, m, now, { k }) => (isKnown(k.buildCost) ? { ...unitPrice(p, m), bar: k.buildCost * MARKET_BARS.priceToBuild } : none(ADD_FIGURE)),
    show: perUnit, barText: (b) => `at most ${perUnit(b)}` },
  { key: 'marketRent', group: 'market', label: 'Rents will hold', better: 'down', only: ['commercial', 'multifamily'],
    why: 'Rent in place against market rent. Above it, rent is likely to fall when leases end.',
    measure: (p, m, now, { k }) => {
      if (!(k.rent > 0)) return none(ADD_FIGURE);
      if (!(m.totalRent > 0)) return none('Add rent.');
      // Only space that pays rent counts: vacant units would pass off as cheap rent.
      // Without the rented count, rent over the bar across every unit is a sure fail.
      const apartments = isApartments(p);
      const per = apartments ? unitsRented(p) || units(p) : tenantSF(p);
      if (!(per > 0)) return none(apartments ? ADD_RENTED : "Add each tenant's SF.");
      const value = m.totalMonthlyRent / per / k.rent;
      return apartments && !unitsRented(p) && value <= BARS.rentHigh ? none(ADD_RENTED) : { value, bar: BARS.rentHigh };
    },
    show: (v) => `${fmt.percent(v)} of market rent`,
    barText: (b, v) => `at most ${fmt.percent(b)}${v < BARS.rentRoom ? ' (room to raise)' : ''}` },
  { key: 'occupancy', group: 'market', label: 'As full as the market', better: 'up', only: ['commercial', 'multifamily'],
    why: 'The share of the building that pays rent. Emptier than its market points to a problem with the building.',
    measure: (p, m, now, { k }) => {
      if (!isKnown(k.vacancy)) return none(ADD_FIGURE);
      const apartments = isApartments(p);
      const leased = apartments ? unitsRented(p) : tenantSF(p), total = apartments ? units(p) : Number(p.info.rentableSF) || 0;
      if (leased !== null && total > 0) return { value: Math.min(1, leased / total), bar: 1 - k.vacancy };
      return none(apartments ? 'Add the units, and how many are rented (Details).' : "Add rentable SF and each tenant's SF.");
    },
    show: (v) => `${fmt.percent2(v)} leased`, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'vacancyBudget', group: 'market', label: 'Vacancy is budgeted', better: 'up',
    why: "The deal's collection loss against the market's vacancy.",
    measure: (p, m, now, { k }) => (isKnown(k.vacancy) ? { value: Number(p.assumptions.collectionLoss) || 0, bar: k.vacancy } : none(ADD_FIGURE)),
    show: fmt.percent2, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'growthAssumed', group: 'market', label: 'Growth is realistic', better: 'down',
    why: "The deal's yearly cashflow growth against how fast rents are rising here.",
    measure: (p, m, now, { k }) => (isKnown(k.rentGrowth) ? { value: Number(p.assumptions.cashflowAppr) || 0, bar: k.rentGrowth } : none(ADD_FIGURE)),
    show: fmt.percent2, barText: (b) => `at most ${fmt.percent2(b)}` },
  { key: 'marketCosts', group: 'market', label: 'Tax and insurance look right', better: 'range',
    why: 'Property tax plus insurance as a share of the price, against what is typical here. Tax is usually reset to the new price after a sale.',
    measure: (p, m, now, { k }) => {
      if (!isKnown(k.taxRate) || !isKnown(k.insuranceRate)) return none(ADD_FIGURE);
      const tax = expense(p, 'taxes'), insurance = expense(p, 'insurance'), price = Number(p.offer.offerPrice) || 0;
      if (!(tax > 0 && insurance > 0 && price > 0)) return none('Add the price, tax and insurance.');
      const usual = k.taxRate + k.insuranceRate;
      return { value: (tax + insurance) / price, bar: [usual * (1 - BARS.costBand), usual * (1 + BARS.costBand)] };
    },
    show: fmt.percent2, barText: ([lo, hi]) => `${fmt.percent2(lo)} to ${fmt.percent2(hi)}` },
  { key: 'homeYield', group: 'market', label: 'Rent for the price', better: 'up', only: 'residential',
    why: "A year of rent as a share of the price, against the market's typical home.",
    measure: (p, m, now, { k }) => {
      const price = Number(p.offer.offerPrice) || 0;
      if (!(k.rent > 0 && k.homePrice > 0)) return none(ADD_FIGURE);
      return m.totalRent > 0 && price > 0 ? { value: m.totalRent / price, bar: (k.rent * 12) / k.homePrice } : none('Add rent and the price.');
    },
    show: fmt.percent2, barText: (b) => `at least ${fmt.percent2(b)}` },
  { key: 'homeRent', group: 'market', label: 'Rent is believable', better: 'range', only: 'residential',
    why: 'Rent far from the market is either at risk or a guess.',
    measure: (p, m, now, { k }) => {
      if (!(k.rent > 0)) return none(ADD_FIGURE);
      return m.totalRent > 0 ? { value: m.totalMonthlyRent / k.rent, bar: [1 - BARS.homeRentBand, 1 + BARS.homeRentBand] } : none('Add rent.');
    },
    show: (v) => `${fmt.percent(v)} of market rent`, barText: ([lo, hi]) => `${fmt.percent(lo)} to ${fmt.percent(hi)}` },
  { key: 'buyersMarket', group: 'market', label: 'Buyers have leverage', better: 'up', only: 'residential',
    why: 'Months of homes for sale at the current pace. With 5 or more, sellers negotiate.',
    measure: (p, m, now, { k }) => (isKnown(k.monthsSupply) ? { value: k.monthsSupply, bar: BARS.buyersMonths } : none(ADD_FIGURE)),
    show: (v) => `${v.toFixed(1)} months`, barText: (b) => `at least ${b}` },
  { key: 'floodZone', group: 'address', label: 'Flood zone', better: 'down',
    why: "FEMA's flood map. In a high-risk zone a federally backed lender requires flood insurance: put it in the expenses. The spot is estimated along the street: near the edge of a zone, look at the map itself.",
    measure: (p) => {
      const { flood } = aroundOf(p);
      if (!flood) return none('Look up the address again.');
      return flood.kind === 'unknown' ? none('FEMA has not worked out the risk here.') : { value: flood.kind === 'high' ? 1 : 0, bar: 0 };
    },
    show: (v) => (v ? 'High risk' : 'Not high risk'), barText: (b, v) => (v ? 'a zone that is not high risk' : '') },
  { key: 'peopleNearby', group: 'address', label: 'Enough people nearby', better: 'up', when: livesOnNeighbours,
    why: `People living within ${CHECK_RING} miles, from the 2020 Census. A shop lives on who is nearby.`,
    // the rounded count, so what is judged is what is shown
    measure: (p) => { const { people } = aroundOf(p); return people ? { value: aboutPeople(people[CHECK_RING]), bar: BARS.peopleNearby } : none('Look up the address again.'); },
    show: peopleWords, barText: (b) => `at least ${fmt.integer(b)}` },
];

// The hair of tolerance keeps a value typed at the bar itself (0.0704 against
// 0.0504 + 0.02) from failing on floating-point noise.
const HAIR = 1e-9;
function passes(better, value, bar) {
  if (better === 'range') return value >= bar[0] - HAIR && value <= bar[1] + HAIR;
  return better === 'up' ? value >= bar - HAIR : value <= bar + HAIR;
}

const applies = (c, p, cls, market) => (!c.only || [].concat(c.only).includes(cls)) && (!c.when || c.when(p))
  && (c.group !== 'market' || market) && (c.group !== 'address' || aroundOf(p));

/** The checks that apply to a deal, judged: { key, group, label, why, value,
 *  barValue, text, bar, pass, missing }. `m` is compute(p). pass is null when
 *  the deal lacks what the check needs, and `missing` says what. */
export function dealChecks(p, m, now = new Date()) {
  const cls = propertyClass(p), k = marketOf(p), c = marketData().conditions;
  return CHECKS.filter((x) => applies(x, p, cls, k)).map((x) => {
    const { value, bar, missing } = x.measure(p, m, now, { c, k });
    const known = Number.isFinite(value);
    return { key: x.key, group: x.group || 'deal', label: x.label, why: x.why, value: known ? value : null, barValue: known ? bar : null,
      text: known ? x.show(value) : '—', bar: known ? x.barText(bar, value) : '',
      pass: known ? passes(x.better, value, bar) : null, missing: known ? '' : missing || 'Not enough data.' };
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
  // A share, not a count: a deal with a market is held to more checks than one without.
  ['Checks Passed', (m, p) => { const t = checkTally(checksFor(p, m)); return t.judged ? t.passed / t.judged : null; }, fmt.percent, 'up'],
  ...CHECKS.filter((c) => c.column).map((c) => [c.column, (m, p) => {
    const r = checksFor(p, m).find((x) => x.key === c.key);
    return !r || r.value === null ? null : c.columnValue ? c.columnValue(r) : r.value;
  }, c.columnValue ? fmt.percent2 : c.show, c.better]),
];
