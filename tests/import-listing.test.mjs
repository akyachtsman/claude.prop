// import-listing.test.mjs — the listing importer answers a signed-in person only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signedIn } from '../supabase/functions/import-listing/signed-in.mjs';

const answering = (status, body) => {
  const asked = [];
  return { asked, fetch: async (url, opts) => { asked.push([url, opts.headers]); return new Response(JSON.stringify(body), { status }); } };
};
const ask = (service, over) => signedIn({ authorization: 'Bearer t', apikey: 'k', url: 'https://x.example', fetch: service.fetch, ...over });

test('a person\'s token is signed in, asked of the sign-in service with the caller\'s own headers', async () => {
  const service = answering(200, { id: 'u1' });
  assert.equal(await ask(service), 'yes');
  assert.deepEqual(service.asked, [['https://x.example/auth/v1/user', { Authorization: 'Bearer t', apikey: 'k' }]]);
});

test('no token, the public key alone, an expired token or an answer naming nobody is not', async () => {
  const none = answering(200, { id: 'u1' });
  assert.equal(await ask(none, { authorization: null }), 'no');
  assert.equal(none.asked.length, 0);
  assert.equal(await ask(answering(403, { code: 403, error_code: 'bad_jwt' })), 'no');
  assert.equal(await ask(answering(401, {})), 'no');
  assert.equal(await ask(answering(200, {})), 'no');
  assert.equal(await ask(answering(200, { id: 'u1', is_anonymous: true })), 'no');
});

test('when the sign-in service cannot answer, the caller is told that and not let in', async () => {
  assert.equal(await ask(answering(503, {})), 'unknown');
  assert.equal(await ask(answering(429, {})), 'unknown');
  assert.equal(await signedIn({ authorization: 'Bearer t', apikey: 'k', url: 'https://x.example', fetch: async () => { throw new Error('down'); } }), 'unknown');
  // One that never answers is given up on.
  const alive = setTimeout(() => {}, 2000);
  const silent = (url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  assert.equal(await ask({ fetch: silent }, { wait: 20 }), 'unknown');
  clearTimeout(alive);
});

test('the importer asks before it reads the request or fetches a listing', () => {
  const src = readFileSync(new URL('../supabase/functions/import-listing/index.ts', import.meta.url), 'utf8');
  const serve = src.slice(src.indexOf('Deno.serve('));
  const at = ['signedIn(', 'who === "unknown"', 'who === "no"', 'req.json()', 'importCrexi('].map((s) => serve.indexOf(s));
  assert.ok(at.every((n) => n > 0), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});
