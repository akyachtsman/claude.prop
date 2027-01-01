// store.test.mjs — Node unit tests for the store backend swap (T12).
// Run: node --test tests/store.test.mjs
// Shims localStorage + navigator so the browser store runs headless.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── shims (installed before importing the module under test) ──────────────
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
let online = true;
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  get: () => ({ get onLine() { return online; } }),
});

const store = await import('../js/store.js');

function reset() { mem.clear(); online = true; store.setSession(null); }
const session = (uid) => ({ user: { id: uid } });
const deal = (id) => ({ id, name: id, info: { askingPrice: 1 } });

// A mock cloud ops that records call order and can be made slow/failing.
function mockOps() {
  const calls = [];
  const ops = {
    calls,
    delayFirst: 0,
    failNext: null,   // set to { isAuth } to make the next upsert reject
    async upsert(p) {
      const d = ops.delayFirst; ops.delayFirst = 0;
      if (d) await new Promise((r) => setTimeout(r, d));
      if (ops.failNext) { const f = ops.failNext; ops.failNext = null; const e = new Error('boom'); e.isAuth = !!f.isAuth; throw e; }
      calls.push(['upsert', p.id]);
    },
    async remove(id) { calls.push(['remove', id]); },
    async fetchAll() { calls.push(['fetchAll']); return ops.rows || []; },
    rows: [],
  };
  return ops;
}

test('logged out writes to propanalytics.v1 and never calls cloud', () => {
  reset();
  const ops = mockOps();
  assert.equal(store.backendKind(), 'local');
  store.save(deal('a'));
  assert.ok(mem.has('propanalytics.v1'), 'local key written');
  assert.equal(ops.calls.length, 0, 'cloud ops untouched while logged out');
});

test('setSession(cloud) swaps namespace; local key is left intact', () => {
  reset();
  store.save(deal('local-only'));               // lands in propanalytics.v1
  const ops = mockOps();
  store.setSession(session('u1'), ops, {});
  assert.equal(store.backendKind(), 'cloud');
  store.save(deal('cloud-1'));
  assert.ok(mem.has('propanalytics.cloud.u1'), 'per-user cloud cache written');
  // the logged-out set is untouched by the cloud write
  const local = JSON.parse(mem.get('propanalytics.v1'));
  assert.deepEqual(local.map((p) => p.id), ['local-only']);
  // cloud cache holds only the cloud write
  const cloud = JSON.parse(mem.get('propanalytics.cloud.u1'));
  assert.deepEqual(cloud.map((p) => p.id), ['cloud-1']);
});

test('two accounts get separate caches', () => {
  reset();
  store.setSession(session('u1'), mockOps(), {});
  store.save(deal('x'));
  store.setSession(session('u2'), mockOps(), {});
  store.save(deal('y'));
  assert.deepEqual(JSON.parse(mem.get('propanalytics.cloud.u1')).map((p) => p.id), ['x']);
  assert.deepEqual(JSON.parse(mem.get('propanalytics.cloud.u2')).map((p) => p.id), ['y']);
});

test('cloud save/remove enqueue write-through serialized in order', async () => {
  reset();
  const ops = mockOps();
  store.setSession(session('u1'), ops, {});
  ops.delayFirst = 30;               // make the first upsert slow
  store.save(deal('a'));             // upsert a (slow)
  store.save(deal('a'));             // upsert a again — must wait for the first
  store.remove('a');                 // remove a — must be last
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(ops.calls, [['upsert', 'a'], ['upsert', 'a'], ['remove', 'a']],
    'same-id ops run in submission order despite a slow first write');
});

test('offline cloud save rejects: returns null, no cache mutation, no cloud call', () => {
  reset();
  const ops = mockOps();
  store.setSession(session('u1'), ops, {});
  store.save(deal('seed'));                    // online: seeds the cache
  const before = mem.get('propanalytics.cloud.u1');
  const callsBefore = ops.calls.length;
  online = false;
  const rec = store.save(deal('nope'));
  assert.equal(rec, null, 'save returns null when offline');
  assert.equal(mem.get('propanalytics.cloud.u1'), before, 'cache not mutated offline');
  assert.equal(ops.calls.length, callsBefore, 'no cloud write attempted offline');
});

