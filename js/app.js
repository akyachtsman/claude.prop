// app.js — hash router + shared state. Wires views to store + model, owns the
// topbar center slot (the dashboard's switcher and pills), first-run, export/import.

import { el, clear, toast, houseDialog, field, cancelButton, primaryButton } from './dom.js';
import * as store from './store.js';
import * as fmt from './format.js';
import { capVerdict, dscrVerdict, BENCHMARK_CAP, BENCHMARK_DSCR } from './model.js';
import { sampleProperty, demoProperties } from './sample.js';
import { renderDashboard } from './views/dashboard.js';
import { renderList } from './views/list.js';
import { renderCompare } from './views/compare.js';
import { renderArchive } from './views/archive.js';
import { renderTargets } from './views/targets.js';
import { classifyImportInput, parseLoopNetHtml } from './importparse.js';
import { prospectDeal, dealId } from './prospects.js';
import { newProperty, normalizeLoans, applyEstimates, isActive, isArchived } from './property.js';

const view = document.getElementById('view');
const center = document.getElementById('topbar-center');

let account = null;     // the (dynamically imported) account layer; null if auth infra failed to load
let undoStack = [];     // committed prior states of the property being edited (undo history)
let redoStack = [];     // states undone and available to redo (cleared by any new edit)
let historyId = null;   // the property the undo/redo stacks belong to
let committedState = null;   // the current committed state, in memory (drives undo/redo snapshots)
// The one property currently mid-creation: set right before navigating into a
// brand-new blank/sample/imported deal, consumed (cleared) on that one entry so
// it starts unlocked; every OTHER entry into a property's dashboard force-locks
// it (see showDashboard()).
let justCreatedId = null;

function deepCopy(o) { return JSON.parse(JSON.stringify(o)); }

const activeDeals = () => store.list().filter(isActive);
const archivedDeals = () => store.list().filter(isArchived);
const openProperty = (id) => navigate('#/p/' + encodeURIComponent(id));
const goList = () => navigate('#/');

// ── routing ─────────────────────────────────────────────────────────────
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('p/')) return { route: 'dashboard', id: decodeURIComponent(h.slice(2)) };
  if (h.startsWith('compare')) {
    const q = h.split('?')[1] || '';
    const ids = new URLSearchParams(q).get('ids');
    return { route: 'compare', ids: ids ? ids.split(',') : null };
  }
  if (h.startsWith('archive')) return { route: 'archive' };
  if (h.startsWith('targets')) return { route: 'targets' };
  return { route: 'list' };
}

function navigate(hash) { location.hash = hash; }

const HOUSE_ROUTES = new Set(['list', 'compare', 'archive', 'targets']);

function router() {
  // Auth gate: without a cloud session, show only the sign-in screen — the app
  // and all data stay hidden until sign-in. If the account layer failed to load
  // (auth infra unreachable), fall through to the local app so the tool still
  // works rather than showing a dead gate.
  if (account && account.needsAuthScreen()) {
    document.body.classList.add('is-gated');
    view.className = 'page';   // the sign-in wall is on the house style
    clear(center);
    return account.renderAuthScreen(view);
  }
  document.body.classList.remove('is-gated');
  const r = parseHash();
  // The Properties page, Compare, Archive and Targets take the house page box; the
  // dashboard its own wider, tighter one (.dash-page, the one-screen layout).
  // Resetting the class also drops a dashboard's .is-locked, which the
  // dashboard re-applies itself.
  view.className = HOUSE_ROUTES.has(r.route) ? 'page' : 'dash-page';
  clear(center);   // only the dashboard fills the top bar's centre
  if (r.route === 'dashboard') return showDashboard(r.id);
  if (r.route === 'compare') return showCompare(r.ids);
  if (r.route === 'archive') return showArchive();
  if (r.route === 'targets') return showTargets();
  return showList();
}

// ── views ────────────────────────────────────────────────────────────────
// The Properties page carries its own toolbar (search, Compare, Archived (N),
// Import a listing, + Add property: design.md §16). Compare and Archive are reached from that toolbar and return by
// their own "← Properties", which keeps back-navigation strictly unwindable.
function showList() {
  renderList(view, {
    list: activeDeals,   // archived deals live in the Archive view only
    open: openProperty,
    newProperty: createNew,
    importUrl: openImport,
    loadSample: loadSample,
    goCompare: () => navigate('#/compare'),
    goArchive: () => navigate('#/archive'),
    goTargets: () => navigate('#/targets'),
    archivedCount: () => archivedDeals().length,
    // Archive (design.md §7): asked in the house confirmation, then hidden from
    // the list without deleting. Once answered, re-check the deal is still here
    // and still active; a rejected write (offline) leaves the card alone.
    archive: async (p, opener) => {
      const name = p.name || 'this property';
      const yes = await window.House.confirm({
        title: `Archive ${name}?`,
        body: 'You can restore it from Archived on the Properties page.',
        confirm: 'Archive', kind: 'danger', opener,
      });
      if (!yes) return;
      const now = store.get(p.id);
      if (!now || isArchived(now)) { showList(); return; }
      if (!store.save({ ...now, archived: true })) return;
      toast(`${p.name || 'Property'} archived.`);
      showList();
    },
  });
}

