// exchange.js — a building you sold, and the clock of a 1031 exchange: 45 days to
// name the replacement and 180 to close on it, both from the day the sale closed.
// Pure (no DOM, no storage). Kept on the deal as `sold`, absent until typed in:
// { on, price, costs, exchange, named, extended, bought }. Whether the deal counts
// as sold is isSold() in property.js. A planning estimate, never tax advice.

import * as fmt from './format.js';

export const NAME_DAYS = 45, CLOSE_DAYS = 180;
export const ESTIMATE = "A planning estimate, not tax advice. It goes by a person's tax return, due April 15; a partnership's or S corporation's is due March 15. Check the dates with your exchange company or tax adviser.";

const dayAfter = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const dayOf = (now) => now.toLocaleDateString('en-CA');

/** The sale with every part present, always in the same order. */
export function soldOf(p) {
  const s = p.sold || {};
  return { on: s.on || '', price: Number(s.price) || 0, costs: Number(s.costs) || 0, exchange: !!s.exchange,
    named: !!s.named, extended: !!s.extended, bought: !!s.bought };
}

/** The exchange a sale starts, or null without one:
 *  nameBy, closeBy  the 45th and 180th day after the sale, as YYYY-MM-DD
 *  taxDay           April 15 of the next year when it comes before the 180th day: the exchange
 *                   ends there unless the return is extended. '' when it does not
 *  ends             the day it is over as things stand: taxDay until the return is extended, else closeBy
 *  atLeast          what a replacement has to cost: the sale price less the costs of selling */
export function exchangeOf(sold) {
  if (!sold.on || !sold.exchange) return null;
  const nameBy = dayAfter(sold.on, NAME_DAYS), closeBy = dayAfter(sold.on, CLOSE_DAYS);
  const taxDay = `${Number(sold.on.slice(0, 4)) + 1}-04-15`;
  const cutShort = taxDay < closeBy;
  return { nameBy, closeBy, taxDay: cutShort ? taxDay : '', ends: cutShort && !sold.extended ? taxDay : closeBy, atLeast: Math.max(0, sold.price - sold.costs) };
}

/** What is still to do for it, as next steps: { key, text, date, remind, note }. */
export function exchangeSteps(p) {
  const s = soldOf(p), x = exchangeOf(s);
  if (!x || s.bought) return [];
  const step = (key, text, date, remind) => ({ key, text, date, remind, note: ESTIMATE });
  return [
    ...(s.named ? [] : [step('exchange-name', '1031 exchange: name the replacement in writing', x.nameBy, 14)]),
    ...(x.taxDay && !s.extended ? [step('exchange-tax', '1031 exchange: extend your tax return, or close by this day', x.taxDay, 30)] : []),
    step('exchange-close', '1031 exchange: close on the replacement', x.closeBy, 30),
  ];
}

/** The exchanges still looking for a replacement among `sold` deals: { name, atLeast }.
 *  `naming`: only those that can still name one, which is what a new listing needs. */
export function openExchanges(sold, { naming = false, now = new Date() } = {}) {
  const today = dayOf(now);
  return sold.flatMap((p) => {
    const s = soldOf(p), x = exchangeOf(s);
    const open = x && x.atLeast > 0 && !s.bought && today <= x.ends && !(naming && (s.named || today > x.nameBy));
    return open ? [{ name: p.name || 'Untitled property', atLeast: x.atLeast }] : [];
  });
}

/** What a price means for each of them, in words; the sold building is named only
 *  when there are several. Nothing without a price. */
export function replaces(price, exchanges) {
  if (!(price > 0)) return [];
  return exchanges.map(({ name, atLeast }) => {
    const which = `your 1031 exchange${exchanges.length > 1 ? ` of ${name}` : ''}`;
    return price >= atLeast ? `Large enough for ${which}` : `${fmt.money(atLeast - price)} short for ${which}, on its own`;
  });
}
