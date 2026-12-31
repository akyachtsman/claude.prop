// views/upload-box.js — the house upload box (design.md §13) for files kept with a
// deal, and what a dialog's Save does with them. Chosen files wait in the box, each
// with a ×, and are sent only on Save, so Cancel leaves nothing behind.

import { el, render, toast, busy } from '../dom.js';
import { PICTURES, acceptOf, judge, sizeText } from '../dealfiles.js';
import { canKeep, keepFile, readyPhoto, settleFiles, takeBack } from '../filestore.js';

/** `takes` is DOCUMENTS or PICTURES (js/dealfiles.js); `words` say what to drag here;
 *  `onChange` runs when a file is added or taken off. */
export function uploadBox({ takes, words, onChange }) {
  const photosOnly = !takes.kinds.includes('pdf');
  let waiting = [];   // [{ name, kind, blob, picture }]
  let reading = null;   // while chosen files are read: whether all of them could be
  const picker = el('input', { type: 'file', accept: acceptOf(takes), multiple: true, hidden: true, 'aria-label': words });
  const choose = el('button', { class: 'btn', type: 'button', text: 'Choose file', 'data-writes': '', onclick: () => picker.click() });
  const list = el('ul', { class: 'upload-list' });
  const box = el('div', { class: 'upload deal-upload' }, [
    window.House.icon('upload'), el('span', { text: `${words}, or` }), choose, picker, list,
    el('span', { class: 'upload-limits', text: `${takes.limits}. Private to your account.` }),
  ]);
  const node = el('div', {}, [box]);
  const say = (text) => window.House.message(box, text);

  const forget = (f) => { if (f.picture) URL.revokeObjectURL(f.picture); };
  function paint() {
    list.hidden = !waiting.length;
    render(list, waiting.map((f) => el('li', {}, [
      f.picture ? el('img', { src: f.picture, alt: '' }) : null,
      el('span', { text: `${f.name}, ${sizeText(f.blob.size)}` }),
      el('button', { class: 'btn btn-icon', type: 'button', 'aria-label': `Remove ${f.name}`, title: `Remove ${f.name}`, onclick: () => {
        waiting = waiting.filter((x) => x !== f); forget(f); paint(); say(''); onChange(); choose.focus();
      } }, [window.House.icon('x')]),
    ])));
  }

  let refused = [];
  function add(files) {
    if (!files.length || (choose.disabled && !reading)) return;
    if (!reading) { refused = []; say(''); }
    const all = (reading || Promise.resolve()).then(() => read(files));   // more dropped meanwhile wait their turn
    reading = all;
    all.finally(() => { if (reading === all) reading = null; });
  }
  async function read(files) {
    const before = waiting.length;
    const done = busy(choose, 'Reading…', { timed: false });   // read on this device: slow is not lost
    for (const file of files) {
      try {
        // Only the start is read here: enough to tell what it is.
        const { kind, why } = judge(new Uint8Array(await file.slice(0, 4096).arrayBuffer()), file, takes);
        if (!kind) { refused.push(why); continue; }
        const isPhoto = PICTURES.kinds.includes(kind), blob = isPhoto ? await readyPhoto(file, { toRead: !photosOnly }) : file;
        waiting.push({ name: file.name, kind: isPhoto ? 'jpg' : kind, blob, picture: isPhoto ? URL.createObjectURL(blob) : null });
      } catch (e) { refused.push(`${file.name} could not be read. Try saving it again.`); }
    }
    done(); choose.disabled = false;
    paint();
    if (refused.length) say(refused.join(' '));
    if (waiting.length > before) onChange();
    return !refused.length;
  }
  picker.addEventListener('input', (e) => e.stopPropagation());   // to the dialog it would be a change, even when every file is refused
  picker.addEventListener('change', () => { const files = [...picker.files]; picker.value = ''; add(files); });
  const over = (on) => (e) => { if (on !== null) e.preventDefault(); box.classList.toggle('is-over', !!on); };
  box.addEventListener('dragover', over(true));
  box.addEventListener('dragleave', over(null));
  box.addEventListener('drop', (e) => { over(false)(e); add([...e.dataTransfer.files]); });
  paint();

  return {
    node, count: () => waiting.length, focus: () => choose.focus(),
    /** While chosen files are read, a promise: false when one was refused, which the box says. */
    reading: () => reading,
    /** Send what waits: what the deal keeps for each, or null after saying why not. */
    async send(dealId) {
      const bar = el('progress', { class: 'upload-bar', max: '1', value: '0', 'aria-label': 'Uploading' });
      const kept = [], all = waiting.reduce((a, f) => a + f.blob.size, 0);
      let before = 0;
      say('');
      const done = busy(choose, 'Uploading…', { timed: false });   // each upload is given up when it stops moving (js/cloud.js)
      list.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      box.append(bar);
      try {
        for (const f of waiting) {
          try { kept.push(await keepFile(dealId, f, (part) => { bar.value = (before + part * f.blob.size) / all; })); }
          catch (e) {
            say(e.isFull ? `${f.name} was not kept: your account's 5 GB for files is full. Delete some first.`
              : e.noAnswer ? `No answer came while uploading ${f.name}. Check your connection and press Save again.`
              : `${f.name} could not be uploaded. Check your connection and press Save again.`);
            takeBack(dealId, kept.map((k) => k.path));   // not waited for: the connection may be what failed
            return null;
          }
          before += f.blob.size;
        }
        return kept;
      } finally {
        bar.remove(); done(); choose.disabled = false;
        list.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      }
    },
    close: () => waiting.forEach(forget),
  };
}

