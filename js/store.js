// store.js — persistence repository behind a stable interface. Logged out it is
// localStorage (key `propanalytics.v1`), exactly as v1. Signed in, a cloud backend
// (Supabase) takes over behind the same synchronous methods — see setSession() and
// js/cloud.js. Degrades to in-memory if storage is unavailable/corrupt so the app
// always runs.

import { wholeDeal } from './property.js';
import { keepPlan } from './plan.js';

const LOCAL_KEY = 'propanalytics.v1';
const SEED_KEY = 'propanalytics.seed.v1';   // marks the one-time demo seed as done
const SCHEMA = 1;

// ── shared record shaping ────────────────────────────────────────────────
// Upsert `property` into `list` by id, stamping schema/updatedAt (and createdAt
// on insert). Returns the new list + the shaped record. Backend-agnostic so the
// local and cloud backends persist identically-shaped rows.
function upsertInto(list, property) {
  const l = list.slice();
  const i = l.findIndex((p) => p.id === property.id);
  let now = new Date().toISOString();
  if (i >= 0 && l[i].updatedAt === now) now = new Date(Date.now() + 1).toISOString();   // two versions never look the same
  const rec = { ...property, schemaVersion: SCHEMA, updatedAt: now };
  if (i >= 0) l[i] = rec;
  else { rec.createdAt = rec.createdAt || now; l.push(rec); }
  return { list: l, rec };
}

// Validate + normalize an import payload. Returns { ok, props } / { ok:false, error }.
function parseImport(text) {
  let data;
  try { data = JSON.parse(text); }
  catch (e) { return { ok: false, error: 'Not valid JSON.' }; }
  const props = Array.isArray(data) ? data : data && data.properties;
  if (!Array.isArray(props)) return { ok: false, error: 'No properties found in file.' };
  const ver = Array.isArray(data) ? SCHEMA : (data.schemaVersion || SCHEMA);
  if (ver > SCHEMA) return { ok: false, error: `File is a newer format (v${ver}); update the app to import it.` };
  for (const p of props) {
    if (!p || typeof p !== 'object' || !p.id || !p.info) {
      return { ok: false, error: 'File contains a malformed property; nothing was imported.' };
    }
  }
  return { ok: true, props: props.map((p) => ({ ...p, id: String(p.id), schemaVersion: SCHEMA })).filter(isDeal), market: data.market };
}

// The markets and conditions held here plus those only the backup has, or null
// when it adds nothing. What is already here is never replaced.
function withBackupMarkets(held = {}, market) {
  if (!market || typeof market !== 'object') return null;
  const mine = held.markets || [], ids = new Set(mine.map((k) => k.id));
  const added = (Array.isArray(market.markets) ? market.markets : []).filter((k) => k && k.id && k.name && k.type && !ids.has(k.id));
  // Conditions someone typed in come before rates only the weekly run wrote (dated, no `asOf`); of two alike, the ones here.
  const typed = (c) => c && (c.asOf || !c.ratesAsOf);
  const conditions = [held.conditions, market.conditions].find(typed) || held.conditions || market.conditions;
  if (!added.length && conditions === held.conditions) return null;
  return { ...held, ...(conditions && { conditions }), markets: [...mine, ...added] };
}

// Whether two sets hold the same deals at the same versions, in any order.
function sameVersions(a, b) {
  const at = new Map(a.map((p) => [p.id, p.updatedAt ?? null]));
  return a.length === b.length && b.every((p) => at.has(p.id) && at.get(p.id) === (p.updatedAt ?? null));
}

