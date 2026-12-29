import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalMath, commitNumericInput } from '../js/mathinput.js';

test('plain numbers pass through', () => {
  assert.deepEqual(evalMath('4'), { ok: true, value: 4 });
  assert.deepEqual(evalMath('1300000'), { ok: true, value: 1300000 });
  assert.deepEqual(evalMath('9.5'), { ok: true, value: 9.5 });
  assert.deepEqual(evalMath('.5'), { ok: true, value: 0.5 });
  assert.deepEqual(evalMath('-3'), { ok: true, value: -3 });
});

test('blank is empty', () => {
  assert.deepEqual(evalMath(''), { empty: true });
  assert.deepEqual(evalMath('   '), { empty: true });
});

test('arithmetic evaluates with precedence', () => {
  assert.equal(evalMath('2+2').value, 4);
  assert.equal(evalMath('1300000/2').value, 650000);
  assert.equal(evalMath('2+3*4').value, 14);          // precedence
  assert.equal(evalMath('(2+3)*4').value, 20);        // parentheses
  assert.equal(evalMath('10-2-3').value, 5);          // left assoc
  assert.equal(evalMath('100 * 1.2 / 100').value, 1.2);
  assert.equal(evalMath('-2 * -3').value, 6);         // unary
});

test('float noise is snapped', () => {
  assert.equal(evalMath('0.1+0.2').value, 0.3);
});

test('invalid / unsafe input is rejected', () => {
  assert.deepEqual(evalMath('2+'), { ok: false });
  assert.deepEqual(evalMath('(2+3'), { ok: false });
  assert.deepEqual(evalMath('2)*3'), { ok: false });
  assert.deepEqual(evalMath('abc'), { ok: false });
  assert.deepEqual(evalMath('alert(1)'), { ok: false });   // no arbitrary JS
  assert.deepEqual(evalMath('1e3'), { ok: false });        // exponent chars not in alphabet
});

test('division by zero is rejected (not Infinity)', () => {
  assert.deepEqual(evalMath('5/0'), { ok: false });
});

test('commitNumericInput maps to {value, display}', () => {
  assert.deepEqual(commitNumericInput('2+2'), { value: 4, display: '4' });
  assert.deepEqual(commitNumericInput(''), { value: 0, display: '' });
  assert.deepEqual(commitNumericInput('650000'), { value: 650000, display: '650000' });
  // a number with a word after it is that number
  assert.deepEqual(commitNumericInput('12abc'), { value: 12, display: '12' });
  assert.deepEqual(commitNumericInput('11,562 SF'), { value: 11562, display: '11562' });
  assert.deepEqual(commitNumericInput('25 yrs'), { value: 25, display: '25' });
});

test('a price in thousands or millions is the full amount', () => {
  for (const [typed, value] of [['950k', 950000], ['1.3M', 1300000], ['1.3m', 1300000], ['$1.3MM', 1300000], ['1.3 mn', 1300000], ['$1.25 million', 1250000],
    ['1.3M+50k', 1350000], ['1,300k', 1300000], ['1.115M', 1115000]]) assert.deepEqual(commitNumericInput(typed, { money: true }), { value, display: String(value) }, typed);
  assert.equal(commitNumericInput('10 mo', { money: true }).value, 10);   // a word that starts with m is no million
});

test('a sum may start with =, and thousands may be spaced', () => {
  assert.equal(commitNumericInput('=2+2').value, 4);
  assert.equal(commitNumericInput('1 300 000').value, 1300000);
  assert.equal(commitNumericInput('$1 300 000.50').value, 1300000.5);
  for (const two of ['1500 250 SF', '5,000 100% leased', '5 100% leased', '$2,500,000 100% occupied']) assert.equal(commitNumericInput(two, { money: true }).unread, true, two);   // two numbers
  assert.equal(commitNumericInput('\u22125').value, -5);
  assert.equal(commitNumericInput('100 - 20').value, 80);
});

test('what cannot be read says so, and is never a part of what was typed', () => {
  for (const typed of ['!!', 'abc', '1/0', '1,3', '1.300.000', '1e5', '2*', '1..3M', '1.2.3M', '1.3M.5', '12 x 5', '1,3M']) assert.deepEqual(commitNumericInput(typed), { value: 0, display: '', unread: true }, typed);
});

test('a number with only words or signs after it is that number', () => {
  for (const [typed, value] of [['$1.25/SF', 1.25], ['$1,200/mo', 1200], ['450,000+', 450000], ['6.5% (pro forma)', 6.5], ['5,000 SF (approx. 2019)', 5000], ['1.25x', 1.25], ['+5000 SF', 5000], ['450 m\u00b2', 450], ['450 m2', 450], ['5,000 ft2', 5000]]) {
    assert.deepEqual(commitNumericInput(typed), { value, display: String(value) }, typed);
  }
});

test('a price range is no amount, and a credit still is', () => {
  for (const typed of ['$1.2M - $1.4M', '950k - 1M', '1.2 - 1.4M', '$1.2-1.4 million', '450 - 500k', '$450,000 - $500,000']) assert.equal(commitNumericInput(typed, { money: true }).unread, true, typed);
  assert.equal(evalMath('1.2M - 1.4M', true).ok, false);   // Markets reads this one
  for (const credit of ['-5000', '$-5,000', '-$5,000', '-5k']) assert.equal(commitNumericInput(credit, { money: true }).value, -5000, credit);
  assert.equal(commitNumericInput('2000-5000', { money: true }).value, -3000);
  assert.equal(commitNumericInput('1.3M - 50k', { money: true }).value, 1250000);
});

test('a lone m is a million only where the box holds money', () => {
  assert.equal(commitNumericInput('6m', { money: true }).value, 6000000);
  assert.equal(commitNumericInput('6m').value, 6);
  assert.equal(commitNumericInput('12 m').value, 12);
  assert.equal(commitNumericInput('12k').value, 12000);
});
