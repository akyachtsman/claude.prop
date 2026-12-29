// around.test.mjs — flood zone and people nearby (js/around.js, FR-62), and the two
// deal checks they feed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProperty } from '../js/sample.js';
import { compute } from '../js/model.js';
import { checkTally, dealChecks } from '../js/checks.js';
import { buildReport, startingPicks } from '../js/report.js';
import { FLOOD_WORDS, aboutPeople, aroundAddress, aroundOf, firstOfRange, floodUrl, isSameAddress, livesOnNeighbours, milesApart, peopleUrl, peopleWords, peopleIn, readBlocks, readFlood } from '../js/around.js';

const AT = [38.8977, -77.0365];
const zone = (FLD_ZONE, ZONE_SUBTY = null, SFHA_TF = 'F') => ({ attributes: { FLD_ZONE, ZONE_SUBTY, SFHA_TF } });
const area = (miles, POP100) => ({ attributes: { INTPTLAT: `+${AT[0] + miles / 69.09}`, INTPTLON: '-077.0365000', POP100 } });
const readPeople = (answer, at) => peopleIn(readBlocks(answer, at));
const deal = (around, info = {}) => {
  const s = sampleProperty();
  return { ...s, info: { ...s.info, propertyType: 'Retail', address: '1600 Pennsylvania Ave NW', city: 'Washington', state: 'DC', zip: '20500', ...info }, ...(around ? { around } : {}) };
};
const ADDRESS = aroundAddress(deal());
const found = (over = {}) => ({ address: ADDRESS, flood: { zone: 'X', kind: 'low', on: '2026-12-28' }, people: { 1: 9000, 3: 30000, 5: 80000, on: '2026-12-01' }, ...over });
const check = (p, key) => dealChecks(p, compute(p)).find((c) => c.key === key);

test('FEMA answers are read by what they mean for the building', () => {
  const kind = (...zones) => readFlood({ features: zones }).kind;
  assert.equal(kind(zone('AE', null, 'T')), 'high');
  assert.equal(kind(zone('VE', 'COASTAL FLOODPLAIN', 'T')), 'high');
  assert.equal(kind(zone('X', 'AREA OF MINIMAL FLOOD HAZARD')), 'low');
  assert.equal(kind(zone('X')), 'low');
  assert.equal(kind(zone('X', '0.2 PCT ANNUAL CHANCE FLOOD HAZARD')), 'moderate');
  assert.equal(kind(zone('X', 'AREA WITH REDUCED FLOOD RISK DUE TO LEVEE')), 'levee');
  assert.equal(kind(zone('D')), 'unknown');
  assert.equal(kind(zone('AREA NOT INCLUDED')), 'unknown');
  assert.equal(kind(zone('X'), zone('AE', null, 'T')), 'high');   // on a line between two: the riskier
  assert.deepEqual(readFlood({ features: [] }), { zone: '', kind: 'unknown' });   // not mapped
});

test('a failure inside a normal answer, or a cut-off one, is never read as a result', () => {
  for (const bad of [null, {}, { error: { code: 400 } }, { features: [area(0, 5)], exceededTransferLimit: true }]) {
    assert.throws(() => readFlood(bad));
    assert.throws(() => readPeople(bad, AT));
  }
  assert.throws(() => readPeople({ features: [] }, AT));          // the middle of the ocean is not "nobody nearby"
  assert.throws(() => readPeople({ features: [{ attributes: { POP100: 5 } }] }, AT));
});

test('people are added up by how far the middle of their area is', () => {
  const near = readPeople({ features: [area(0.5, 1000), area(0.9, 200), area(1.1, 3000), area(2.9, 40), area(3.1, 5), area(4.9, 6), area(5.1, 700)] }, AT);
  assert.deepEqual(near, { 1: 1200, 3: 4240, 5: 4251 });
  assert.ok(Math.abs(milesApart([38.8977, -77.0365], [39.2904, -76.6122]) - 35.4) < 0.5);   // Washington to Baltimore
  assert.deepEqual([aboutPeople(389214), aboutPeople(47972), aboutPeople(434)], [389200, 48000, 430]);
  assert.deepEqual([peopleWords(30044), peopleWords(4), peopleWords(0)], ['About 30,000', 'Very few', 'Very few']);
});

