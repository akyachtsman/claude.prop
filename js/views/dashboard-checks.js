// views/dashboard-checks.js — the dashboard's Deal checks card: one button that
// says how many of the deal's checks (js/checks.js) pass, opening the full list.
// A dialog rather than more tiles keeps the dashboard on one screen (S11).

import { el, houseDialog } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { dealChecks, checkTally } from '../checks.js';
import { conditionsAge, marketData, marketOf } from '../markets.js';
import { ruleList } from './rule-list.js';

// The three groups, each under a heading that says what it is judged against.
function groups(prop, checks) {
  const c = marketData().conditions, market = marketOf(prop);
  const of = (g) => checks.filter((x) => x.group === g);
  return [
    ...ruleList("The deal's own numbers", of('deal')),
    ...ruleList(`Today's rates, entered ${fmt.shortDate(c.asOf)}`, of('rates'),
      conditionsAge(c).stale ? 'These rates are over 30 days old. Update them in Market conditions on the Markets page.' : ''),
    ...(market ? ruleList(`Against its market: ${market.name}`, of('market'))
      : ruleList('Against its market', [], 'Choose a market in Details to compare this deal with it.')),
  ];
}

/** { card, paint(m) }: the card, and the refresh the dashboard calls with each
 *  new compute() result. */
export function checksCard(prop) {
  const btn = el('button', { class: 'photos-btn checks-btn', type: 'button', 'aria-haspopup': 'dialog' });
  btn.addEventListener('click', () => houseDialog({
    title: 'Deal checks', className: 'checks-modal', opener: btn,
    // worked out now: this press may be what commits an edit, before the page repaints
    body: groups(prop, dealChecks(prop, compute(prop))),
  }));
  const card = el('section', { class: 'dash-card', 'aria-label': 'Deal checks' }, [
    el('div', { class: 'dash-card__head checks-head' }, [el('span', { class: 'eyebrow', text: 'Deal checks' }), btn]),
  ]);
  function paint(m) {
    const { passed, judged } = checkTally(dealChecks(prop, m));
    btn.textContent = judged ? `${passed} of ${judged} pass` : 'No data yet';
  }
  return { card, paint };
}