test('offline cloud remove rejects: no cache mutation, no cloud call', () => {
  reset();
  const ops = mockOps();
  store.setSession(session('u1'), ops, {});
  store.save(deal('keep'));
  const before = mem.get('propanalytics.cloud.u1');
  const callsBefore = ops.calls.length;
  online = false;
  store.remove('keep');
  assert.equal(mem.get('propanalytics.cloud.u1'), before, 'cache not mutated offline');
  assert.equal(ops.calls.length, callsBefore, 'no cloud delete attempted offline');
});

test('offline notify + auth-lost hooks fire', () => {
  reset();
  const ops = mockOps();
  const seen = [];
  const kinds = [];
  store.setSession(session('u1'), ops, { notify: (m, o) => { seen.push(m); kinds.push(o); }, onAuthLost: () => seen.push('AUTHLOST') });
  online = false;
  store.save(deal('z'));
  assert.ok(seen.some((m) => /offline/i.test(m)), 'offline toast fired');
  assert.deepEqual(kinds, [{ error: true }], 'a rejected edit is the red error toast (design.md §18)');
});

test('remove returns true online, false when offline (signed in)', () => {
  reset();
  store.setSession(session('u1'), mockOps(), {});
  store.save(deal('k'));
  assert.equal(store.remove('k'), true, 'online remove reports success');
  store.save(deal('k2'));
  online = false;
  assert.equal(store.remove('k2'), false, 'offline remove reports rejection');
});

test('transient (non-auth) write failure rolls cache back to cloud truth + fires onResync', async () => {
  reset();
  const ops = mockOps();
  const seen = [];
  const kinds = [];
  store.setSession(session('u1'), ops, { notify: (m, o) => { seen.push(m); kinds.push(o); }, onResync: () => seen.push('RESYNC') });
  ops.rows = [{ id: 'server', name: 'server truth' }];   // what fetchAll returns on rollback
  ops.failNext = { isAuth: false };
  store.save(deal('local-optimistic'));                  // cache shows it briefly, then upsert fails
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(store.list().map((p) => p.id), ['server'], 'cache rolled back to the account truth');
  assert.ok(seen.includes('RESYNC'), 'onResync fired to re-render');
  assert.ok(seen.some((m) => /couldn.t save/i.test(m)), 'honest toast (no false re-sync promise)');
  assert.deepEqual(kinds, [{ error: true }], 'a failed save is the red error toast (design.md §18)');
});

test('auth (401) write failure fires onAuthLost exactly once', async () => {
  reset();
  const ops = mockOps();
  let lost = 0;
  store.setSession(session('u1'), ops, { onAuthLost: () => { lost++; } });
  ops.failNext = { isAuth: true };
  store.save(deal('x'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(lost, 1, 'auth-lost routed once');
});

test('sign out returns to local with propanalytics.v1 intact', () => {
  reset();
  store.save(deal('home'));                     // local
  store.setSession(session('u1'), mockOps(), {});
  store.save(deal('cloudy'));
  store.setSession(null);                       // sign out
  assert.equal(store.backendKind(), 'local');
  assert.deepEqual(store.list().map((p) => p.id), ['home'], 'local set restored intact');
});

// ── versions: an older screen never saves over a newer deal (S47) ──────────
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
// A cloud holding real versions, so two "devices" can be played against it.
function versionedOps(rows = []) {
  const held = new Map(rows.map((r) => [r.id, r]));
  return {
    held, bases: [],
    async upsert(p, base) {
      this.bases.push(base);
      const cur = held.get(p.id);
      if (base === undefined ? cur : (!cur || (cur.updatedAt ?? null) !== base)) throw Object.assign(new Error('stale'), { isStale: true });
      held.set(p.id, JSON.parse(JSON.stringify(p)));
    },
    async remove(id) { held.delete(id); },
    async fetchAll() { return [...held.values()]; },
  };
}

test('a write names the version it replaces: none for a new deal, then the last saved one', async () => {
  reset();
  const ops = versionedOps();
  store.setSession(session('u1'), ops, {});
  const a = store.save(deal('a'));
  await wait();
  store.save({ ...a, name: 'renamed' });
  await wait();
  assert.deepEqual(ops.bases, [undefined, a.updatedAt]);
  assert.equal(ops.held.get('a').name, 'renamed');
});

test('a save made over a newer cloud copy is refused, says so, and loads the newer one', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), rent: 1, updatedAt: 'v1' }]);
  const seen = [];
  store.setSession(session('u1'), ops, { notify: (m) => seen.push(m), onResync: () => seen.push('RESYNC') });
  await store.fetchAll();
  const mine = store.get('a');
  ops.held.set('a', { ...deal('a'), rent: 2, updatedAt: 'v2' });   // the phone saves first
  store.save({ ...mine, fees: 9 });
  await wait();
  assert.equal(ops.held.get('a').rent, 2, "the phone's edit survives");
  assert.equal(store.get('a').rent, 2, 'this screen now holds it too');
  assert.ok(seen.some((m) => /changed somewhere else/.test(m)) && seen.includes('RESYNC'));
});

