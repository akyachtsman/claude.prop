// views/dashboard-log.js — the Progress card's Log button and the dialog it opens:
// dated notes, offers and counters with their prices, and the deal's papers: files
// kept in the account (FR-65) and links (js/log.js). It works on a copy, like the photo
// gallery: Save stores it as one undo step, Cancel leaves the deal as it was.

import { el, render, houseDialog, field, cancelButton, primaryButton, toast, viewOnlyOffline, noFileDrop } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { safeImageUrl as safeUrl } from '../media.js';
import { KINDS, isPriced, logOf, linkName } from '../log.js';
import { DOCUMENTS, opensHere, sizeText } from '../dealfiles.js';
import { addressesOf, canKeep } from '../filestore.js';
import { cardButton } from './dashboard-dialogs.js';
import { saveFiles, settle, sureToDelete, uploadBox } from './upload-box.js';

const today = () => new Date().toLocaleDateString('en-CA');

export function logButton({ prop, onEdit }) {
  const button = cardButton('', '', open);
  button.classList.add('escrow-btn');
  function paint() {
    const { notes, links, files } = logOf(prop), n = notes.length + links.length + files.length;
    button.textContent = n ? `Log (${n})` : 'Log';
    button.setAttribute('aria-label', n ? `Deal log, ${n} ${n === 1 ? 'entry' : 'entries'}` : 'Deal log');
  }

  function open(opener) {
    const before = logOf(prop);
    let { notes, links, files } = logOf(prop);
    let at = null;   // where each file opens, once known
    const noteList = el('ul', { class: 'log-list' }), fileList = el('ul', { class: 'log-list' }), linkList = el('ul', { class: 'log-list' });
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
      paintFiles();
      noteList.hidden = !notes.length;
      linkList.hidden = !links.length;
    }
    const opens = new Map();   // path -> what opens the file in its row
    function paintFiles() {
      files.forEach((f) => opens.set(f.path, fileLink(f)));
      render(fileList, files.map((f) => row(f.name, [el('div', { class: 'log-file' }, [opens.get(f.path), el('span', { class: 'view-note', text: `${sizeText(f.size)}${f.on ? `, added ${fmt.shortDate(f.on)}` : ''}` })])],
        async (e) => { if (await sureToDelete(f.name, e.currentTarget)) take(() => { files = files.filter((x) => x !== f); }, afterFile); })));
      fileList.hidden = !files.length;
    }
    // Once a file is off: to the next one, or to Choose file. Not into a text box, which opens a phone's keyboard.
    const afterFile = { focus: () => (fileList.querySelector('.log-remove') || (canKeep() ? upload.node.querySelector('.btn:not(.btn-icon)') : name)).focus() };
    // A file opens at an address made for it when the log is opened.
    function fileLink(f) {
      if (!at) return el('span', { text: f.name });
      if (!at.has(f.path)) return el('span', { text: `${f.name}: ${canKeep() ? 'this file is no longer in your account.' : 'sign in to open this file.'}` });
      const url = at.get(f.path);
      return opensHere(f.path)
        ? el('a', { class: 'link-action', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${f.name}, opens in a new tab`, text: `${f.name} ↗` })
        : el('a', { class: 'link-action', href: `${url}&download=${encodeURIComponent(f.name)}`, 'aria-label': `Download ${f.name}`, text: f.name });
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

    const upload = uploadBox({ takes: DOCUMENTS, words: 'Drag an offering memorandum, rent roll or lease here', onChange: () => d.setDirty(true) });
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
        canKeep() ? upload.node : null,
        fileList,
        el('div', { class: 'log-form log-form--link' }, [field('Name', name), field('Link', url)]),
        el('div', { class: 'log-add' }, [add('Add link', addLink)]),
        linkList,
      ].filter(Boolean),
      footer: [cancelButton(), save],
    });
    paintLists();
    viewOnlyOffline(d);
    noFileDrop(d.box);
    d.done.then(upload.close);
    if (files.length) {
      const askAddresses = () => addressesOf(files.map((f) => f.path)).then((found) => {
        if (at && files.every((f) => at.get(f.path) === found.get(f.path))) return;
        if (!at) window.House.message(fileList, '');
        at = found;
        for (const f of files) {   // in place: the rows, and the keyboard's place in them, stay
          const was = opens.get(f.path), now = fileLink(f);
          if (was.href && now.href) was.href = now.href;
          else { was.replaceWith(now); opens.set(f.path, now); }
        }
      }, () => { if (!at) window.House.message(fileList, "Your files can't be opened right now. Check your connection, then open the log again."); });
      askAddresses();
      const again = setInterval(askAddresses, 5 * 60 * 1000);   // an address dies after an hour; the log may stay open longer
      d.done.then(() => clearInterval(again));
    }
    save.addEventListener('click', async () => {
      // Something typed and not added yet is meant to be kept.
      if ((noteTyped() && !addNote()) || (linkTyped() && !addLink())) return;
      const off = before.files.filter((f) => !files.some((x) => x.path === f.path));
      const kept = await saveFiles({ dialog: d, save, upload, dealId: prop.id });
      if (!kept) return;
      if (kept.length + off.length && !button.isConnected) {   // Back was pressed before Save or while it was uploading: another page is up, or this one anew
        settle(prop.id, kept, []); d.close(); toast('You left the deal, so its log was not saved.', { error: true }); return;
      }
      const next = logOf({ log: { notes, links, files: [...files, ...kept] } });
      d.close();
      if (JSON.stringify(next) === JSON.stringify(before)) return;
      prop.log = next;
      paint();
      const saved = onEdit();   // a refused save says so itself
      settle(prop.id, kept, off);
      if (saved) toast('Deal log saved.');
    });
  }
  paint();
  return { button };
}
