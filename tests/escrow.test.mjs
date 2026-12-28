import test from 'node:test';
import assert from 'node:assert/strict';
import { escrowOf, openDeadlines, papersIn } from '../js/escrow.js';
import { nextSteps, nextStep } from '../js/property.js';

const deal = (stage, escrow, track = {}) => ({ track: { stage, next: '', nextDate: '', ...track }, escrow });
const dates = { closing: '2026-03-30', inspection: '2026-03-05', refundable: '2026-03-10' };

test('escrowOf — a deal without one is blank, and the parts keep one order however they were stored', () => {
  assert.deepEqual(escrowOf({}), { deposit: 0, dates: {}, met: {}, papers: {} });
  assert.deepEqual(Object.keys(escrowOf(deal('Under contract', { dates })).dates), ['inspection', 'refundable', 'closing']);
  assert.equal(papersIn(deal('Under contract', { papers: { title: true, leases: true, survey: false } })), 2);
});

test('openDeadlines — a date that was met is dropped, and the deposit names its amount', () => {
  const p = deal('Under contract', { deposit: 25000, dates, met: { inspection: true } });
  assert.deepEqual(openDeadlines(p), [
    { key: 'refundable', text: 'Last day to get the $25,000 deposit back', date: '2026-03-10' },
    { key: 'closing', text: 'Closing date', date: '2026-03-30' },
  ]);
});

test('nextSteps — escrow dates join the typed step only while under contract, soonest first and undated last', () => {
  const texts = (p) => nextSteps(p).map((s) => s.text);
  assert.deepEqual(texts(deal('Under contract', { dates }, { next: 'Call the lender', nextDate: '2026-03-07' })),
    ['Inspection deadline', 'Call the lender', 'Last day to get the deposit back', 'Closing date']);
  assert.deepEqual(texts(deal('Under contract', { dates }, { next: 'Call the lender' })).at(-1), 'Call the lender');
  for (const stage of ['Screening', 'Closed', 'Passed']) assert.deepEqual(texts(deal(stage, { dates })), []);
  assert.equal(nextStep(deal('Under contract', { dates })).text, 'Inspection deadline');
});