function showArchive() {
  renderArchive(view, {
    archived: archivedDeals,
    open: openProperty,
    goList,
    // Restore: clear the flag and drop back to the list. Re-render in place.
    restore: (p) => {
      if (!store.save({ ...p, archived: false })) return;
      toast(`${p.name || 'Property'} restored.`);
      showArchive();
    },
    // Delete permanently: the house confirmation (design.md §8, §9). It disables
    // the asking button while open; once answered, re-check the deal is still
    // here and still archived before destroying it.
    remove: async (p, opener) => {
      const name = p.name || 'this property';
      const yes = await window.House.confirm({
        title: `Delete ${name} permanently?`,
        body: 'This cannot be undone.',
        confirm: 'Delete permanently', kind: 'delete', opener,
      });
      if (!yes) return;
      const now = store.get(p.id);
      if (!now || !isArchived(now)) { showArchive(); return; }
      if (!store.remove(p.id)) return;   // offline reject (store toasts) — leave the row
      toast(`${p.name || 'Property'} deleted.`);
      showArchive();
    },
  });
}

// Targets: listings found on LoopNet and Crexi. Its writes go straight to the
// account (no cache on the device), so each answers with what changed, or null
// after saying why it did not.
function showTargets() {
  const update = async (p, patch) => {
    if (!store.isOnline()) { toast("You're offline. Reconnect to edit.", { error: true }); return null; }
    try { await account.prospects.update(p.id, patch); return patch; }
    catch (e) { toast(`Couldn't save that change to ${p.name}. Try again.`, { error: true }); return null; }
  };
  renderTargets(view, {
    signedIn: !!account && store.backendKind() === 'cloud',
    load: () => account.prospects.fetchAll(),
    update,
    // The deal first, then the mark: if the mark fails, pressing again finds the
    // deal already there (its id comes from the listing's) and only marks it.
    add: async (p) => {
      const id = dealId(p);
      if (!store.get(id) && !store.save(prospectDeal(p))) return null;
      return update(p, { status: 'added', property_id: id });
    },
    hasDeal: (id) => !!id && !!store.get(id),
    open: openProperty,
    say: (text) => toast(text),
    goList,
  });
}

function showCompare(ids) {
  renderCompare(view, {
    list: activeDeals, compareIds: ids,   // archived deals excluded from Compare
    open: openProperty,
    newProperty: createNew,
    goList,
  });
}