// ── localStorage-backed cache (used by both the local and cloud backends) ──
// A little object owning one localStorage key, with an in-memory mirror/fallback.
function makeCache(key) {
  let memory = [];
  let storageOK = true;
  let closed = false;
  return {
    read() {
      if (closed) return [];
      if (!storageOK) return memory;   // once reads fail, trust the in-memory set
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        // An id is text; a backup written by hand may have brought in a number.
        return Array.isArray(parsed) ? parsed.map((p) => (p && typeof p.id === 'number' ? { ...p, id: String(p.id) } : p)) : [];
      } catch (e) { storageOK = false; return memory; }
    },
    write(list) {
      if (closed) return;
      memory = list;
      try { localStorage.setItem(key, JSON.stringify(list)); storageOK = true; }
      catch (e) { storageOK = false; }   // quota / unavailable — keep running from memory
    },
    probe() {
      try {
        const k = key + '__probe__';
        localStorage.setItem(k, '1');
        localStorage.removeItem(k);
        storageOK = true;
      } catch (e) { storageOK = false; }
      return storageOK;
    },
    isStorageOK() { return storageOK; },
    // Signed out: a fetch or a save still on its way must not put the deals back.
    close() { closed = true; memory = []; },
  };
}

// The person's own settings (js/criteria.js) travel with their deals as one more
// record, so they sync and version the same way. Its id is reserved; every read
// of deals leaves it out. The empty `info` and `offer` keep it harmless to a tab
// still running code from before it existed.
const SETTINGS_ID = 'app-settings';
const isDeal = (p) => p.id !== SETTINGS_ID;

// The reads every backend serves straight from its cache: both backends spread
// this, then add their own writes.
function cacheReads(cache) {
  return {
    probe: () => cache.probe(),
    isStorageOK: () => cache.isStorageOK(),
    list() { return cache.read().filter(isDeal).map(wholeDeal); },
    settings() { return cache.read().find((p) => p.id === SETTINGS_ID) || null; },
    get(id) { const p = cache.read().find((x) => x.id === id && isDeal(x)); return p ? wholeDeal(p) : null; },
    exportAll() {
      // The markets go along because deals point at them by id.
      const { market } = (this.settings() || {}).values || {};
      return JSON.stringify({ schemaVersion: SCHEMA, exportedAt: new Date().toISOString(), properties: cache.read().filter(isDeal), market }, null, 2);
    },
  };
}

// ── local backend — the logged-out repository (key `propanalytics.v1`) ─────
function makeLocalBackend() {
  const cache = makeCache(LOCAL_KEY);
  return {
    kind: 'local',
    ...cacheReads(cache),
    save(property) {
      const before = cache.read();
      const { list, rec } = upsertInto(before, keepPlan(property, before.find((p) => p.id === property.id)));
      cache.write(list);
      return rec;
    },
    remove(id) { cache.write(cache.read().filter((p) => p.id !== id)); return true; },
    importAll(text) {
      const r = parseImport(text);
      if (!r.ok) return { ok: false, error: r.error };
      cache.write([...r.props, ...cache.read().filter((p) => !isDeal(p))]);
      return { ok: true, count: r.props.length };
    },
    // One-time demo seed flag: true once markSeeded() runs, so a seeded demo the
    // user later deletes never reappears. Failures swallowed (a store that can't
    // persist the flag just re-seeds, which is harmless).
    hasSeeded() { try { return localStorage.getItem(SEED_KEY) != null; } catch (e) { return false; } },
    markSeeded() { try { localStorage.setItem(SEED_KEY, new Date().toISOString()); } catch (e) { /* ignore */ } },
  };
}

// ── cloud backend — the signed-in repository (Supabase + a per-user cache) ──
// Reads are synchronous from the cache `propanalytics.cloud.<uid>` (never the
// logged-out `propanalytics.v1` key). Writes go to the cache AND enqueue a
// serialized write-through to Supabase. Signed-in + offline REJECTS the write
// (the choke-point) — there is no offline edit to lose or reconcile (spec Q3).
export function isOnline() {
  try { return typeof navigator === 'undefined' ? true : navigator.onLine !== false; }
  catch (e) { return true; }
}

//
// Every record carries the version it was read at (`updatedAt`). A write names the
// version it replaces, here against the cache and again in the database, so a
// screen holding an older copy can never save over a newer one (S47).
const STALE = "This deal was changed somewhere else, so the latest version was loaded. Your last change wasn't saved.";

