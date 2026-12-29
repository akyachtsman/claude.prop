// report.js — a deal as a report for someone else: a partner, a lender. Pure (no
// DOM, no storage). buildReport() turns the deal into plain words and figures,
// already formatted, holding only the parts that were picked: what is on the page
// is all there is, so nothing left out can travel with it. js/views/report.js draws it.
//
// The figures are compute()'s, as on the deal's own page. What the buyer thinks of
// the deal (the verdict, the most they would pay, the deal checks) is `own`, as is the split with partners: it
// starts unpicked every time.

import * as fmt from './format.js';
import { compute } from './model.js';
import { KPIS } from './kpis.js';
import { lenderView } from './lender.js';
import { verdict, UNKNOWN_DEBT } from './criteria.js';
import { mostToPay } from './most.js';
import { dealChecks } from './checks.js';
import { aroundOf } from './around.js';
import { normalizeMedia, safeImageUrl } from './media.js';
import { hasLeaseTerms, hasOwnIncrease, paysShare } from './lease-terms.js';
import { splitReport } from './split.js';

const known = (v) => ![undefined, null, '', '—', 0, '0'].includes(typeof v === 'string' ? v.trim() : v);
const total = (...cells) => ({ cells, total: true });
const line = (...cells) => ({ cells, total: false });

// The headline numbers a lender or partner asks about, named as on the deal's page
// or, where that needs the note under it, in full.
const HEADLINE = [['cap'], ['noi'], ['dscr'], ['cashOnCash'], ['irr', '5-year IRR'], ['totalReturn', '5-year return'], ['breakevenOccupancy', 'Breakeven occupancy'], ['priceSF']];

function numbers(p, m) {
  return {
    facts: HEADLINE.map(([key, name]) => { const k = KPIS.find((x) => x.key === key); return [name || k.label, k.format(m[key])]; }),
    notes: ['CAP is NOI over the price. DSCR is income after collection loss over a year of loan payments. IRR and the 5-year return count cash flow and growth in value.'],
  };
}

function property({ info }) {
  const rows = [
    ['Type', [info.propertyType, info.subtype].filter(known).join(', ')], ['Rentable SF', known(info.rentableSF) && fmt.integer(Number(info.rentableSF))],
    ['Built', info.yearBuilt], ['Units', info.units], ['Lot', info.lotSize], ['Parking', info.parking], ['Zoning', info.zoning],
    ['Ceiling', info.ceilingHeight], ['HVAC', info.hvacAge], ['Roof', info.roofAge], ['Beds', info.bedrooms], ['Baths', info.baths],
    ['Parcel', info.apn], ['Appraised value', known(info.appraisedValue) && fmt.money(Number(info.appraisedValue))],
  ].filter(([, v]) => v !== false && known(v)).map(([label, v]) => [label, String(v)]);
  return rows.length ? { facts: rows } : null;
}

function purchase(p, m) {
  const loans = m.loans.map((l, i) => ({ ...l, name: `Loan ${i + 1}` })).filter((l) => l.amount);
  const { ltv, debtYield } = lenderView(p, m, 0);
  const asking = Number(p.info.askingPrice);
  return {
    facts: [
      ...(asking > 0 ? [['Asking price', fmt.money(asking)]] : []),
      ['Purchase price', fmt.money(Number(p.offer.offerPrice) || 0)], ['Fees', fmt.money(m.fees)],
      ['Improvements', fmt.money(Number(p.offer.improvements) || 0)], ['Cash in', fmt.money(m.allInCost)],
      ...(loans.length ? [['Loan to value', fmt.percent2(ltv)], ['Debt yield', fmt.percent2(debtYield)], ['Loan payments a year', fmt.money(m.annualDebt)]] : []),
    ],
    table: loans.length ? {
      heads: ['Loan', 'Repaid', 'Amount', 'LTV', 'Rate', 'Payment / mo', 'Balance when due'], words: 2,
      rows: loans.map((l) => line(l.name, l.type === 'IO' ? 'Interest only' : Number.isNaN(l.payment) ? '—' : `Over ${l.termYears} years`, fmt.money(l.amount), fmt.percent2(l.ltv),
        fmt.percent2(l.rate), fmt.money(l.payment), !l.hasBalloon ? '—' : Number.isNaN(l.balloon) ? `Due in year ${l.maturityYears}` : `${fmt.money(l.balloon)} in year ${l.maturityYears}`)),
    } : null,
    notes: !loans.length ? ['Bought without a loan.'] : m.debtKnown ? [] : [UNKNOWN_DEBT],
  };
}

