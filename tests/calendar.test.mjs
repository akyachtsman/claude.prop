import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarEvents, calendarFile } from '../js/calendar.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date('2026-12-28T20:00:00Z');
const deal = (id, over) => ({ ...sampleProperty(), id, name: id.toUpperCase(), ...over });

test('calendarEvents: open steps soonest first, met and undated ones left out, and no lease dates until it is owned', () => {
  const dates = { inspection: '2027-01-10', financing: '2027-01-20', closing: '2027-02-01' };
  const events = calendarEvents([
    deal('a', { track: { stage: 'Under contract', next: 'Call the lender', nextDate: '2027-01-15' }, escrow: { dates, met: { inspection: true } } }),
    deal('b', { track: { stage: 'Screening', next: '', nextDate: '2026-12-01' } }),
    deal('c', { track: { stage: 'Screening', next: 'No date', nextDate: '' } }),
  ], NOW);
  assert.deepEqual(events.map((e) => [e.uid.split('@')[0], e.date, e.title]), [
    ['b-next', '2026-12-01', 'Follow up (B)'],                     // late, still to do
    ['a-next', '2027-01-15', 'Call the lender (A)'],
    ['a-financing', '2027-01-20', 'Loan approval deadline (A)'],
    ['a-closing', '2027-02-01', 'Closing date (A)'],
  ]);
});

test('calendarEvents: an owned property adds its leases ending and loans due, from today on', () => {
  const p = deal('a', { track: { stage: 'Closed' }, owned: { boughtOn: '2026-06-01' } });
  p.tenants = [{ name: 'Gone', sf: 1, monthlyIncome: 900, leaseExpires: '2026-01-31' }, { name: 'Cafe', sf: 1, monthlyIncome: 1500, leaseExpires: '2028-05-31' }];
  assert.deepEqual(calendarEvents([p], NOW).map((e) => [e.uid.split('@')[0], e.date, e.title, e.remind]), [
    ['a-lease2', '2028-05-31', 'Lease ends: Cafe (A)', 180], ['a-loan1', '2036-06-01', 'Loan 1 comes due (A)', 180],
  ]);
  assert.match(calendarEvents([p], NOW)[0].note, /^Rent \$1,500 a month\.$/);
});

test('calendarEvents: a lease keeps its uid when a tenant before it stops paying', () => {
  const p = deal('a', { track: { stage: 'Closed' } });
  p.tenants = [{ name: 'One', sf: 1, monthlyIncome: 900, leaseExpires: '2028-01-31' }, { name: 'Two', sf: 1, monthlyIncome: 1500, leaseExpires: '2028-05-31' }];
  const uidOfTwo = () => calendarEvents([p], NOW).find((e) => e.title.includes('Two')).uid;
  const before = uidOfTwo();
  p.tenants[0].monthlyIncome = 0;
  assert.equal(uidOfTwo(), before);
});

test('calendarFile: whole days, text escaped, lines of at most 75 bytes that join back up', () => {
  const title = 'Ask, then sign; C:\\leases ' + 'é'.repeat(60);
  const file = calendarFile([{ uid: 'a-next@property-analytics', date: '2027-01-15', title, note: 'One\nTwo', remind: 1 }], NOW);
  assert.ok(file.endsWith('END:VCALENDAR\r\n'));
  for (const line of file.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const whole = file.replace(/\r\n /g, '');
  assert.ok(whole.includes('SUMMARY:Ask\\, then sign\\; C:\\\\leases ' + 'é'.repeat(60) + '\r\n'));
  assert.ok(whole.includes('DTSTAMP:20261228T200000Z\r\nDTSTART;VALUE=DATE:20270115\r\n'));
  assert.ok(whole.includes('DESCRIPTION:One\\nTwo\r\n') && whole.includes('TRIGGER:-P1D\r\n'));
});

test('calendarFile: a line break of any kind in a name cannot start a line of its own', () => {
  const file = calendarFile([{ uid: 'a', date: '2027-01-15', title: 'A\rATTENDEE:x\r\nB\nC', note: '', remind: 1 }], NOW);
  assert.ok(file.includes('SUMMARY:A\\nATTENDEE:x\\nB\\nC\r\n'));
  assert.ok(!/\r(?!\n)/.test(file));
});
