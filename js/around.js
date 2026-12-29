// around.js — what is around a deal's address: its flood zone and how many people
// live nearby (FR-62). Pure (no DOM, no storage, no network): what to ask, what the
// answers mean, and what is kept on the deal as `around`. js/nearby.js does the
// asking, only on the button.

import * as fmt from './format.js';
import { dealType } from './prospects.js';
import { lookupAddress } from './places.js';
import { STATE_NAMES } from './docread.js';

/** Straight-line distances, in miles, that people are counted within. */
export const RINGS = [1, 3, 5];
export const CHECK_RING = 3;   // the one the people check reads

/** The address looked up: the street, city, state and ZIP, or '' without enough of it. The
 *  state must be there: the map's guess at one could save another town's flood zone here. */
export function aroundAddress({ info = {} }) {
  const one = String(info.state || '').trim() ? lookupAddress(info) : '', all = String(info.address || '').trim().match(/^\d+[a-z]?(?:\s*[-–]\s*\d+[a-z]?)+(?=\s)/i);
  return one && all ? one.replace(/^\S+/, all[0].replace(/\s*[-–]\s*/g, '-')) : one;
}
/** "100-110 Main St" → "100 Main St", as the map asks for it; '' without a hyphen. In places
 *  "37-12" is one house and 37 another, so what this finds is only ever offered. */
export const firstOfRange = (address) => (/^\w+-/.test(address) ? address.replace(/-\S*/, '') : '');

