import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { byPlace, lookupAddress, mapItems, placeItems } from '../js/places.js';
import { setCriteria } from '../js/criteria.js';
import { sampleProperty } from '../js/sample.js';

afterEach(() => setCriteria(null));
const at = (address, over) => lookupAddress({ address, city: 'Sacramento', state: 'CA', zip: '95815', ...over });

test('an address to look up: one number of a range, no suite, nothing without a street number', () => {
  assert.equal(at('1815-1817 Del Paso Blvd'), '1815 Del Paso Blvd, Sacramento, CA 95815');
  assert.equal(at('200 & 204 Low St'), '200 Low St, Sacramento, CA 95815');
  assert.equal(at('4600 Watt Ave, Suite 12'), '4600 Watt Ave, Sacramento, CA 95815');
  assert.equal(at('4600 Watt Ave Ste B'), '4600 Watt Ave, Sacramento, CA 95815');
  assert.equal(at('1209 S St'), '1209 S St, Sacramento, CA 95815');
  assert.equal(at('100 High St', { state: '', zip: '' }), '100 High St, Sacramento, CA');
  for (const none of ['', null, 'Sunrise Blvd & Main', 'The Plaza']) assert.equal(at(none), '');
  assert.equal(at('100 High St', { city: '', zip: '' }), '');
});

const listing = (over) => ({ id: 'x', name: 'X', address: '100 High St', city: 'Sacramento', state: 'CA', status: 'new', links: [], ...over });

test('deals by verdict, listings by coverage, and none that were dismissed or already added', () => {
  const items = mapItems([sampleProperty()], [listing({ cap_rate: 0.09 }), listing({ cap_rate: 0.04, status: 'kept' }), listing({}), listing({ status: 'dismissed' }), listing({ status: 'added' })]);
  assert.deepEqual(items.map((x) => [x.kind, x.tone]), [['deal', 'bad'], ['listing', 'good'], ['listing', 'bad'], ['listing', 'unknown']]);
  setCriteria({ minCap: 0, minDscr: 0 });
  assert.deepEqual(mapItems([sampleProperty()], [listing({ cap_rate: 0.09 })]).map((x) => x.tone), ['unknown', 'unknown']);
});

test('each address is asked for once, and one not found is not asked again', () => {
  const items = mapItems([], [listing({ id: 'a' }), listing({ id: 'b' }), listing({ id: 'c', address: '200 Low St' }), listing({ id: 'd', address: '300 Gone Rd' }), listing({ id: 'e', address: null })]);
  const where = '100 High St, Sacramento, CA';
  assert.deepEqual(placeItems(items, null).toAsk, [where, '200 Low St, Sacramento, CA', '300 Gone Rd, Sacramento, CA']);
  const s = placeItems(items, { [where]: [38.5, -121.4], '300 Gone Rd, Sacramento, CA': null });
  assert.deepEqual(s.placed.map((x) => [x.id, x.at]), [['a', [38.5, -121.4]], ['b', [38.5, -121.4]]]);
  assert.deepEqual(s.toAsk, ['200 Low St, Sacramento, CA']);
  assert.deepEqual([s.unknown.map((x) => x.id), s.bare.map((x) => x.id)], [['d'], ['e']]);
});

test('pins at one address are one, marked only when they agree', () => {
  const x = (id, at, tone, kind = 'listing') => ({ id, at, tone, kind });
  const s = byPlace([x('a', [1, 2], 'good'), x('b', [3, 4], 'bad'), x('c', [1, 2], 'good'), x('d', [3, 4], 'good', 'deal')]);
  assert.deepEqual(s.map((p) => [p.at, p.items.map((i) => i.id), p.kind, p.tone]), [[[1, 2], ['a', 'c'], 'listing', 'good'], [[3, 4], ['b', 'd'], 'deal', 'mixed']]);
});
