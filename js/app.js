// app.js — hash router + shared state. Wires views to store + model, owns the
// topbar center slot (the dashboard's switcher and verdict), first-run, export/import.

import { el, clear, render, toast, houseDialog, field, cancelButton, primaryButton, download, noFileDrop } from './dom.js';
import * as store from './store.js';
import { setMarketData, marketOf } from './markets.js';
import { setCriteria, criteria, applyDefaults, verdict } from './criteria.js';
import { sampleProperty, demoProperties } from './sample.js';
import { renderDashboard } from './views/dashboard.js';
import { renderHome } from './views/home.js';
import { renderList, firstRun } from './views/list.js';
import { renderCompare } from './views/compare.js';
import { renderArchive } from './views/archive.js';
import { renderOwned } from './views/owned.js';
import { renderReport } from './views/report.js';
import { renderShared } from './views/share.js';
import { startingPicks } from './report.js';
import { renderMarkets } from './views/markets.js';
import { renderTargets } from './views/targets.js';
import { renderMap } from './views/map.js';
import { verdictPill } from './views/verdict-pill.js';
import { openCriteria } from './views/criteria-form.js';
import { classifyImportInput, parseLoopNetHtml } from './importparse.js';
import { textPages } from './docfile.js';
import { applyReading } from './docread.js';
import { reviewReading } from './views/import-review.js';
import { askForPapers, docDrop, readPages } from './views/papers.js';
import { prospectDeal, dealFor } from './prospects.js';
import { isOwned } from './owned.js';
import { withFile } from './log.js';
import { canKeep, deleteFilesOf, keepFile, settleFiles, sinceDeleted, takeBack, useFiles } from './filestore.js';
import { DOCUMENTS, judge, pathsOf } from './dealfiles.js';
import { openExchanges } from './exchange.js';
import { newProperty, normalizeLoans, applyEstimates, sameListing, updateFromListing, isActive, isArchived, isSold, isBlankTenant } from './property.js';

const view = document.getElementById('view');
const center = document.getElementById('topbar-center');

let account = null;     // the (dynamically imported) account layer; null if auth infra failed to load
let undoStack = [];     // committed prior states of the property being edited (undo history)
let redoStack = [];     // states undone and available to redo (cleared by any new edit)
let historyId = null;   // the property the undo/redo stacks belong to
let committedState = null;   // the current committed state, in memory (drives undo/redo snapshots)
// The one property currently mid-creation: set right before navigating into a
// brand-new blank/sample/imported deal, consumed (cleared) on that one entry so
// it starts unlocked; every OTHER entry into a property's dashboard locks it
// (see showDashboard()).
let justCreatedId = null;
let unlockedId = null;   // the deal open for editing; the lock is a view state, never saved

function deepCopy(o) { return JSON.parse(JSON.stringify(o)); }

const activeDeals = () => store.list().filter(isActive);
const archivedDeals = () => store.list().filter(isArchived);
const ownedDeals = () => store.list().filter(isOwned);
const soldDeals = () => store.list().filter(isSold);
const signedIn = () => !!account && store.backendKind() === 'cloud';
const openProperty = (id) => navigate('#/p/' + encodeURIComponent(id));
const goList = () => navigate('#/properties');

// The deal Analysis opens: the one looked at last on this device, else the first.
const LAST_KEY = 'propanalytics.lastDeal';
function rememberDeal(id) { try { localStorage.setItem(LAST_KEY, id); } catch (e) { /* the first deal, then */ } }
function lastDeal() {
  let id = null;
  try { id = localStorage.getItem(LAST_KEY); } catch (e) { /* same */ }
  const deals = activeDeals();
  return deals.find((p) => p.id === id) || deals[0] || null;
}

