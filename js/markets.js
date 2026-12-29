// markets.js — the market screen: which markets deserve a look under today's
// conditions. A market is a place plus a property type ("Reno industrial") with
// figures typed in from public reports; the conditions are one shared record of
// today's rates and national averages. Pure: no DOM, no storage.
//
// Rules M1–M11 each pass, fail, or wait for a number. A market is worth a look
// when it pays enough today (the yield test) or its rents are set to grow (the
// growth test). The deal checks that use a market are in js/checks.js.

import * as fmt from './format.js';
import { loanPayment } from './model.js';

export const MARKET_TYPES = ['Multifamily', 'Residential', 'Retail', 'Office', 'Industrial'];

/** Every threshold, in one place. */
export const MARKET_BARS = {
  yieldSpread: 0.02,       // M1 cap rate over the 10-year Treasury, at least
  growthNeeded: 4,         // of M3–M7, for the growth test
  rentToIncome: 0.30,      // M8 a year's rent as a share of income, at most
  ownToRent: 1.25,         // M9 the mortgage payment over the rent, at least
  homeLoanShare: 0.80,     // M9 share of the home price borrowed
  carryingCost: 0.02,      // M10 property tax + insurance as a share of value, at most
  priceToBuild: 0.80,      // M11 price against the cost to build, at most
  cautionsAllowed: 1,      // of M8–M11 that may fail and still leave a Look
  staleDays: 30,           // conditions older than this are flagged
};

/** Today's rates and national averages, as typed. The starting figures are
 *  dated and sourced (specs/property-dashboard/spec.md, FR-31); an average with
 *  no published figure starts empty, and its rule waits for one. */
export const DEFAULT_CONDITIONS = {
  asOf: '2026-12-25',
  treasury10: 0.0504,
  commercialLoan: 0.0669,    // the low end of 10-year bank quotes
  apartmentLoan: 0.0676,     // the low end of 10-year, 30-year-amortization quotes
  mortgage30: 0.0721,
  inflation: 0.037,
  usPopGrowth: 0.0015,
  usJobGrowth: 0.005,
  national: {
    Multifamily: { capRate: 0.0704, rentGrowth: 0.014, vacancy: 0.079, supply: 0.036 },
    Residential: { capRate: null, rentGrowth: 0.014, vacancy: 0.076, supply: null },
    Retail: { capRate: 0.0631, rentGrowth: 0.02, vacancy: 0.059, supply: 0.003 },
    Office: { capRate: 0.0713, rentGrowth: 0.031, vacancy: 0.198, supply: 0.004 },
    Industrial: { capRate: 0.0666, rentGrowth: 0.028, vacancy: 0.068, supply: 0.018 },
  },
};

// The signed-in user's conditions and markets, set by app.js from the saved
// settings on every route (as js/criteria.js is), so the deal checks and Compare
// read them without each caller passing them along.
const EMPTY = { conditions: DEFAULT_CONDITIONS, markets: [] };
let data = EMPTY;
/** Load the saved { conditions, markets }; null or a missing part = the defaults. */
export function setMarketData(saved) {
  const { conditions = {}, markets = [] } = saved || {};
  const national = Object.fromEntries(MARKET_TYPES.map((t) => [t, { ...DEFAULT_CONDITIONS.national[t], ...((conditions.national || {})[t]) }]));
  data = { conditions: { ...DEFAULT_CONDITIONS, ...conditions, national }, markets };
}
export const marketData = () => data;