function rentRoll(p, m, picks) {
  const rows = (p.tenants || []).map((t, i) => ({ t, i })).filter(({ t }) => String(t.name || '').trim() || Number(t.sf) || Number(t.monthlyIncome));
  if (!rows.length) return null;
  const terms = hasLeaseTerms(p), options = rows.some(({ t }) => known(t.leaseOptions));
  const growth = fmt.percentInput(p.assumptions.cashflowAppr);
  return {
    table: {
      heads: ['Tenant', 'Lease ends', ...(options ? ['Options'] : []), ...(terms ? ['Rent increase', 'Expenses'] : []), 'SF', 'Rent / mo', 'Rent / SF / mo'],
      words: 2 + (options ? 1 : 0) + (terms ? 2 : 0),
      rows: [
        ...rows.map(({ t, i }, n) => line((picks.names && String(t.name || '').trim()) || `Tenant ${n + 1}`, fmt.shortDate(t.leaseExpires),
          ...(options ? [known(t.leaseOptions) ? String(t.leaseOptions) : '—'] : []),
          ...(terms ? [`${hasOwnIncrease(t) ? fmt.percentInput(t.increase) : growth}% a year`, paysShare(t) ? 'Tenant pays its share' : 'Owner pays'] : []),
          fmt.integer(Number(t.sf) || 0), fmt.money(Number(t.monthlyIncome) || 0), fmt.moneyCents(m.tenantRentPerSF[i]))),
        total('Total', '', ...(options ? [''] : []), ...(terms ? ['', ''] : []), fmt.integer(m.totalTenantSF), fmt.money(m.totalMonthlyRent), fmt.moneyCents(m.avgRentPerSF)),
      ],
    },
  };
}

// Any amount compute() counts has its line, below 0 (a credit) included, so the lines
// always add up to the totals.
function income(p, m) {
  const costs = (p.expenses || []).filter((e) => Number(e.amount));
  const left = costs.filter((e) => !e.included);
  const minus = (v) => fmt.money(-v);
  return {
    table: {
      heads: ['A year today', 'Amount'], words: 1,
      rows: [
        line('Rent', fmt.money(m.totalRent)),
        ...(m.billed ? [line('Expenses tenants pay back', fmt.money(m.billed))] : []),
        ...costs.filter((e) => e.included).map((e) => line(e.label, minus(Number(e.amount)))),
        total('Net operating income (NOI)', fmt.money(m.noi)),
        ...(m.annualDebt !== 0 ? [line('Loan payments', minus(m.annualDebt)), total('Cash flow after loan payments', fmt.money(m.noiDebtService))] : []),
      ],
    },
    notes: [
      // A cost the buyer leaves out makes NOI look better, so the reader is told.
      ...(left.length ? [`Not counted above: ${left.map((e) => `${e.label} ${fmt.money(Number(e.amount))}`).join(', ')}.`] : []),
      ...(p.assumptions.collectionLoss > 0 ? [`If ${fmt.percentInput(p.assumptions.collectionLoss)}% of the income is never collected, NOI is ${fmt.money(m.noiLessCollection)}. DSCR uses that figure.`] : []),
    ],
  };
}

function years(p, m) {
  const h = m.proforma.h5, a = p.assumptions;
  return {
    table: {
      heads: ['', 'Start', ...h.cashflow.slice(1).map((_, i) => `Year ${i + 1}`)], words: 1,
      rows: [line('Cash flow', ...h.cashflow.map(fmt.money)), line('Growth in value', ...h.appreciation.map(fmt.money)), total('Both', ...h.combined.map(fmt.money))],
    },
    notes: [`Cash flow is after loan payments and before income tax${hasLeaseTerms(p) ? ', and follows each lease\'s own terms' : ''}. NOI grows ${fmt.percentInput(a.cashflowAppr)}% a year and the value ${fmt.percentInput(a.capitalAppr)}%; loan payments do not, and stop once a loan is paid off. Year ${h.cashflow.length - 1} includes the return of the cash put in.`],
  };
}

function opinion(p, m) {
  const { word, reason } = verdict(m), most = mostToPay(p);
  return { facts: [['Against my criteria', word], ['Most to pay', most.price === null ? '—' : fmt.money(most.price)]], notes: [reason || most.missing].filter(Boolean) };
}

