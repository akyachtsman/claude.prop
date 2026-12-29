// prospects.js — listings found on LoopNet and Crexi, before they become deals.
// Pure (no DOM, no storage): the key that makes one property on two sites one
// row, the loan coverage score, and the deal a prospect turns into. The table is
// supabase/migrations/0005_prospects.sql; the page is js/views/targets.js.

import { loanPayment } from './model.js';
import { newProperty, sameListing } from './property.js';
import { criteria, applyDefaults } from './criteria.js';
import * as fmt from './format.js';
import { safeImageUrl } from './media.js';

/** The page's tabs: [status in the table, word on the screen]. */
export const STATUSES = [['new', 'New'], ['kept', 'Kept'], ['dismissed', 'Dismissed'], ['added', 'Added']];

const SOURCE_NAMES = { loopnet: 'LoopNet', crexi: 'Crexi' };
export const sourceName = (source) => SOURCE_NAMES[source] || 'Listing';

/** A listing's link as { url, site }, named by the site it opens, whatever the row calls it; null
 *  for an address on neither site. LoopNet's emails link through link.mail.loopnet.com. */
export function listingLink(raw) {
  const url = safeImageUrl(raw), host = url && new URL(url).hostname;
  const source = host && Object.keys(SOURCE_NAMES).find((s) => host === `${s}.com` || host.endsWith(`.${s}.com`));
  return source ? { url, site: SOURCE_NAMES[source] } : null;
}

// Words the two sites write differently for one address.
const STREET_TYPES = { street: 'st', avenue: 'ave', av: 'ave', boulevard: 'blvd', road: 'rd', lane: 'ln', drive: 'dr', circle: 'cir', court: 'ct',
  place: 'pl', parkway: 'pkwy', pky: 'pkwy', highway: 'hwy', terrace: 'ter', square: 'sq' };
