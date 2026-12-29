// views/dashboard-escrow.js — the Progress card's Escrow button, there while a
// deal is under contract, and the dialog it opens: the deposit, the dates and
// the papers to collect (js/escrow.js). A dialog, so the dashboard stays on one
// screen (S11). Nothing is stored until Save, which is one undo step.

import { el, houseDialog, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { inEscrow, isLate } from '../property.js';
import { DEADLINES, DOCUMENTS, escrowOf, openDeadlines, papersIn } from '../escrow.js';
import { cardButton } from './dashboard-dialogs.js';
import { keepNumber } from './fields.js';

const DAY = 864e5;
/** "In 12 days", "Today", "3 days late"; days are counted on this device's clock. */
export function away(date) {
  const days = Math.round((Date.parse(date) - Date.parse(new Date().toLocaleDateString('en-CA'))) / DAY);
  if (!days) return 'Today';
  const n = `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'}`;
  return days > 0 ? `In ${n}` : `${n} late`;
}

/** A ticked line: { box, node }. */
export function tick(checked, text, note) {
  const box = el('input', { type: 'checkbox', class: 'checkbox', checked: checked ? true : null });
  return { box, node: el('label', { class: 'escrow-tick' }, [box, el('span', {}, [text, note ? el('small', { text: note }) : null])]) };
}

export function escrowButton({ prop, onEdit }) {
  const button = cardButton('', '', open);
  button.classList.add('escrow-btn');
  function paint() {
    button.hidden = !inEscrow(prop);
    const late = openDeadlines(prop).filter((d) => isLate(d.date)).length;
    const started = !!prop.escrow;
    button.textContent = late ? `Escrow: ${late} late` : started ? `Escrow: ${papersIn(prop)} of ${DOCUMENTS.length} papers` : 'Add escrow dates';
    button.classList.toggle('neg', late > 0);
    button.setAttribute('aria-label', button.textContent);
  }

  function open(opener) {
    const now = escrowOf(prop);
    const deposit = keepNumber(el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'e.g. 25,000', value: now.deposit ? fmt.numberField(now.deposit) : '' }), true);
    const dates = DEADLINES.map(([key, label]) => {
      const input = el('input', { class: 'input', type: 'date', value: now.dates[key] || '' });
      // Closing is done when the stage says Closed.
      const met = key === 'closing' ? null : tick(now.met[key], 'Done');
      if (met) met.box.setAttribute('aria-label', `${label}: done`);
      const when = el('span', { class: 'escrow-when' });
      const sync = () => {
        const done = !!met && met.box.checked;
        when.textContent = input.value && !done ? away(input.value) : '';
        when.classList.toggle('neg', !done && isLate(input.value));
      };
      input.addEventListener('input', sync);
      if (met) met.box.addEventListener('change', sync);
      sync();
      return { key, input, met, node: el('div', { class: 'escrow-date' }, [field(label, input), met && met.node, when]) };
    });
    const papers = DOCUMENTS.map(([key, name, why]) => ({ key, ...tick(now.papers[key], name, why) }));
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Escrow', className: 'escrow-modal', opener,
      body: [
        el('p', { text: 'Each date shows in Next steps on Home until you mark it done.' }),
        el('div', { class: 'desc-grid' }, [field('Deposit $', deposit)]),
        el('div', { class: 'escrow-dates' }, dates.map((x) => x.node)),
        el('h3', { text: 'Papers to collect' }),
        el('div', { class: 'escrow-papers' }, papers.map((x) => x.node)),
      ],
      footer: [cancelButton(), save],
    });
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const ticked = (list) => Object.fromEntries(list.filter((x) => x.box.checked).map((x) => [x.key, true]));
      const next = {
        deposit: Math.max(0, commitNumericInput(deposit.value, { money: true }).value),
        dates: Object.fromEntries(dates.filter((x) => x.input.value).map((x) => [x.key, x.input.value])),
        met: ticked(dates.filter((x) => x.met).map((x) => ({ key: x.key, box: x.met.box }))),
        papers: ticked(papers),
      };
      const changed = JSON.stringify(next) !== JSON.stringify(now);
      d.close();
      if (!changed) return;
      prop.escrow = next;
      paint();
      if (onEdit()) toast('Escrow saved.');   // a refused save says so itself
    });
  }
  paint();
  return { button, paint };
}