// ── routing ─────────────────────────────────────────────────────────────
// A link cut short or mangled in a message is an unknown deal, not a blank page.
const decoded = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('p/')) return { route: 'dashboard', id: decoded(h.slice(2)) };
  if (h.startsWith('compare')) {
    const q = h.split('?')[1] || '';
    const ids = new URLSearchParams(q).get('ids');
    return { route: 'compare', ids: ids ? ids.split(',') : null };
  }
  if (h.startsWith('shared/')) return { route: 'shared', token: h.slice(7) };
  if (h.startsWith('report/')) return { route: 'report', id: decoded(h.slice(7)) };
  if (h.startsWith('archive')) return { route: 'archive' };
  if (h.startsWith('owned')) return { route: 'owned' };
  if (h.startsWith('markets')) return { route: 'markets' };
  if (h.startsWith('map')) return { route: 'map' };
  if (h.startsWith('targets')) return { route: 'targets' };
  if (h.startsWith('properties')) return { route: 'list' };
  if (h.startsWith('analysis')) return { route: 'analysis' };
  return { route: 'home' };
}

function navigate(hash) { location.hash = hash; }

const HOUSE_ROUTES = new Set(['home', 'analysis', 'list', 'compare', 'archive', 'owned', 'markets', 'targets', 'map', 'report']);

// The top bar's links are the app's five places. The one you are in is marked;
// a deal's page and its report are Analysis, and Compare, Archive, Owned and Map are inside Properties.
const PLACES = { home: 'nav-home', analysis: 'nav-analysis', dashboard: 'nav-analysis', report: 'nav-analysis', list: 'nav-properties', targets: 'nav-targets', markets: 'nav-markets' };
function markPlace(route) {
  const here = PLACES[route] || PLACES.list;
  for (const id of Object.values(PLACES)) {
    const link = document.getElementById(id);
    if (id !== here) link.removeAttribute('aria-current');
    else link.setAttribute('aria-current', PLACES[route] ? 'page' : 'true');
  }
  // On a deal, Analysis is that deal: pressing it there leaves an edit in progress alone.
  document.getElementById('nav-analysis').setAttribute('href', route === 'dashboard' ? location.hash : '#/analysis');
}

// `opts.refresh`: the same page again with fresh data, not a new entry.
function router(opts = {}) {
  // A report someone was sent: the one page that opens without signing in. It shows
  // what the link holds and nothing of this device or account.
  const shared = parseHash();
  document.body.classList.toggle('is-shared', shared.route === 'shared');
  if (shared.route === 'shared') return showShared(shared.token);
  sharedToken = null;
  // Auth gate: without a cloud session, show only the sign-in screen — the app
  // and all data stay hidden until sign-in. If the account layer failed to load
  // (auth infra unreachable), fall through to the local app so the tool still
  // works rather than showing a dead gate.
  if (account && account.needsAuthScreen()) {
    document.body.classList.add('is-gated');
    reportPicks = null;   // whoever signs in next starts a report over
    view.className = 'page';   // the sign-in wall is on the house style
    clear(center);
    return account.renderAuthScreen(view);
  }
  document.body.classList.remove('is-gated');
  const settings = store.settings();   // another device may have changed them
  setCriteria(settings);
  setMarketData(settings && settings.market);
  const r = parseHash();
  markPlace(r.route);
  // Home, Properties, Compare, Archive, Markets and Targets take the house page box; the
  // dashboard its own wider, tighter one (.dash-page, the one-screen layout).
  // Resetting the class also drops a dashboard's .is-locked, which the
  // dashboard re-applies itself.
  view.className = HOUSE_ROUTES.has(r.route) ? 'page' : 'dash-page';
  if (r.route !== 'report') reportPicks = null;
  clear(center);   // only the dashboard fills the top bar's centre
  if (r.route === 'dashboard') return showDashboard(r.id, { refresh: opts.refresh });
  if (r.route === 'report') return showReport(r.id);
  if (r.route === 'compare') return showCompare(r.ids);
  if (r.route === 'archive') return showArchive();
  if (r.route === 'owned') return showOwned();
  if (r.route === 'markets') return showMarkets();
  if (r.route === 'targets') return showTargets();
  if (r.route === 'map') return showMap();
  if (r.route === 'list') return showList();
  if (r.route === 'analysis') return showAnalysis();
  return showHome();
}

// ── views ────────────────────────────────────────────────────────────────
// Analysis (#/analysis): straight to a deal's page. The address is replaced, so
// Back skips this step. With no deals, the ways to start one.
function showAnalysis() {
  const p = lastDeal();
  if (p) return location.replace('#/p/' + encodeURIComponent(p.id));
  return render(view, [el('h1', { text: 'Analysis' }), firstRun({ newProperty: createNew, importUrl: openImport, loadSample })]);
}

