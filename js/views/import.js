// views/import.js — everything Import does: the box, the document that follows a listing,
// what is saved of a reading, and a listing that is here already.
//
// The app hands over what is its own: `view`, the deals, and the ways to open one.
// `saveNew` saves a new deal, which then opens unlocked; `openChanged(id, before, saved)`
// opens one just changed, with that change as one Undo step; `signedOut` says whether the
// sign-in page is up.

import { el, toast, houseDialog, field, cancelButton, primaryButton, noFileDrop, busy, painted, within, NO_ANSWER } from '../dom.js';
import * as store from '../store.js';
import { LISTING_IMPORT_ON } from '../config.js';
import { applyDefaults } from '../criteria.js';
import { classifyImportInput, parseLoopNetHtml } from '../importparse.js';
import { textPages } from '../docfile.js';
import { applyReading } from '../docread.js';
import { reviewReading } from './import-review.js';
import { askForPapers, docDrop, readPages } from './papers.js';
import { withFile } from '../log.js';
import { canKeep, keepFile, settleFiles, takeBack } from '../filestore.js';
import { DOCUMENTS, judge, pathsOf } from '../dealfiles.js';
import { newProperty, normalizeLoans, applyEstimates, sameListing, updateFromListing, isArchived, isBlankTenant } from '../property.js';

/** The words on every button that opens Import. */
export const IMPORT_LABEL = LISTING_IMPORT_ON ? 'Import listing or rent roll' : 'Import rent roll';

