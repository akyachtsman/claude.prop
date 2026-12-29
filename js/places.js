// places.js — what goes on the map: each deal and each listing still in play, by
// street address, with what its pin says. Pure (no DOM, no storage). Where an
// address is comes from js/geocode.js and is kept in the settings as `places`:
// { [address]: [lat, lng], or null when the address finder did not know it }.

import * as fmt from './format.js';
import { compute } from './model.js';
import { criteria, verdict } from './criteria.js';
import { coverage } from './prospects.js';

/** The address to look up, or '' without a street number: one number of a range,
 *  no suite. "1815-1817 Del Paso Blvd, Suite 2" → "1815 Del Paso Blvd, …". "500-E Main St"
 *  is '': it may be E Main St, another street than Main St. */
export function lookupAddress({ address, city, state, zip }) {
  const m = String(address || '').trim().match(/^(\d+[a-z]?)(?:\s*[-–&]\s*\d+[a-z]?|-[a-df-mo-rt-vx-z])*\s+([^#,]+)/i);
  if (!m || !(city || zip)) return '';
  const street = m[2].replace(/\s+(unit|suite|ste|apt|bldg)\b.*$/i, '').trim();
  return [`${m[1]} ${street}`, city, [state || 'CA', zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

const TONES = { good: 'Meets your criteria', bad: 'Below them', unknown: 'Not enough numbers yet' };
export const toneWord = (tone) => TONES[tone];
const toneOf = (pass) => (pass === null ? 'unknown' : pass ? 'good' : 'bad');

/** Everything with a place on the map in principle: [{ kind 'deal' | 'listing',
 *  id, name, where (the address to look up, '' without one), tone, facts, links }].
 *  A dismissed listing is out, and an added one is there as its deal. */
export function mapItems(deals, prospects) {
  const { minDscr } = criteria();
  return [
    ...deals.map((p) => {
      const m = compute(p), v = verdict(m);
      return { kind: 'deal', id: p.id, name: p.name || 'Untitled property', where: lookupAddress(p.info || {}), tone: toneOf(v.pass),
        facts: [`${v.word}${v.reason ? `: ${v.reason}` : ''}`, `Offer ${fmt.money(p.offer.offerPrice)}`], links: [] };
    }),
    ...prospects.filter((p) => p.status === 'new' || p.status === 'kept').map((p) => {
      const cover = coverage(Number(p.cap_rate) || 0);
      return { kind: 'listing', id: p.id, name: p.name, where: lookupAddress(p), tone: toneOf(cover === null || !(minDscr > 0) ? null : cover >= minDscr),
        facts: [!(Number(p.cap_rate) > 0) ? 'No cap rate stated' : `Loan coverage ${fmt.ratio(cover)}`, p.price > 0 ? fmt.money(Number(p.price)) : 'No price stated'], links: p.links || [] };
    }),
  ];
}

/** The items sorted out: { placed  with `at` [lat, lng]
 *                           toAsk   addresses not looked up yet, each once
 *                           unknown items whose address was not found
 *                           bare    items with no street address } */
export function placeItems(items, places) {
  const known = places || {}, has = (w) => Object.prototype.hasOwnProperty.call(known, w);
  const withAddress = items.filter((x) => x.where);
  return {
    placed: withAddress.filter((x) => Array.isArray(known[x.where])).map((x) => ({ ...x, at: known[x.where] })),
    toAsk: [...new Set(withAddress.filter((x) => !has(x.where)).map((x) => x.where))],
    unknown: withAddress.filter((x) => has(x.where) && !Array.isArray(known[x.where])),
    bare: items.filter((x) => !x.where),
  };
}

/** One pin a spot, since pins at one address (two suites, or a deal and its own
 *  listing) would hide each other: [{ at, items, kind, tone }]. `kind` is 'deal'
 *  when any of them is; `tone` is theirs when they agree, else 'mixed'. */
export function byPlace(placed) {
  const spots = new Map();
  placed.forEach((x) => { const k = x.at.join(); spots.set(k, [...(spots.get(k) || []), x]); });
  return [...spots.values()].map((items) => ({
    at: items[0].at, items, kind: items.some((x) => x.kind === 'deal') ? 'deal' : 'listing',
    tone: items.every((x) => x.tone === items[0].tone) ? items[0].tone : 'mixed',
  }));
}
