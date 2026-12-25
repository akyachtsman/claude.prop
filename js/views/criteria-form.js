// views/criteria-form.js — the "Buying criteria" dialog: the minimums a deal is
// judged against and what a new deal starts from (js/criteria.js).

import { el, houseDialog, field, cancelButton, primaryButton } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { criteria, DEFAULTS } from '../criteria.js';

// [label, path in the criteria, 'pct' stored as a ratio | 'num']
const MINIMUMS = [
  ['Minimum CAP %', ['minCap'], 'pct'], ['Minimum DSCR', ['minDscr'], 'num'],
  ['Minimum cash on cash %', ['minCashOnCash'], 'pct'], ['Minimum IRR %', ['minIrr'], 'pct'],
];
const NEW_DEAL = [
  ['Loan to value %', ['loan', 'ltv'], 'pct'], ['Interest rate %', ['loan', 'rate'], 'pct'],
  ['Amortization, years', ['loan', 'termYears'], 'num'], ['Maturity, years', ['loan', 'maturityYears'], 'num'],
  ['Collection loss %', ['assumptions', 'collectionLoss'], 'pct'], ['Cashflow growth %', ['assumptions', 'cashflowAppr'], 'pct'],
  ['Property growth %', ['assumptions', 'capitalAppr'], 'pct'], ['Return you want on cash %', ['assumptions', 'minOppCostEquity'], 'pct'],
  ['Income tax rate %', ['assumptions', 'taxRate'], 'pct'],
];
const read = (from, path) => path.reduce((o, k) => o[k], from);

/** Open it. `save(changes)` stores the ones that were changed, so another tab's
 *  own change to a different one stands, and returns false when refused. */
export function openCriteria({ opener, save }) {
  const inputs = [];
  const build = (defs, blankZero) => el('div', { class: 'desc-grid' }, defs.map(([label, path, kind]) => {
    const input = el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
    const show = (from) => { const v = read(from, path); input.value = blankZero && !v ? '' : kind === 'pct' ? fmt.percentInput(v) : String(v); };
    show(criteria());
    const shown = input.value;
    inputs.push({ path, show, changed: () => input.value !== shown, value: () => { const { value } = commitNumericInput(input.value); return Math.max(0, kind === 'pct' ? value / 100 : value); } });
    return field(label, input);
  }));
  const reset = el('button', { class: 'btn', type: 'button', text: 'Use the standard numbers' });
  const saveBtn = primaryButton('Save');
  const d = houseDialog({
    title: 'Buying criteria', className: 'criteria-modal', opener,
    body: [
      el('p', { text: 'A deal meets your criteria when it clears every minimum here. Leave one blank to stop checking it.' }),
      build(MINIMUMS, true),
      el('h3', { text: 'New deals start with' }),
      build(NEW_DEAL, false),
      el('p', { class: 'view-note', text: 'Deals you already have keep their own loan and assumptions.' }),
    ],
    footer: [cancelButton(), reset, saveBtn],
  });
  reset.addEventListener('click', () => { inputs.forEach((i) => i.show(DEFAULTS)); d.setDirty(true); });
  saveBtn.addEventListener('click', () => {
    const next = { loan: {}, assumptions: {} };
    inputs.filter((i) => i.changed()).forEach(({ path, value }) => { (path.length > 1 ? next[path[0]] : next)[path[path.length - 1]] = value(); });
    if (save(next) !== false) d.close();
  });
}