/** Ask before a kept file is taken off, as its × is pressed. Resolves to whether to. */
export const sureToDelete = async (name, opener) => !canKeep() || window.House.confirm({
  title: `Delete ${name}?`,
  body: 'Are you sure you want to delete it? Once you press Save it is gone from your account for good, and Undo does not bring it back.',
  confirm: 'Delete', kind: 'delete', opener,
});

/** Once number `i` is off a list: to the × now in its place, or the last one. With none left, to
 *  Choose file, not a text box (`other`, when there is nothing to choose), which opens a phone's keyboard. */
export const focusNext = (removes, i, upload, other) => (removes[Math.min(i, removes.length - 1)] || (canKeep() ? upload : other)).focus();

/** A dialog's Save, for what it keeps in files: send what waits. Resolves to what was
 *  sent, or null with the dialog as it was. Nothing is deleted yet: settle() does that. */
export async function saveFiles({ dialog, save, upload, dealId }) {
  // Nothing in the dialog can be changed meanwhile: what is saved is what was there when Save was pressed.
  let idle = null;   // gives Save its own words back
  const hold = (doing) => {
    if (idle) idle(); idle = null;
    dialog.setBusy(!!doing); dialog.box.querySelector('.dialog-body').inert = !!doing;
    if (doing) idle = busy(save, doing, { timed: false });   // reading ends here, uploads by their own limit
  };
  if (upload.reading()) {   // what was chosen is meant to be kept
    hold('Reading…');
    const all = await upload.reading();
    hold('');
    if (!all) { save.focus(); return null; }
  }
  if (!upload.count()) return [];
  hold('Uploading…');
  let sent = null;
  try { sent = await upload.send(dealId); } finally { hold(''); }
  if (!sent && !canKeep()) dialog.close();   // signed out meanwhile: the sign-in page is what shows
  return sent;
}

/** Straight after the dialog's change was saved or refused: delete what was taken off,
 *  or take back what was sent. */
export async function settle(dealId, kept, off) {
  try { await settleFiles(dealId, { kept: kept.map((f) => f.path), off: off.map((f) => f.path) }); }
  catch (e) {
    const one = off.length === 1;
    toast(`${one ? off[0].name.replace(/^this photo$/, 'This photo') : 'Some files'} could not be deleted from your account. ${one ? 'It is' : 'They are'} off the deal, and ${one ? 'goes' : 'go'} for good at the latest when the deal is deleted.`, { error: true });
  }
}