test('after refresh() the open screen\'s older copy is refused before anything is sent', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  store.setSession(session('u1'), ops, {});
  await store.fetchAll();
  const mine = store.get('a');
  assert.equal(await store.refresh(), false, 'nothing changed');
  ops.held.set('a', { ...deal('a'), rent: 2, updatedAt: 'v2' });
  assert.equal(await store.refresh(), true, 'the other edit was picked up');
  assert.equal(store.save({ ...mine, fees: 9 }), null);
  assert.equal(ops.bases.length, 0, 'no write attempted');
});

test('signed out by a failed write: a save queued behind it is answered only once the sign-out is over', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  ops.upsert = async () => { throw Object.assign(new Error('expired'), { isAuth: true }); };
  let out = false, end;
  store.setSession(session('u1'), ops, { onAuthLost: () => new Promise((r) => { end = () => { out = true; r(); }; }) });
  await store.fetchAll();
  store.save({ ...store.get('a'), n: 1 });
  store.save({ ...store.get('a'), n: 2 });
  const answer = store.landed('a').then((ok) => [ok, out]);
  await wait(); end();
  assert.deepEqual(await answer, [false, true]);
});

test('edits queued behind a failed write are dropped with it, and only one message shows', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v2' }]);
  const seen = [];
  store.setSession(session('u1'), ops, { notify: (m) => seen.push(m) });
  mem.set('propanalytics.cloud.u1', JSON.stringify([{ ...deal('a'), updatedAt: 'v1' }]));
  const one = store.save({ ...store.get('a'), n: 1 });
  store.save({ ...one, n: 2 });
  await wait();
  assert.equal(ops.bases.length, 1);
  assert.equal(seen.length, 1);
  assert.equal(store.get('a').updatedAt, 'v2');
});

test('a failed save is taken back even when the reload fails too, and the next one can land', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  let drawn = 0;
  store.setSession(session('u1'), ops, { onResync: () => { drawn += 1; } });
  await store.fetchAll();
  const { upsert, fetchAll } = ops;
  ops.upsert = ops.fetchAll = async () => { throw new Error('down'); };
  store.save({ ...store.get('a'), n: 1 });
  assert.equal(await store.landed('a'), false);
  assert.deepEqual([store.get('a').n, store.get('a').updatedAt, drawn], [undefined, 'v1', 1]);
  Object.assign(ops, { upsert, fetchAll });
  store.save({ ...store.get('a'), n: 2 });
  assert.equal(await store.landed('a'), true);
  assert.equal(ops.held.get('a').n, 2);
});

test('a failed save takes back only its own edit, not what another tab put in the shared cache', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  store.setSession(session('u1'), ops, {});
  await store.fetchAll();
  let fail;
  ops.upsert = () => new Promise((_, no) => { fail = no; });
  store.save({ ...store.get('a'), n: 1 });
  await wait();
  mem.set('propanalytics.cloud.u1', JSON.stringify([{ ...deal('a'), n: 2, updatedAt: 'v9' }]));   // the other tab
  ops.fetchAll = async () => { throw new Error('down'); };
  fail(new Error('down'));
  assert.equal(await store.landed('a'), false);
  assert.equal(store.get('a').updatedAt, 'v9');
});

