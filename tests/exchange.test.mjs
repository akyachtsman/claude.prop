import test from 'node:test';
import assert from 'node:assert/strict';
import { soldOf, exchangeOf, exchangeSteps, openExchanges, replaces } from '../js/exchange.js';
import { isSold, nextSteps } from '../js/property.js';
import { isOwned } from '../js/owned.js';
import { calendarEvents } from '../js/calendar.js';
import { sampleProperty } from '../js/sample.js';

const sale = (over = {}) => ({ on: '2027-01-10', price: 1000000, costs: 60000, exchange: true, ...over });
const deal = (sold, over = {}) => ({ ...sampleProperty(), id: 's', name: 'Sold St', track: { stage: 'Closed', next: '', nextDate: '' }, sold, ...over });
const noon = (day) => new Date(`${day}T12:00:00`);

test('the 45th and 180th day count from the day after the sale, over months, leap days and years', () => {
  const dates = (on) => { const x = exchangeOf(soldOf({ sold: sale({ on }) })); return [x.nameBy, x.closeBy]; };
  assert.deepEqual(dates('2027-01-01'), ['2027-02-15', '2027-06-30']);
  assert.deepEqual(dates('2028-01-31'), ['2028-03-16', '2028-07-29']);      // over February 29
  assert.deepEqual(dates('2026-12-09'), ['2027-01-23', '2027-06-07']);
});

test('the tax return\'s due date matters only when it comes before the 180th day', () => {
  const taxDay = (on) => exchangeOf(soldOf({ sold: sale({ on }) })).taxDay;
  assert.equal(taxDay('2026-10-17'), '');                                   // day 180 is April 15 itself
  assert.equal(taxDay('2026-10-18'), '2027-04-15');
  assert.equal(taxDay('2026-12-31'), '2027-04-15');
  assert.equal(taxDay('2027-01-01'), '');
});

test('a replacement has to cost the sale price less the selling costs; no exchange, no figures', () => {
  assert.equal(exchangeOf(soldOf({ sold: sale() })).atLeast, 940000);
  assert.equal(exchangeOf(soldOf({ sold: sale({ exchange: false }) })), null);
  assert.equal(exchangeOf(soldOf({})), null);
});

test('sold is a closed deal with a sale: no longer owned; undone, or at another stage, it is not', () => {
  const p = deal(sale());
  assert.deepEqual([isSold(p), isOwned(p)], [true, false]);
  assert.deepEqual([isSold({ ...p, sold: null }), isOwned({ ...p, sold: null })], [false, true]);
  assert.equal(isSold({ ...p, track: { stage: 'Screening' } }), false);
  assert.equal(isSold({ ...p, archived: true }), false);
  assert.deepEqual(nextSteps({ ...p, track: { stage: 'Screening' } }), []);
});

test('the open dates are next steps, soonest first, and each leaves once it is done', () => {
  const keys = (over) => exchangeSteps(deal(sale({ on: '2026-12-09', ...over }))).map((s) => s.key);
  assert.deepEqual(keys(), ['exchange-name', 'exchange-tax', 'exchange-close']);
  assert.deepEqual(keys({ named: true }), ['exchange-tax', 'exchange-close']);
  assert.deepEqual(keys({ named: true, extended: true }), ['exchange-close']);
  assert.deepEqual(keys({ bought: true }), []);
  assert.deepEqual(keys({ exchange: false }), []);
  const p = deal(sale(), { track: { stage: 'Closed', next: 'Sign the last papers', nextDate: '2027-03-01' } });
  assert.deepEqual(nextSteps(p).map((s) => s.date), ['2027-02-24', '2027-03-01', '2027-07-09']);
});

test('the calendar file has them, told early, saying what they are; the sold building\'s leases and loans are gone', () => {
  const events = calendarEvents([deal(sale({ on: '2026-12-09' }), { owned: { boughtOn: '2026-01-01' } })], noon('2026-12-20'));
  assert.deepEqual(events.map((e) => [e.date, e.remind]), [['2027-01-23', 14], ['2027-04-15', 30], ['2027-06-07', 30]]);
  assert.ok(events.every((e) => e.note.includes('not tax advice') && e.title.endsWith('(Sold St)')));
  assert.equal(new Set(events.map((e) => e.uid)).size, 3);
});

test('an exchange is open to the 180th day, and to a new listing only until one is named or the 45th', () => {
  const open = (day, over, naming) => openExchanges([deal(sale(over))], { now: noon(day), naming }).length;
  assert.deepEqual([open('2027-07-09'), open('2027-07-10')], [1, 0]);
  // A December sale: over on April 15, or on the 180th day once the return is extended.
  const late = { on: '2026-12-09' };
  assert.deepEqual([open('2027-04-15', late), open('2027-04-16', late), open('2027-04-16', { ...late, extended: true }), open('2027-06-08', { ...late, extended: true })], [1, 0, 1, 0]);
  assert.deepEqual([open('2027-02-24', {}, true), open('2027-02-25', {}, true)], [1, 0]);
  assert.deepEqual([open('2027-02-01', { named: true }), open('2027-02-01', { named: true }, true)], [1, 0]);
  assert.equal(open('2027-02-01', { bought: true }), 0);
  assert.equal(open('2027-02-01', { exchange: false }), 0);
});

test('large enough at the figure itself, short by the rest, silent with no price; named only among several', () => {
  const one = [{ name: 'A St', atLeast: 940000 }], two = [...one, { name: 'B St', atLeast: 500000 }];
  assert.deepEqual(replaces(940000, one), ['Large enough for your 1031 exchange']);
  assert.deepEqual(replaces(900000, one), ['$40,000 short for your 1031 exchange, on its own']);
  assert.deepEqual(replaces(900000, two), ['$40,000 short for your 1031 exchange of A St, on its own', 'Large enough for your 1031 exchange of B St']);
  assert.deepEqual(replaces(0, one), []);
  assert.deepEqual(replaces(null, one), []);
});
