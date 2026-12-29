// split.js — a deal bought with partners: who puts in what, a preferred return,
// a share of the profit above it, and what that leaves each side. Pure (no DOM,
// no storage). Read beside the deal's own figures, never in them (FR-66).
//
// The cash each year is the pro-forma's, and the sale is Sell or refinance's
// (js/exit.js), so all three agree. Before tax.

import * as fmt from './format.js';
import { irr } from './model.js';
import { exitTerms, sale } from './exit.js';
import { UNKNOWN_DEBT } from './criteria.js';

/** Kept as `prop.split`, absent until saved. `cash` is your share of the cash, null
 *  until typed; `pref` the preferred return a year; `profit` your share of what is
 *  above it, null for the same as your cash. */
const USUAL = { cash: null, pref: 0.08, profit: null };
export const splitTerms = (p) => ({ ...USUAL, ...p.split });

/** { missing } says what to add first, or
 *  { year, own, above, pref   the sale's year, and the terms with `above` filled in
 *    rows                     [{ label, whole, you, partners }]: closing, each year, the sale
 *    whole, you, partners     { profit, irr } each; `you` also { cashIn, added, sale }
 *    short }                  what the sale lacks to return the cash with the preferred return
 *  Each year's cash pays the preferred return, with any still owed from before, then
 *  splits. The sale pays what is still owed, returns the cash put in, then splits.
 *  The first two go by cash put in, as does any year the owners have to pay in, and
 *  that cash earns the preferred return from the next year and comes back at the sale. */
export function splitDeal(p, m, terms = splitTerms(p)) {
  const { year, cap } = exitTerms(p), own = terms.cash, above = terms.profit === null ? own : terms.profit;
  if (!m.debtKnown) return { missing: UNKNOWN_DEBT };
  if (own === null) return { missing: 'Type your share of the cash.' };
  if (!(m.allInCost > 0)) return { missing: 'This deal takes no cash to split.' };
  const sold = sale(p, m).years[year - 1];
  if (sold.price === null) return { missing: cap > 0 ? 'There is no income to price the sale at the CAP in Sell or refinance.' : 'Add an offer price.' };

  let capital = m.allInCost, owed = 0;
  // What you get of `amount`, after `first` of it goes by cash put in.
  const yours = (amount, first) => first * own + (amount - first) * above;
  const row = (label, whole, you) => ({ label, whole, you, partners: Math.abs(whole - you) < 0.005 ? 0 : whole - you });   // no "-$0" when all of it is yours
  const rows = [row('Put in at closing', -capital, -capital * own)];
  m.proforma.operating.slice(0, year).forEach((cash, i) => {
    owed += capital * terms.pref;
    const paid = Math.min(Math.max(0, cash), owed);
    owed -= paid;
    rows.push(row(`Year ${i + 1}`, cash, cash < 0 ? cash * own : yours(cash, paid)));
    if (cash < 0) capital -= cash;
  });
  const first = Math.min(Math.max(0, sold.net), owed + capital);
  rows.push(row(`Sale, year ${year}`, sold.net, sold.net < 0 ? sold.net * own : yours(sold.net, first)));

  const side = (key) => {
    const flows = rows.map((r) => r[key]), last = flows.pop();
    flows[year] += last;   // the sale is at the end of its year
    return { profit: flows.reduce((s, v) => s + v, 0), irr: irr(flows) };
  };
  return {
    year, own, above, pref: terms.pref, rows, whole: side('whole'), partners: side('partners'),
    you: { ...side('you'), cashIn: m.allInCost * own, added: (capital - m.allInCost) * own, sale: rows[year + 1].you },
    short: Math.max(0, owed + capital - sold.net),
  };
}

const pct = (v) => `${fmt.percentInput(v)}%`;

const shortfall = (s) => (Math.round(s.short) > 0 ? `The sale is ${fmt.money(s.short)} short of returning the cash with the preferred return, so none of it is split.` : '');

/** What the split does for you, in a sentence or two. `s` is splitDeal()'s. */
export function splitAnswer(s) {
  const { whole, you } = s, extra = Math.round(you.profit - whole.profit * s.own);
  const mine = Math.round(you.profit), yours = mine < 0 ? `You lose ${fmt.money(-mine)}` : mine > 0 ? `You still make ${fmt.money(mine)}` : 'You neither make nor lose';
  const result = whole.profit < 0 ? `The deal loses ${fmt.money(-whole.profit)}. ${yours}.`
    : mine < 0 ? `${yours} on a deal that makes ${fmt.money(whole.profit)}.`
      : `You get ${fmt.money(mine)} of the ${fmt.money(whole.profit)} profit${extra && s.own > 0 ? `, ${fmt.money(Math.abs(extra))} ${extra > 0 ? 'more' : 'less'} than ${pct(s.own)} of it` : ''}.`;
  return [result, shortfall(s)].filter(Boolean).join(' ');
}

/** The split's own table: { heads, rows: [{ label, cells, total }] }, formatted.
 *  `me` heads your column. */
export function splitTable(s, me = 'You') {
  const line = (label, of, show, total) => ({ label, cells: [of(s.whole), of(s.you), of(s.partners)].map(show), total });
  return {
    heads: ['', 'Whole deal', me, 'Partners'],
    rows: [
      ...s.rows.map((r) => ({ label: r.label, cells: [r.whole, r.you, r.partners].map(fmt.money), total: false })),
      line('Profit', (x) => x.profit, fmt.money, true), line('IRR a year', (x) => x.irr, fmt.percent2, true),
    ],
  };
}

/** The part for the report (js/report.js), null when there is nothing to show. */
export function splitReport(p, m) {
  const s = splitDeal(p, m);
  if (s.missing) return null;
  const { heads, rows } = splitTable(s, 'Me');
  return {
    table: { heads, words: 1, rows: rows.map((r) => ({ cells: [r.label, ...r.cells], total: r.total })) },
    notes: [
      `I put in ${pct(s.own)} of the cash and partners ${pct(1 - s.own)}. Each year first pays a preferred return of ${pct(s.pref)} on the cash put in. I get ${pct(s.above)} of anything above it and partners ${pct(1 - s.above)}.`,
      `The sale at the end of year ${s.year} pays any preferred return still owed, then the cash put in, then splits anything left the same way. ${[shortfall(s), 'Before tax.'].filter(Boolean).join(' ')}`,
      ...(s.rows.slice(1, -1).some((r) => r.whole < 0) ? ['A year that loses money is paid in by share of the cash. That cash earns the preferred return from the next year and comes back at the sale.'] : []),
    ],
  };
}