const EARLIER = "Your change before this one was saved after all, and is shown now. This last one wasn't saved.";

// Whether `next` still holds everything that saving `sent` over `was` changed.
const STAMPS = new Set(['updatedAt', 'createdAt', 'schemaVersion']);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function keeps(next, sent, was) {
  return [...new Set([...Object.keys(sent), ...Object.keys(was)])].every((k) => {
    if (STAMPS.has(k) || same(sent[k], was[k]) || same(sent[k], next[k])) return true;
    const parts = [next[k], sent[k], was[k] ?? {}];
    return parts.every((v) => v && typeof v === 'object' && !Array.isArray(v)) && keeps(...parts);
  });
}

const CLOUD_KEYS = 'propanalytics.cloud.';
function makeCloudBackend(uid, ops, hooks) {
  const cacheKey = CLOUD_KEYS + uid;   // shared by every tab of this browser
  const cache = makeCache(cacheKey);
  const chains = new Map();   // id -> Promise: serialize write-through per id
  const landing = new Map();  // id -> Promise<boolean | 'stale'>: whether its latest write reached the account
  const lost = new Map();     // id -> Map(version -> { sent, was }): writes of this tab whose answer never came, so the account may hold them
  const failed = new Map();   // id -> how many of its writes failed (later queued ones are dropped)
  const shown = new Map();    // id -> the version this tab last saved: only that one is taken back
  let writes = 0;             // writes queued so far: tells pull() whether one started meanwhile

  let closed = false;         // the account is no longer the one signed in: nothing more is sent
  let authLostFired = false, resyncing = null;   // resyncing: the sign-out or reload a failed write set off

  // Chain async op after any prior op for the same id (in order), regardless of
  // the prior outcome, so upsert N always lands before N+1. Different ids run
  // free. The chain is pruned once idle so the Map can't grow unbounded.
  function enqueue(id, fn) {
    const prev = chains.get(id) || Promise.resolve();
    const next = prev.then(fn, fn);
    const guarded = next.catch(() => {});   // keep the chain alive after a failure
    chains.set(id, guarded);
    guarded.then(() => { if (chains.get(id) === guarded) chains.delete(id); });
    return next;
  }

  // Fetch the account's rows into the cache once no write is in flight, so a
  // fetch never puts back a value that a pending write is about to replace.
  // Returns whether anything changed; gives up, with false, if writes keep coming. The
  // first load takes the rows as they are, versions or not.
  async function pull(first = false) {
    for (let i = 0; i < 5; i++) {
      const before = writes;   // counted before the wait: a write may start during it
      await Promise.all([...chains.values()]);
      if (before !== writes) continue;
      if (!first && ops.versions && sameVersions(cache.read(), await ops.versions())) {
        if (before !== writes) continue;
        return false;
      }
      const rows = await ops.fetchAll();
      if (before !== writes) continue;
      for (const row of rows) if (lost.has(row.id) && !lost.get(row.id).has(row.updatedAt) && !isBefore(row)) lost.delete(row.id);
      const changed = first || !sameVersions(cache.read(), rows);
      if (changed) cache.write(rows);
      if (changed && !first && !closed) hooks.onPulled();   // whoever asked, the screen shows it
      return changed;
    }
    return false;
  }

  // The account still holds what a lost write was made over, so that write may yet arrive.
  const isBefore = (row) => [...lost.get(row.id).values()].some(({ was }) => was && was.updatedAt === row.updatedAt);

  // Send `rec` over `base`. A refusal or a lost answer is held against what the account has: this very
  // version is saved, and one of this tab's own whose answer was lost is built on when `rec` keeps what it changed.
  async function send(rec, base, held) {
    try { await ops.upsert(rec, base); }
    catch (e) {
      if (e.isAuth || !ops.row) throw e;
      if (!e.isStale) {
        if (!lost.has(rec.id)) lost.set(rec.id, new Map());
        lost.get(rec.id).set(rec.updatedAt, { sent: rec, was: held });
      }
      const now = await ops.row(rec.id).catch(() => null);
      if (!now) throw e;
      if (now.updatedAt !== rec.updatedAt) {
        const own = e.isStale && lost.has(rec.id) && lost.get(rec.id).get(now.updatedAt);
        if (!own) throw e;
        if (!keeps(rec, own.sent, own.was || {})) throw Object.assign(e, { isEarlier: true });
        await ops.upsert(rec, now.updatedAt);
      }
    }
    lost.delete(rec.id);
  }

  // Pull the account's truth back into the cache after a failed write, so the
  // cache stays a faithful mirror of the cloud (there is no offline write queue
  // by design — spec Q3).
  function resyncFromCloud() {
    resyncing = pull().catch(() => { /* the next boot/online fetch reconciles */ }).then(() => { if (!closed) hooks.onResync(); });
    return resyncing;
  }

  function onWriteError(err) {
    if (closed) {
      if (!authLostFired) { authLostFired = true; hooks.notify("You were signed out before your last change was saved.", { error: true }); }
      return resyncing;
    }
    if (err && err.isDropped) return resyncing;   // its earlier write failed and already said so
    if (err && err.isAuth) {                                         // session expired (T18)
      if (!authLostFired) { authLostFired = true; resyncing = hooks.onAuthLost(); }
      return resyncing;
    }
    // Online, but the write didn't land. Don't falsely promise a re-sync that no
    // code performs — roll the cache back to the account's truth instead.
    hooks.notify(err && err.isStale ? (err.isEarlier ? EARLIER : STALE) : "Couldn't save that change, so it was reloaded from your account.", { error: true });
    return resyncFromCloud();
  }
  // Send one saved record to Supabase, in order behind any earlier write of it.
  // `base` is the version it replaces (undefined for a new deal). Once a write
  // fails, those queued behind it for the same deal build on a version that never
  // landed, so they are dropped with it. `held` is the record it replaces: a write that
  // failed puts it back at once, since the reload that follows can fail too.
  function writeThrough(rec, held, quiet) {
    const base = held && (held.updatedAt || null);
    const at = failed.get(rec.id) || 0;
    writes++;
    shown.set(rec.id, rec.updatedAt);
    const done = enqueue(rec.id, async () => {
      if (closed || (failed.get(rec.id) || 0) !== at) throw dropped();
      try { await send(rec, base, held); }
      catch (e) {
        failed.set(rec.id, at + 1);
        // A new deal that never reached the account is not kept here either.
        if (held) cache.write(cache.read().map((p) => (p.id === rec.id && p.updatedAt === shown.get(rec.id) ? held : p)));
        else if (!e.isStale) cache.write(cache.read().filter((p) => p.id !== rec.id));
        throw e;
      }
    });
    watch(rec.id, done, quiet);
  }
  const dropped = () => Object.assign(new Error('dropped'), { isDropped: true });
  // Tell the user when a write fails, and landed() either way. A failed write counts as
  // over once the account's own version is back in the cache. A `quiet` write that a newer
  // version refused says nothing: whoever made it tries again on that one (changeSettings).
  function watch(id, done, quiet) {
    const landed = done.then(() => true, async (e) => {
      if (quiet && !closed && (e.isStale || e.isDropped)) { await resyncing; await pull().catch(() => {}); return 'stale'; }
      await onWriteError(e);
      return false;
    });
    landing.set(id, landed);
    landed.then(() => { if (landing.get(id) === landed) landing.delete(id); });
  }
  // Whether `property` was made from the version held here, or differs from it only by this tab's own lost save.
  function mayReplace(property, held) {
    if (property.updatedAt === (held && held.updatedAt)) return true;
    const mine = lost.get(property.id);
    if (!mine || !held) return false;
    const own = mine.get(held.updatedAt), from = mine.get(property.updatedAt);
    return own ? keeps(property, own.sent, own.was || {}) : !!from && !!from.was && from.was.updatedAt === held.updatedAt;
  }
  function rejectOffline() { hooks.notify("You're offline. Reconnect to edit.", { error: true }); }

  return {
    kind: 'cloud',
    uid,
    cacheKey,
    close() { closed = true; cache.close(); },
    ...cacheReads(cache),
    save(property, { asNew = false, quiet = false } = {}) {
      if (!isOnline()) { rejectOffline(); return null; }             // choke-point (T10): no cache mutation
      const before = cache.read();
      const held = before.find((p) => p.id === property.id);
      // An edited record must be the version held here. `asNew` skips that: a deal
      // just made, a fixture, an upload the user asked for.
      if (!asNew && property.updatedAt && !mayReplace(property, held)) {
        hooks.notify(held && lost.has(held.id) && lost.get(held.id).has(held.updatedAt) ? EARLIER : STALE, { error: true });
        return null;
      }
      const { list, rec } = upsertInto(before, keepPlan(property, held));
      cache.write(list);
      writeThrough(rec, held, quiet);
      return rec;
    },
    landed: (id) => landing.get(id) || Promise.resolve(true),
    gaveUp: () => hooks.notify("Couldn't save that change. Try again.", { error: true }),
    isSaving: () => chains.size > 0,
    remove(id) {
      if (!isOnline()) { rejectOffline(); return false; }
      cache.write(cache.read().filter((p) => p.id !== id));
      writes++;
      watch(id, enqueue(id, async () => {
        if (closed) throw dropped();
        try { await ops.remove(id); }
        catch (e) { if (e.isAuth || !ops.row || await ops.row(id).catch(() => true)) throw e; }   // gone: only the answer was lost
        lost.delete(id);
      }));
      return true;
    },
    // Import while signed in is additive (upsert) — never wipes account rows that
    // aren't in the file. Online-gated like any write.
    importAll(text) {
      const r = parseImport(text);
      if (!r.ok) return { ok: false, error: r.error };
      if (!isOnline()) { rejectOffline(); return { ok: false, error: "You're offline — reconnect to import." }; }
      let merged = cache.read();
      for (const p of r.props) {
        const held = merged.find((x) => x.id === p.id);
        const res = upsertInto(merged, p);
        merged = res.list;
        writeThrough(res.rec, held);
      }
      cache.write(merged);
      return { ok: true, count: r.props.length };
    },
    // Cloud seeding is the first-sign-in reconcile (app.js), not the demo-seed
    // flag — report already-seeded so boot's seedDemos() no-ops on this backend.
    hasSeeded() { return true; },
    markSeeded() { /* n/a for cloud */ },
    // Pull the account's rows into the cache (initial fetch on sign-in, T16).
    // The cached deals can be edited meanwhile, so it keeps out of a write's way as any other pull.
    async fetchAll() {
      if (!await pull(true)) throw new Error('The deals kept changing while they were loaded');
      return cache.read().slice();
    },
    // Pick up edits made on another device. Resolves to whether anything changed.
    async refresh() { return isOnline() ? pull() : false; },
  };
}

