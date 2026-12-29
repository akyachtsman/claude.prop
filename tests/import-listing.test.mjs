// import-listing.test.mjs — the listing importer: who it answers, and the facts it reads from a Crexi listing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crexiFacts } from '../supabase/functions/import-listing/crexi-facts.mjs';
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

test('facts come from the labels Crexi sends now, with a unit on a bare figure', () => {
  assert.deepEqual(crexiFacts({ details: { 'Square Footage': '9,600', 'Lot Size (acres)': '0.07', 'Permitted Zoning': 'Central Business District (C-3-SPD)', 'Year Built': '1925', 'Ceiling Height': '15', APN: '006-0102-003-0000' } }),
    { sf: 9600, lotSize: '0.07 acres', zoning: 'Central Business District (C-3-SPD)', yearBuilt: '1925', apn: '006-0102-003-0000', ceilingHeight: '15 ft' });
  // The labels as its page words them, and a lot given in square feet.
  assert.equal(crexiFacts({ details: { Acreage: 0.07 } }).lotSize, '0.07 acres');
  assert.equal(crexiFacts({ details: { Zoning: 'C-2' } }).zoning, 'C-2');
  assert.equal(crexiFacts({ details: { 'Lot Size (SqFt)': '9,259' } }).lotSize, '9,259 SF');
  assert.equal(crexiFacts({ details: { 'Ceiling Height': "12' - 15'" } }).ceilingHeight, "12' - 15'");
  assert.equal(crexiFacts({ details: { 'Square Footage': '1,200 - 9,600' } }).sf, 1200);
});

test('a fact Crexi hides or leaves out is empty, never asterisks', () => {
  const empty = { sf: 0, lotSize: '', zoning: '', yearBuilt: '', apn: '', ceilingHeight: '' };
  assert.deepEqual(crexiFacts({ details: { 'Square Footage': '****', 'Lot Size (acres)': '****', Zoning: '****', 'Year Built': null, APN: '*************' } }), empty);
  assert.deepEqual(crexiFacts({}), empty);
});

test('the older answer, facts under a key, still reads', () => {
  const summaryDetails = [{ key: 'SquareFootage', value: 2996, display: '2,996' }, { key: 'LotSize', value: 9259, display: '9,259' }, { key: 'PermittedZoning', value: 'C 2' }, { key: 'YearBuilt', value: 1960 }, { key: 'Apn', value: '265-0093-012-0000' }];
  assert.deepEqual(crexiFacts({ summaryDetails }), { sf: 2996, lotSize: '9,259 SF', zoning: 'C 2', yearBuilt: '1960', apn: '265-0093-012-0000', ceilingHeight: '' });
});
