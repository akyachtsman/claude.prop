// comps.js — what similar buildings sold for, ask and rent for, and what that says
// this one is worth. Pure (no DOM, no storage). Sales and rents are typed or pasted
// in and kept on the deal as `comps`; asking prices are the listings already in
// Targets. Nothing is fetched from outside, and no KPI or check reads it (FR-58).

import { dealType, dealFor, prospectKey } from './prospects.js';
import { payingTenants } from './leases.js';
import { rentPer } from './stabilized.js';
import { INSURANCE_RATE } from './property.js';
import { commitNumericInput } from './mathinput.js';

export const KINDS = [['sale', 'Sold'], ['rent', 'Rented']];
/** Fewer than this many is a hint, not a price. */
export const ENOUGH = 3;
const SIZE_BAND = 2;          // a listing from half to twice the deal's size is like it…
const LISTING_DAYS = 365;     // …and was seen within a year
const RENT_LIMIT = 100;       // a month: no more than this is a rent per SF, above it a whole space's

const amount = (v) => Math.max(0, Number(v) || 0);

/** The deal's comps with every part present: { rows: [{ kind, name, on, price, sf,
 *  cap, rent, per }], newest first, skip: [ids of the listings left out] }. A rent is a
 *  month, for one `per`: rentPer() (SF, unit or home) when it was added. */
export function compsOf(p) {
  const { rows = [], skip = [] } = p.comps || {};
  return {
    rows: rows.map((r) => {
      const isRent = r.kind === 'rent';
      return { kind: isRent ? 'rent' : 'sale', name: r.name || '', on: r.on || '', price: isRent ? 0 : amount(r.price), sf: amount(r.sf),
        cap: isRent ? 0 : amount(r.cap), rent: isRent ? amount(r.rent) : 0, per: isRent ? r.per || rentPer(p) : '' };
    }).sort((a, b) => b.on.localeCompare(a.on)),
    skip: [...skip].sort(),
  };
}

/** Why a row says nothing, or '' when it counts. */
export function compProblem(r) {
  if (r.kind === 'rent') return !(r.rent > 0) ? 'Enter the rent.' : r.per === 'SF' && r.rent > RENT_LIMIT ? 'Enter the rent for one SF, not for the whole space.' : '';
  if (r.cap > 0 || (r.price > 0 && r.sf > 0)) return '';
  return r.price > 0 ? 'Enter its SF, or its CAP.' : 'Enter the price and SF, or the CAP.';
}

const typeOf = (p) => (p.info.propertyType in INSURANCE_RATE ? p.info.propertyType : dealType(p.info.propertyType));

/** The Targets listings like this deal, closest in size first: the same Type, from
 *  half to twice its size, seen in the last year, with a price and SF or a cap
 *  rate. Never the deal's own listing. */
export function similarListings(p, listings, now = new Date()) {
  const type = typeOf(p), size = amount(p.info.rentableSF), own = prospectKey({ ...p.info, name: p.name });
  const since = new Date(now.getTime() - LISTING_DAYS * 864e5).toISOString().slice(0, 10);
  const apart = (l) => (size && l.size_sf > 0 ? Math.abs(Math.log(l.size_sf / size)) : Infinity);
  return listings.filter((l) => dealType(l.property_type) === type && l.id !== own && !dealFor(l, [p]) && String(l.last_seen || '') >= since
    && (l.cap_rate > 0 || (l.price > 0 && l.size_sf > 0))
    && !(size && l.size_sf > 0 && apart(l) > Math.log(SIZE_BAND) + 1e-9))
    .sort((a, b) => apart(a) - apart(b) || a.id.localeCompare(b.id));
}
/** A listing in a comp's words. */
export const listingComp = (l) => ({ kind: 'sale', name: l.name, on: l.last_seen, price: amount(l.price), sf: amount(l.size_sf), cap: amount(l.cap_rate), rent: 0, per: '' });

// The middle one, so a single odd sale does not move it: { mid, n }, mid null with none.
function middle(values) {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b), half = v.length >> 1;
  return { n: v.length, mid: v.length ? (v.length % 2 ? v[half] : (v[half - 1] + v[half]) / 2) : null };
}

// One set of comps against the deal: its middle price per SF and CAP, and what each
// makes the building worth. `rows` is how many of them count at all.
function against(p, m, rows) {
  const perSF = middle(rows.map((r) => (r.sf > 0 ? r.price / r.sf : 0))), cap = middle(rows.map((r) => r.cap));
  const size = amount(p.info.rentableSF);
  return { rows: rows.length, perSF, cap, bySF: perSF.mid && size ? perSF.mid * size : null, byCap: cap.mid && m.noi > 0 ? m.noi / cap.mid : null };
}

// The deal's own rent a month, per rentPer(); null until its SF or units are known.
function rentNow(p, m) {
  if (!(m.totalMonthlyRent > 0)) return null;
  const per = rentPer(p), rows = payingTenants(p);
  if (per === 'home') return m.totalMonthlyRent;
  if (per === 'unit') return p.info.unitsRented > 0 ? m.totalMonthlyRent / p.info.unitsRented : null;
  return rows.every((t) => t.sf > 0) ? m.totalMonthlyRent / rows.reduce((s, t) => s + t.sf, 0) : null;
}