// ── active backend ────────────────────────────────────────────────────────
let active = makeLocalBackend();

// ── public interface (stable; views never see which backend is active) ─────
export function probe() { return active.probe(); }
export function isStorageOK() { return active.isStorageOK(); }
export function list() { return active.list(); }
export function get(id) { return active.get(id); }
export function save(property, opts) { return active.save(property, opts); }
/** Whether the save() or remove() just made of this deal reached the account. Ask
 *  straight after it. A failed one has already told the user. */
export async function landed(id) { return active.landed ? (await active.landed(id)) === true : true; }
/** Whether a save is still on its way to the account. */
export function isSaving() { return active.isSaving ? active.isSaving() : false; }
/** The saved settings' values, or null when none were ever saved. */
export function settings() { const s = active.settings(); return s && s.values; }
/** Change the saved settings: `change(values)` returns the keys to save, or null to save nothing.
 *  Settings that are newer in the account are never replaced by older ones: it is asked again, with
 *  those. Resolves to true once saved, null when it had nothing to save, false when refused (said why). */
export async function changeSettings(change) {
  const on = active;
  for (let i = 0; i < 4; i += 1) {
    const held = on.settings() || { id: SETTINGS_ID, name: 'Settings', archived: true, info: {}, offer: {} };
    const values = change(held.values || {});
    if (!values) return null;
    if (!on.save({ ...held, values: { ...held.values, ...values } }, { quiet: true })) return false;
    const saved = on.landed ? await on.landed(SETTINGS_ID) : true;
    if (saved !== 'stale') return saved;
    if (on !== active) return false;
  }
  on.gaveUp();
  return false;
}
export function remove(id) { return active.remove(id); }
export function exportAll() { return active.exportAll(); }
export function importAll(text) {
  const res = active.importAll(text);
  if (res.ok) {
    const { market: backup } = parseImport(text);
    changeSettings((values) => { const market = withBackupMarkets(values.market, backup); return market && { market }; });
  }
  return res;
}
/** What loading this backup would do, without doing it: { ok, count, replaced,
 *  removed } or { ok: false, error }. Signed in, nothing is ever removed. */
