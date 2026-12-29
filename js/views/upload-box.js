// views/upload-box.js — the house upload box (design.md §13) for files kept with a
// deal, and what a dialog's Save does with them. Chosen files wait in the box, each
// with a ×, and are sent only on Save, so Cancel leaves nothing behind.

import { el, render } from '../dom.js';
import { acceptOf, judge, sizeText } from '../dealfiles.js';
import { deleteFiles, keepFile, readyPhoto } from '../filestore.js';

/** `takes` is DOCUMENTS or PICTURES (js/dealfiles.js); `words` say what to drag here;
 *  `onChange` runs when a file is added or taken off. */
export function uploadBox({ takes, words, onChange }) {
  const photosOnly = !takes.kinds.includes('pdf');
  let waiting = [];   // [{ name, kind, blob, picture }]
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

  async function add(files) {
    if (!files.length || choose.disabled) return;
    const refused = [];
    say('');
    choose.disabled = true; choose.textContent = 'Reading…';
    for (const file of files) {
      try {
        // Only the start is read here: enough to tell what it is.
        const { kind, why } = judge(new Uint8Array(await file.slice(0, 4096).arrayBuffer()), file, takes);
        if (!kind) { refused.push(why); continue; }
        const blob = photosOnly ? await readyPhoto(file) : file;
        const isPhoto = photosOnly || ['jpg', 'png', 'webp'].includes(kind);
        waiting.push({ name: file.name, kind: photosOnly ? 'jpg' : kind, blob, picture: isPhoto ? URL.createObjectURL(blob) : null });
      } catch (e) { refused.push(`${file.name} could not be read. Try saving it again.`); }
    }
    choose.disabled = false; choose.textContent = 'Choose file';
    paint();
    if (refused.length) say(refused.join(' '));
    onChange();
  }
  picker.addEventListener('change', () => { const files = [...picker.files]; picker.value = ''; add(files); });
  const over = (on) => (e) => { if (on !== null) e.preventDefault(); box.classList.toggle('is-over', !!on); };
  box.addEventListener('dragover', over(true));
  box.addEventListener('dragleave', over(null));
  box.addEventListener('drop', (e) => { over(false)(e); add([...e.dataTransfer.files]); });
  paint();

  return {
    node, say, count: () => waiting.length,
    /** Send what waits: what the deal keeps for each, or null after saying why not. */
    async send(dealId) {
      const bar = el('progress', { class: 'upload-bar', max: '1', value: '0', 'aria-label': 'Uploading' });
      const kept = [], all = waiting.reduce((a, f) => a + f.blob.size, 0);
      let before = 0;
      say(''); choose.disabled = true; choose.textContent = 'Uploading…';
      list.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      box.append(bar);
      try {
        for (const f of waiting) {
          try { kept.push(await keepFile(dealId, f, (part) => { bar.value = (before + part * f.blob.size) / all; })); }
          catch (e) {
            say(e.isFull ? `${f.name} was not kept: your account's 5 GB for files is full. Delete some first.`
              : `${f.name} could not be uploaded. Check your connection and press Save again.`);
            await tidy(kept);
            return null;
          }
          before += f.blob.size;
        }
        return kept;
      } finally {
        bar.remove(); choose.disabled = false; choose.textContent = 'Choose file';
        list.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      }
    },
    close: () => waiting.forEach(forget),
  };
}

/** Take back files sent for a change that was then not saved. Nothing names them, so
 *  one that will not go does no harm. */
export async function tidy(kept) {
  try { await deleteFiles(kept.map((f) => f.path)); } catch (e) { console.warn('Unused files left in storage', e); }
}

/** A dialog's Save, for what it keeps in files: ask before deleting the kept files
 *  taken off (`off`, [{ path, name }]), send what waits, then delete. Resolves to what
 *  was sent, or null with the dialog as it was. */
export async function saveFiles({ dialog, save, upload, dealId, off }) {
  if (!off.length && !upload.count()) return [];
  if (off.length && !await window.House.confirm({
    title: off.length === 1 ? `Delete ${off[0].name}?` : `Delete ${off.length} files?`,
    body: `${off.length === 1 ? 'It is' : 'They are'} deleted from your account for good. Undo does not bring ${off.length === 1 ? 'it' : 'them'} back.`,
    confirm: 'Delete', kind: 'delete', opener: save,
  })) return null;
  const was = save.textContent;
  dialog.setBusy(true); save.disabled = true; save.textContent = upload.count() ? 'Uploading…' : 'Saving…';
  try {
    const kept = await upload.send(dealId);
    if (!kept) return null;
    try { await deleteFiles(off.map((f) => f.path)); }
    catch (e) {
      upload.say(`${off.length === 1 ? off[0].name : 'The files'} could not be deleted. Check your connection and press Save again.`);
      await tidy(kept);
      return null;
    }
    return kept;
  } finally { dialog.setBusy(false); save.disabled = false; save.textContent = was; }
}
