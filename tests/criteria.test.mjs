import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, setCriteria, criteria, meets, minText, verdict, applyDefaults } from '../js/criteria.js';
import { newProperty } from '../js/property.js';

afterEach(() => setCriteria(null));

test('the standard bar: 8% CAP and 1.25 DSCR, nothing else checked', () => {
  assert.equal(verdict({ cap: 0.09, dscr: 1.3 }).pass, true);
  assert.equal(verdict({ cap: 0.08, dscr: 1.25 }).pass, true);
  assert.equal(verdict({ cap: 0.09, dscr: null }).pass, true);
  assert.equal(verdict({ cap: null, dscr: 1.0 }).pass, false);
  assert.deepEqual(verdict({ cap: null, dscr: null }), { pass: null, word: 'No verdict', reason: '' });
});

test('a verdict names every miss and what it needed', () => {
  const v = verdict({ cap: 0.0513, dscr: 0.84 });
  assert.equal(v.word, 'Below criteria');
  assert.equal(v.reason, 'CAP 5.13%, needs 8.00% · DSCR 0.84, needs 1.25');
});

test('saved criteria replace the standard ones, one by one, and only with numbers', () => {
  setCriteria({ minCap: 0.05, minDscr: 0, minIrr: 0.12, junk: 1, loan: { ltv: 0.6, rate: 'x' } });
  assert.equal(criteria().minCap, 0.05);
  assert.equal(criteria().loan.ltv, 0.6);
  assert.equal(criteria().loan.rate, DEFAULTS.loan.rate);
  assert.equal('junk' in criteria(), false);
  assert.equal(meets({ dscr: 0.1 }, 'dscr'), null);   // 0: not checked
  assert.equal(minText('dscr'), '');
  assert.equal(minText('cap'), 'min 5.00%');
  assert.equal(verdict({ cap: 0.06, dscr: 0.5, irr: 0.1 }).reason, 'IRR 10.00%, needs 12.00%');
});

test('a new deal starts on the saved loan and assumptions; Loan 2 stays empty', () => {
  setCriteria({ loan: { ltv: 0.6, rate: 0.07, termYears: 30, maturityYears: 10 }, assumptions: { collectionLoss: 0.08 } });
  const p = applyDefaults(newProperty({ id: 'x' }));
  assert.deepEqual(p.loans[0], { ltv: 0.6, rate: 0.07, termYears: 30, maturityYears: 10, type: 'CONV' });
  assert.equal(p.loans[1].ltv, 0);
  assert.equal(p.assumptions.collectionLoss, 0.08);
  assert.equal(p.assumptions.taxRate, DEFAULTS.assumptions.taxRate);
});