// Home (#/): where the app opens. One card for each place, with what is in it.
function showHome() {
  renderHome(view, {
    list: activeDeals,
    archivedCount: archivedDeals().length,
    owned: ownedDeals(),
    soldCount: soldDeals().length,
    lastDeal: lastDeal(),
    open: openProperty,
    newProperty: createNew,
    importUrl: openImport,
    loadSample: loadSample,
    openCriteria: (opener) => openCriteria({ opener, save: saveCriteria }),
    signedIn: signedIn(),
    newTargets: () => account.prospects.countNew(),
    keptTargets: () => account.prospects.fetchAll('kept'),
  });
}

// The Properties page carries its own toolbar (search, Compare, Archived (N),
// Import, + Add property: design.md §16). Compare and Archive return by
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
    goOwned: () => navigate('#/owned'),
    goMap: () => navigate('#/map'),
    ownedCount: () => ownedDeals().length,
    sold: soldDeals,
    openCriteria: (opener) => openCriteria({ opener, save: saveCriteria }),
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

// Save part of the person's settings and redraw: every verdict may have changed.
// Returns false when refused.
function saveSettings(values, said) {
  if (!store.saveSettings(values)) return false;
  if (store.isStorageOK()) toast(said); else warnStorage();
  router({ refresh: true });
  return true;
}
// Resolves to 'saved', 'memory' (this visit only) or false, when a message has said why.
async function saveCensusKey(key, uid) {
  if (store.sessionUid() !== uid) { toast('You were signed out. Sign in again to change the key.', { error: true }); return false; }
  const kept = store.saveSettings({ censusKey: key });
  if (!kept || !(await store.landed(kept.id))) return false;
  return signedIn() || store.isStorageOK() ? 'saved' : 'memory';
}
function saveCriteria(changes) {
  setCriteria(store.settings());   // the ones saved now, which another tab may have changed
  const { loan, assumptions, releasing } = criteria();
  return saveSettings({ ...changes, loan: { ...loan, ...changes.loan }, assumptions: { ...assumptions, ...changes.assumptions },
    releasing: { ...releasing, ...changes.releasing } }, 'Buying criteria saved.');
}

function showMarkets() {
  // Read at the moment of saving, not when the page was drawn: another device may
  // have added a market while a form was open here.
  const held = () => (store.settings() || {}).market || {};
  renderMarkets(view, {
    newId: store.newId,
    dealsIn: (market) => activeDeals().filter((p) => marketOf(p) === market),
    saved: held,
    saveConditions: (conditions) => saveSettings({ market: { ...held(), conditions } }, 'Market conditions saved.'),
    /** `change` takes the saved markets and returns the new list. */
    saveMarkets: (change, said) => saveSettings({ market: { ...held(), markets: change(held().markets || []) } }, said),
  });
}

function showOwned() {
  renderOwned(view, {
    owned: ownedDeals,
    sold: soldDeals,
    open: openProperty,
    goList,
    current: (p) => store.get(p.id),
    // `now` is the deal as it is at the moment of saving, not as it was drawn.
    // Returns false when refused (the store says why).
    save: (now, owned) => {
      if (!store.save({ ...now, owned })) return false;
      toast(`${now.name || 'Property'} updated.`);
      showOwned();
      return true;
    },
    // The sale of a building, or null to undo it.
    saveSale: (now, sold) => {
      if (!store.save({ ...now, sold })) return false;
      toast(!sold ? `${now.name || 'Property'} is back in Owned.` : now.sold ? 'Sale updated.' : `${now.name || 'Property'} marked sold.`);
      showOwned();
      return true;
    },
  });
}

