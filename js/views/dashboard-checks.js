// views/dashboard-checks.js — the dashboard's Deal checks card: one button that
// says how many of the deal's checks (js/checks.js) pass, opening the full list.
// A dialog rather than more tiles keeps the dashboard on one screen (S11).

import { el, houseDialog } from '../dom.js';
import { compute } from '../model.js';
import { dealChecks, checkTally } from '../checks.js';

const PILL = new Map([
  [true, ['pill pill-success', 'Pass']], [false, ['pill pill-danger', 'Fail']], [null, ['pill', 'No data']],
]);

function checkRow({ label, why, text, bar, pass, missing }) {
  const [cls, word] = PILL.get(pass);
  return el('li', { class: 'check-item' }, [
    el('div', { class: 'check-item__head' }, [
      el('span', { class: cls, text: word }),
      el('span', { class: 'check-item__label', text: label }),
      el('span', { class: 'check-item__value', text: pass === null ? missing : `${text}, ${bar}` }),
    ]),
    el('p', { class: 'check-item__why', text: why }),
  ]);
}

/** { card, paint(m) }: the card, and the refresh the dashboard calls with each
 *  new compute() result. */
export function checksCard(prop) {
  const btn = el('button', { class: 'photos-btn checks-btn', type: 'button', 'aria-haspopup': 'dialog' });
  btn.addEventListener('click', () => houseDialog({
    title: 'Deal checks', className: 'checks-modal', opener: btn,
    // worked out now: this press may be what commits an edit, before the page repaints
    body: [el('ul', { class: 'check-list' }, dealChecks(prop, compute(prop)).map(checkRow))],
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
