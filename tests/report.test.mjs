import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, partsFor, readReport, startingPicks } from '../js/report.js';
import { compute } from '../js/model.js';
import { newProperty, normalizeLoans } from '../js/property.js';
import { sampleProperty } from '../js/sample.js';

const NOW = new Date(2026, 11, 28, 12);
const deal = (change = () => {}) => { const p = sampleProperty(); normalizeLoans(p); change(p); return p; };
const make = (p, over = {}) => buildReport(p, { ...startingPicks(), ...over }, NOW);
const section = (r, key) => r.sections.find((s) => s.key === key);
const cells = (r, key) => section(r, key).table.rows.map((x) => x.cells);

test('the report carries the deal\'s own figures, dated', () => {
  const r = make(deal((p) => Object.assign(p.info, { address: '715 Plumas St', city: 'Yuba City', state: 'CA', zip: '95991' })));
  assert.equal(r.place, '715 Plumas St, Yuba City, CA 95991');
  assert.equal(r.asOf, 'December 28, 2026');
  assert.deepEqual(r.sections.map((s) => s.key), ['numbers', 'property', 'purchase', 'rent', 'income', 'years']);
  const numbers = Object.fromEntries(section(r, 'numbers').facts);
  assert.deepEqual([numbers.CAP, numbers.DSCR, numbers.NOI], ['5.13%', '0.84', '$66,627']);
  assert.deepEqual(cells(r, 'purchase'), [['Loan 1', 'Over 25 years', '$944,970', '72.69%', '6.19%', '$6,199', '$725,708 in year 10']]);
  assert.deepEqual(cells(r, 'rent').at(-1), ['Total', '', '11,562', '$7,500', '$0.65']);
  assert.deepEqual(cells(r, 'years')[2], ['Both', '-$355,030', '$18,243', '$20,762', '$23,351', '$26,012', '$383,778']);
});

test('the income statement adds up to NOI and to cash flow, and says what it leaves out', () => {
  const credit = { key: 'c', label: 'Solar credit', amount: -1200, included: true, custom: true };
  for (const p of [deal(), deal((d) => { d.tenants[1].pays = 'share'; }), deal((d) => { d.expenses.push(credit); }),
    deal((d) => { d.expenses.find((e) => e.key === 'taxes').amount = -15000; d.tenants[0].pays = 'share'; })]) {
    const m = compute(p), rows = cells(make(p), 'income'), dollars = (t) => Number(t.replace(/[$,]/g, ''));
    const at = rows.findIndex(([label]) => label.startsWith('Net operating'));
    const sum = rows.slice(0, at).reduce((s, [, v]) => s + dollars(v), 0);
    assert.ok(Math.abs(sum - m.noi) <= 2, `${sum} against ${m.noi}`);
    assert.ok(Math.abs(dollars(rows[at][1]) + dollars(rows[at + 1][1]) - dollars(rows[at + 2][1])) <= 1);
  }
  assert.match(section(make(deal()), 'income').notes[0], /^Not counted above: Management \$4,500, Misc \$12,000\.$/);
});

test('a row that is only an amount still counts in the rent roll, as it does in the total', () => {
  const r = make(deal((p) => { p.tenants[3] = { name: '', sf: 0, monthlyIncome: -200, leaseExpires: '', leaseOptions: '' }; }));
  assert.deepEqual(cells(r, 'rent').map((c) => c.at(-2)), ['$2,500', '$2,500', '$2,500', '-$200', '$7,300']);
});

test('my own view of the deal is out until it is ticked, and leaves no trace', () => {
  const p = deal((d) => { d.info.description = 'Corner retail.'; d.track = { stage: 'Screening', next: 'Call Sam', nextDate: '' }; });
  const plain = JSON.stringify(make(p));
  for (const word of ['criteria', 'needs', 'Most to pay', 'Call Sam', 'Corner retail', 'Screening', 'Fail']) assert.ok(!plain.includes(word), word);
  const all = make(p, { opinion: true, checks: true, listing: true });
  assert.equal(section(all, 'opinion').facts[0][1], 'Below criteria');
  assert.ok(section(all, 'checks').table.rows.some((x) => x.cells[1] === 'Fail'));
  assert.deepEqual(section(all, 'listing').notes, ['Corner retail.']);
});