export function importer({ view, activeDeals, openProperty, openChanged, createNew, saveNew, warnStorage, signedOut }) {
  // Saves made here that the account has not confirmed: when its answer is lost, the deal
  // may be there all the same, and pressing again is told it was done, not that it is in the way.
  const unconfirmed = new Set();   // deals Import added
  const lost = new Map();          // id -> the version What was read saved, when that came back unsaved
  // Import: a rent roll or offering memorandum as a file (read on this device,
  // js/docfile.js, then shown before anything is saved), or one box that takes a Crexi
  // URL (fetched + normalized server-side by the import-listing Edge Function), LoopNet
  // page source (parsed in the browser from its embedded JSON-LD) or a table copied
  // out of a spreadsheet. The app detects which and routes it. "Start blank" falls
  // back to createNew.
  function openImport() {
    const takes = LISTING_IMPORT_ON ? 'listing URL, page source or table' : 'table';
    const input = el('textarea', { class: 'input import-ta', rows: '3', 'aria-label': takes[0].toUpperCase() + takes.slice(1),
      placeholder: LISTING_IMPORT_ON ? 'e.g. https://www.crexi.com/properties/…' : null });
    const drop = docDrop({
      onStart: () => { say(''); hold(true); },   // the file box says it is reading
      onRead: (reading, name, file) => (reading ? review(reading, name, file) : working(false)),
    });
    const importBtn = primaryButton('Import');
    const blankBtn = el('button', { class: 'btn', type: 'button', text: 'Start blank instead' });
    // design.md §10: one dialog shell; the error or the success line sits right
    // under the box (§18, House.message), never only in a toast.
    const d = houseDialog({
      title: IMPORT_LABEL, className: 'import-modal', initialFocus: drop.chooseBtn,
      body: [
        drop.box,
        field(`Or paste a ${takes}`, input),
        el('p', { class: 'view-note', text: LISTING_IMPORT_ON ? 'A Crexi listing\u2019s URL. For LoopNet, the page source: open the listing, press Ctrl+U, select all and copy. Or cells copied from a spreadsheet.' : 'Cells copied from a spreadsheet.' }),
      ],
      footer: [cancelButton(), blankBtn, importBtn],
    });
    const say = (text) => window.House.message(input, text);
    const hold = (on) => { d.setBusy(on); importBtn.disabled = on; blankBtn.disabled = on; drop.chooseBtn.disabled = on; };
    let idle = null;   // gives Import its own words back
    // Only a URL waits for an answer: pasted text is read here.
    const working = (on, asks) => {
      if (idle) idle(); idle = null; hold(on);
      if (on) idle = busy(importBtn, 'Importing…', { timed: asks, onLimit: () => { hold(false); say(NO_ANSWER); return false; } });
    };
    // Busy, it closes by itself only when the session ends: what was on its way is then nobody's.
    const over = () => !d.box.isConnected;
    const review = (reading, name, file) => { if (over()) return; d.setBusy(false); d.close(); takeReading(reading, name, undefined, undefined, file); };
    const finish = (property) => {
      if (over()) return;
      const fresh = applyEstimates(property);   // the listing function prices insurance at one flat rate
      const held = sameListing(store.list(), fresh);
      const saved = held ? null : saveNew(applyDefaults(fresh));
      if (!held && !saved) { working(false); return; }    // offline reject (store toasts)
      if (saved) { unconfirmed.add(saved.id); store.landed(saved.id).then((ok) => { if (ok) unconfirmed.delete(saved.id); }); }
      d.setBusy(false);
      d.close();
      if (held && unconfirmed.delete(held.id)) { toast('Listing imported.'); offerPapers(held.id, openProperty); return; }
      if (held) { importAgain(held, fresh); return; }
      toast('Listing imported.');
      offerPapers(saved.id, openProperty);
    };
    // A Crexi URL goes to the Edge Function; LoopNet page source is parsed here.
    // Either way the answer is { ok, property } or { ok: false, error }.
    async function fromUrl(raw) {
      if (/loopnet\.com/i.test(raw)) {   // LoopNet blocks server fetch — needs the page source instead
        return { ok: false, error: 'For LoopNet, paste the page source instead of the URL: open the listing, press Ctrl+U, select all and copy.' };
      }
      let mod;
      try { mod = await import('../supabase.js'); }
      catch { return { ok: false, error: 'Import needs a connection. Try again in a moment.' }; }
      return mod.importListing(raw);
    }
    noFileDrop(d.box);

    let attempt = 0;
    async function doImport() {
      const raw = input.value.trim();
      const kind = classifyImportInput(raw);
      if (kind === 'empty') { say(`Choose a file, or paste a ${takes} first.`); return; }
      window.House.message(drop.box, ''); say(''); working(true, kind === 'url');
      const mine = attempt += 1;
      if (kind !== 'url') await painted();   // pasted text is read on the spot, which holds the page still
      if (kind === 'table') {
        const reading = await readPages(input, '', () => textPages(input.value));
        if (reading) review(reading, ''); else working(false);
        return;
      }
      if (!LISTING_IMPORT_ON) { say("That doesn't look like a table. Paste cells copied from a spreadsheet."); working(false); return; }
      const res = kind === 'url' ? await fromUrl(raw)
        : kind === 'html' ? parseLoopNetHtml(raw)
        : { ok: false, error: "That doesn't look like a listing URL, page source or table. Paste a Crexi URL, the LoopNet page source, or cells copied from a spreadsheet." };
      // A late listing is taken whenever it comes; a late refusal of an earlier try says nothing.
      if (res.ok) finish(res.property);
      else if (mine === attempt) { say(res.error); working(false); }
    }
    importBtn.addEventListener('click', doImport);
    blankBtn.addEventListener('click', () => { d.close(); createNew(); });
  }

  // A deal just made from a listing has no rent yet: ask for the document that has it, and
  // read that onto the same deal (FR-59), which then opens. `after(id)` when there is
  // nothing to add; Cancel in What was read asks again. Called right after the save, it does not
  // wait for the account: the question goes away by itself if the save is refused (the store says why).
  async function offerPapers(id, after = () => {}) {
    const landed = store.landed(id), deal = store.get(id);
    if (!deal) return;
    if (isArchived(deal) || !deal.tenants.every(isBlankTenant)) { after(id); return; }
    const got = await askForPapers(deal, landed);
    if (!got) { if (store.get(id)) after(id); }
    else if (!(await takeReading(got.reading, got.fileName, id, undefined, got.file))) await offerPapers(id, after);
  }

  // Listings added on Targets are asked about one at a time, while Targets is what is open:
  // a deal one of them opened, or another page, ends the questions.
  let asking = Promise.resolve();
  const onTargets = () => location.hash === '#/targets';
  function askInTurn(id) {
    asking = asking.catch(() => {}).then(async () => {
      if (!onTargets()) return;
      await offerPapers(id);
      if (onTargets() && document.activeElement === document.body) view.querySelector('[role="tab"][aria-selected="true"]')?.focus();   // its row is gone
    });
  }

  // Whether a deal a document was meant for cannot take it any more, after saying so.
  function goneFrom(id) {
    const held = store.get(id);
    if (held && !isArchived(held)) return false;
    toast(held ? 'That property is in Archived now. Choose again where to put this.' : 'That property no longer exists. Choose again where to put this.', { error: true });
    return true;
  }

  // Whether a save just made reached the account. One with no answer resolves 'unanswered' and
  // counts as on its way: the store still says so, and takes it back, if it fails after all.
  const arrived = (id) => new Promise((done) => { within(store.landed(id), () => done('unanswered')).then(done); });
  const UNANSWERED = 'No answer from your account yet. Reload in a while to check this was saved.';

  // What a document says, ticked by the person, onto a new deal or one already here.
  // `was` is an earlier answer that could not be saved, to start from. `file` is the
  // document itself, kept with the deal when that is ticked (FR-65); each answer that is not
  // saved takes its copy back, and the next one sends it again. Resolves to whether it was
  // taken (false: Cancel).
  async function takeReading(reading, fileName, into, was, file, newId = store.newId()) {
    if (into && goneFrom(into)) into = '';
    const blank = () => applyDefaults(newProperty({ id: newId }));
    // One that can be read but not kept (text with no .csv on its name) is not offered.
    // Nor is one that was moved or changed on the device since it was read.
    const start = file && canKeep() ? await file.slice(0, 4096).arrayBuffer().catch(() => null) : null;
    const { kind } = start ? judge(new Uint8Array(start), file, DOCUMENTS) : {};
    const keep = kind ? (id, onPart) => {
      // An answer that seemed not to be saved, but was: the deal names the file already.
      const held = was && was.kept && store.get(id || newId);
      return held && pathsOf(held).includes(was.kept.path) ? was.kept : keepFile(id || newId, { blob: file, kind, name: file.name }, onPart);
    } : null;
    const result = await reviewReading({ reading, fileName, deals: activeDeals(), blank, into, was, keep, take: (choice) => keepReading(choice, blank) });
    if (!result) return false;
    if (result.again && signedOut()) return false;   // signed out meanwhile: the sign-in page is what shows
    if (result.again) return takeReading(reading, fileName, ...result.again, file, newId);   // not saved: what was read is not lost
    result.open();
    return true;
  }

  // Saves that answer while the review waits. Resolves to { open }, which shows the deal, or,
  // where it did not reach the account (the store says why), { again: [into, was] }.
  async function keepReading(choice, blank) {
    // The details are ticked for one version of a deal: another one starts those anew.
    const anew = { ...choice, ticks: { ...choice.ticks, info: null } };
    const { kept } = choice, withKept = (p) => (kept && !pathsOf(p).includes(kept.path) ? withFile(p, kept) : p);
    const settle = (dealId) => { if (kept) settleFiles(dealId, { kept: [kept.path] }); };   // a save the account refuses takes its file back
    const unsaved = (dealId, again) => { if (kept) takeBack(dealId, [kept.path]); return { again }; };
    if (!choice.deal) {
      const fresh = blank(), p = saveNew({ ...withKept(applyReading(fresh, choice.taken)), name: choice.name || 'New property' });
      if (!p) return unsaved(fresh.id, ['', choice]);
      settle(p.id);
      const landed = await arrived(p.id);
      if (!landed) return { again: ['', choice] };
      return {
        open: () => {
          if (!store.isStorageOK()) warnStorage();
          else if (landed === 'unanswered') toast(UNANSWERED, { error: true });
          else toast('Property added.');
          openProperty(p.id);
        },
      };
    }
    const id = choice.deal.id, held = store.get(id);
    if (goneFrom(id)) return unsaved(id, ['', anew]);
    // Changed in another tab while the review was open: what it was held against is gone.
    if (held.updatedAt !== choice.deal.updatedAt && held.updatedAt !== lost.get(id)) {
      toast('That property was changed meanwhile. Look over the figures again.', { error: true });
      return unsaved(id, [id, anew]);
    }
    const before = JSON.parse(JSON.stringify(held));
    normalizeLoans(before);
    const saved = store.save(withKept(applyReading(before, choice.taken)));
    if (!saved) return unsaved(id, [id, choice]);
    settle(id);
    const landed = await arrived(id);
    if (!landed) {
      lost.set(id, saved.updatedAt);
      const now = store.get(id);
      return { again: [id, now && now.updatedAt === held.updatedAt ? choice : anew] };
    }
    lost.delete(id);
    return { open: () => { openChanged(id, before, saved); if (landed === 'unanswered') toast(UNANSWERED, { error: true }); } };
  }

  // The listing is already here as a deal someone may have worked on, so nothing is
  // replaced until they say which they want.
  async function importAgain(held, fresh) {
    const name = held.name || 'This property';
    const copyBtn = el('button', { class: 'btn', type: 'button', text: 'Add a separate deal' });
    const updateBtn = primaryButton('Update listing details');
    const d = houseDialog({
      title: 'You already have this listing', className: 'reimport-modal',
      body: [
        el('p', { text: `${name} was added from this listing before${isArchived(held) ? ' and is in Archived' : ''}.` }),
        el('p', { text: 'Updating refreshes the listing\u2019s own details: asking price, size, description and photos. Your name, offer, tenants, loans and expenses stay as they are.' }),
      ],
      footer: [cancelButton(), copyBtn, updateBtn],
    });
    copyBtn.addEventListener('click', () => d.close('copy'));
    updateBtn.addEventListener('click', () => d.close('update'));
    const choice = await d.done;
    if (choice === 'copy') {
      const p = saveNew(applyDefaults({ ...fresh, id: store.newId() }));
      if (p) { toast('Listing imported as a separate deal.'); offerPapers(p.id, openProperty); }
    } else if (choice === 'update') {
      const now = store.get(held.id);
      if (!now) { toast('That property no longer exists.', { error: true }); return; }
      if (!store.save(updateFromListing(now, fresh))) return;
      toast('Listing details updated.');
      offerPapers(held.id, openProperty);
    }
  }

  return { openImport, askInTurn };
}