test('only the spot is asked about, longitude first', () => {
  for (const url of [floodUrl(AT), peopleUrl(AT)]) {
    const q = new URL(url).searchParams;
    assert.equal(q.get('geometry'), '-77.0365,38.8977');
    assert.equal(q.get('returnGeometry'), 'false');
    assert.doesNotMatch(url, /Pennsylvania|1600/);
  }
  assert.equal(new URL(peopleUrl(AT)).searchParams.get('distance'), '5');
  assert.equal(aroundAddress(deal(null, { state: '' })), '');   // without a state the place would be a guess
});

test('a house number with a hyphen is asked for whole, and its first number is only offered', () => {
  const asked = (address) => aroundAddress(deal(null, { address, city: 'Flushing', state: 'NY', zip: '11354' }));
  assert.deepEqual(['37-12 Prince St', '100 - 110 Prince St, Suite 2', '100 & 102 Prince St', '37 Prince St'].map(asked), ['37-12', '100-110', '100', '37'].map((n) => `${n} Prince St, Flushing, NY 11354`));
  assert.equal(asked('100-A Main St'), '100 Main St, Flushing, NY 11354');
  assert.equal(asked('500-E Main St'), '');                 // may be E Main St, another street
  assert.deepEqual(['37-12 Prince St', '37 Prince St', '9 Wilkes-Barre Blvd', '100-A Main St'].map(asked).map(firstOfRange), ['37 Prince St, Flushing, NY 11354', '', '', '']);
});

test('only the address asked for, word for word, is taken from the finder unasked', () => {
  const same = (pairs) => pairs.map(([a, b]) => isSameAddress(a, b));
  assert.deepEqual(same([
    ['1600 Pennsylvania Avenue N.W., Washington, DC 20500', '1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500'],
    ['100 North Street, Sacramento, CA', '100 NORTH ST, SACRAMENTO, CA, 95814'],
    ['37-12 Prince St, Flushing, NY 11354', '37-12 PRINCE ST, FLUSHING, NY, 11354'],
    ['100 Main St, Yuba City, California 95991', '100 MAIN ST, YUBA CITY, CA, 95991'],
    ["9 O'Farrell St, San Francisco, CA 94102", '9 OFARRELL ST, SAN FRANCISCO, CA, 94102'],
  ]), Array(5).fill(true));
  assert.deepEqual(same([
    ['100 Main St, Sacramento, CA', '100 MAIN AVE, SACRAMENTO, CA, 95838'],
    ['200 N Spring St, Los Angeles, CA 90012', '200 S SPRING ST, LOS ANGELES, CA, 90012'],
    ['14-25 Plaza Rd, Fair Lawn, NJ 07410', '14 PLAZA RD, FAIR LAWN, NJ, 07410'],
    ['715-725 Plumas St, Yuba City, CA 95991', '725 PLUMAS ST, YUBA CITY, CA, 95991'],
    ['100 Main St, Sacramento, CA 95814', '100 MAIN ST, SACRAMENTO, CA, 95838'],
    ['1600 Pennsylvania Ave NW, Washington, MD', '1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500'],
    ['100 Main St, Yuba City, CA', '100 MAIN ST, MARYSVILLE, CA, 95901'],
    ['100 Main St, Yuba City, CA 95991', '100 N MAIN ST, YUBA CITY, CA, 95991'],
    ['100 Main St, Yuba City, CA 95991', '102 MAIN ST, YUBA CITY, CA, 95991'],
    ['1234 S 500 E, Salt Lake City, UT', '1234 E 500 S, SALT LAKE CITY, UT, 84102'],
    ['100 W Park Ave, Yuba City, CA 95991', '100 PARK AVE W, YUBA CITY, CA, 95991'],
    ['100 North St, Sacramento, CA 95814', '100 N ST, SACRAMENTO, CA, 95814'],
    ['100 E Street, Sacramento, CA 95814', '100 EAST ST, SACRAMENTO, CA, 95814'],
    ['100 West Ave, Sacramento, CA 95814', '100 W AVE, SACRAMENTO, CA, 95814'],
    ['100 Main St, Yuba City, CA 95991', ''],
  ]), Array(15).fill(false));
});