/** `m` is compute(p), `listings` the ones that count. { sold, asked: { rows, perSF:
 *  { mid, n }, cap: { mid, n }, bySF, byCap }, rent: { mid, n, now } }. A rent kept
 *  for another `per` (the deal's Type was changed since) is not compared. */
export function compsSummary(p, m, rows, listings = []) {
  const per = rentPer(p);
  return {
    sold: against(p, m, rows.filter((r) => r.kind === 'sale')),
    asked: against(p, m, listings.map(listingComp)),
    rent: { ...middle(rows.filter((r) => r.kind === 'rent' && r.per === per).map((r) => r.rent)), now: rentNow(p, m) },
  };
}

// ── pasted rows ─────────────────────────────────────────────────────────

// One line's cells: tabs from a spreadsheet, else commas with "quoted, text".
function cells(line) {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1'));
  return [...`,${line}`.matchAll(/,\s*(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((c) => (c[1] === undefined ? c[2] : c[1].replace(/""/g, '"')).trim());
}

// What a column holds, by its heading; the first that fits. '' is left alone: a price
// per SF is worked out here, and the lot's size is not the building's.
const COLUMNS = [
  ['cap', /\bcap\b/i], ['rent', /\brents?\b|lease rate/i], ['', /(price|\$).*(sf|sq|foot|unit)|\b(lot|land|acres?|type)\b/i], ['on', /\bdate\b|\bclosed\b|^sold$/i],
  ['price', /price|amount/i], ['sf', /\bsf\b|sq|size|\bgla\b|\brba\b/i], ['name', /address|property|name|tenant|building|location/i],
];
const USUAL = ['name', 'on', 'price', 'sf', 'cap'];   // with no headings
const YEARLY = /year|\byr\b|annual/i;

/** "3/15/2026", "2026-03-15" or "Mar 15, 2026" as "2026-03-15"; '' when it is no day. */
export function dayOf(text) {
  const s = String(text || '').trim(), us = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/), iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const [y, mo, d] = us ? [us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]), Number(us[1]), Number(us[2])] : iso ? iso.slice(1).map(Number) : [];
  const at = y ? new Date(y, mo - 1, d) : /[a-z]{3}.*\d{4}/i.test(s) ? new Date(s) : null;
  return !at || Number.isNaN(at.getTime()) || (y && (at.getMonth() !== mo - 1 || at.getDate() !== d)) ? '' : at.toLocaleDateString('en-CA');
}
const num = (text) => {
  const short = String(text).match(/^\s*\$?\s*([\d.,]+)\s*([mk])\s*$/i);   // "$1.3M"
  return short ? num(short[1]) * (/m/i.test(short[2]) ? 1e6 : 1e3) : Math.max(0, commitNumericInput(text).value);
};
// "6.5%", "6.5" and a spreadsheet's 0.065 are one cap rate.
const capOf = (text) => { const v = num(text); return v >= 1 || /%/.test(text) ? v / 100 : v; };

/** Rows copied from a spreadsheet: { rows, skipped }. The first line may name the
 *  columns, in any order; without one they are address, date sold, price, SF, CAP.
 *  A row with a rent is a rent: a yearly one becomes a month, and one for the whole
 *  space becomes one for `per` (or the other way round) by its SF. A row that says
 *  nothing, or whose rent cannot be turned into that, is counted in `skipped`. */
export function parseComps(text, per = 'SF') {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.replace(/[\s,]/g, ''));
  if (!lines.length) return { rows: [], skipped: 0 };
  const first = cells(lines[0]), named = first.map((h) => (COLUMNS.find(([, re]) => re.test(h)) || [''])[0]);
  // Headings hold no numbers; "100 Property Ln" and a price do.
  const hasHead = named.filter(Boolean).length > 1 && !first.some((c) => /^\W*\d/.test(c));
  const columns = hasHead ? named : USUAL;
  const at = (row, key) => { const i = columns.indexOf(key); return i < 0 ? '' : row[i] || ''; };
  const rentHead = hasHead ? first[columns.indexOf('rent')] || '' : '', yearly = YEARLY.test(rentHead), perSF = /\bsf\b|sq/i.test(rentHead);
  // The rent for one `per`, or 0. A heading may not say what it is for, but the size of the number does.
  const rentFor = (typed, sf) => {
    if (perSF && typed > RENT_LIMIT) return 0;
    const isPerSF = perSF || typed <= RENT_LIMIT;
    return isPerSF === (per === 'SF') ? typed : isPerSF ? typed * sf : sf > 0 ? typed / sf : 0;
  };
  const all = lines.slice(hasHead ? 1 : 0).map(cells).map((row) => {
    const typed = num(at(row, 'rent')) / (yearly ? 12 : 1), sf = num(at(row, 'sf')), isRent = typed > 0 && !(num(at(row, 'price')) > 0);
    return { kind: isRent ? 'rent' : 'sale', name: at(row, 'name'), on: dayOf(at(row, 'on')), price: isRent ? 0 : num(at(row, 'price')), sf,
      cap: isRent ? 0 : capOf(at(row, 'cap')), rent: isRent ? rentFor(typed, sf) : 0, per: isRent ? per : '' };
  });
  const rows = all.filter((r) => !compProblem(r));
  return { rows, skipped: all.length - rows.length };
}
