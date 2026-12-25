// views/verdict-pill.js — a deal's verdict against the buying criteria
// (js/criteria.js), as the house status pill (design.md §14). Its reason is on
// hover; the places with room print the reason beside it.

import { el } from '../dom.js';
import { verdict } from '../criteria.js';

export function verdictPill(m) {
  const { pass, word, reason } = verdict(m);
  return el('span', { class: 'pill verdict' + (pass === null ? '' : pass ? ' pill-success' : ' pill-danger'), title: reason || null, text: word });
}