const removing = new Set();   // ids of the deals being deleted for good
function showArchive() {
  renderArchive(view, {
    archived: archivedDeals,
    open: openProperty,
    goList,
    // Restore: clear the flag and drop back to the list. Re-render in place.
    restore: (p) => {
      if (removing.has(p.id)) { toast(`${p.name || 'This property'} is being deleted.`, { error: true }); return; }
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
        body: pathsOf(p).length ? 'Its files and photos are deleted too. This cannot be undone.' : 'This cannot be undone.',
        confirm: 'Delete permanently', kind: 'delete', opener,
      });
      if (!yes) return;
      const now = store.get(p.id);
      if (!now || !isArchived(now)) { showArchive(); return; }
      if (removing.has(p.id)) return;
      // Its files can take a while: until they are gone, nothing else is done with it.
      const redraw = () => { if (parseHash().route === 'archive') showArchive(); };
      // Its files first, and any its record no longer names: once the deal is gone, no page can reach them.
      let emptied = false;
      if (store.isOnline() && canKeep()) {
        removing.add(p.id);
        opener.closest('.row-actions').querySelectorAll('.btn').forEach((b) => { b.disabled = true; });
        try { await deleteFilesOf(p.id); if (!canKeep()) return; emptied = pathsOf(now).length > 0; }   // signed out meanwhile: the sign-in page is what shows
        catch (e) { if (!canKeep()) return; toast(`Couldn't delete the files of ${name}, so it is still here. Try again.`, { error: true }); redraw(); return; }   // even if it names none: one may be left there
        finally { removing.delete(p.id); }
      }
      // Both can have changed while its files went: the page that is up, and the deal.
      const still = store.get(p.id);
      if (still && !isArchived(still)) { toast(`${name} was restored meanwhile, so it is still here, without its files.`, { error: true }); redraw(); return; }
      const sent = store.remove(p.id), landing = store.landed(p.id);
      if (sent) toast(`${p.name || 'Property'} deleted.`);
      redraw();
      const landed = sent && await landing;
      if (landed && canKeep()) deleteFilesOf(p.id).catch(() => {});   // one sent from the deal's page meanwhile
      if (!emptied || landed) return;
      // Refused here (offline) or there; the store said so, but not that its files went.
      // It may be gone all the same, and only the answer lost.
      if (!await store.refresh().then(() => store.isOnline() && !store.get(p.id), () => false)) toast(`The files of ${name} are deleted, but it is still here. Delete it again once you're back online.`, { error: true });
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
    signedIn: signedIn(),
    load: () => account.prospects.fetchAll(),
    update,
    // The deal first, and only once it is in the account the mark: if the mark
    // fails, pressing again finds the deal already there (its id comes from the
    // listing's) and only marks it. A deal already imported from the same
    // listing is linked instead of made again.
    add: async (p) => {
      const deal = dealFor(p, store.list()) || store.save(prospectDeal(p));
      if (!deal || !(await store.landed(deal.id))) return null;   // the store said why
      return update(p, { status: 'added', property_id: deal.id });
    },
    hasDeal: (id) => !!id && !!store.get(id),
    exchanges: () => openExchanges(soldDeals(), { naming: true }),
    offerPapers: askInTurn,
    goMap: () => navigate('#/map'),
    open: openProperty,
    say: (text) => toast(text),
  });
}

// The map (#/map). Where each address is was looked up once and is kept in the
// settings, so no address is ever sent twice.
function showMap() {
  const uid = store.sessionUid();   // a search can outlast a sign-out: what it finds is this account's only
  renderMap(view, {
    signedIn: signedIn(),
    online: store.isOnline,
    deals: activeDeals,
    loadListings: () => account.prospects.fetchAll(),
    places: () => (store.settings() || {}).places,
    savePlaces: (found) => store.sessionUid() === uid && store.saveSettings({ places: { ...(store.settings() || {}).places, ...found } }),
    open: openProperty,
  });
}

// The page behind a report's link (#/shared/<token>). Redrawn only for another link:
// a sign-in or a refresh in the background has nothing to change on it.
let sharedToken = null;
function showShared(token) {
  document.body.classList.remove('is-gated');
  reportPicks = null;
  if (sharedToken === token) return;
  sharedToken = token;
  view.className = 'page';
  clear(center);
  renderShared(view, {
    load: () => (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token) ? account ? account.shares.read(token) : Promise.reject(new Error('offline')) : Promise.resolve(null)),
    isCurrent: () => sharedToken === token,
  });
}

