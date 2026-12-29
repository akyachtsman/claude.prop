// around.js — what is around a deal's address: its flood zone and how many people
// live nearby (FR-62). Pure (no DOM, no storage, no network): what to ask, what the
// answers mean, and what is kept on the deal as `around`. js/nearby.js does the
// asking, only on the button.

import * as fmt from './format.js';
import { dealType } from './prospects.js';
import { lookupAddress } from './places.js';

/** Straight-line distances, in miles, that people are counted within. */
export const RINGS = [1, 3, 5];
export const CHECK_RING = 3;   // the one the people check reads

/** The address looked up: the street, city, state and ZIP, or '' without enough of it. The
 *  state must be there: the map's guess at one could save another town's flood zone here. */
export function aroundAddress({ info = {} }) {
  const one = String(info.state || '').trim() ? lookupAddress(info) : '', all = String(info.address || '').trim().match(/^\d+[a-z]?(?:\s*[-–&]\s*\d+[a-z]?)+(?=\s)/i);
  return one && all ? one.replace(/^\S+/, all[0].replace(/\s*[-–&]\s*/g, '-')) : one;
}
/** "100-110 Main St" is a range, placed by its first number as on the map; "37-12 Prince
 *  St" is one house in Queens. Given the addresses the finder matched to the whole, the
 *  address to ask for instead, or '' to take them: it knew the number whole, or it knew
 *  nothing and the number does not read as a range. */
export function firstOfRange(address, matched) {
  const whole = address.split(' ', 1)[0], [first, ...rest] = whole.split('-').map((n) => parseInt(n, 10)), last = rest.at(-1);
  if (!rest.length || matched.some((name) => name.toUpperCase().startsWith(`${whole.toUpperCase()} `))) return '';
  return matched.length || (last > first && (last - first) % 2 === 0) ? address.replace(/^(\w+)\S*/, '$1') : '';
}

const isCount = (v) => Number.isFinite(v) && v >= 0;

/** What is kept for the deal's address as it is now, or null: { place, flood, people }.
 *  `place` is the address the finder matched it to, which can be another street's.
 *  `flood` is { zone, kind, on }, or null when FEMA did not answer; `people` is
 *  { 1, 3, 5, on }, or null when the Census Bureau did not. Each has its own day,
 *  since one can be asked again without the other answering. An answer about
 *  another address says nothing about this one. */
export function aroundOf(p) {
  const a = p.around;
  if (!a || !a.address || a.address !== aroundAddress(p)) return null;
  const f = a.flood, n = a.people;
  return {
    place: String(a.place || ''),
    flood: f && FLOOD_WORDS[f.kind] ? { zone: String(f.zone || ''), kind: f.kind, on: f.on || '' } : null,
    people: n && RINGS.every((r) => isCount(n[r])) ? { ...n, on: n.on || '' } : null,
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
export const peopleUrl = (at) => `${CENSUS}?${pointQuery(at, { outFields: 'INTPTLAT,INTPTLON,POP100', distance: String(Math.max(...RINGS)), units: 'esriSRUnit_StatuteMile' })}`;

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

/** The Census Bureau's answer → { 1, 3, 5 }: the people in every census block whose
 *  middle is within that many miles. Throws when the answer is not one. */
export function readPeople(answer, at) {
  const areas = rowsOf(answer).map((a) => ({ n: Number(a.POP100), miles: milesApart(at, [Number(a.INTPTLAT), Number(a.INTPTLON)]) }));
  if (!areas.length || areas.some((x) => !isCount(x.n) || !Number.isFinite(x.miles))) throw new Error('No usable answer');
  return Object.fromEntries(RINGS.map((r) => [r, areas.reduce((s, x) => (x.miles <= r ? s + x.n : s), 0)]));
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