// How the finder writes a street type spelled out. Only that, and only at the end
// or before a direction: "North St" is not N ST, so any other difference is for the person.
const SIDE = /^[NS]?[EW]?$/;
const TYPES = { STREET: 'ST', AVENUE: 'AVE', BOULEVARD: 'BLVD', ROAD: 'RD', DRIVE: 'DR', LANE: 'LN', COURT: 'CT', PLACE: 'PL', HIGHWAY: 'HWY', PARKWAY: 'PKWY', CIRCLE: 'CIR', TERRACE: 'TER', TRAIL: 'TRL' };
const CODES = { ...STATE_NAMES, alaska: 'AK', hawaii: 'HI', 'district of columbia': 'DC' };
const stateOf = (t) => { const s = t.replace(/[\d.-]/g, '').trim(); return CODES[s.toLowerCase()] || s.toUpperCase(); };
const numberOf = (street) => street.trim().split(' ', 1)[0].toUpperCase();
const plain = (t) => t.toUpperCase().replace(/['.’]/g, '').split(/[^A-Z0-9]+/).filter(Boolean).map((w, i, all) => (SIDE.test(all.slice(i + 1).join(' ')) && TYPES[w]) || w).join(' ');
const partly = (address) => address.split(',').map(plain).join();   // a street type ends its own part

/** Whether the finder's match is, word for word, the address asked for. It answers "100
 *  Main St" with 100 MAIN AVE, and "200 N Spring St" with 200 S SPRING ST, when it knows no
 *  better. Only a person can say whether that is the building, so anything else is offered. */
export function isSameAddress(asked, matched) {
  const [street, ...rest] = asked.split(','), [other, city = '', state = '', otherZip = ''] = matched.split(',');
  const zip = (asked.match(/(\d{5})(-\d{4})?\s*$/) || [])[1];
  return numberOf(street) === numberOf(other) && plain(street) === plain(other) && stateOf(rest.at(-1) || '') === stateOf(state)
    && (zip ? otherZip.trim() === zip : plain(rest[0]) === plain(city));
}

const isCount = (v) => Number.isFinite(v) && v >= 0;

/** What is kept for the deal's address as it is now, or null: { place, flood, people, income }.
 *  `place` is the address as the finder writes it.
 *  `flood` is { zone, kind, on }, or null when FEMA did not answer; `people` is
 *  { 1, 3, 5, on }, or null when the Census Bureau did not; `income` the same in dollars
 *  a year, a ring null without figures, or null without the person's key. Each has its own day,
 *  since one can be asked again without the other answering. An answer about
 *  another address says nothing about this one. */
export function aroundOf(p) {
  const a = p.around;
  if (!a || !a.address || partly(a.address) !== partly(aroundAddress(p))) return null;   // "Main Street" is still "main st."
  const f = a.flood, n = a.people, i = a.income;
  return {
    place: String(a.place || ''),
    flood: f && FLOOD_WORDS[f.kind] ? { zone: String(f.zone || ''), kind: f.kind, on: f.on || '' } : null,
    people: n && RINGS.every((r) => isCount(n[r])) ? { ...n, on: n.on || '' } : null,
    income: i && RINGS.some((r) => isCount(i[r])) ? { ...i, on: i.on || '' } : null,
  };
}

// ── FEMA's National Flood Hazard Layer ──
const FEMA = 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query';
// ── The Census Bureau's map service: census blocks, its smallest areas, with the 2020 count.
// Block groups would be fewer, but one can be miles wide: a small town came out as nobody within a mile. ──
const CENSUS = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Tracts_Blocks/MapServer/12/query';

const pointQuery = ([lat, lng], rest) => new URLSearchParams({
  geometry: `${lng},${lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
  returnGeometry: 'false', f: 'json', ...rest,
});
export const floodUrl = (at) => `${FEMA}?${pointQuery(at, { outFields: 'FLD_ZONE,ZONE_SUBTY,SFHA_TF' })}`;
/** `named`: with each area's own number too, which the income needs (js/income.js). */
export const peopleUrl = (at, named) => areasUrl(CENSUS, at, named);
/** The same for whole block groups, 2020 like the blocks. */
export const groupsUrl = (at) => areasUrl(CENSUS.replace(/12\/query$/, '11/query'), at, true);
const areasUrl = (layer, at, named) => `${layer}?${pointQuery(at, { outFields: `${named ? 'GEOID,' : ''}INTPTLAT,INTPTLON,POP100`, distance: String(Math.max(...RINGS)), units: 'esriSRUnit_StatuteMile' })}`;

// Both services report a failure inside a normal answer, and stop at a limit without failing.
function rowsOf(answer) {
  if (!answer || !Array.isArray(answer.features) || answer.exceededTransferLimit) throw new Error('No usable answer');
  return answer.features.map((f) => f.attributes || {});
}

/** What each kind of zone means: [in a few words, in a sentence]. */
export const FLOOD_WORDS = {
  high: ['High-risk flood zone', 'At least a 1% chance of a flood each year. A federally backed lender requires flood insurance here.'],
  moderate: ['Moderate flood risk', 'Outside the high-risk area, but a rarer, larger flood could reach it. Lenders do not have to ask for flood insurance.'],
  levee: ['Lower risk because of a levee', 'Outside the high-risk area while the levee holds. Lenders do not have to ask for flood insurance; many owners carry it.'],
  low: ['Low flood risk', 'Outside the high-risk area. Lenders do not have to ask for flood insurance.'],
  unknown: ['Flood risk not known', 'FEMA has not worked out, or not mapped, the risk here. Ask an insurance agent.'],
};
const WORST_FIRST = ['high', 'unknown', 'moderate', 'levee', 'low'];

function floodKind({ FLD_ZONE, ZONE_SUBTY, SFHA_TF }) {
  const zone = String(FLD_ZONE || '').trim().toUpperCase(), more = String(ZONE_SUBTY || '').toUpperCase();
  if (SFHA_TF === 'T') return 'high';
  if (zone !== 'X') return 'unknown';          // D, "area not included", open water
  if (/LEVEE/.test(more)) return 'levee';
  return !more || /MINIMAL/.test(more) ? 'low' : 'moderate';
}

/** FEMA's answer → { zone, kind }: the riskiest zone at the point. No zone there is
 *  a place FEMA has not mapped. Throws when the answer is not one. */
export function readFlood(answer) {
  const zones = rowsOf(answer).map((a) => ({ zone: String(a.FLD_ZONE || '').trim(), kind: floodKind(a) }));
  return zones.sort((a, b) => WORST_FIRST.indexOf(a.kind) - WORST_FIRST.indexOf(b.kind))[0] || { zone: '', kind: 'unknown' };
}

const EARTH_MILES = 3958.8, rad = (d) => (d * Math.PI) / 180;
/** Miles in a straight line between two [lat, lng]. */
export function milesApart([a, b], [c, d]) {
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.sqrt(h));
}

/** The Census Bureau's answer → the blocks: [{ id, n: people, miles: from `at` }]. Throws
 *  when the answer is not one. */
export function readBlocks(answer, at) {
  const blocks = rowsOf(answer).map((a) => ({ id: String(a.GEOID || ''), n: Number(a.POP100), miles: milesApart(at, [Number(a.INTPTLAT), Number(a.INTPTLON)]) }));
  if (!blocks.length || blocks.some((x) => !isCount(x.n) || !Number.isFinite(x.miles))) throw new Error('No usable answer');
  return blocks;
}
/** The blocks → { 1, 3, 5 }: the people in every census block whose
 *  middle is within that many miles. */
export function peopleIn(blocks) {
  return Object.fromEntries(RINGS.map((r) => [r, blocks.reduce((s, x) => (x.miles <= r ? s + x.n : s), 0)]));
}

/** A count from areas cut at their middles is an estimate: to the nearest hundred, or ten when small. */
export const aboutPeople = (n) => { const to = n < 1000 ? 10 : 100; return Math.round(n / to) * to; };
/** In words: "About 30,000", or "Very few". */
export const peopleWords = (n) => (aboutPeople(n) > 0 ? `About ${fmt.integer(aboutPeople(n))}` : 'Very few');

/** A shop lives on who is nearby; the people check is for these deals only. */
export function livesOnNeighbours({ info }) {
  const type = String(info.propertyType || '').trim(), isShop = (words) => dealType(words) === 'Retail' || /shopping|strip (mall|cent)/i.test(words);
  return isShop(type) || (/^(commercial)?$/i.test(type) && isShop(String(info.subtype || '')));   // an import can say only "Commercial"
}
