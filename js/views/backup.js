// views/backup.js — Backup and Load backup, in the top bar's menu.

import { el, toast, download } from '../dom.js';
import * as store from '../store.js';

export function exportData() {
  download(store.exportAll(), 'property-analytics', 'json', 'application/json');
}
const deals = (n) => `${n} deal${n === 1 ? '' : 's'}`;
// What loading a backup will do to the deals already here, in one or two sentences.
function backupWarning({ count, replaced, removed }) {
  const parts = [`The file holds ${deals(count)}.`];
  if (replaced) parts.push(`${deals(replaced)} you have now will be replaced by the file\u2019s copy, and changes made since the backup will be lost.`);
  if (removed) parts.push(`${deals(removed)} not in the file will be removed.`);
  return parts.join(' ');
}
// `done` shows what was loaded.
export function importData(done) {
  const input = el('input', { type: 'file', accept: 'application/json' });
  input.addEventListener('change', () => {
    const file = input.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result);
      const what = store.previewImport(text);
      if (!what.ok) { toast(what.error, { error: true }); return; }
      if (what.replaced || what.removed) {
        const yes = await window.House.confirm({
          title: 'Load this backup?',
          body: backupWarning(what),
          confirm: 'Load backup', kind: 'danger', opener: document.getElementById('topbar-menu'),
        });
        if (!yes) return;
      }
      const res = store.importAll(text);
      if (res.ok) { toast(`Backup loaded: ${res.count} propert${res.count === 1 ? 'y' : 'ies'}.`); done(); }
      else toast(res.error, { error: true });
    };
    reader.readAsText(file);
  });
  input.click();
}