// `opts.refresh`: an in-place re-render of the SAME page — undo/redo, or
// discarding a rejected offline edit — never a fresh entry, so it must not
// fight an in-progress edit by force-relocking underneath the user.
function showDashboard(id, opts = {}) {
  let saved = store.get(id);
  if (!saved) { toast('That property no longer exists.', { error: true }); goList(); return; }
  // The switcher cycles active properties only; keep the current one addressable
  // even if it's archived (e.g. opened straight from the Archive view).
  const props = store.list().filter((p) => isActive(p) || p.id === id);
  const idx = props.findIndex((p) => p.id === id);

  // Force the dashboard locked on every fresh entry into an EXISTING property —
  // a safety default so simply browsing into a deal (even re-opening the same
  // one from the list after leaving it) never leaves it silently editable.
  // Skipped for the one-shot "just created" navigation (a brand-new blank/
  // sample/imported deal must start unlocked so it can actually be filled in)
  // and for opts.refresh.
  if (justCreatedId === id) {
    justCreatedId = null;
  } else if (!opts.refresh && !saved.locked) {
    saved = { ...saved, locked: true };
    store.save(saved);
  }

  const working = deepCopy(saved);
  normalizeLoans(working);   // guarantee a Loan 2 slot (js/property.js)

  // Undo/Redo: each committed edit (a field commits on Enter/blur) pushes the
  // prior state; Undo pops it, Redo replays it. A new edit clears the redo
  // history. The stacks are module-level so they survive the in-place re-render
  // on undo/redo, and reset when you switch to a different property.
  if (historyId !== id) { undoStack = []; redoStack = []; historyId = id; }
  committedState = deepCopy(saved);
  normalizeLoans(committedState);
  // The house undo/redo icons (design.md §3 → Undo / Redo, a product-wide
  // undo per §19); icon-only, so each carries aria-label AND title.
  const undoBtn = el('button', { class: 'topbar__link topbar__action', type: 'button', 'aria-label': 'Undo last change', title: 'Undo last change', onclick: () => undo(id) });
  const redoBtn = el('button', { class: 'topbar__link topbar__action', type: 'button', 'aria-label': 'Redo change', title: 'Redo change', onclick: () => redo(id) });
  undoBtn.append(window.House.icon('undo'));
  redoBtn.append(window.House.icon('redo'));
  undoBtn.disabled = undoStack.length === 0;
  redoBtn.disabled = redoStack.length === 0;

  // One committed edit (a cell, a dialog's Save, Rename): persist the working
  // copy at once (commit = saved, no Save button), snapshot the prior state for
  // undo and drop the redo history. Signed-in + offline rejects the write (the
  // store returns null): the typed edit is discarded by re-rendering from the
  // committed state and history is left alone. Returns 'rejected', 'memory'
  // (kept in memory only, and said so) or 'saved'.
  const commitWorking = () => {
    if (!store.save(working)) { showDashboard(id, { refresh: true }); return 'rejected'; }
    undoStack.push(committedState);
    committedState = deepCopy(working);
    redoStack = [];
    undoBtn.disabled = false;
    redoBtn.disabled = true;
    if (!store.isStorageOK()) { warnStorage(); return 'memory'; }
    return 'saved';
  };

  // topbar center: switcher (prev/next + title) + verdict pills
  clear(center);
  const prevId = props[(idx - 1 + props.length) % props.length]?.id;
  const nextId = props[(idx + 1) % props.length]?.id;
  // The deal's name in the header is shown in full and wraps (design.md §1.6);
  // pressing it, or its pencil, opens Rename (§3 pencil, §10 a small dialog:
  // one labelled field, Cancel and Save). Save is one undo step, like any
  // committed dashboard edit.
  const nameBtn = el('button', { class: 'switcher__name', type: 'button', title: 'Rename property' });
  const paintName = () => {
    const n = working.name || '';
    nameBtn.replaceChildren(el('span', { text: n || 'Add a name' }), window.House.icon('pencil'));
    nameBtn.setAttribute('aria-label', n ? `Rename ${n}` : 'Add a name');
  };
  paintName();
  nameBtn.addEventListener('click', () => {
    const input = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'e.g. 715 Plumas St' });
    input.value = working.name || '';
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Rename property', className: 'rename-modal', opener: nameBtn,
      body: [field('Name or address', input)],
      footer: [cancelButton(), save],
    });
    const commitName = () => {
      const v = input.value.trim();
      d.close();
      if (v === (working.name || '')) return;            // no change → nothing to commit
      working.name = v;
      const result = commitWorking();
      if (result === 'rejected') return;
      paintName();
      if (result === 'saved') toast(v ? `Renamed to ${v}.` : 'Name cleared.');   // never "Renamed" for a refused write
    };
    save.addEventListener('click', commitName);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); commitName(); } });
  });
  const title = el('div', { class: 'switcher__title' }, [
    el('h1', {}, [nameBtn]),
    el('span', { class: 'sub', text: `Property ${idx + 1} of ${props.length}` }),
  ]);
  const pills = el('div', { class: 'topbar__pills' });
  const actionsHost = el('div', { class: 'topbar__actions' });
  const switcher = el('div', { class: 'switcher' }, [
    el('button', { class: 'switcher__btn', type: 'button', 'aria-label': 'Previous property', onclick: () => openProperty(prevId), text: '◀' }),
    title,
    el('button', { class: 'switcher__btn', type: 'button', 'aria-label': 'Next property', onclick: () => openProperty(nextId), text: '▶' }),
  ]);
  center.appendChild(switcher);
  center.appendChild(pills);
  center.appendChild(actionsHost);

  renderDashboard(view, {
    property: working,
    actionsHost,
    undoButton: undoBtn,
    redoButton: redoBtn,
    setHeaderVerdicts: (m, p) => paintPills(pills, m, p),
    // Returns whether it was saved: the dashboard then says so beside the cell.
    onCommit: () => commitWorking() === 'saved',
  });
}


// A save the store kept only in memory (storage full, or a private window).
function warnStorage() {
  toast("Couldn't save: storage is full or the browser is in private mode. Make a backup to keep your data.", { error: true });
}