// A deal's report (#/report/<id>). What is ticked lasts while the page is open, a
// refresh from another device included, and starts over the next time.
let reportPicks = null;
function showReport(id) {
  const saved = store.get(id);
  if (!saved) { toast('That property no longer exists.', { error: true }); goList(); return; }
  if (!reportPicks || reportPicks.id !== id) reportPicks = { id, picks: startingPicks() };
  const property = deepCopy(saved);
  normalizeLoans(property);
  rememberDeal(id);
  renderReport(view, { property, picks: reportPicks.picks, back: () => openProperty(id), shares: signedIn() ? account.shares : null });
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
  const saved = store.get(id);
  if (!saved) { toast('That property no longer exists.', { error: true }); goList(); return; }
  // The switcher cycles active properties only; keep the current one addressable
  // even if it's archived (e.g. opened straight from the Archive view).
  const props = store.list().filter((p) => isActive(p) || p.id === id);
  const idx = props.findIndex((p) => p.id === id);

  // Every fresh entry into an EXISTING property is locked: a safety default so
  // simply browsing into a deal (even re-opening the same one from the list
  // after leaving it) never leaves it silently editable. Opening saves nothing,
  // so it works offline. The one-shot "just created" navigation starts unlocked
  // (a brand-new blank/sample/imported deal has to be filled in), and
  // opts.refresh leaves the lock as it is.
  if (!opts.refresh) unlockedId = justCreatedId === id ? id : null;
  justCreatedId = null;
  rememberDeal(id);

  const working = deepCopy(saved);
  normalizeLoans(working);   // guarantee a Loan 2 slot (js/property.js)

  // Undo/Redo: each committed edit (a field commits on Enter/blur) pushes the
  // prior state; Undo pops it, Redo replays it. A new edit clears the redo
  // history. The stacks are module-level so they survive the in-place re-render
  // on undo/redo, and reset when you switch to a different property.
  // They also reset when the deal arrives at a version this page did not save (an
  // edit from another device): undoing past it would throw that edit away.
  if (historyId !== id || !committedState || committedState.updatedAt !== saved.updatedAt) { undoStack = []; redoStack = []; historyId = id; }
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
  let held;   // the working copy as last drawn or saved
  const commitWorking = () => {
    // The same value typed again: nothing to save, and no Undo step that does nothing.
    if (store.isStorageOK() && JSON.stringify(working) === held) return 'saved';
    const rec = store.save(working);
    if (!rec) { showDashboard(id, { refresh: true }); return 'rejected'; }
    working.updatedAt = rec.updatedAt;   // the version the next edit builds on
    if (rec.plan) working.plan = rec.plan; else delete working.plan;   // taken or dropped by the save (js/plan.js)
    held = JSON.stringify(working);
    store.landed(id).then((ok) => { if (!ok) held = undefined; });   // never reached the account: the same value again is a retry
    undoStack.push(committedState);
    committedState = deepCopy(working);
    redoStack = [];
    undoBtn.disabled = false;
    redoBtn.disabled = true;
    if (!store.isStorageOK()) { warnStorage(); return 'memory'; }
    return 'saved';
  };

  // topbar center: switcher (prev/next + title), verdict, actions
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
  const verdictHost = el('div', { class: 'topbar__verdict' });
  const actionsHost = el('div', { class: 'topbar__actions' });
  const switcher = el('div', { class: 'switcher' }, [
    el('button', { class: 'switcher__btn', type: 'button', 'aria-label': 'Previous property', onclick: () => openProperty(prevId), text: '◀' }),
    title,
    el('button', { class: 'switcher__btn', type: 'button', 'aria-label': 'Next property', onclick: () => openProperty(nextId), text: '▶' }),
  ]);
  center.appendChild(switcher);
  center.appendChild(verdictHost);
  center.appendChild(actionsHost);

  const uid = store.sessionUid();   // a window can outlast a sign-out: its key is this account's only
  renderDashboard(view, {
    property: working,
    actionsHost,
    undoButton: undoBtn,
    redoButton: redoBtn,
    isLocked: () => unlockedId !== id,
    setLocked: (on) => { unlockedId = on ? null : id; },
    setHeaderVerdict: (m) => paintVerdict(verdictHost, m),
    redraw: () => showDashboard(id, { refresh: true }),
    loadListings: signedIn() ? () => account.prospects.fetchAll() : null,   // asking prices for the deal's comps
    censusKey: { get: () => (store.settings() || {}).censusKey || '', save: (key) => saveCensusKey(key, uid) },
    openReport: () => navigate('#/report/' + encodeURIComponent(id)),
    // Returns whether it was saved: the dashboard then says so beside the cell.
    onCommit: () => commitWorking() === 'saved',
  });
  held = JSON.stringify(working);
}


