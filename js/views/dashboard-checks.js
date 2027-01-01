// views/dashboard-checks.js — the dashboard's Deal checks card: one button that
// says how many of the deal's checks (js/checks.js) pass, opening the full list.
// A dialog rather than more tiles keeps the dashboard on one screen (S11).

import { OPENS, el } from '../dom.js';
import { fillWindow, showWindow } from '../live.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { dealChecks, checkTally } from '../checks.js';
import { conditionsAge, marketData, marketOf, ratesDate } from '../markets.js';
import { ruleList } from './rule-list.js';
import { compsLines, openComps } from './dashboard-comps.js';
import { aroundLines, keepAround, openAround } from './dashboard-around.js';

// The groups, each under a heading that says what it is judged against.
function groups(prop, checks) {
  const c = marketData().conditions, market = marketOf(prop);
  const of = (g) => checks.filter((x) => x.group === g);
  return [
    ...ruleList("The deal's own numbers", of('deal')),
    ...ruleList(`Today's rates, ${c.ratesAsOf ? 'as of' : 'entered'} ${fmt.shortDate(ratesDate(c))}`, of('rates'),
      conditionsAge({ asOf: ratesDate(c) }).stale ? 'These rates are over 30 days old. Update them in Market conditions on the Markets page.' : ''),
    ...(market ? ruleList(`Against its market: ${market.name}`, of('market'))
      : ruleList('Against its market', [], 'Choose a market in Details to compare this deal with it.')),
    ...(of('address').length ? ruleList('Around its address', of('address')) : []),
  ];
}

/** { card, paint(m) }: the card, and the refresh the dashboard calls with each
 *  new compute() result. The dialog also leads to the deal's comps, and to what is around
 *  its address; either takes its place. */
export function checksCard({ prop, onEdit, loadListings, censusKey }) {
  const btn = el('button', { class: 'photos-btn checks-btn', type: 'button', ...OPENS });
  // worked out when shown: the press may be what commits an edit, before the page repaints
  const list = (close) => ({
    title: 'Deal checks', className: 'checks-modal',
    body: [compsLines(prop, async () => { await close(); openComps({ prop, onEdit, loadListings }, btn); }),
      aroundLines(prop, async () => { await close(); openAround({ prop, onEdit, censusKey }, btn); }),
      ...groups(prop, dealChecks(prop, compute(prop)))],
  });
  btn.addEventListener('click', () => showWindow(`checks ${prop.id}`, btn, list));
  fillWindow(`checks ${prop.id}`, btn, list);
  keepAround({ prop, onEdit, censusKey }, btn);
  const card = el('section', { class: 'dash-card', 'aria-label': 'Deal checks' }, [
    el('div', { class: 'dash-card__head checks-head' }, [el('span', { class: 'eyebrow', text: 'Deal checks' }), btn]),
  ]);
  function paint(m) {
    const { passed, judged } = checkTally(dealChecks(prop, m));
    btn.textContent = judged ? `${passed} of ${judged} pass` : 'No data yet';
  }
  return { card, paint };
}