function paintPills(host, m, p) {
  clear(host);
  const cap = capVerdict(m.cap);
  const dscr = dscrVerdict(m.dscr);
  // 5-year NPV verdict: pass only when NPV > $0 (strictly positive — the deal
  // beats its cost of capital, not merely breaks even), fail at or below $0.
  // Matches the dashboard KPI cell's colour rule. Null (no pill) when NPV isn't
  // a real number (e.g. a zeroed deal).
  const npvOk = Number.isFinite(m.npv) ? m.npv > 0 : null;
  // Pills check the FIXED benchmark, not the deal's Target (that's a goal-seek).
  const capTxt = `CAP ${fmt.percent2(m.cap)} ${cap ? '≥' : '<'} ${fmt.percent2(BENCHMARK_CAP)}`;
  const dscrTxt = `DSCR ${fmt.ratio(m.dscr)} ${dscr ? '≥' : '<'} ${fmt.ratio(BENCHMARK_DSCR)}`;
  // Show the > $0 benchmark explicitly, matching the CAP/DSCR pills' "≥ target" form.
  const npvTxt = `5Y NPV ${fmt.money(m.npv)} ${npvOk ? '>' : '≤'} $0`;
  // The house status pill (design.md §14): green when the deal meets the bar, red when not.
  const pill = (ok, text) => el('span', { class: 'pill ' + (ok ? 'pill-success' : 'pill-danger'), text });
  if (cap !== null) host.appendChild(pill(cap, capTxt));
  if (dscr !== null) host.appendChild(pill(dscr, dscrTxt));
  if (npvOk !== null) host.appendChild(pill(npvOk, npvTxt));
}

// ── actions ────────────────────────────────────────────────────────────
// Undo and Redo are one move in opposite directions: the top of `from` (the
// state before the latest edit, or the one undone last) becomes the saved
// state, and the current one goes onto `to`. An offline reject leaves both
// stacks untouched. The re-render is in place; history is module-level.
function stepHistory(id, from, to) {
  if (!from.length) return;
  if (!store.save(from[from.length - 1])) return;
  from.pop();
  to.push(committedState);
  showDashboard(id, { refresh: true });
}
const undo = (id) => stepHistory(id, undoStack, redoStack);
const redo = (id) => stepHistory(id, redoStack, undoStack);

// Save a brand-new deal and open it; this one entry starts unlocked. An offline
// reject saves nothing (the store toasts) and stays put. Returns the saved deal.
function saveNew(property) {
  const p = store.save(property);
  if (p) justCreatedId = p.id;
  return p;
}
function createNew() {
  const p = saveNew(newProperty({ id: store.newId() }));
  if (p) openProperty(p.id);
}
function loadSample() {
  const p = saveNew(sampleProperty());
  if (!p) return;
  toast('Sample deal loaded.');
  openProperty(p.id);
}

// Add a property from a listing: one box takes either a Crexi URL (fetched +
// normalized server-side by the import-listing Edge Function) or LoopNet page
// source (parsed in the browser from its embedded JSON-LD). The app detects
// which and routes it. "Start blank" falls back to createNew.
function openImport() {
  const input = el('textarea', { class: 'input import-ta', rows: '4', 'aria-label': 'Listing URL or page source',
    placeholder: 'e.g. https://www.crexi.com/properties/…' });
  const importBtn = primaryButton('Import');
  const blankBtn = el('button', { class: 'btn', type: 'button', text: 'Start blank instead' });
  // design.md §10: one dialog shell; the error or the success line sits right
  // under the box (§18, House.message), never only in a toast.
  const d = houseDialog({
    title: 'Add a property from a listing', className: 'import-modal',
    body: [
      el('p', { text: 'Paste a Crexi listing URL, or for LoopNet the page source (open the listing, press Ctrl+U, select all and copy). The details, photos and figures come in automatically.' }),
      field('Listing URL or page source', input),
    ],
    footer: [cancelButton(), blankBtn, importBtn],
  });
  const say = (text, kind) => window.House.message(input, text, kind ? { kind } : undefined);
  const busy = (on) => { d.setBusy(on); importBtn.disabled = on; blankBtn.disabled = on; importBtn.textContent = on ? 'Importing…' : 'Import'; };
  const finish = (property) => {
    const saved = saveNew(applyEstimates(property));   // the listing function prices insurance at one flat rate
    if (!saved) { busy(false); return; }             // offline reject (store toasts)
    // Confirm success in the still-open dialog, then open the property after a
    // brief beat so the "import successful" line registers before the switch.
    importBtn.textContent = 'Imported';
    say('✓ Import successful. Opening the property…', 'ok');
    toast('Listing imported.');
    setTimeout(() => {
      d.setBusy(false);
      d.close();
      openProperty(saved.id);
    }, 1000);
  };
  // A Crexi URL goes to the Edge Function; LoopNet page source is parsed here.
  // Either way the answer is { ok, property } or { ok: false, error }.
  async function fromUrl(raw) {
    if (/loopnet\.com/i.test(raw)) {   // LoopNet blocks server fetch — needs the page source instead
      return { ok: false, error: 'For LoopNet, paste the page source instead of the URL: open the listing, press Ctrl+U, select all and copy.' };
    }
    let mod;
    try { mod = await import('./supabase.js'); }
    catch { return { ok: false, error: 'Import needs a connection. Try again in a moment.' }; }
    return mod.importListing(raw);
  }
  async function doImport() {
    const raw = input.value.trim();
    const kind = classifyImportInput(raw);
    if (kind === 'empty') { say('Paste a listing URL or the page source first.'); return; }
    say(''); busy(true);
    const res = kind === 'url' ? await fromUrl(raw)
      : kind === 'html' ? parseLoopNetHtml(raw)
      : { ok: false, error: "That doesn't look like a listing URL or page source. Paste a Crexi URL or the LoopNet page source." };
    if (res.ok) finish(res.property);
    else { say(res.error); busy(false); }
  }
  importBtn.addEventListener('click', doImport);
  blankBtn.addEventListener('click', () => { d.close(); createNew(); });
}