test('what was found belongs to the address it was found for', () => {
  assert.equal(aroundOf(deal()), null);
  assert.equal(aroundOf(deal(found())).people[3], 30000);
  assert.deepEqual([aroundOf(deal(found())).flood.on, aroundOf(deal(found())).people.on], ['2026-12-28', '2026-12-01']);
  assert.equal(aroundOf(deal(found(), { address: '1 Other St' })), null);
  assert.equal(aroundOf(deal(found(), { address: '1600 pennsylvania ave. NW', city: 'WASHINGTON' })).people[3], 30000);
  assert.equal(aroundOf(deal(found(), { address: '1600 Pennsylvania Avenue NW' })).people[3], 30000);
  assert.equal(aroundOf(deal(found(), { address: '1600-1602 Pennsylvania Ave NW' })), null);
  assert.equal(aroundOf(deal(found(), { address: '', city: '' })), null);
  const odd = aroundOf(deal(found({ flood: { zone: 'X', kind: 'nonsense' }, people: { 1: 5 } })));
  assert.deepEqual([odd.flood, odd.people], [null, null]);
  assert.ok(Object.values(FLOOD_WORDS).every(([name, why]) => name && why));
});

test('the checks appear once the address is looked up, and the people one for shops only', () => {
  assert.equal(check(deal(), 'floodZone'), undefined);
  assert.equal(check(deal(), 'peopleNearby'), undefined);
  assert.equal(check(deal(found()), 'floodZone').pass, true);
  assert.equal(check(deal(found()), 'floodZone').bar, '');
  assert.equal(check(deal(found({ flood: { zone: 'AE', kind: 'high' } })), 'floodZone').pass, false);
  assert.equal(check(deal(found({ flood: { zone: 'D', kind: 'unknown' } })), 'floodZone').pass, null);
  assert.equal(check(deal(found({ flood: null })), 'floodZone').pass, null);
  assert.equal(check(deal(found()), 'peopleNearby').pass, true);
  assert.equal(check(deal(found({ people: { 1: 1, 3: 24949, 5: 90000 } })), 'peopleNearby').pass, false);
  // Judged as shown: never "About 25,000, needs at least 25,000" and a fail.
  const close = check(deal(found({ people: { 1: 1, 3: 24980, 5: 90000 } })), 'peopleNearby');
  assert.deepEqual([close.pass, close.text], [true, 'About 25,000']);
  assert.equal(check(deal(found(), { propertyType: 'Office' }), 'peopleNearby'), undefined);
  const shop = (propertyType, subtype = '') => livesOnNeighbours(deal(null, { propertyType, subtype }));
  assert.deepEqual([shop('Commercial', 'Strip retail center'), shop('Commercial', 'Shopping Center'), shop('', 'Retail'), shop('Shopping Center')], [true, true, true, true]);
  // A Type the person chose wins over the subtype the listing came with.
  assert.deepEqual([shop('Residential', 'Retail'), shop('Office', 'Retail'), shop('Commercial', 'Office'), shop('Commercial')], [false, false, false, false]);
});

test('a deal not looked up is judged exactly as before', () => {
  const p = sampleProperty(), q = { ...p, around: found({ address: 'somewhere else' }) };
  assert.deepEqual(checkTally(dealChecks(q, compute(q))), checkTally(dealChecks(p, compute(p))));
  assert.deepEqual(compute(q), compute(p));
});

test('a report with the deal checks says how sure the flood zone is, only where one is given', () => {
  const notes = (p) => buildReport(p, { ...startingPicks(), checks: true }, new Date(2026, 11, 28)).sections.find((s) => s.key === 'checks').notes;
  assert.match(notes(deal(found())).join(), /estimated along the street/);
  assert.match(notes(deal(found({ place: '1600 PENNSYLVANIA AVE NW' }))).join(), /map for 1600 PENNSYLVANIA AVE NW, on Dec 28.*, at a spot/);
  assert.match(check(deal(found()), 'floodZone').why, /estimated along the street/);
  assert.deepEqual([notes(deal()), notes(deal(found({ flood: null })))], [[], []]);
});