const RESULT = new Map([[true, 'Pass'], [false, 'Fail'], [null, 'No data']]);
const checks = (p, m) => {
  const list = dealChecks(p, m), { place, flood } = aroundOf(p) || {};
  return {
    table: { heads: ['Check', 'Result', 'This deal', 'Needs'], words: 4,
      rows: list.map((c) => line(c.label, RESULT.get(c.pass), c.pass === null ? c.missing : c.text, c.bar || '—')) },
    notes: list.some((c) => c.key === 'floodZone' && c.pass !== null)
      ? [`The flood zone is read from FEMA's map${place ? ` for ${place},` : ''}${flood && flood.on ? ` on ${fmt.shortDate(flood.on)},` : ''} at a spot estimated along the street. Near the edge of a zone, look at the map itself.`] : [],
  };
};

const photoOf = (p) => normalizeMedia(p.media).photos[0] || '';
/** `report` as it goes behind a link: a photo kept in the account opens for its owner
 *  only, so the link carries the deal's first web photo instead, or none. */
export const forLink = (report, p) => ({ ...report, photo: report.photo && (normalizeMedia(p.media).photos.find(safeImageUrl) || '') });

/** What can go in, in order. `own` parts are the buyer's own view and start off;
 *  `part` is a detail of the page, not a section; `has` says when there is anything to pick. */
export const PARTS = [
  { key: 'photo', label: 'Photo', part: true, has: (p) => !!photoOf(p) },
  { key: 'numbers', label: 'Headline numbers', build: numbers },
  { key: 'property', label: 'Property', build: property },
  { key: 'purchase', label: 'Purchase and loans', build: purchase },
  { key: 'rent', label: 'Rent roll', build: rentRoll },
  { key: 'names', label: 'Tenant names', part: true, has: (p) => (p.tenants || []).some((t) => String(t.name || '').trim()) },
  { key: 'income', label: 'Income and expenses', build: income },
  { key: 'years', label: 'The next 5 years', build: years },
  { key: 'listing', label: 'Listing description', off: true, has: (p) => known(p.info.description), build: (p) => ({ notes: [String(p.info.description).trim()] }) },
  { key: 'split', label: 'Split with partners', own: true, has: (p) => !!p.split && !!splitReport(p, compute(p)), build: splitReport },
  { key: 'opinion', label: 'My verdict and the most to pay', own: true, build: opinion },
  { key: 'checks', label: 'Deal checks', own: true, build: checks },
];

/** The parts this deal can show. */
export const partsFor = (p) => PARTS.filter((x) => !x.has || x.has(p));
/** What is picked when a report is opened: { key: true or false }. */
export const startingPicks = () => Object.fromEntries(PARTS.map((x) => [x.key, !x.own && !x.off]));

/** { title, place, photo, asOf, sections: [{ key, heading, facts, table, notes }] }.
 *  facts [[label, value]]; table { heads, words, rows: [{ cells, total }] }, `words`
 *  how many leading columns are not numbers. Everything is text. */
export function buildReport(p, picks = startingPicks(), now = new Date()) {
  const m = compute(p);
  const { address, city, state, zip } = p.info;
  const place = [address, city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const title = p.name || place || 'Untitled property';
  return {
    title, place: place === title ? '' : place,
    photo: picks.photo ? photoOf(p) : '',
    asOf: now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    sections: partsFor(p).filter((x) => x.build && picks[x.key]).map((x) => ({ key: x.key, heading: x.label, made: x.build(p, m, picks) }))
      .filter((s) => s.made).map(({ key, heading, made }) => ({ key, heading, facts: made.facts || [], table: made.table || null, notes: made.notes || [] })),
  };
}

const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const list = (v) => (Array.isArray(v) ? v : []);
/** A report that came from a link, taken apart and put back together: only the
 *  shape buildReport() makes, all of it text, whatever was sent. Null when it is not one. */
export function readReport(raw) {
  if (!raw || typeof raw !== 'object' || !text(raw.title)) return null;
  return {
    title: text(raw.title), place: text(raw.place), asOf: text(raw.asOf), photo: safeImageUrl(text(raw.photo)) || '',
    sections: list(raw.sections).filter((s) => s && typeof s === 'object').map((s) => ({
      key: text(s.key).replace(/[^a-z]/g, ''), heading: text(s.heading),
      facts: list(s.facts).filter(Array.isArray).map(([label, value]) => [text(label), text(value)]),
      table: s.table && typeof s.table === 'object' ? {
        heads: list(s.table.heads).map(text), words: Number(s.table.words) || 0,
        rows: list(s.table.rows).filter((r) => r && typeof r === 'object').map((r) => ({ cells: list(r.cells).map(text), total: r.total === true })),
      } : null,
      notes: list(s.notes).map(text),
    })),
  };
}
