// app.js — hash router + shared state. Wires views to store + model, owns the
// topbar center slot (the dashboard's switcher and verdict) and first-run. Import and
// Backup are views/import.js and views/backup.js.

import { OPENS, el, clear, render, toast, busy, within, houseDialog, field, cancelButton, primaryButton } from './dom.js';
import * as store from './store.js';
import { setMarketData, marketOf, sameRecord } from './markets.js';
import { setCriteria, criteriaIn, applyDefaults, verdict } from './criteria.js';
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
import { importer } from './views/import.js';
import { TARGETS_ON } from './config.js';
import { exportData, importData } from './views/backup.js';
import { prospectDeal, dealFor } from './prospects.js';
import { isOwned } from './owned.js';
import { canKeep, deleteFilesOf, sinceDeleted, useFiles } from './filestore.js';
import { pathsOf } from './dealfiles.js';
import { openExchanges } from './exchange.js';
import { drawPage, live } from './live.js';
import { money } from './format.js';
import { newProperty, normalizeLoans, isActive, isArchived, isSold } from './property.js';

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
  if (TARGETS_ON && h.startsWith('targets')) return { route: 'targets' };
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

// The listings as last read, for the pages that draw them again, and whether they changed since (js/live.js).
let listings = null, decided = 0;   // decided: how many of this tab's own decisions were saved
const readings = (rows) => JSON.stringify(rows.map((r) => [r.id, r.updated_at]));
async function loadListings() {
  const uid = store.sessionUid(), before = decided;
  const rows = await account.prospects.fetchAll();
  if (before !== decided) return loadListings();   // read while a decision was on its way
  if (uid === store.sessionUid()) listings = rows;
  return rows;
}
async function readListings() {
  if (!store.isOnline() || (listings && readings(await account.prospects.versions()) === readings(listings))) return false;
  await loadListings();
  return true;
}
const LISTED = new Set(['home', 'targets', 'map']);
// What the page that is up shows of the account. The page behind a report's link asks by itself (js/views/share.js).
function reads() {
  const { route } = parseHash();
  if (route === 'shared' || !signedIn() || account.needsAuthScreen()) return [];
  return TARGETS_ON && LISTED.has(route) ? [account.readDeals, readListings] : [account.readDeals];
}