test('once the account changes, nothing still queued for it is sent, and it says so once', async () => {
  for (const change of [() => store.forgetAccounts(), () => store.setSession(session('u2'), mockOps())]) {
    reset();
    const sent = [], said = [];
    let land;
    const ops = { fetchAll: async () => [], remove: async (id) => { sent.push(`remove ${id}`); },
      upsert: (p) => { sent.push(p.n); return new Promise((r) => { land = r; }); } };
    store.setSession(session('u1'), ops, { notify: (m) => said.push(m) });
    const one = store.save({ ...deal('a'), n: 1 });
    store.save({ ...one, n: 2 });
    store.remove('a');
    await wait();
    change();
    land();
    await wait();
    assert.deepEqual(sent, [1]);
    assert.deepEqual(said, ['You were signed out before your last change was saved.']);
  }
});

test('refresh() waits for a pending write instead of putting the old value back', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  const slow = ops.upsert.bind(ops);
  ops.upsert = async (p, b) => { await wait(30); return slow(p, b); };
  store.setSession(session('u1'), ops, {});
  await store.fetchAll();
  store.save({ ...store.get('a'), rent: 5 });
  await store.refresh();
  assert.equal(store.get('a').rent, 5);
  assert.equal(ops.held.get('a').rent, 5);
});

test('a deal changed while the first load is on its way keeps the change', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  store.setSession(session('u1'), ops, {});
  await store.fetchAll();                              // the deals are on this device
  store.setSession(null);
  const quick = ops.fetchAll.bind(ops);
  let asked = 0;
  ops.fetchAll = async () => { asked += 1; const rows = await quick(); if (asked === 1) await wait(30); return rows; };
  store.setSession(session('u1'), ops, {});
  const loading = store.fetchAll();
  await wait(5);
  store.save({ ...store.get('a'), rent: 5 });
  await loading;
  assert.equal(asked, 2);                              // the first answer was from before the change
  assert.equal(store.get('a').rent, 5);
  assert.equal(ops.held.get('a').rent, 5);
});

test('a first load that changes kept overtaking says it did not load', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  const quick = ops.fetchAll.bind(ops);
  let n = 0;
  ops.fetchAll = async () => { const rows = await quick(); store.save({ ...deal(`new-${n += 1}`) }, { asNew: true }); return rows; };
  store.setSession(session('u1'), ops, {});
  await assert.rejects(store.fetchAll(), /kept changing/);
});

test('refresh() also waits for a write that starts while it is already waiting', async () => {
  reset();
  const ops = versionedOps([{ ...deal('a'), updatedAt: 'v1' }]);
  const slow = ops.upsert.bind(ops);
  ops.upsert = async (p, b) => { await wait(20); return slow(p, b); };
  store.setSession(session('u1'), ops, {});
  await store.fetchAll();
  store.save({ ...store.get('a'), rent: 5 });
  const refreshed = store.refresh();
  await wait(5);
  store.save({ ...store.get('a'), rent: 6 });
  await refreshed;
  assert.equal(store.get('a').rent, 6);
  assert.equal(ops.held.get('a').rent, 6);
});

test('previewImport counts what a backup would replace and remove, and writes nothing', () => {
  reset();
  store.save(deal('a')); store.save(deal('b'));
  const before = mem.get('propanalytics.v1');
  const file = JSON.stringify({ properties: [deal('a'), deal('c')] });
  assert.deepEqual(store.previewImport(file), { ok: true, count: 2, replaced: 1, removed: 1 });
  assert.equal(mem.get('propanalytics.v1'), before);
  assert.equal(store.previewImport('nope').ok, false);
  store.setSession(session('u1'), mockOps(), {});
  store.save(deal('a')); store.save(deal('b'));
  assert.deepEqual(store.previewImport(file), { ok: true, count: 2, replaced: 1, removed: 0 }, 'signed in, nothing is removed');
});