const DIRECTIONS = { north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' };
const ORDINALS = { first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th' };

const words = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'\u2019.]/g, '')
  .split(/[^a-z0-9]+/).filter(Boolean);

/** One property's id, the same whichever site it came from: the first street
 *  number with its letter, the street with its words shortened one way, any unit, and the city.
 *  "1815-1817 Del Paso Blvd, Sacramento" → "1815-del-paso-blvd-sacramento". With no
 *  street number (a shopping centre, a portfolio) the listing's name stands in. */
export function prospectKey({ address, city, name }) {
  const m = String(address ?? '').trim().match(/^(\d+(?:-?[a-z])?)(?:\s*[-–&]\s*\d+[a-z]?)*\s+(.+)$/i);
  if (!m) return ['name', ...words(name || address), ...words(city)].join('-');
  const [street, ...unit] = m[2].split(/\s*(?:#|,|\b(?:unit|suite|ste)\b)\s*/i);
  // Shortened, never dropped: 4th St and 4th Ave are two streets.
  const parts = words(street).map((w) => DIRECTIONS[w] || ORDINALS[w] || STREET_TYPES[w] || w);
  const u = words(unit.join(' ')).join('');
  return [m[1].toLowerCase().replace('-', ''), ...parts, ...(u ? ['unit' + u] : []), ...words(city)].join('-');
}

/** Loan coverage from the advertised cap rate alone: a year's income over a
 *  year's payments on the loan the buying criteria give a new deal. The price cancels out, so an unpriced
 *  listing still scores. Null with no cap rate advertised, or no loan. */
export function coverage(capRate) {
  if (!(capRate > 0)) return null;
  const payments = yearlyPayments();
  return payments > 0 ? capRate / payments : null;
}
// A year's payments on the criteria's loan, per dollar of price; NaN when it has no years.
function yearlyPayments() {
  const { ltv, rate, termYears } = criteria().loan;
  return ltv > 0 ? 12 * (loanPayment({ amount: ltv, rate, termYears, type: 'CONV' }) ?? NaN) : 0;
}

// The yearly income the seller advertises: the cap rate times the price it was
// quoted at, which is its own site's. The weekly load keeps that price as the
// link's `capPrice`, so a cut that states no new cap rate leaves the income alone.
function advertisedIncome({ price, cap_rate: capRate, links }) {
  const from = (links || []).find((l) => l.capRate > 0);
  return Number((from && (from.capPrice || from.price)) || price) * Number(capRate);
}

/** The most to pay for a listing: the price at which the income the seller
 *  advertises would still meet the minimum CAP and DSCR.
 *  Rounded down to $100; null without a price, a cap rate or a minimum. A deal's
 *  own answer, from its rents and expenses, is mostToPay() in js/most.js. */
export function mostForListing(p) {
  const income = advertisedIncome(p);
  const { minCap, minDscr } = criteria();
  const lowest = Math.max(minCap, minDscr > 0 ? minDscr * yearlyPayments() : 0);   // income needed per dollar of price
  return income > 0 && lowest > 0 ? Math.floor(income / lowest / 100 + 1e-6) * 100 : null;   // 0.07 / 0.07 can land a hair under
}

/** "At your price" when a listing asks the most to pay or less, "At your price on
 *  Crexi" when only that site does; '' otherwise, and always unless one of its links
 *  states a cap rate (a listing that was replaced can leave its own on the row). */
export function atYourPrice(p) {
  const most = mostForListing(p), meets = (price) => Number(price) > 0 && Number(price) <= most;
  if (most === null || !(p.links || []).some((l) => l.capRate > 0)) return '';
  if (meets(p.price)) return 'At your price';
  const link = (p.links || []).find((l) => meets(l.price));
  return link ? `At your price on ${sourceName(link.source)}` : '';
}

/** The cash a listing takes at its price, on the criteria's loan and before fees;
 *  null without a price. */
export function cashForListing({ price }) {
  return Number(price) > 0 ? Number(price) * (1 - criteria().loan.ltv) : null;
}

export function pricePerSf(p) {
  return p.price > 0 && p.size_sf > 0 ? p.price / p.size_sf : null;
}

/** The sites that advertise a different price from the row's own (a rounding
 *  difference, under half a percent, is the same price). */
export function otherPrices(p) {
  const own = Number(p.price) || 0;
  return (p.links || []).filter((l) => l.price > 0 && Math.abs(Number(l.price) - own) > own * 0.005);
}

// The listing sites' type words → the deal's own Type choices (js/property.js).
const TYPE_WORDS = [
  ['Multifamily', /apartment|fourplex|duplex|triplex|multifamily|bedroom units/i],
  ['Industrial', /industrial|auto repair|auto shop|service building/i],
  ['Retail', /retail|store|restaurant|showroom|freestanding|bank|car wash|dealership|nnn/i],
  ['Office', /office|medical|veterinary/i],
  ['Warehouse', /warehouse/i],
];
export function dealType(text) {
  const hit = TYPE_WORDS.find(([, re]) => re.test(text || ''));
  return hit ? hit[0] : 'Commercial';
}

/** The deal a prospect becomes. Its id comes from the prospect's, so adding the
 *  same one twice can never make two deals. Rents and expenses are not on a
 *  results page: they start empty, and the advertised cap rate goes in the
 *  description, said to be the seller's number. */
export function prospectDeal(p) {
  const price = Number(p.price) || 0;
  const cap = p.cap_rate > 0 ? `Advertised cap rate ${(p.cap_rate * 100).toFixed(2)}% (the seller's number, not checked).` : '';
  return applyDefaults(newProperty({
    id: dealId(p),
    name: p.name,
    info: {
      address: p.address || '', city: p.city || '', state: p.state || '', zip: p.zip || '',
      propertyType: dealType(p.property_type), subtype: p.property_type || '',
      askingPrice: price, rentableSF: Number(p.size_sf) || 0, yearBuilt: p.year_built ? String(p.year_built) : '',
      broker: p.broker || '', source: (p.links || []).map((l) => l.url).find(listingLink) || '',
      description: [cap, p.note].filter(Boolean).join(' '),
    },
    offer: { offerPrice: price },
  }));
}
const dealId = (p) => 'target-' + p.id;

/** The deal this prospect already is, if any: made from it before, or imported
 *  from any of its links. */
export function dealFor(p, deals) {
  const id = dealId(p);
  for (const source of ['', ...(p.links || []).map((l) => l.url)]) {
    const had = sameListing(deals, { id, info: { source } });
    if (had) return had;
  }
  return null;
}

/** Does a listing pass the page's filters ({ minCap, maxPrice, type, city }, each
 *  blank when off)? 'pass', 'fail', or 'unknown' when it only fails for stating no
 *  cap rate or price. `type` is a deal Type, `city` as the listing writes it. */
export function filterListing(p, { minCap = 0, maxPrice = 0, type = '', city = '' }) {
  if ((type && dealType(p.property_type) !== type) || (city && p.city !== city)) return 'fail';
  const price = Number(p.price), cap = Number(p.cap_rate);
  if ((maxPrice > 0 && price > maxPrice) || (minCap > 0 && cap > 0 && cap < minCap - 1e-9)) return 'fail';   // 7.2 / 100 is a hair over 0.072
  return (maxPrice > 0 && !(price > 0)) || (minCap > 0 && !(cap > 0)) ? 'unknown' : 'pass';
}

/** The price against the first one it was seen at, from its `history` (kept by the
 *  weekly load): "Down $100,000 (10%) since Nov 1", or '' when it has not moved. */
export function priceChange(p) {
  const first = (p.history || []).find((h) => h.price > 0), price = Number(p.price);
  if (!first || !(price > 0) || price === first.price) return '';
  const by = Math.abs(price - first.price);
  return `${price < first.price ? 'Down' : 'Up'} ${fmt.money(by)} (${fmt.percent(by / first.price)}) since ${fmt.shortDate(first.on)}`;
}

/** "Back Dec 28, last seen Nov 28" when it returned after weeks unseen; else ''. */
export function cameBack(p) {
  const last = (p.history || []).findLast((h) => h.back);
  return last ? `Back ${fmt.shortDate(last.on)}, last seen ${fmt.shortDate(last.back)}` : '';
}

/** How long ago a listing was first seen, in whole weeks: "This week", "3 weeks". */
export function weeksListed(p, now = new Date()) {
  const weeks = Math.floor((Date.parse(now.toLocaleDateString('en-CA')) - Date.parse(p.first_seen)) / (7 * 864e5));
  return Number.isNaN(weeks) ? '' : weeks < 1 ? 'This week' : `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;
}

/** What the search box matches. */
export function prospectText(p) {
  return [p.name, p.address, p.city, p.zip, p.property_type, p.broker, p.note,
    ...(p.links || []).map((l) => sourceName(l.source))].filter(Boolean).join(' ').toLowerCase();
}