export function previewImport(text) {
  const r = parseImport(text);
  if (!r.ok) return r;
  const ids = new Set(r.props.map((p) => p.id));
  const held = active.list();
  const replaced = held.filter((p) => ids.has(p.id)).length;
  return { ok: true, count: r.props.length, replaced, removed: active.kind === 'cloud' ? 0 : held.length - replaced };
}
export function hasSeeded() { return active.hasSeeded(); }
export function markSeeded() { return active.markSeeded(); }

/** Generate a stable-ish unique id (Date.now/Math.random fine at call time). */
export function newId() {
  return 'p-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
}

// ── backend selection (auth-driven) ─────────────────────────────────────────
/**
 * Swap the active backend. `session` null → local (`propanalytics.v1`, untouched
 * by the cloud path). A session → cloud backend on `propanalytics.cloud.<uid>`,
 * using `cloudOps` (js/cloud.js) for write-through and `hooks` = { notify(msg, { error }),
 * onAuthLost() } for offline/expired-session feedback. Idempotent per uid.
 */
export function setSession(session, cloudOps, hooks) {
  if (active.close && active.uid !== session?.user?.id) active.close();
  if (!session || !session.user || !cloudOps) {
    active = makeLocalBackend();
    return;
  }
  const h = { notify: () => {}, onAuthLost: () => {}, onResync: () => {}, onPulled: () => {}, ...(hooks || {}) };
  active = makeCloudBackend(session.user.id, cloudOps, h);
}