test('a backup carries the markets and conditions; loading adds what is missing and replaces nothing here', () => {
  reset();
  const reno = { id: 'k1', name: 'Reno, NV', type: 'Retail', capRate: 0.08 }, boise = { id: 'k2', name: 'Boise, ID', type: 'Office' };
  store.save({ ...deal('a'), marketId: 'k1' });
  store.changeSettings(() => ({ minCap: 0.05, market: { conditions: { treasury10: 0.03 }, markets: [reno, boise] } }));
  const file = store.exportAll();
  assert.equal(file.includes('minCap'), false, 'the buying criteria stay out');

  reset();                                                        // a fresh browser
  assert.equal(store.importAll(file).ok, true);
  assert.deepEqual(store.settings().market, { conditions: { treasury10: 0.03 }, markets: [reno, boise] });
  assert.equal(store.get('a').marketId, 'k1');

  reset();                                                        // one with its own figures
  store.changeSettings(() => ({ minCap: 0.07, market: { conditions: { treasury10: 0.04 }, markets: [{ ...reno, capRate: 0.09 }] } }));
  store.importAll(file);
  assert.deepEqual(store.settings(), { minCap: 0.07, market: { conditions: { treasury10: 0.04 }, markets: [{ ...reno, capRate: 0.09 }, boise] } });

  reset();                                                        // older files, and a damaged part
  assert.equal(store.importAll(JSON.stringify({ properties: [deal('a')] })).ok, true);
  assert.equal(store.importAll(JSON.stringify({ properties: [deal('a')], market: { markets: [null, {}] } })).ok, true);
  assert.equal(store.settings(), null);
});

test('a backup over rates only the weekly run put here: what was typed into the backup comes back whole', () => {
  const weekly = { ratesAsOf: '2027-01-04', treasury10: 0.051, commercialLoan: 0.0676, apartmentLoan: 0.0683 };
  const typed = { asOf: '2026-12-01', treasury10: 0.05, commercialLoan: 0.075, apartmentLoan: null };
  const load = (conditions) => store.importAll(JSON.stringify({ properties: [deal('a')], market: { conditions, markets: [] } }));
  reset();
  store.changeSettings(() => ({ market: { conditions: weekly, markets: [] } }));
  load(undefined);
  assert.deepEqual(store.settings().market.conditions, weekly);
  load({ ratesAsOf: '2026-12-28', treasury10: 0.05 });                                   // a backup of an earlier run's
  assert.deepEqual(store.settings().market.conditions, weekly);
  load(typed);
  assert.deepEqual(store.settings().market.conditions, typed);
  store.changeSettings(() => ({ market: { conditions: { ...typed, ...weekly }, markets: [] } }));   // the run, over typed ones
  load(typed);
  assert.deepEqual(store.settings().market.conditions, { ...typed, ...weekly });
  reset();                                                                               // a fresh browser takes either
  load(weekly);
  assert.deepEqual(store.settings().market.conditions, weekly);
});

test('landed() tells whether a save reached the account, and a new deal that did not is not kept', async () => {
  reset();
  const ops = versionedOps([]);
  store.setSession(session('u1'), ops, {});
  store.save(deal('a'));
  assert.equal(await store.landed('a'), true);
  assert.equal(ops.held.has('a'), true);
  ops.upsert = async () => { throw new Error('boom'); };
  store.save(deal('b'));
  assert.equal(await store.landed('b'), false);
  assert.equal(store.get('b'), null);
  assert.equal(store.get('a').id, 'a');
  store.setSession(null);
  assert.equal(await store.landed('a'), true, 'on the device a save is there at once');
});

test('a deal stored under a number instead of text is the same deal when its backup is loaded again', () => {
  reset();
  mem.set('propanalytics.v1', JSON.stringify([{ ...deal(5), updatedAt: 'v1' }]));
  assert.equal(store.get('5').id, '5');
  const backup = JSON.stringify([deal(5)]);
  assert.deepEqual(store.previewImport(backup), { ok: true, count: 1, replaced: 1, removed: 0 });
});

// ── a save whose answer was lost, and settings changed in two places ───────
// The account takes the save, but the answer never gets back.
const loseAnswer = (ops) => { const { upsert } = ops; ops.upsert = async (...a) => { ops.upsert = upsert; await upsert.apply(ops, a); throw new Error('Failed to fetch'); }; };
const readable = (ops) => Object.assign(ops, { row: async (id) => ops.held.get(id) || null });