// Equal whatever order the keys are in: the database does not keep it.
const inOrder = (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
/** Whether two saved records (a market, the conditions) hold the same thing. */
export const sameRecord = (a, b) => JSON.stringify(a, inOrder) === JSON.stringify(b, inOrder);

// The market type a deal's own Type text names, or null for a general commercial one.
function marketTypeOf(text) {
  const t = String(text || '');
  if (/multi-?\s?family|apartment/i.test(t)) return 'Multifamily';
  if (/residential|single-?\s?family/i.test(t)) return 'Residential';
  if (/retail/i.test(t)) return 'Retail';
  if (/office/i.test(t)) return 'Office';
  if (/industrial|warehouse|flex/i.test(t)) return 'Industrial';
  return null;
}
/** Whether a deal of this Type can be held against this market. A deal typed only
 *  "Commercial" fits any commercial market. */
export function typeFits(dealType, market) {
  const t = marketTypeOf(dealType);
  return t ? t === market.type : !isHousing(market.type);
}
/** The market a deal is linked to; null with none, a deleted one, or one of
 *  another property type. */
export function marketOf(p) {
  const k = data.markets.find((x) => x.id === p.marketId);
  return k && typeFits(p.info && p.info.propertyType, k) ? k : null;
}

const isHousing = (type) => type === 'Multifamily' || type === 'Residential';
const known = (...v) => v.every((x) => Number.isFinite(x));

/** The loan a buyer would get today: { rate, years }. `type` is a market's type
 *  or js/checks.js propertyClass(). */
export function todaysLoan(type, c) {
  const t = String(type).toLowerCase();
  if (t === 'residential') return { rate: c.mortgage30, years: 30 };
  if (t === 'multifamily') return { rate: c.apartmentLoan, years: 30 };
  return { rate: c.commercialLoan, years: 25 };
}
/** A year of payments on that loan as a share of the amount borrowed; null when
 *  the rate is not entered. */
export function loanCost({ rate, years }) {
  return known(rate) ? loanPayment({ amount: 1, rate, termYears: years, type: 'CONV' }) * 12 : null;
}

/** The cap rate that passes the yield test today for a property type: enough over
 *  the Treasury, and enough to cover the loan. null while a rate is missing. */
export function neededCap(type, c) {
  const cost = loanCost(todaysLoan(type, c));
  return known(c.treasury10, cost) ? Math.max(c.treasury10 + MARKET_BARS.yieldSpread, cost) : null;
}

/** The day the rates are from: the weekly run dates them itself (`ratesAsOf`,
 *  .github/scripts/rates-sql.mjs); saving the form drops that, and `asOf` covers all. */
export const ratesDate = (c) => c.ratesAsOf || c.asOf;

/** Whole days since the conditions were entered, and whether that is too long. */
export function conditionsAge(c, now = new Date()) {
  const days = Math.floor((now - new Date(c.asOf)) / 86400000);
  return { days, stale: !(days <= MARKET_BARS.staleDays) };
}

// What prices and rents are quoted per.
const priceUnit = (type) => (type === 'Multifamily' ? 'unit' : 'SF');
const rentUnit = (type) => (type === 'Multifamily' ? 'unit' : type === 'Residential' ? 'home' : 'SF');

/** What a market asks for, in form order: [key, label (or label(type)), kind,
 *  types it applies to (absent = all)]. Percent figures are stored as decimals. */
export const MARKET_FIELDS = [
  ['capRate', 'Cap rate', 'pct'],
  ['rentGrowth', 'Rent growth, last 12 months', 'pct'],
  ['vacancy', 'Vacancy', 'pct'],
  ['supply', 'Under construction, of total', 'pct'],
  ['popGrowth', 'Population growth, yearly', 'pct'],
  ['jobGrowth', 'Job growth, yearly', 'pct'],
  ['taxRate', 'Property tax, share of value', 'pct'],
  ['insuranceRate', 'Insurance, share of value', 'pct'],
  ['price', (t) => `Typical price per ${priceUnit(t)}`, 'money'],
  ['buildCost', (t) => `Cost to build per ${priceUnit(t)}`, 'money'],
  ['rent', (t) => `Typical monthly rent per ${rentUnit(t)}`, 'money'],
  ['income', 'Median household income', 'money', ['Multifamily', 'Residential']],
  ['homePrice', 'Median home price', 'money', ['Multifamily', 'Residential']],
  ['monthsSupply', 'Months of homes for sale', 'num', ['Residential']],
];
/** The conditions form: [path in the conditions, label], all percentages. */
export const RATE_FIELDS = [
  ['treasury10', '10-year Treasury'], ['commercialLoan', 'Commercial loan'], ['apartmentLoan', 'Apartment loan'],
  ['mortgage30', '30-year mortgage'], ['inflation', 'Inflation'], ['usPopGrowth', 'US population growth'], ['usJobGrowth', 'US job growth'],
];
export const NATIONAL_FIELDS = [['capRate', 'Cap rate'], ['rentGrowth', 'Rent growth'], ['vacancy', 'Vacancy'], ['supply', 'Under construction']];

/** A type's own fields: [{ key, label, kind }]. */
export const fieldsFor = (type) => MARKET_FIELDS.filter(([, , , only]) => !only || only.includes(type))
  .map(([key, label, kind]) => ({ key, kind, label: typeof label === 'function' ? label(type) : label }));

/** A new market: every figure empty (null), never zero, so nothing is judged
 *  on a number nobody entered. */
export function newMarket({ id, name = '', type = 'Multifamily', ...figures }) {
  return { id, name, type, vacancyRising: false, ...Object.fromEntries(MARKET_FIELDS.map(([k]) => [k, null])), ...figures };
}

const p2 = fmt.percent2;
const natl = (k, c) => (c.national[k.type] || {});

// Each rule: group ('yield' | 'growth' | 'caution'), `only` the types it covers,
// `national` the average it is held against, if any, `why`, and test(k, c) → { pass, text } or null while a figure is missing.
export const MARKET_RULES = [
  { key: 'M1', group: 'yield', label: 'Yield over Treasuries',
    why: 'What the market pays above a 10-year Treasury, for taking property risk.',
    test: (k, c) => known(k.capRate, c.treasury10) && {
      pass: k.capRate - c.treasury10 >= MARKET_BARS.yieldSpread - 1e-9,
      text: `cap rate ${p2(k.capRate)}, needs at least ${p2(c.treasury10 + MARKET_BARS.yieldSpread)}` } },
  { key: 'M2', group: 'yield', label: 'Leverage works',
    why: "Cap rate against a year of payments on today's loan for this property type.",
    test: (k, c) => { const cost = loanCost(todaysLoan(k.type, c)); return known(k.capRate, cost) && {
      pass: k.capRate >= cost, text: `cap rate ${p2(k.capRate)}, needs at least the ${p2(cost)} loan cost` }; } },
  { key: 'M3', group: 'growth', national: 'rentGrowth', label: 'Rent growth beats the nation',
    why: 'Rents rising faster here than for this property type nationally.',
    test: (k, c) => known(k.rentGrowth, natl(k, c).rentGrowth) && {
      pass: k.rentGrowth > natl(k, c).rentGrowth, text: `${p2(k.rentGrowth)}, needs above ${p2(natl(k, c).rentGrowth)}` } },
  { key: 'M4', group: 'growth', label: 'Rents keep up with costs',
    why: 'When rents trail inflation, income shrinks in real terms.',
    test: (k, c) => known(k.rentGrowth, c.inflation) && {
      pass: k.rentGrowth >= c.inflation, text: `rents ${p2(k.rentGrowth)}, needs at least ${p2(c.inflation)} inflation` } },
  { key: 'M5', group: 'growth', national: 'vacancy', label: 'Vacancy below the nation',
    why: 'Fewer empty units than the national average, and not rising.',
    test: (k, c) => known(k.vacancy, natl(k, c).vacancy) && {
      pass: k.vacancy < natl(k, c).vacancy && !k.vacancyRising,
      text: `${p2(k.vacancy)}${k.vacancyRising ? ' and rising' : ''}, needs below ${p2(natl(k, c).vacancy)} and not rising` } },
  { key: 'M6', group: 'growth', national: 'supply', label: 'Supply is thin',
    why: 'New space on the way competes for the same tenants.',
    test: (k, c) => known(k.supply, natl(k, c).supply) && {
      pass: k.supply <= natl(k, c).supply, text: `${p2(k.supply)}, needs at most ${p2(natl(k, c).supply)}` } },
  { key: 'M7', group: 'growth', label: 'People and jobs are arriving',
    why: 'Both at or above the national rate.',
    test: (k, c) => known(k.popGrowth, k.jobGrowth, c.usPopGrowth, c.usJobGrowth) && {
      pass: k.popGrowth >= c.usPopGrowth && k.jobGrowth >= c.usJobGrowth,
      text: `people ${p2(k.popGrowth)}, needs ${p2(c.usPopGrowth)}; jobs ${p2(k.jobGrowth)}, needs ${p2(c.usJobGrowth)}` } },
  { key: 'M8', group: 'caution', label: 'Rent is affordable', only: isHousing,
    why: "A year of typical rent against the median household's income.",
    test: (k) => known(k.rent, k.income) && k.income > 0 && {
      pass: (k.rent * 12) / k.income <= MARKET_BARS.rentToIncome, text: `${p2((k.rent * 12) / k.income)} of income, needs at most ${p2(MARKET_BARS.rentToIncome)}` } },
  { key: 'M9', group: 'caution', label: 'Renting beats owning', only: isHousing,
    why: "The mortgage payment on the median home, 20% down at today's rate, against the rent.",
    test: (k, c) => { const cost = loanCost(todaysLoan('Residential', c)); if (!known(k.homePrice, k.rent, cost) || !(k.rent > 0)) return null;
      const times = (k.homePrice * MARKET_BARS.homeLoanShare * cost) / 12 / k.rent;
      return { pass: times >= MARKET_BARS.ownToRent, text: `${times.toFixed(2)} times the rent, needs at least ${MARKET_BARS.ownToRent.toFixed(2)}` }; } },
  { key: 'M10', group: 'caution', label: 'Carrying costs are contained',
    why: 'Property tax plus insurance as a share of value.',
    test: (k) => known(k.taxRate, k.insuranceRate) && {
      pass: k.taxRate + k.insuranceRate <= MARKET_BARS.carryingCost + 1e-9, text: `${p2(k.taxRate + k.insuranceRate)}, needs at most ${p2(MARKET_BARS.carryingCost)}` } },
  { key: 'M11', group: 'caution', label: 'Priced below the cost to build',
    why: 'Where buildings sell below building cost, new competition stays away.',
    test: (k) => known(k.price, k.buildCost) && k.buildCost > 0 && {
      pass: k.price / k.buildCost <= MARKET_BARS.priceToBuild + 1e-9, text: `${p2(k.price / k.buildCost)} of the cost to build, needs at most ${p2(MARKET_BARS.priceToBuild)}` } },
];

// The verdict for a list of { group, pass } with no gaps.
function judge(rules) {
  const passed = (g) => rules.filter((r) => r.group === g && r.pass).length;
  const cautions = rules.filter((r) => r.group === 'caution' && !r.pass).length;
  const isYield = passed('yield') === 2, isGrowth = passed('growth') >= MARKET_BARS.growthNeeded;
  const near = passed('yield') === 1 || passed('growth') === MARKET_BARS.growthNeeded - 1;
  const verdict = isYield || isGrowth ? (cautions <= MARKET_BARS.cautionsAllowed ? 'Look' : 'Watch') : near ? 'Watch' : 'Skip';
  return { verdict, reason: isYield && isGrowth ? 'Both' : isYield ? 'Yield' : isGrowth ? 'Growth' : '' };
}

/** Judge one market: { rules, verdict, reason, passed, judged, missing }.
 *  A rule without its figures has pass null and says what is missing. The verdict is given only when the
 *  missing figures could not change it (it is the same if they all pass or all
 *  fail); otherwise it is null, and the market needs more numbers. */
export function screenMarket(k, c) {
  const rules = MARKET_RULES.filter((r) => !r.only || r.only(k.type)).map((r) => {
    const t = r.test(k, c) || null;
    return { key: r.key, group: r.group, label: r.label, why: r.why, pass: t ? t.pass : null, text: t ? t.text : '',
      missing: t ? '' : r.national && !known(natl(k, c)[r.national]) ? 'Add the national figure in Market conditions.' : 'Add its figures.' };
  });
  const assume = (pass) => judge(rules.map((r) => (r.pass === null ? { ...r, pass } : r)));
  const worst = assume(false), best = assume(true);
  const judged = rules.filter((r) => r.pass !== null).length;
  const settled = judged > 0 && worst.verdict === best.verdict;
  return { rules, verdict: settled ? worst.verdict : null, reason: settled ? worst.reason : '',
    passed: rules.filter((r) => r.pass).length, judged, missing: rules.length - judged };
}

/** Best first: Look, Watch, not enough numbers, Skip; then by share of rules passed. */
export function rankMarkets(rows) {
  const order = ['Look', 'Watch', null, 'Skip'];
  const share = (s) => (s.judged ? s.passed / s.judged : 0);
  return rows.slice().sort((a, b) => order.indexOf(a.screen.verdict) - order.indexOf(b.screen.verdict)
    || share(b.screen) - share(a.screen) || a.market.name.localeCompare(b.market.name));
}
