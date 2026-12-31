// views/papers.js — the file box that takes a rent roll or offering memorandum (Import,
// FR-57), and the step that asks for one when a listing has just become a deal (FR-59).
// A file is read here, on the device; what it says is shown by views/import-review.js
// before anything is saved.

import { el, houseDialog, cancelButton, noFileDrop, busy } from '../dom.js';
import { readFile, Unreadable, ACCEPT, MOST_MB } from '../docfile.js';
import { readDocument, readSomething } from '../docread.js';
import { safeImageUrl as safeUrl } from '../media.js';

/** What the pages from `getPages()` say, or null after saying under `box` why not. */
export async function readPages(box, name, getPages) {
  try {
    const pages = await getPages(), reading = readDocument(pages);
    if (pages.of > pages.length) reading.notes.push({ ok: false, text: `Only the first ${pages.length} of its ${pages.of} pages were read.` });
    if (!readSomething(reading)) throw new Unreadable('No tenants, expenses or property details were found in it. A rent roll needs a row of headings such as Tenant, SF and Rent.');
    return reading;
  } catch (e) {
    if (!(e instanceof Unreadable)) console.warn(e);
    window.House.message(box, `${name && `${name}: `}${e instanceof Unreadable ? e.message : 'This could not be read. Try saving it again, or as Excel.'}`);
    return null;
  }
}

/** The box (design.md §13): a file chosen or dropped is read, `onStart()` first, then
 *  `onRead(reading, fileName, file)`, with a null reading when it could not be. */
export function docDrop({ onStart = () => {}, onRead }) {
  const picker = el('input', { type: 'file', accept: ACCEPT, hidden: true });
  const chooseBtn = el('button', { class: 'btn', type: 'button', text: 'Choose file', onclick: () => picker.click() });
  const box = el('div', { class: 'upload import-upload' }, [
    window.House.icon('upload'), el('span', { text: 'Drag a rent roll or offering memorandum here, or' }), chooseBtn, picker,
    el('span', { class: 'upload-limits', text: `PDF, Excel or CSV, up to ${MOST_MB} MB. It is read on this device.` }),
  ]);
  const take = async (file) => {
    if (!file || chooseBtn.disabled) return;
    window.House.message(box, '');
    onStart();
    const done = busy(chooseBtn, 'Reading\u2026', { timed: false });   // read on this device: slow is not lost
    const reading = await readPages(box, file.name, () => readFile(file, (n, of) => { chooseBtn.textContent = `Reading page ${n} of ${of}\u2026`; }));
    done(); chooseBtn.disabled = false;
    onRead(reading, file.name, file);
  };
  picker.addEventListener('input', (e) => e.stopPropagation());   // to the dialog it would be typing, which Escape keeps
  picker.addEventListener('change', () => { take(picker.files[0]); picker.value = ''; });
  const over = (on) => (e) => { if (on !== null) e.preventDefault(); box.classList.toggle('is-over', !!on); };
  box.addEventListener('dragover', over(true));
  box.addEventListener('dragleave', over(null));
  box.addEventListener('drop', (e) => { over(false)(e); take(e.dataTransfer.files[0]); });
  return { box, chooseBtn };
}

/** Ask for the rent roll or memorandum of `deal`, just made from a listing. Resolves to
 *  { reading, fileName, file }, or null: Not now, also while a file is still being read, or the
 *  deal was not saved after all (`landed` says false). The app never fetches the file: the
 *  listing is a link the person opens. */
export function askForPapers(deal, landed) {
  const url = safeUrl(deal.info.source);
  const drop = docDrop({
    onRead: (reading, fileName, file) => { if (reading) d.close({ reading, fileName, file }); },
  });
  const d = houseDialog({
    title: 'Add its rent roll', className: 'papers-modal', initialFocus: drop.chooseBtn,
    body: [
      el('p', { text: `${deal.name || 'The listing'} is in your properties. Add its rent roll or offering memorandum and the tenants and expenses are filled in too.` }),
      drop.box,
      url && el('p', { class: 'view-note' }, ['No file yet? Download it from the listing first: ',
        el('a', { class: 'link-action', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Open the listing, opens in a new tab', text: 'Open the listing \u2197' })]),
    ],
    footer: [cancelButton('Not now')],
  });
  noFileDrop(d.box);
  landed.then((ok) => { if (!ok) d.close(); });
  return d.done.then((v) => (v && v.reading ? v : null));
}
