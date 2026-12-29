// income.test.mjs — the average household income near an address (js/income.js, FR-62).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomeNear, incomeUrls, incomeWords, isKey, readIncome } from '../js/income.js';

const KEY = '0123456789abcdef0123456789abcdef01234567';
const HEADS = ['B19025_001E', 'B11001_001E', 'state', 'county', 'tract', 'block group'];
const A = '061010505041', B = '061150401002';                       // two block groups, in two counties
const block = (group, n, miles) => ({ id: `${group}001`, n, miles });
const whole = (counts) => Object.entries(counts).map(([id, n]) => ({ id, n }));   // block groups with all of their people
const BOTH = whole({ [A]: 250, [B]: 200 });

test('one county is asked for once, with the key, and nothing about the deal', () => {
  const urls = incomeUrls([block(A, 5, 1), block(A, 9, 2), block(B, 5, 3)], KEY);
  assert.equal(urls.length, 2);
  const q = new URL(urls[0]);
  assert.deepEqual([q.host, q.searchParams.getAll('in'), q.searchParams.get('for'), q.searchParams.get('key')], ['api.census.gov', ['state:06', 'county:101', 'tract:*'], 'block group:*', KEY]);
  assert.equal(incomeUrls([block(A, 5, 1), block(B, 0, 2), block('060570001001', 5, 5.4)], KEY).length, 1);   // nobody there, or past the widest ring
  // Connecticut's counties were redrawn after the 2020 blocks: the state is asked for whole.
  assert.deepEqual(incomeUrls([block('090035001001', 5, 1), block('090014201001', 5, 1)], KEY).map((u) => new URL(u).searchParams.getAll('in')[1]), ['county:*']);
});

test('all the income over all the homes, each group by the part of its people inside', () => {
  const groups = readIncome([HEADS, ['10000000', '100', '06', '101', '050504', '1'], ['30000000', '100', '06', '115', '040100', '2']]);
  assert.deepEqual(incomeNear([block(A, 250, 0.5), block(B, 200, 2)], BOTH, groups), { 1: 100000, 3: 200000, 5: 200000 });
  assert.deepEqual(incomeNear([block(A, 125, 0.5), block(A, 125, 2), block(B, 100, 2)], BOTH, groups), { 1: 100000, 3: 166667, 5: 166667 });
  // A group that has grown since 2020 still counts whole when all of it is inside.
  assert.equal(incomeNear([block(A, 10, 0.5), block(B, 200, 0.5)], whole({ [A]: 10, [B]: 200 }), groups)[1], 200000);
  assert.equal(incomeNear([block('090035001001', 250, 0.5)], whole({ '090035001001': 250 }), readIncome([HEADS, ['10000000', '100', '09', '110', '500100', '1']]))[1], 100000);
});

test('figures held back are never read as nothing earned, and too few of them give none', () => {
  const groups = readIncome([HEADS, ['-666666666', '100', '06', '101', '050504', '1'], [null, '10', '06', '101', '050504', '2'], ['30000000', '100', '06', '115', '040100', '2']]);
  assert.equal(groups.length, 1);
  assert.deepEqual(incomeNear([block(A, 300, 0.5), block(B, 200, 2), block(B, 150, 4)], whole({ [A]: 300, [B]: 350 }), groups), { 1: null, 3: null, 5: 300000 });
  // People living where there are no homes (a dormitory) are not people without figures.
  const dorm = readIncome([HEADS, ['-666666666', '0', '06', '101', '050504', '1'], ['30000000', '100', '06', '115', '040100', '2']]);
  assert.equal(incomeNear([block(A, 250, 0.5), block(B, 200, 0.5)], BOTH, dorm)[1], 300000);
  assert.equal(incomeNear([block(A, 250, 0.5)], BOTH, dorm)[1], null);
  for (const bad of [null, {}, [], [['NAME'], ['x']], { error: 'x' }]) assert.throws(() => readIncome(bad));
  assert.deepEqual([incomeWords(84499), incomeWords(null)], ['About $84,000', '\u2014']);
});

test('a key is 40 characters, 0 to 9 and a to f', () => {
  assert.deepEqual([KEY, KEY.toUpperCase(), KEY.slice(1), `${KEY} `, 'https://api.census.gov/'].map(isKey), [true, true, false, false, false]);
});
