import test from 'node:test';
import assert from 'node:assert/strict';
import { logOf, linkName } from '../js/log.js';

test('logOf: empty until saved, newest day first, and the same text however the account orders the keys', () => {
  assert.deepEqual(logOf({}), { notes: [], links: [], files: [] });
  const log = { links: [{ url: 'https://example.com/a', name: 'Rent roll' }], notes: [
    { price: 5, text: 'Called', kind: 'Call', on: '2026-12-01' }, { price: '900000', text: '', kind: 'Offer', on: '2026-12-20' }, { text: 'Same day, later in the list', kind: 'Odd', on: '2026-12-20' }] };
  const read = logOf({ log });
  assert.deepEqual(read.notes.map((n) => [n.on, n.kind, n.price]), [['2026-12-20', 'Offer', 900000], ['2026-12-20', 'Note', 0], ['2026-12-01', 'Call', 0]]);
  assert.equal(JSON.stringify(logOf({ log: read })), JSON.stringify(read));
});

test('logOf: only web addresses are links, named or by their site', () => {
  const links = [{ name: 'Leases', url: 'https://www.example.com/x' }, { name: 'Bad', url: 'javascript:alert(1)' }, { url: 'https://www.example.com/y' }];
  assert.deepEqual(logOf({ log: { links } }).links.map(linkName), ['Leases', 'example.com']);
});