// A save the store kept only in memory (storage full, or a private window).
function warnStorage() {
  toast("Couldn't save: storage is full or the browser is in private mode. Make a backup to keep your data.", { error: true });
}

// The deal against the buying criteria: one pill, and what it misses.
function paintVerdict(host, m) {
  host.replaceChildren(verdictPill(m), el('span', { class: 'topbar__reason', text: verdict(m).reason }));
}

// ── actions ────────────────────────────────────────────────────────────
// Undo and Redo are one move in opposite directions: the top of `from` (the
// state before the latest edit, or the one undone last) becomes the saved
// state, and the current one goes onto `to`. An offline reject leaves both
// stacks untouched. The re-render is in place; history is module-level.
function stepHistory(id, from, to) {
  if (!from.length) return;
  // An older state, saved over the version now held.
  const was = from[from.length - 1], left = sinceDeleted(was);
  const rec = store.save({ ...left, updatedAt: committedState.updatedAt });
  if (!rec) return;
  if (left !== was) toast("A deleted file can't be brought back.");   // the step named one
  from.pop();
  to.push(committedState);
  committedState = rec;
  showDashboard(id, { refresh: true });
}
const undo = (id) => stepHistory(id, undoStack, redoStack);
const redo = (id) => stepHistory(id, redoStack, undoStack);

// Save a brand-new deal and open it; this one entry starts unlocked. An offline
// reject saves nothing (the store toasts) and stays put. Returns the saved deal.
function saveNew(property) {
  const p = store.save(property, { asNew: true });
  if (p) justCreatedId = p.id;
  return p;
}
function createNew() {
  const p = saveNew(applyDefaults(newProperty({ id: store.newId() })));
  if (p) openProperty(p.id);
}
function loadSample() {
  // The sample may still be here, archived: bring that one back as it was left.
  const held = store.get(sampleProperty().id);
  const p = held ? store.save({ ...held, archived: false }) : saveNew(sampleProperty());
  if (!p) return;
  toast('Sample deal loaded.');
  openProperty(p.id);
}

