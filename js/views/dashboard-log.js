// views/dashboard-log.js — the Progress card's Log button and the dialog it opens:
// dated notes, offers and counters with their prices, and links to the deal's
// papers (js/log.js). It works on a copy, like the photo gallery: Save stores it
// as one undo step, Cancel leaves the deal as it was.

import { el, render, houseDialog, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { safeImageUrl as safeUrl } from '../media.js';
import { KINDS, isPriced, logOf, linkName } from '../log.js';
import { cardButton } from './dashboard-dialogs.js';

const today = () => new Date().toLocaleDateString('en-CA');

export function logButton({ prop, onEdit }) {
  const button = cardButton('', '', open);
  button.classList.add('escrow-btn');
  function paint() {
    const { notes, links } = logOf(prop), n = notes.length + links.length;
    button.textContent = n ? `Log (${n})` : 'Log';
    button.setAttribute('aria-label', n ? `Deal log, ${n} ${n === 1 ? 'entry' : 'entries'}` : 'Deal log');
  }

  function open(opener) {
    const before = logOf(prop);
    let { notes, links } = logOf(prop);
    const noteList = el('ul', { class: 'log-list' }), linkList = el('ul', { class: 'log-list' });
    const text = (props) => el('input', { class: 'input', type: 'text', autocomplete: 'off', ...props });
    const on = el('input', { class: 'input', type: 'date', value: today() });
    const kind = el('select', { class: 'input' }, KINDS.map((k) => el('option', { value: k, text: k })));
    const price = text({ inputmode: 'decimal', placeholder: 'e.g. 1,250,000' });
    const words = el('textarea', { class: 'input', rows: '2', placeholder: 'e.g. Broker says the seller has another offer' });
    const name = text({ placeholder: 'e.g. Rent roll' }), url = text({ inputmode: 'url', placeholder: 'e.g. https://drive.google.com/…' });
    const priceField = field('Price $', price);
    const showPrice = () => { priceField.hidden = !isPriced(kind.value); };
    kind.addEventListener('change', showPrice);
    showPrice();

    const row = (label, inside, remove) => el('li', {}, [
      el('div', { class: 'log-entry' }, inside),
      el('button', { class: 'btn btn-icon log-remove', type: 'button', 'aria-label': `Remove ${label}`, title: `Remove ${label}`, onclick: remove }, [window.House.icon('x')]),
    ]);
    function paintLists() {
      notes = logOf({ log: { notes } }).notes;
      render(noteList, notes.map((n) => row(`${n.kind.toLowerCase()} of ${fmt.shortDate(n.on)}`, [
        el('strong', { text: `${fmt.shortDate(n.on)}, ${n.kind}${n.price ? ` ${fmt.money(n.price)}` : ''}` }),
        n.text ? el('span', { text: n.text }) : null,
      ], () => take(() => { notes = notes.filter((x) => x !== n); }, words))));
      render(linkList, links.map((l) => row(linkName(l), [
        el('a', { class: 'link-action', href: l.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${linkName(l)}, opens in a new tab`, text: `${linkName(l)} ↗` }),
      ], () => take(() => { links = links.filter((x) => x !== l); }, name))));
      noteList.hidden = !notes.length;
      linkList.hidden = !links.length;
    }
    function take(change, focusOn) { change(); paintLists(); d.setDirty(true); focusOn.focus(); }

    // Each returns false when what is typed cannot be added, and says why there.
    const noteTyped = () => words.value.trim() !== '' || (isPriced(kind.value) && price.value.trim() !== '');
    function addNote() {
      const amount = isPriced(kind.value) ? Math.max(0, commitNumericInput(price.value, { money: true }).value) : 0;
      const bad = !noteTyped() ? [words, 'Write what happened first.'] : isPriced(kind.value) && !amount ? [price, `Enter the ${kind.value.toLowerCase()} price.`]
        : !on.value ? [on, 'Pick the day it happened.'] : null;
      if (bad) { window.House.message(...bad); bad[0].focus(); return false; }
      take(() => { notes = [{ on: on.value, kind: kind.value, text: words.value.trim(), price: amount }, ...notes]; }, words);
      words.value = ''; price.value = '';
      return true;
    }
    const linkTyped = () => (name.value + url.value).trim() !== '';
    function addLink() {
      const at = safeUrl(url.value);
      if (!at) { window.House.message(url, 'Paste a link that starts with http:// or https://.'); url.focus(); return false; }
      take(() => { links = [...links, { name: name.value.trim(), url: at }]; }, name);
      name.value = ''; url.value = '';
      return true;
    }

    const add = (label, run) => el('button', { class: 'btn', type: 'button', text: label, 'data-writes': '', onclick: run });
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Deal log', className: 'log-modal', opener,
      body: [
        el('div', { class: 'log-form' }, [field('Day', on), field('What', kind), priceField]),
        field('What happened', words),
        el('div', { class: 'log-add' }, [add('Add to log', addNote)]),
        noteList,
        el('h3', { text: 'Documents' }),
        el('div', { class: 'log-form log-form--link' }, [field('Name', name), field('Link', url)]),
        el('div', { class: 'log-add' }, [add('Add link', addLink)]),
        linkList,
      ],
      footer: [cancelButton(), save],
    });
    paintLists();
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      // Something typed and not added yet is meant to be kept.
      if ((noteTyped() && !addNote()) || (linkTyped() && !addLink())) return;
      const next = logOf({ log: { notes, links } });
      d.close();
      if (JSON.stringify(next) === JSON.stringify(before)) return;
      prop.log = next;
      paint();
      if (onEdit()) toast('Deal log saved.');   // a refused save says so itself
    });
  }
  paint();
  return { button };
}