test('a loan with no years says so, with no payment and no term beside it', () => {
  const r = make(deal((p) => { p.loans[0].termYears = 0; p.loans[0].maturityYears = 5; }));
  assert.deepEqual(section(r, 'purchase').notes, ['A loan is missing its type or years.']);
  const loan = cells(r, 'purchase')[0];
  assert.deepEqual([loan[1], loan[5], loan[6]], ['—', '—', 'Due in year 5']);
});

test('without tenant names nobody is named, and an unticked part is not in it at all', () => {
  const r = make(deal(), { names: false, purchase: false });
  assert.deepEqual(cells(r, 'rent').map((c) => c[0]), ['Tenant 1', 'Tenant 2', 'Tenant 3', 'Tenant 4', 'Total']);
  assert.doesNotMatch(JSON.stringify(r), /smoke shop|perfection|944,970/);
});

test('lease terms and options get columns only when a lease has them', () => {
  const r = make(deal((p) => { Object.assign(p.tenants[0], { increase: 0, leaseOptions: 'Two 5-year' }); p.tenants[1].pays = 'share'; }));
  const { heads, rows } = section(r, 'rent').table;
  assert.deepEqual(heads, ['Tenant', 'Lease ends', 'Options', 'Rent increase', 'Expenses', 'SF', 'Rent / mo', 'Rent / SF / mo']);
  assert.deepEqual(rows[0].cells.slice(2, 5), ['Two 5-year', '0% a year', 'Owner pays']);
  assert.deepEqual(rows[1].cells.slice(2, 5), ['—', '3% a year', 'Tenant pays its share']);
  assert.ok(rows.every((x) => x.cells.length === heads.length));
});

test('a cash deal, an empty deal and a bad photo link all make a clean page', () => {
  const cash = make(deal((p) => { p.loans.forEach((l) => { l.ltv = 0; }); }));
  assert.equal(section(cash, 'purchase').table, null);
  assert.deepEqual(section(cash, 'purchase').notes, ['Bought without a loan.']);
  assert.ok(!cells(cash, 'income').some(([label]) => label === 'Loan payments'));
  const blank = newProperty({ id: 'x', name: '', photos: ['javascript:alert(1)'] });
  const every = Object.fromEntries(Object.keys(startingPicks()).map((k) => [k, true]));
  const r = buildReport(blank, every, NOW);
  assert.equal(r.title, 'Untitled property');
  assert.equal(r.photo, '');
  assert.equal(section(r, 'rent'), undefined);
  assert.doesNotMatch(JSON.stringify(r), /undefined|NaN|Infinity|\bfalse,|"null"/);
  assert.ok(!partsFor(blank).some((x) => ['photo', 'names', 'listing'].includes(x.key)));
});

test('a report survives the trip through a link unchanged', () => {
  const r = make(deal((p) => { p.media = { photos: ['https://ex.com/a.jpg'] }; }), Object.fromEntries(Object.keys(startingPicks()).map((k) => [k, true])));
  assert.deepEqual(readReport(JSON.parse(JSON.stringify(r))), r);
});

test('whatever a link holds, only plain text in the report\'s shape comes out', () => {
  for (const bad of [null, undefined, 'x', 7, [], {}, { title: {} }]) assert.equal(readReport(bad), null);
  const r = readReport({ title: 'T', photo: 'javascript:alert(1)', place: { a: 1 }, extra: 'gone', sections: [null, 'x', { key: 'a" onload=', heading: ['h'],
    facts: ['no', ['Label', { x: 1 }]], table: { heads: 'no', words: 'x', rows: [null, { cells: [1, null, 'b'], total: 'yes' }] }, notes: 'no' }] });
  assert.deepEqual(r, { title: 'T', place: '', asOf: '', photo: '', sections: [{ key: 'aonload', heading: '', facts: [['Label', '']],
    table: { heads: [], words: 0, rows: [{ cells: ['1', '', 'b'], total: false }] }, notes: [] }] });
});