// Import: a rent roll or offering memorandum as a file (read on this device,
// js/docfile.js, then shown before anything is saved), or one box that takes a Crexi
// URL (fetched + normalized server-side by the import-listing Edge Function), LoopNet
// page source (parsed in the browser from its embedded JSON-LD) or a table copied
// out of a spreadsheet. The app detects which and routes it. "Start blank" falls
// back to createNew.
function openImport() {
  const input = el('textarea', { class: 'input import-ta', rows: '3', 'aria-label': 'Listing URL, page source or table',
    placeholder: 'e.g. https://www.crexi.com/properties/…' });
  const drop = docDrop({
    onStart: () => { say(''); busy(true); importBtn.textContent = 'Import'; },
    onRead: (reading, name, file) => (reading ? review(reading, name, file) : busy(false)),
  });
  const importBtn = primaryButton('Import');
  const blankBtn = el('button', { class: 'btn', type: 'button', text: 'Start blank instead' });
  // design.md §10: one dialog shell; the error or the success line sits right
  // under the box (§18, House.message), never only in a toast.
  const d = houseDialog({
    title: 'Import listing or rent roll', className: 'import-modal', initialFocus: drop.chooseBtn,
    body: [
      drop.box,
      field('Or paste a listing URL, page source or table', input),
      el('p', { class: 'view-note', text: 'A Crexi listing\u2019s URL. For LoopNet, the page source: open the listing, press Ctrl+U, select all and copy. Or cells copied from a spreadsheet.' }),
    ],
    footer: [cancelButton(), blankBtn, importBtn],
  });
  const say = (text) => window.House.message(input, text);
  const busy = (on) => { d.setBusy(on); importBtn.disabled = on; blankBtn.disabled = on; drop.chooseBtn.disabled = on; importBtn.textContent = on ? 'Importing…' : 'Import'; };
  const review = (reading, name, file) => { d.setBusy(false); d.close(); takeReading(reading, name, undefined, undefined, file); };
  const finish = (property) => {
    const fresh = applyEstimates(property);   // the listing function prices insurance at one flat rate
    const held = sameListing(store.list(), fresh);
    const saved = held ? null : saveNew(applyDefaults(fresh));
    if (!held && !saved) { busy(false); return; }    // offline reject (store toasts)
    d.setBusy(false);
    d.close();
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
    try { mod = await import('./supabase.js'); }
    catch { return { ok: false, error: 'Import needs a connection. Try again in a moment.' }; }
    return mod.importListing(raw);
  }
  noFileDrop(d.box);

  async function doImport() {
    const raw = input.value.trim();
    const kind = classifyImportInput(raw);
    if (kind === 'empty') { say('Choose a file, or paste a listing URL, page source or table first.'); return; }
    window.House.message(drop.box, ''); say(''); busy(true);
    if (kind === 'table') {
      const reading = await readPages(input, '', () => textPages(input.value));
      if (reading) review(reading, ''); else busy(false);
      return;
    }
    const res = kind === 'url' ? await fromUrl(raw)
      : kind === 'html' ? parseLoopNetHtml(raw)
      : { ok: false, error: "That doesn't look like a listing URL, page source or table. Paste a Crexi URL, the LoopNet page source, or cells copied from a spreadsheet." };
    if (res.ok) finish(res.property);
    else { say(res.error); busy(false); }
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

// Whether a save just made reached the account. One that takes very long counts as on its
// way: the store still says so, and takes it back, if it fails after all.
const arrived = (id) => Promise.race([store.landed(id), new Promise((r) => { setTimeout(r, 20000, true); })]);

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
  if (result.again && account && account.needsAuthScreen()) return false;   // signed out meanwhile: the sign-in page is what shows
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
    if (!(await arrived(p.id))) return { again: ['', choice] };
    return { open: () => { if (store.isStorageOK()) toast('Property added.'); else warnStorage(); openProperty(p.id); } };
  }
  const id = choice.deal.id, held = store.get(id);
  if (goneFrom(id)) return unsaved(id, ['', anew]);
  // Changed in another tab while the review was open: what it was held against is gone.
  if (held.updatedAt !== choice.deal.updatedAt) {
    toast('That property was changed meanwhile. Look over the figures again.', { error: true });
    return unsaved(id, [id, anew]);
  }
  const before = deepCopy(held);
  normalizeLoans(before);
  const saved = store.save(withKept(applyReading(before, choice.taken)));
  if (!saved) return unsaved(id, [id, choice]);
  settle(id);
  if (!(await arrived(id))) {
    const now = store.get(id);
    return { again: [id, now && now.updatedAt === held.updatedAt ? choice : anew] };
  }
  return { open: () => {
    // One change, so Undo on the deal's page takes the whole reading back.
    const sameHistory = historyId === id && committedState && committedState.updatedAt === held.updatedAt;
    undoStack = [...(sameHistory ? undoStack : []), before];
    redoStack = [];
    historyId = id;
    committedState = deepCopy(saved);
    if (store.isStorageOK()) toast('Property updated.'); else warnStorage();
    if (location.hash === '#/p/' + encodeURIComponent(id)) showDashboard(id, { refresh: true }); else openProperty(id);
  } };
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

// ── export / import ──────────────────────────────────────────────────────
function exportData() {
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
function importData() {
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
if (!store.probe() && parseHash().route !== 'shared') toast("Saving is off: the browser is in private mode or storage is full. Make a backup to keep your data.", { error: true });

// Resolve auth before the first render (boot ordering): exchange any magic-link
// ?code, swap to the cloud backend, run the initial fetch + first-sign-in
// reconcile. Loaded dynamically and guarded so that if the account layer can't
// initialize, the app still boots (in the local fallback below) rather than
// showing a dead gate.
try {
  account = await import('./account.js');
  useFiles(account.files, store.sessionUid, { ...store, refresh: account.refresh });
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

window.addEventListener('hashchange', () => router());
router();
