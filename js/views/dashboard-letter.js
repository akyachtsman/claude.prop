// views/dashboard-letter.js — the Progress card's Letter button, there until a
// deal is under contract, and the dialog it opens: a letter of intent written from
// the deal (js/letter.js), to edit, copy or print. The words follow the numbers
// until they are edited by hand. Nothing is stored until Save, and nothing is sent.

import { el, houseDialog, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import { letterOf, letterText, wantsLetter } from '../letter.js';
import { numberInput } from './criteria-form.js';
import { cardButton } from './dashboard-dialogs.js';

// Only the letter goes on paper (project.css, @media print).
function printLetter(text) {
  const page = el('pre', { class: 'letter-print', text });
  document.body.append(page);
  document.body.classList.add('is-printing-letter');
  const done = () => { page.remove(); document.body.classList.remove('is-printing-letter'); };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
}

export function letterButton({ prop, onEdit }) {
  const button = cardButton('Letter', 'Letter of intent', open);
  button.classList.add('escrow-btn');
  const paint = () => { button.hidden = !wantsLetter(prop); };

  function open(opener) {
    const now = letterOf(prop);
    const text = (key, placeholder) => el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder, value: now[key] });
    const buyer = text('buyer', 'e.g. your name or company'), seller = text('seller', 'e.g. the owner, or their broker');
    const number = (key, label, kind = 'num') => ({ key, label, ...numberInput(kind, now[key], kind === 'money') });
    const numbers = [number('deposit', 'Deposit $', 'money'), number('inspectionDays', 'Inspection, days'), number('closingDays', 'Closing, days'),
      number('financingDays', 'Loan approval, days'), number('replyDays', 'Reply within, days')];
    const financing = el('input', { type: 'checkbox', class: 'checkbox', checked: now.financing ? true : null });
    const words = el('textarea', { class: 'input letter-text', rows: '14', spellcheck: 'true' });
    let own = !!now.text;
    const terms = () => ({
      ...Object.fromEntries(numbers.map((n) => [n.key, n.key === 'deposit' ? n.value() : Math.round(n.value())])),
      buyer: buyer.value.trim(), seller: seller.value.trim(), financing: financing.checked,
    });
    const again = el('button', { class: 'btn', type: 'button', text: 'Write it again', onclick: () => { own = false; draw(); d.setDirty(true); words.focus(); } });
    const note = el('p', { class: 'view-note', role: 'status' });
    const draw = () => {
      words.value = own ? words.value : letterText(prop, terms());
      again.hidden = !own;
      note.textContent = own ? 'These are your own words, so the numbers above no longer change them.' : 'The words follow the numbers above until you edit them.';
    };
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Letter of intent', className: 'letter-modal', opener,
      body: [
        el('p', { text: 'A draft to edit, not legal advice. Have your broker or attorney read it before it goes out. Nothing is sent from here.' }),
        el('div', { class: 'desc-grid desc-grid--two' }, [field('Buyer', buyer), field('Seller', seller)]),
        el('div', { class: 'desc-grid' }, numbers.map((n) => field(n.label, n.input))),
        el('label', { class: 'escrow-tick' }, [financing, el('span', { text: 'The purchase depends on a loan' })]),
        field('The letter', words),
        note,
        el('div', { class: 'letter-actions' }, [
          el('button', { class: 'btn', type: 'button', text: 'Copy', onclick: async () => {
            try { await navigator.clipboard.writeText(words.value); toast('Letter copied.'); }
            catch (e) { words.focus(); words.select(); toast("Couldn't copy it. The letter is selected, so you can copy it yourself.", { error: true }); }
          } }),
          el('button', { class: 'btn', type: 'button', text: 'Print', onclick: () => printLetter(words.value) }),
          again,
        ]),
      ],
      footer: [cancelButton(), save],
    });
    if (own) words.value = now.text;
    draw();
    [buyer, seller, financing, ...numbers.map((n) => n.input)].forEach((i) => i.addEventListener('input', draw));
    words.addEventListener('input', () => { own = true; draw(); });
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const next = { ...terms(), text: own ? words.value : '' };
      d.close();
      if (Object.keys(next).every((k) => next[k] === now[k])) return;
      prop.letter = next;
      if (onEdit()) toast('Letter saved.');   // a refused save says so itself
    });
  }
  paint();
  return { button, paint };
}