// The saved numbers everything is judged by; another device may have changed them.
function useSettings() {
  const settings = store.settings();
  setCriteria(settings);
  setMarketData(settings && settings.market);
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
    listings = null;
    view.className = 'page';   // the sign-in wall is on the house style
    clear(center);
    return account.renderAuthScreen(view);
  }
  document.body.classList.remove('is-gated');
  useSettings();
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
  if (r.route === 'compare') return showCompare(r.ids, opts);
  if (r.route === 'archive') return showArchive({ refresh: !!opts.refresh });
  if (r.route === 'owned') return showOwned();
  if (r.route === 'markets') return showMarkets();
  if (r.route === 'targets') return showTargets(opts);
  if (r.route === 'map') return showMap(opts);
  if (r.route === 'list') return showList();
  if (r.route === 'analysis') return showAnalysis();
  return showHome(opts);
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
function showHome({ refresh } = {}) {
  renderHome(view, {
    refresh, listings: refresh ? listings : null,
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

// Change the person's settings (store.changeSettings) and redraw: every verdict may have changed.
// Resolves to true, null when `change` had nothing to save, or false when a message has said why.
async function saveSettings(change, said) {
  const saved = await store.changeSettings(change);
  if (!saved) return saved;
  if (store.isStorageOK()) toast(said); else warnStorage();
  router({ refresh: true });
  return true;
}
// Resolves to 'saved', 'memory' (this visit only) or false, when a message has said why.
async function saveCensusKey(key, uid) {
  if (store.sessionUid() !== uid) { toast('You were signed out. Sign in again to change the key.', { error: true }); return false; }
  if (!await store.changeSettings(() => ({ censusKey: key }))) return false;
  return signedIn() || store.isStorageOK() ? 'saved' : 'memory';
}
// `edits`: [{ path, was, now }], a number typed over the one the form showed. One that was changed elsewhere
// meanwhile is never replaced: nothing is saved, and it resolves to those edits, each with the number `held`.
async function saveCriteria(edits) {
  let clash = [];
  const saved = await saveSettings((values) => {
    const all = criteriaIn(values), next = {};
    clash = edits.map((e) => ({ ...e, held: e.path.reduce((o, k) => o[k], all) })).filter((e) => e.held !== e.was && e.held !== e.now);
    if (clash.length) return null;
    for (const { path: [group, key], now } of edits) next[group] = key ? { ...(next[group] || all[group]), [key]: now } : now;
    return next;
  }, 'Buying criteria saved.');
  return saved === null ? clash : saved;
}

function showMarkets() {
  // Read at the moment of saving, not when the page was drawn: another device may
  // have added a market while a form was open here.
  const held = () => (store.settings() || {}).market || {};
  renderMarkets(view, {
    newId: store.newId,
    dealsIn: (market) => activeDeals().filter((p) => marketOf(p) === market),
    saved: held,
    // Both resolve to null when what is saved is no longer `before`, the record the form or question was about.
    saveConditions: (conditions, before) => saveSettings(({ market = {} }) =>
      (sameRecord(market.conditions, before) || sameRecord(market.conditions, conditions) ? { market: { ...market, conditions } } : null), 'Market conditions saved.'),
    /** `next` is the market to keep under this id, or null to delete it. */
    saveMarket: (id, next, before, said) => saveSettings(({ market = {} }) => {
      const list = market.markets || [], now = list.find((k) => k.id === id);
      if (!sameRecord(now, before) && !(next ? sameRecord(now, next) : !now)) return null;
      return { market: { ...market, markets: !next ? list.filter((k) => k.id !== id) : now ? list.map((k) => (k.id === id ? next : k)) : [...list, next] } };
    }, said),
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

const removing = new Map();   // id -> the press whose Delete is waiting
const emptying = new Map();   // id -> how many presses may still be deleting its files, answered or not
function showArchive({ refresh = true } = {}) {
  renderArchive(view, {
    refresh,
    archived: archivedDeals,
    removing: (id) => removing.has(id),
    open: openProperty,
    goList,
    // Restore: clear the flag and drop back to the list. Re-render in place.
    restore: (p) => {
      // Given up waiting is not stopped: a deal restored now would lose its files.
      if (removing.has(p.id) || emptying.has(p.id)) { toast(`${p.name || 'This property'} is still being deleted.`, { error: true }); return; }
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
      // Why it is still here, beside its Delete; a toast when that row is not on screen.
      const stays = (why) => {
        removing.delete(p.id);
        redraw();
        const again = parseHash().route === 'archive' && view.querySelector(`.archive-del[data-id="${CSS.escape(p.id)}"]`);
        if (!again) { toast(why, { error: true }); return; }
        window.House.message(again, why, { after: again.closest('.row-actions') });
        if (document.activeElement === document.body) again.focus();
      };
      // Its files first, and any its record no longer names: once the deal is gone, no page can reach them.
      let emptied = false;
      if (store.isOnline() && canKeep()) {
        const mine = Symbol('press');
        removing.set(p.id, mine);
        emptying.set(p.id, (emptying.get(p.id) || 0) + 1);
        const newer = () => removing.has(p.id) && removing.get(p.id) !== mine;   // pressed again after no answer
        busy(opener, 'Deleting…', { timed: false });   // timed below: the row is drawn again when this is over
        opener.closest('.row-actions').querySelectorAll('.btn').forEach((b) => { b.disabled = true; });
        // Resolves to false when there is nothing more to do, the reason said.
        const empty = async () => {
          await store.refresh();   // restored on another device since this page was drawn? Not known: nothing goes
          if (!canKeep()) return false;
          const latest = store.get(p.id);
          if (latest && !isArchived(latest)) { toast(`${name} was restored meanwhile, so it is still here.`, { error: true }); redraw(); return false; }
          await deleteFilesOf(p.id);
          if (!canKeep()) return false;   // signed out meanwhile: the sign-in page is what shows
          emptied = pathsOf(latest || now).length > 0;
          return true;
        };
        try {
          if (!await within(empty(), () => { if (canKeep()) stays('No answer came. Press Delete permanently again to finish it.'); })) return;
        }
        catch (e) { if (canKeep() && !newer()) stays(`Couldn't delete ${name}, so it is still here. Try again.`); return; }   // even if it names none: one may be left there
        finally {
          if (removing.get(p.id) === mine) removing.delete(p.id);
          if (emptying.get(p.id) > 1) emptying.set(p.id, emptying.get(p.id) - 1); else emptying.delete(p.id);
        }
      }
      // Both can have changed while its files went: the page that is up, and the deal.
      const still = store.get(p.id);
      if (!still) { redraw(); return; }   // another press got there first
      if (!isArchived(still)) { toast(`${name} was restored meanwhile, so it is still here, without its files.`, { error: true }); redraw(); return; }
      const sent = store.remove(p.id), landing = store.landed(p.id);
      if (sent) toast(`${p.name || 'Property'} deleted.`);
      redraw();
      const landed = sent && await landing;
      if (landed && canKeep()) deleteFilesOf(p.id).catch(() => {});   // one sent from the deal's page meanwhile
      if (!emptied || landed) return;
      // Refused here (offline) or there; the store said so, but not that its files went.
      // It may be gone all the same, and only the answer lost.
      if (!await store.refresh().then(() => store.isOnline() && !store.get(p.id), () => false)) stays(`The files of ${name} are deleted, but it is still here. Delete it again once you're back online.`);
    },
  });
}

// Targets: listings found on LoopNet and Crexi. Its writes go straight to the
// account (no cache on the device), so each answers with the listing as it is now
// (`patch`), and with why nothing was saved (`failed`).
const unanswered = new Map();   // listing id -> when this tab wrote to it and never heard back: the account keeps that moment with the write
const DECIDED = { new: 'put back in New', kept: 'kept', dismissed: 'dismissed', added: 'added to your properties' };
// A listing that is not as it was on screen: nothing was saved over it.
const changedElsewhere = (p, row) => ({ patch: row, failed: row.status !== p.status ? `${p.name} was ${DECIDED[row.status]} somewhere else, so nothing was changed.`
  : `The price of ${p.name} is ${row.price ? money(row.price) : 'not stated'} now, so nothing was changed. Look at it again.` });
const mine = (p, row) => row.price === p.price && (row.status === p.status || (unanswered.get(p.id) || new Set()).has(Date.parse(row.updated_at)));
async function decide(p, patch) {
  if (!store.isOnline()) return { failed: "You're offline. Reconnect to edit." };
  if (!unanswered.has(p.id)) unanswered.set(p.id, new Set());
  const at = new Date(), uid = store.sessionUid();
  unanswered.get(p.id).add(at.getTime());
  const save = (seen) => account.prospects.update(p.id, patch, seen, at);
  try {
    // Refused over a decision of this tab's own whose answer was lost: the person has decided again since.
    const row = await save(p).catch((e) => { if (e.isStale && store.sessionUid() === uid && mine(p, e.row)) return save(e.row); throw e; });
    unanswered.delete(p.id);
    decided += 1;
    if (listings) listings = listings.map((r) => (r.id === row.id ? row : r));
    return { patch: row };
  } catch (e) {
    if (e.code || e.isStale) unanswered.delete(p.id);   // the account said no: nothing is on its way
    return e.isStale ? changedElsewhere(p, e.row) : { failed: `Couldn't save that change to ${p.name}. Try again.` };
  }
}
function showTargets({ refresh } = {}) {
  renderTargets(view, {
    signedIn: signedIn(),
    known: refresh ? listings : null,
    load: loadListings,
    update: decide,
    // The deal first, and only once it is in the account the mark: if the mark
    // fails, pressing again finds the deal already there (its id comes from the
    // listing's) and only marks it. A deal already imported from the same
    // listing is linked instead of made again. The listing and the deals are read again
    // before, so no deal is made at an old price or from a listing put away.
    add: async (p) => {
      const failed = `Couldn't add ${p.name}. Try again.`;
      if (!store.isOnline()) return { failed: "You're offline. Reconnect to edit." };
      const uid = store.sessionUid(), left = () => store.sessionUid() !== uid && { failed: 'You were signed out before that was finished.' };
      let now;
      try { [now] = await Promise.all([account.prospects.read(p.id), store.refresh()]); } catch (e) { return left() || { failed }; }
      if (left()) return left();   // nothing of this account goes into whatever is open now
      if (now.status === 'added' && store.get(now.property_id)) return { patch: now };   // pressed again, or added elsewhere: it is done
      if (!mine(p, now)) return changedElsewhere(p, now);
      const deal = dealFor(p, store.list()) || store.save(prospectDeal(p));
      if (!deal || !(await store.landed(deal.id)) || left()) return left() || { failed };
      const done = await decide(p, { status: 'added', property_id: deal.id });
      return done.patch && done.failed ? { ...done, failed: `${done.failed.split(', so nothing')[0]} while it was being added. The deal made from it is in your properties.` } : done;
    },
    hasDeal: (id) => !!id && !!store.get(id),
    exchanges: () => openExchanges(soldDeals(), { naming: true }),
    offerPapers: askInTurn,
    goMap: () => navigate('#/map'),
    open: openProperty,
    say: toast,
  });
}

// The map (#/map). Where each address is was looked up once and is kept in the
// settings, so no address is ever sent twice.
function showMap({ refresh } = {}) {
  const uid = store.sessionUid();   // a search can outlast a sign-out: what it finds is this account's only
  renderMap(view, {
    signedIn: signedIn(),
    online: store.isOnline,
    deals: activeDeals,
    refresh, known: refresh ? listings : null,
    loadListings: async () => (TARGETS_ON ? loadListings() : []),
    places: () => (store.settings() || {}).places,
    savePlaces: (found) => store.sessionUid() === uid && store.changeSettings((values) => ({ places: { ...values.places, ...found } })),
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
  rememberDeal(id);
  const current = () => { const p = deepCopy(store.get(id)); if (p) normalizeLoans(p); return p; };
  renderReport(view, {
    property: current(), picks: reportPicks.picks, back: () => openProperty(id), shares: signedIn() ? account.shares : null,
    // The deal as the account holds it at the moment it is printed or shared; null once it is gone.
    latest: async () => { if (signedIn()) { if (!store.isOnline()) throw new Error('offline'); await store.refresh(); useSettings(); } return current(); },
  });
}

function showCompare(ids, { refresh } = {}) {
  renderCompare(view, {
    refresh,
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
  // The house undo/redo icons (design.md §3 → Undo / Redo), inside the deal's page
  // (§19); icon-only, so each carries aria-label AND title.
  const undoBtn = el('button', { class: 'photos-btn history-btn', type: 'button', 'aria-label': 'Undo last change', title: 'Undo last change', onclick: () => undo(id) });
  const redoBtn = el('button', { class: 'photos-btn history-btn', type: 'button', 'aria-label': 'Redo change', title: 'Redo change', onclick: () => redo(id) });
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
  const uid = store.sessionUid();   // a window can outlast a sign-out: what it saves is this account's only
  const commitWorking = () => {
    if (store.sessionUid() !== uid) { toast('You were signed out, so that change was not saved.', { error: true }); return 'rejected'; }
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
  const nameBtn = el('button', { class: 'switcher__name', type: 'button', ...OPENS, title: 'Rename property' });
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

  renderDashboard(view, {
    property: working,
    actionsHost,
    undoButton: undoBtn,
    redoButton: redoBtn,
    isLocked: () => unlockedId !== id,
    setLocked: (on) => { unlockedId = on ? null : id; },
    setHeaderVerdict: (m) => paintVerdict(verdictHost, m),
    redraw: () => showDashboard(id, { refresh: true }),
    loadListings: signedIn() ? () => account.prospects.fetchAll() : null,   // asking prices for the deal's comps, with Targets on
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

// A deal changed as one step from outside its page: Undo there takes it all back.
// `before` is the deal as it was, `saved` as it is now.
function openChanged(id, before, saved) {
  const sameHistory = historyId === id && committedState && committedState.updatedAt === before.updatedAt;
  undoStack = [...(sameHistory ? undoStack : []), before];
  redoStack = [];
  historyId = id;
  committedState = deepCopy(saved);
  if (store.isStorageOK()) toast('Property updated.'); else warnStorage();
  if (location.hash === '#/p/' + encodeURIComponent(id)) showDashboard(id, { refresh: true }); else openProperty(id);
}

const { openImport, askInTurn } = importer({
  view, activeDeals, openProperty, openChanged, createNew, saveNew, warnStorage,
  signedOut: () => !!account && account.needsAuthScreen(),
});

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
document.getElementById('nav-targets').hidden = !TARGETS_ON;
document.getElementById('btn-export').addEventListener('click', exportData);
document.getElementById('btn-import').addEventListener('click', () => importData(() => { goList(); router(); }));
if (!store.probe() && parseHash().route !== 'shared') toast("Saving is off: the browser is in private mode or storage is full. Make a backup to keep your data.", { error: true });

// Resolve auth before the first render (boot ordering): exchange any magic-link
// ?code, swap to the cloud backend, run the initial fetch + first-sign-in
// reconcile. Loaded dynamically and guarded so that if the account layer can't
// initialize, the app still boots (in the local fallback below) rather than
// showing a dead gate.
try {
  account = await import('./account.js');
  useFiles(account.files, store.sessionUid, store);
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
live(view, reads, () => drawPage(() => router({ refresh: true })));
