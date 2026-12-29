import test from 'node:test';
import assert from 'node:assert/strict';
import { newestRate, mustBeRecent, ratesSql } from '../.github/scripts/rates-sql.mjs';
import { DEFAULT_CONDITIONS, ratesDate } from '../js/markets.js';

const treasury = 'Date,"1 Mo","2 Yr","10 Yr","30 Yr"\n12/28/2026,4.36,4.85,5.04,5.44\n12/25/2026,,,,\n12/24/2026,4.35,4.85,5.03,5.43\n';
const mortgage = 'date,pmms30,pmms30p,pmms15\n4/2/1971,7.33, ,\n12/17/2026,7.15,,6.55\n12/24/2026,7.21,,6.59\n';

test('newestRate: the latest day with a figure, as a decimal, whichever way the file runs', () => {
  assert.deepEqual(newestRate(treasury, '10 Yr'), { date: '2026-12-28', rate: 0.0504 });
  assert.deepEqual(newestRate(mortgage, 'pmms30'), { date: '2026-12-24', rate: 0.0721 });
  assert.deepEqual(newestRate(treasury.replace('5.04', ''), '10 Yr'), { date: '2026-12-24', rate: 0.0503 });   // a day with no figure yet
  assert.equal(newestRate('Date,"10 Yr"\n', '10 Yr'), null);                                                     // a new year's empty file
});

test('newestRate refuses a source that changed instead of reading another column', () => {
  assert.throws(() => newestRate(treasury, '10 Year'), /changed/);
  assert.throws(() => newestRate('<!DOCTYPE html>\n<html>', '10 Yr'), /changed/);
  assert.throws(() => newestRate(treasury.replace('5.04', 'N/A'), '10 Yr'), /usable/);
  assert.throws(() => newestRate(treasury.replace('5.04', '504'), '10 Yr'), /usable/);
});

test('mustBeRecent: an old, missing or future figure stops the run', () => {
  const at = (date) => mustBeRecent('X', date && { date, rate: 0.05 }, 10, '2027-01-04');
  assert.equal(at('2026-12-31').rate, 0.05);
  assert.equal(at('2026-12-25').rate, 0.05);
  for (const bad of ['2026-12-24', '2027-02-01', null]) assert.throws(() => at(bad), /nothing was written/);
});

test('ratesSql: only the settings row is written, and a preview writes nothing', () => {
  const found = { treasury: { date: '2027-01-04', rate: 0.0514 }, mortgage: { date: '2026-12-31', rate: 0.073 } };
  const sql = ratesSql(found);
  assert.deepEqual(sql.match(/insert into [\w.]+/g), ['insert into public.properties']);
  assert.ok(!/delete|drop|truncate|update public/i.test(sql));
  assert.ok(sql.includes(`"treasury10":${DEFAULT_CONDITIONS.treasury10}`));   // where nothing was ever saved, it starts from the app's own
  assert.ok(!/insert|do update/.test(ratesSql(found, { preview: true })));
  assert.throws(() => ratesSql({ ...found, treasury: { date: "2027-01-04'; --", rate: 0.05 } }), /usable/);
  assert.throws(() => ratesSql({ ...found, mortgage: { date: '2026-12-31', rate: '0.07' } }), /usable/);
});

test('ratesDate: the day the run dated the rates, else the day the conditions were typed in', () => {
  assert.equal(ratesDate({ asOf: '2026-12-25' }), '2026-12-25');
  assert.equal(ratesDate({ asOf: '2026-12-25', ratesAsOf: '2027-01-04' }), '2027-01-04');
});