test('a save whose answer was lost counts as saved once the account shows that very version', async () => {
  reset();
  const ops = readable(versionedOps([{ ...deal('a'), updatedAt: 'v1' }]));
  const seen = [];
  store.setSession(session('u1'), ops, { notify: (m) => seen.push(m) });
  await store.fetchAll();
  loseAnswer(ops);
  store.save({ ...store.get('a'), n: 1 });
  assert.equal(await store.landed('a'), true);
  assert.deepEqual([seen, store.get('a').n], [[], 1]);
});

test('pressing again after a lost answer is done, a new deal too, unless it would undo what that one changed', async () => {
  reset();
  const ops = readable(versionedOps([{ ...deal('a'), updatedAt: 'v1' }]));
  const seen = [], { row, fetchAll } = ops;
  store.setSession(session('u1'), ops, { notify: (m) => seen.push(m) });
  await store.fetchAll();
  const cut = async (rec, opts) => {       // the save arrives, its answer and every read after it do not
    loseAnswer(ops); ops.row = ops.fetchAll = async () => { throw new Error('down'); };
    store.save(rec, opts);
    assert.equal(await store.landed(rec.id), false);
    Object.assign(ops, { row, fetchAll });
    await wait(5);                           // versions are a millisecond apart, as they always are over a network
  };
  const before = store.get('a');
  await cut({ ...before, offer: { price: 5 } });
  seen.length = 0;
  store.save({ ...before, offer: { price: 5, fees: 2 } });
  assert.equal(await store.landed('a'), true);
  assert.deepEqual([seen, ops.held.get('a').offer], [[], { price: 5, fees: 2 }]);

  const now = store.get('a');
  await cut({ ...now, rent: 7 });
  seen.length = 0;
  store.save({ ...now, fees: 3 });          // made without the rent the account already took
  assert.equal(await store.landed('a'), false);
  assert.match(seen[0], /saved after all/);
  assert.deepEqual([ops.held.get('a').rent, store.get('a').rent, store.get('a').fees], [7, 7, undefined]);

  await cut(deal('new'), { asNew: true });
  store.save(deal('new'), { asNew: true });
  assert.equal(await store.landed('new'), true);

  await cut({ ...store.get('a'), rent: 8 });
  ops.held.set('a', { ...ops.held.get('a'), rent: 9, updatedAt: 'phone' });
  store.save({ ...store.get('a'), rent: 8 });
  assert.equal(await store.landed('a'), false);
  assert.equal(ops.held.get('a').rent, 9, 'a change made elsewhere since is never replaced');
});

test('settings changed elsewhere: the change is made again on the newer ones, which it can refuse', async () => {
  reset();
  const settings = (values, updatedAt) => ({ id: 'app-settings', info: {}, offer: {}, values, updatedAt });
  const ops = readable(versionedOps([settings({ minCap: 0.05, places: { a: 1 } }, 'v1')]));
  const seen = [];
  store.setSession(session('u1'), ops, { notify: (m) => seen.push(m) });
  await store.fetchAll();
  ops.held.set('app-settings', settings({ minCap: 0.09, places: { a: 1, b: 2 } }, 'v2'));
  assert.equal(await store.changeSettings((v) => ({ places: { ...v.places, c: 3 } })), true);
  assert.deepEqual(ops.held.get('app-settings').values, { minCap: 0.09, places: { a: 1, b: 2, c: 3 } });
  ops.held.set('app-settings', settings({ minCap: 0.1 }, 'v3'));
  assert.equal(await store.changeSettings((v) => (v.minCap === 0.09 ? { minCap: 0.06 } : null)), null);
  assert.deepEqual([ops.held.get('app-settings').values, store.settings(), seen], [{ minCap: 0.1 }, { minCap: 0.1 }, []]);
});

test('a delete whose answer was lost is a delete', async () => {
  reset();
  const ops = readable(versionedOps([{ ...deal('a'), updatedAt: 'v1' }]));
  const seen = [];
  store.setSession(session('u1'), ops, { notify: (m) => seen.push(m) });
  await store.fetchAll();
  ops.remove = async (id) => { ops.held.delete(id); throw new Error('Failed to fetch'); };
  store.remove('a');
  assert.equal(await store.landed('a'), true);
  assert.deepEqual(seen, []);
});