// ── export / import ──────────────────────────────────────────────────────
function exportData() {
  const blob = new Blob([store.exportAll()], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'property-analytics-export.json' });
  document.body.appendChild(a); a.click(); a.remove();
}
function importData() {
  const input = el('input', { type: 'file', accept: 'application/json' });
  input.addEventListener('change', () => {
    const file = input.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = store.importAll(String(reader.result));
      if (res.ok) { toast(`Backup loaded: ${res.count} propert${res.count === 1 ? 'y' : 'ies'}.`); goList(); router(); }
      else toast(res.error, { error: true });
    };
    reader.readAsText(file);
  });
  input.click();
}

// Refresh a stale built-in sample: if a returning visitor has an older copy
// of the demo saved in localStorage (its sampleRev predates the current one),
// replace it with the corrected figures so they don't have to delete + reload.
// Scoped to the canonical sample id only — never touches a user's own deals.
function refreshBuiltinSample() {
  const fresh = sampleProperty();
  const stored = store.get(fresh.id);
  // Only refresh an OLDER copy (missing sampleRev counts as 0); never overwrite a
  // stored sample that is newer than what this build ships.
  if (stored && (stored.sampleRev || 0) < fresh.sampleRev) {
    store.save(fresh);
    toast('715 Plumas sample updated to the latest figures.');
  }
}

// Seed the extra demo deals once, so an existing user gets a richer Compare set
// without lifting a finger. Guarded two ways: only when the store already holds
// data (a brand-new visitor still meets the empty first-run), and only once ever
// (store.hasSeeded), so a demo the user deletes never comes back. Never
// overwrites a property the user already has under the same id.
function seedDemos() {
  if (store.hasSeeded() || store.list().length === 0) return;
  demoProperties().forEach((p) => { if (!store.get(p.id)) store.save(p); });
  store.markSeeded();
}

// ── boot ──────────────────────────────────────────────────────────────
document.getElementById('btn-export').addEventListener('click', exportData);
document.getElementById('btn-import').addEventListener('click', importData);
if (!store.probe()) toast("Saving is off: the browser is in private mode or storage is full. Make a backup to keep your data.", { error: true });

// Resolve auth before the first render (boot ordering): exchange any magic-link
// ?code, swap to the cloud backend, run the initial fetch + first-sign-in
// reconcile. Loaded dynamically and guarded so that if the account layer can't
// initialize, the app still boots (in the local fallback below) rather than
// showing a dead gate.
try {
  account = await import('./account.js');
  await account.initAccount({ rerender: router });
} catch (e) {
  account = null;
  store.setSession(null);
}

// Fallback only: if the account layer couldn't load, run the local app with its
// built-in sample + demo seed so the tool still works. When the account layer is
// present, cloud accounts get their fixtures from the sign-in reconcile instead.
if (!account && store.backendKind() === 'local') {
  refreshBuiltinSample();
  seedDemos();
}

window.addEventListener('hashchange', router);
router();
