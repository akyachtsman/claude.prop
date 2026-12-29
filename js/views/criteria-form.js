// views/criteria-form.js — the "Buying criteria" dialog: the minimums a deal is
// judged against and what a new deal starts from (js/criteria.js).

import { el, houseDialog, field, cancelButton, primaryButton } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { keepNumber } from './fields.js';
import { TARGETS_ON } from '../config.js';
import { criteria, DEFAULTS } from '../criteria.js';

// [label, path in the criteria, 'pct' stored as a ratio | 'num' | 'money' and 'count', shown with commas]
const MINIMUMS = [
  ['Minimum CAP %', ['minCap'], 'pct'], ['Minimum DSCR', ['minDscr'], 'num'],
  ['Minimum cash on cash %', ['minCashOnCash'], 'pct'], ['Minimum IRR %', ['minIrr'], 'pct'],
];
const CASH = [['Cash to invest $', ['cashToInvest'], 'money']];
const NEW_DEAL = [
  ['Loan to value %', ['loan', 'ltv'], 'pct'], ['Interest rate %', ['loan', 'rate'], 'pct'],
  ['Amortization, years', ['loan', 'termYears'], 'num'], ['Maturity, years', ['loan', 'maturityYears'], 'num'],
  ['Collection loss %', ['assumptions', 'collectionLoss'], 'pct'], ['Income growth %', ['assumptions', 'cashflowAppr'], 'pct'],
  ['Property growth %', ['assumptions', 'capitalAppr'], 'pct'], ['Return you want on cash %', ['assumptions', 'minOppCostEquity'], 'pct'],
  ['Income tax rate %', ['assumptions', 'taxRate'], 'pct'],
];
/** What a lease ending costs (js/releasing.js); the Rollover dialog asks the same. */
export const RELEASING = [
  ['Months empty', ['releasing', 'monthsEmpty'], 'num'], ['Improvements $/SF', ['releasing', 'improvementsPerSF'], 'num'],
  ['Commission %', ['releasing', 'commission'], 'pct'], ['New lease, years', ['releasing', 'leaseYears'], 'num'],
];
const read = (from, path) => path.reduce((o, k) => o[k], from);

/** One number's box: { input, show(v), value() }, never below 0. */
export function numberInput(kind, start, blankZero = false) {
  const input = el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
  const show = (v) => { input.value = blankZero && !v ? '' : kind === 'pct' ? fmt.percentInput(v) : kind === 'money' || kind === 'count' ? fmt.numberField(v) : String(v); };
  show(start);
  keepNumber(input, kind === 'money');
  return { input, show, value: () => { const { value } = commitNumericInput(input.value, { money: kind === 'money' }); return Math.max(0, kind === 'pct' ? value / 100 : value); } };
}

/** The same box for a stored number: left alone it stays exact, since the box may
 *  show it rounded. `most` holds back a typed one. */
export function exactInput(kind, start, blankZero = false, most = Infinity) {
  const n = numberInput(kind, start, blankZero), shown = n.input.value;
  return { input: n.input, value: () => (n.input.value === shown ? start : Math.min(most, n.value())) };
}

/** Open it. `save(changes)` stores the ones that were changed, so another tab's
 *  own change to a different one stands, and returns false when refused. */
export function openCriteria({ opener, save }) {
  const inputs = [];
  const build = (defs, blankZero) => el('div', { class: 'desc-grid' }, defs.map(([label, path, kind]) => {
    const { input, show, value } = numberInput(kind, read(criteria(), path), blankZero);
    const shown = input.value;
    inputs.push({ path, show: (from) => show(read(from, path)), changed: () => input.value !== shown, value });
    return field(label, input);
  }));
  const reset = el('button', { class: 'btn', type: 'button', text: 'Use the standard numbers' });
  const saveBtn = primaryButton('Save');
  const d = houseDialog({
    title: 'Buying criteria', className: 'criteria-modal', opener,
    body: [
      el('p', { text: 'A deal meets your criteria when it clears every minimum here. Leave one blank to stop checking it.' }),
      build(MINIMUMS, true),
      el('h3', { text: 'Your cash' }),
      build(CASH, true),
      el('p', { class: 'view-note', text: `Every deal${TARGETS_ON ? ' and listing' : ''} then says whether it fits. It does not change the verdict.` }),
      el('h3', { text: 'New deals start with' }),
      build(NEW_DEAL, false),
      el('p', { class: 'view-note', text: 'Deals you already have keep their own loan and assumptions.' }),
      el('h3', { text: 'When a lease ends' }),
      build(RELEASING, false),
      el('p', { class: 'view-note', text: 'What finding a new tenant costs, in Lease rollover on every deal without its own numbers.' }),
    ],
    footer: [cancelButton(), reset, saveBtn],
  });
  reset.addEventListener('click', () => { inputs.forEach((i) => i.show(DEFAULTS)); d.setDirty(true); });
  saveBtn.addEventListener('click', () => {
    const next = { loan: {}, assumptions: {}, releasing: {} };
    inputs.filter((i) => i.changed()).forEach(({ path, value }) => { (path.length > 1 ? next[path[0]] : next)[path[path.length - 1]] = value(); });
    if (save(next) !== false) d.close();
  });
}
