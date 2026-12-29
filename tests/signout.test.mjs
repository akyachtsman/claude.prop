// signout.test.mjs — signing out takes the account's deals off this device (js/store.js forgetAccounts).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  get length() { return mem.size; },
  key: (i) => [...mem.keys()][i] ?? null,
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
const store = await import('../js/store.js');

const deal = (id) => ({ id, name: id, info: { askingPrice: 1 } });
const signIn = (uid, ops) => store.setSession({ user: { id: uid } }, { upsert: async () => {}, remove: async () => {}, fetchAll: async () => [], ...ops }, {});
const cloudKeys = () => [...mem.keys()].filter((k) => k.startsWith('propanalytics.cloud.'));
beforeEach(() => { store.setSession(null); mem.clear(); });

test('signing out leaves no account\'s deals here, and keeps the ones saved without an account', () => {
  store.save(deal('home'));
  mem.set('propanalytics.cloud.someone-before', '[{"id":"old"}]');
  mem.set('propanalytics.reconciled.u1', 'done');
  signIn('u1');
  store.save(deal('mine'));
  assert.equal(cloudKeys().length, 2);
  store.forgetAccounts();
  assert.deepEqual(cloudKeys(), []);
  assert.equal(store.backendKind(), 'local');
  assert.deepEqual(store.list().map((p) => p.id), ['home']);
  assert.equal(mem.get('propanalytics.reconciled.u1'), 'done');
});

test('a fetch still on its way at sign-out does not put the deals back', async () => {
  let answer;
  signIn('u1', { fetchAll: () => new Promise((r) => { answer = r; }) });
  const fetching = store.fetchAll();
  await new Promise((r) => setTimeout(r));   // asked for by now
  store.forgetAccounts();
  answer([deal('late')]);
  await fetching;
  assert.deepEqual(cloudKeys(), []);
});

test('a save that fails after sign-out does not put the deals back', async () => {
  let fail;
  signIn('u1', { upsert: () => new Promise((_, no) => { fail = no; }), fetchAll: async () => [deal('late')] });
  store.save(deal('mine'));
  await Promise.resolve();
  store.forgetAccounts();
  await new Promise((r) => setTimeout(r));
  fail(new Error('down'));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(cloudKeys(), []);
});

test('signing in again after a sign-out keeps deals as before', async () => {
  signIn('u1');
  store.forgetAccounts();
  signIn('u1', { fetchAll: async () => [deal('back')] });
  await store.fetchAll();
  assert.deepEqual(store.list().map((p) => p.id), ['back']);
  assert.equal(cloudKeys().length, 1);
});

test('another account signing in keeps its own deals, which another tab may have loaded, and takes the rest away', () => {
  mem.set('propanalytics.cloud.u2', '[{"id":"theirs"}]');
  signIn('u1');
  store.save(deal('mine'));
  store.forgetAccounts('u2');
  assert.deepEqual(cloudKeys(), ['propanalytics.cloud.u2']);
});