/** Signed out: go back to the local backend and take every account's deals off this
 *  device. They are in the account; the next sign-in fetches them again. `except`: the account signing in
 *  instead, whose deals another tab may have loaded already. */
export function forgetAccounts(except = null) {
  setSession(null);
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key.startsWith(CLOUD_KEYS) && key !== CLOUD_KEYS + except) localStorage.removeItem(key);
    }
  } catch (e) { /* storage is off, so nothing was kept */ }
}

/** 'local' | 'cloud' — lets boot guard seeding to the local backend (T11). */
export function backendKind() { return active.kind; }

/** The signed-in account's id, or null. */
export function sessionUid() { return active.uid || null; }

/** The localStorage key the signed-in account's deals are cached under, or null. */
export function cacheKey() { return active.cacheKey || null; }

/** Initial cloud fetch after sign-in (T16). No-op on the local backend. */
export async function fetchAll() {
  return typeof active.fetchAll === 'function' ? active.fetchAll() : active.list();
}

/** Signed in: fetch edits made elsewhere. Resolves to whether anything changed. */
export async function refresh() {
  return typeof active.refresh === 'function' ? active.refresh() : false;
}

/** The logged-out local set, read without switching the active backend — the
 *  first-sign-in reconcile (D6) needs it while the cloud backend is active. */
export function readLocalDeals() {
  return makeLocalBackend().list();
}
