// property.js — the shape of a property record, in one place. Pure (no DOM, no
// storage), so the app's "+ Add property", the LoopNet import (js/importparse.js)
// and the Loan 2 backfill all build the same record, and Node tests can import it.
// It also owns the tax and insurance estimates behind "use default".
//
// The import-listing Edge Function (supabase/functions/import-listing) still
// carries its own copy of this shape: it runs on Deno, server side, and changing
// it means a redeploy, so it is kept in step by hand.

import { DEFAULTS } from './criteria.js';
import { openDeadlines } from './escrow.js';
import { exchangeSteps, soldOf } from './exchange.js';

/** The second financing slot every property carries: 0% LTV, so it adds $0 of
 *  debt and changes no KPI until it is filled in (S33; S5 holds). */
export function emptyLoan2() {
  return { ltv: 0, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' };
}

/** Insurance estimate, $/SF a year by property type (a rough pre-quote ballpark).
 *  Its keys are also the Type dropdown's choices. */
export const INSURANCE_RATE = {
  Office: 0.65, Retail: 1.00, Industrial: 0.70, Warehouse: 0.30,
  Multifamily: 1.00, Residential: 1.00, Commercial: 0.80,
};
const insuranceRate = (p) => INSURANCE_RATE[p.info.propertyType] ?? INSURANCE_RATE.Commercial;
const TAX_SHARE = 0.012;   // property tax a year, as a share of the offer

/** The two expense rows with a "use default" estimate, by row key: the amount
 *  for a property, and the formula shown beside the toggle. */
export const ESTIMATES = {
  taxes: {
    amount: (p) => Math.round((Number(p.offer.offerPrice) || 0) * TAX_SHARE),
    formula: () => `Offer × ${TAX_SHARE * 100}%`,
  },
  insurance: {
    amount: (p) => Math.round((Number(p.info.rentableSF) || 0) * insuranceRate(p)),
    formula: (p) => `SF × $${insuranceRate(p).toFixed(2)}/SF`,
  },
};

/** Set every row in `keys` whose "use default" is on to its estimate. Mutates and returns `p`. */
export function applyEstimates(p, keys = Object.keys(ESTIMATES)) {
  p.expenses.forEach((e) => { if (e.useDefault && keys.includes(e.key)) e.amount = ESTIMATES[e.key].amount(p); });
  return p;
}

/** A new property: every field present and empty, Loan 1 at the default terms,
 *  Loan 2 empty, four blank tenant rows and the ten expense rows (tax and
 *  insurance on their "use default" estimate). `info` and `offer` are merged
 *  over the empty ones, and the two estimated rows follow from them. */
export function newProperty({ id, name = 'New property', info = {}, offer = {}, photos = [] } = {}) {
  return applyEstimates({
    id, schemaVersion: 1, name, archived: false,
    marketId: '',   // the market it is held against (js/markets.js); '' = none chosen
    info: {
      propertyType: 'Commercial', askingPrice: 0, rentableSF: 0, lotSize: '', yearBuilt: '', zoning: '',
      hvacAge: '', roofAge: '', parking: '', ceilingHeight: '', appraisedValue: 0, apn: '', bedrooms: '',
      baths: '', subtype: '', broker: '', source: '', photosLink: '', description: '',
      address: '', city: '', state: '', zip: '', units: null, unitsRented: null,
      ...info,
    },
    offer: { offerPrice: 0, fees: 0, improvements: 0, ...offer },
    loans: [{ ...DEFAULTS.loan, type: 'CONV' }, emptyLoan2()],
    tenants: Array.from({ length: USUAL_TENANTS }, newTenant),
    expenses: [
      { key: 'insurance', label: 'Insurance', amount: 0, included: true, useDefault: true },
      { key: 'taxes', label: 'Property taxes', amount: 0, included: true, useDefault: true },
      { key: 'cam', label: 'CAM', amount: 0, included: false },
      { key: 'hoa', label: 'HOA', amount: 0, included: false },
      { key: 'utilities', label: 'Utilities', amount: 0, included: true },
      { key: 'management', label: 'Management', amount: 0, included: true },
      { key: 'maintenance', label: 'Maintenance', amount: 0, included: true },
      { key: 'landscaping', label: 'Landscaping', amount: 0, included: true },
      { key: 'cleaning', label: 'Cleaning', amount: 0, included: false },
      { key: 'misc', label: 'Misc', amount: 0, included: true },
    ],
    assumptions: { ...DEFAULTS.assumptions },
    track: { stage: STAGES[0], next: '', nextDate: '' },
    media: { photos },   // image URLs shown in the Photos gallery
  });
}

// A listing's address without what varies between two copies of the same link. On
// Crexi and LoopNet the number alone is the listing: the words around it change
// when it is renamed. A link out of a LoopNet email names no listing at all: they all
// share one address and differ only past the "?", in a code made for that email.
function listingUrl(p) {
  const url = String((p.info && p.info.source) || '').toLowerCase().replace(/^https?:\/\/(www\.)?|[?#].*$/g, '').replace(/\/+$/, '');
  if (/^link\.mail\.loopnet\.com\//.test(url)) return '';
  const known = /^(crexi\.com)\/properties\/(\d+)/.exec(url) || /^(loopnet\.com)\/listing\/(?:[^/]+\/)?(\d+)/.exec(url);
  return known ? `${known[1]}/${known[2]}` : url;
}

/** The deal in `list` that came from the same listing as `fresh`, or null. */
export function sameListing(list, fresh) {
  const url = listingUrl(fresh);
  return list.find((p) => p.id === fresh.id || (url && listingUrl(p) === url)) || null;
}

/** `deal` with the listing's own details brought up to date from `fresh`: every
 *  detail the listing states, and its photos (added ones are kept). The name,
 *  offer, tenants, loans, typed expenses and assumptions stay as worked. Only
 *  insurance is re-estimated (it follows size and type): the tax follows the
 *  offer, which does not move. */
export function updateFromListing(deal, fresh) {
  // 'Commercial' is what an import says when the listing names no type, so it
  // never replaces the type a deal has.
  const stated = Object.entries(fresh.info).filter(([k, v]) => v && !(k === 'propertyType' && v === 'Commercial')
    && !(k === 'photosLink' && deal.info.photosLink));
  const photos = (p) => (p.media && p.media.photos) || [];
  return applyEstimates({
    ...deal,
    info: { ...deal.info, ...Object.fromEntries(stated) },
    media: { ...deal.media, photos: [...new Set([...photos(fresh), ...photos(deal)])] },
    expenses: (deal.expenses || []).map((e) => ({ ...e })),
  }, ['insurance']);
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

/** The deal with every part the app reads in place: one from an old or hand-edited backup
 *  can lack some, and one such deal would blank every page that lists it. A part that is
 *  there is left alone; a deal with all of them is returned as it is. */
export function wholeDeal(p) {
  const isPart = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const parts = ['info', 'offer', 'assumptions'].filter((k) => !isPart(p[k]));
  const lists = ['loans', 'tenants', 'expenses'].filter((k) => !Array.isArray(p[k]) || !p[k].every(isPart));
  if (!parts.length && !lists.length && typeof p.name === 'string') return p;
  const blank = newProperty({ id: p.id });
  blank.expenses.forEach((e) => { delete e.useDefault; });   // nobody chose the estimates
  return { ...p, name: String(p.name ?? ''),
    ...Object.fromEntries(parts.map((k) => [k, blank[k]])),
    ...Object.fromEntries(lists.map((k) => [k, Array.isArray(p[k]) ? p[k].filter(isPart) : blank[k]])) };
}

/** Where a deal stands. '' (a deal from before stages) reads as the first. */
export const STAGES = ['Screening', 'Offer made', 'Under contract', 'Closed', 'Passed'];
export const stageOf = (p) => (p.track && p.track.stage) || STAGES[0];
/** Offers still open: cash that is spoken for. */
export const isOpenOffer = (p) => ['Offer made', 'Under contract'].includes(stageOf(p));
export const inEscrow = (p) => stageOf(p) === 'Under contract';

/** A closed deal with the day it was sold typed in (js/exchange.js). */
export const isSold = (p) => isActive(p) && stageOf(p) === 'Closed' && !!soldOf(p).on;

/** What is next on the deal, soonest first and undated last: the step typed on
 *  it, while it is under contract each escrow date still to meet, and once it is
 *  sold each date of its 1031 exchange. */
export function nextSteps(p) {
  const { next, nextDate } = p.track || {};
  const typed = { key: 'next', text: (next || '').trim(), date: nextDate || '' };
  return [...(typed.text || typed.date ? [typed] : []), ...(inEscrow(p) ? openDeadlines(p) : []), ...(isSold(p) ? exchangeSteps(p) : [])]
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}
/** The first of them: { text, date }, each '' when not set. */
export const nextStep = (p) => nextSteps(p)[0] || { text: '', date: '' };
/** Whether a next step's date (YYYY-MM-DD) is before today, on this device's clock. */
export const isLate = (date, now = new Date()) => !!date && date < now.toLocaleDateString('en-CA');

/** A deal starts with this many blank tenant rows and can hold any number. */
export const USUAL_TENANTS = 4;
/** One blank tenant row. */
export function newTenant() {
  return { name: '', sf: 0, monthlyIncome: 0, leaseExpires: '', leaseOptions: '' };
}
export const isBlankTenant = (t) => !t.name && !(t.sf > 0) && !(t.monthlyIncome > 0) && !t.leaseExpires && !t.leaseOptions;

/** An expense line of the person's own, off the fixed list; `custom` rows can be
 *  renamed and removed. */
export const customExpense = (key) => ({ key, label: 'New expense', amount: 0, included: true, custom: true });

// Active vs. archived. `archived: true` hides a property from the Properties
// list, Compare and the dashboard switcher; it lives on only in the Archive view
// until restored. Absent or false = active (the fixtures carry no flag).
export const isActive = (p) => !p.archived;
export const isArchived = (p) => !!p.archived;
