// views/dashboard-repairs.js — the Big repairs part of the Lease rollover dialog
// (js/repairs.js): what each repair costs and when, the yearly set-aside, and the
// deal's cash flow after both and re-leasing. The dialog owns Save.

import { el, render, scrollWrap, field, tableHead } from '../dom.js';
import * as fmt from '../format.js';
import { USUAL_REPAIRS, repairsOf, repairsPlan, repairYear } from '../repairs.js';
import { HOLD_YEARS } from '../model.js';
import { UNKNOWN_DEBT } from '../criteria.js';
import { commitNumericInput } from '../mathinput.js';
import { numberInput } from './criteria-form.js';
import { numCell } from './dashboard-dialogs.js';

/** "year 2", "years 2, 3 and 5". */
export const yearsListed = (years) => (years.length === 1 ? 'year ' : 'years ') + years.map((y) => y.year).join(', ').replace(/, (\d+)$/, ' and $1');

// The box as the answer, Save and keepNumber all read it. Only a number still being typed
// is read without its commas: "60,0" on the way to 60,000 is 600, so the answer grows with
// the typing and never drops to nothing between two keys.
const read = (text) => commitNumericInput(text, { money: true });
const amount = (text) => { const n = read(text); return Math.max(0, (n.unread ? read(text.replace(/,/g, '')) : n).value); };
// An amount below zero: asked about on Save. A typo is put back by the box itself (keepNumber).
const unread = (input) => { const n = read(input.value); return n.unread || n.value < 0; };

function amountBox(start) {
  const { input } = numberInput('money', start, true), shown = input.value;
  return { input, value: () => (input.value === shown ? start : amount(input.value)) };
}

// The answer in a sentence or two.
function answer(r, reserve) {
  if (!r.cost && !reserve) return 'Type what a repair costs, or a set-aside, to see whether the cash flow covers it.';
  const what = r.cost ? `Big repairs take ${fmt.money(r.cost)} over ${HOLD_YEARS} years${r.fromReserve ? `, and the set-aside pays ${fmt.money(r.fromReserve)} of it` : ''}.`
    : `The set-aside takes ${fmt.money(reserve * HOLD_YEARS)} over ${HOLD_YEARS} years, with no repair planned yet.`;
  if (r.years.some((y) => Number.isNaN(y.left))) return `${what} ${UNKNOWN_DEBT}`;
  return `${what} ${r.releasing ? "With re-leasing, the deal's" : "The deal's"} cash flow ${!r.short.length ? `covers the cash needed every year` : r.short.length === HOLD_YEARS ? `covers the cash needed in none of the ${HOLD_YEARS} years` : `does not cover the cash needed in ${yearsListed(r.short)}`}.`;
}

function planTable(r) {
  const orDash = (v) => (v ? fmt.money(v) : '—'), noted = (v, note) => el('td', { class: 'num' }, [orDash(v), note ? el('small', { text: note }) : null]);
  const setAside = r.years.some((y) => y.fromReserve || y.reserveLeft);
  return el('table', { class: 'table repairs-table' }, [
    tableHead(['Year', 'Big repairs', 'From set-aside', 'Re-leasing', 'Cash needed', 'Cash flow', 'Left over']),
    el('tbody', {}, r.years.map((y) => el('tr', {}, [
      el('th', { scope: 'row' }, [`Year ${y.year}`, el('small', { text: `to ${fmt.monthYear(y.ends)}` })]),
      noted(y.cost, y.repairs.join(', ')),
      noted(y.fromReserve, setAside && `${fmt.money(y.reserveLeft)} left in it`),
      ...[y.releasing, y.need, y.cash, y.left].map((v) => numCell(v, orDash)),
    ]))),
  ]);
}

/** { body, paint(releasing), take() }. `years` are the re-leasing table's. `changed(typed)`
 *  is called on every change, `typed` false when a row came or went. take() is what to
 *  keep, or null when a repair just named has no cost, or a number cannot be read: that
 *  is said beside it. */
export function repairsPart(prop, years, changed) {
  const saved = repairsOf(prop);
  const said = el('p', { class: 'repairs-answer', role: 'status' }), list = el('div', { class: 'repairs-rows' }), table = el('div');
  const reserve = amountBox(saved.reserve);
  let rows = (saved.rows.length ? saved.rows : USUAL_REPAIRS.map((name) => ({ name, cost: 0 }))).map(rowOf);

  function rowOf({ name, cost, by }) {
    const what = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'e.g. Elevator' }), price = amountBox(cost);
    what.value = name;
    const when = el('select', { class: 'input' }, years.map((y) => el('option', { value: String(y.year), text: `Year ${y.year}` })));
    const year = String(by ? repairYear(by, years) : 1);
    when.value = year;
    const remove = el('button', { class: 'btn btn-icon log-remove', type: 'button' }, [window.House.icon('x')]);
    const label = () => { const text = `Remove ${what.value.trim() || 'repair'}`; remove.setAttribute('aria-label', text); remove.title = text; };
    label();
    what.addEventListener('input', label);
    const row = {
      what, price, named: () => what.value.trim() !== '' && what.value.trim() !== name,
      value: () => ({ name: what.value.trim(), cost: price.value(),
        by: by && when.value === year ? by : years[when.value - 1].ends.toISOString().slice(0, 10) }),   // left alone, it keeps its day
      node: el('div', { class: 'repairs-row' }, [field('Repair', what), field('Cost $', price.input), field('Year', when), remove]),
    };
    remove.addEventListener('click', () => { window.House.message(price.input, ''); rows = rows.filter((x) => x !== row); row.node.remove(); add.focus(); changed(false); });
    [what, price.input].forEach((n) => n.addEventListener('input', () => { window.House.message(price.input, ''); changed(true); }));
    when.addEventListener('change', () => changed(true));
    return row;
  }
  const add = el('button', { class: 'btn', type: 'button', text: '+ Add repair' });
  add.addEventListener('click', () => { const row = rowOf({ name: '', cost: 0 }); rows.push(row); list.append(row.node); row.what.focus(); });
  reserve.input.addEventListener('input', () => { window.House.message(reserve.input, ''); changed(true); });

  const plan = () => repairsOf({ repairs: { rows: rows.map((r) => r.value()), reserve: reserve.value() } });
  render(list, rows.map((r) => r.node));
  return {
    body: [
      el('h3', { text: 'Big repairs' }),
      said,
      list,
      el('div', { class: 'log-add' }, [add]),
      el('div', { class: 'desc-grid' }, [field('Set aside each year $', reserve.input)]),
      table,
      el('p', { class: 'view-note', text: "Each year's set-aside goes in first and pays for repairs; the cash flow pays the rest. Costs are as typed, with no inflation, and draw nearer as time passes. Leave out what is already in the deal's Improvements or its Maintenance expense. None of this is in CAP, DSCR or IRR." }),
    ],
    paint(releasing) {
      const now = plan(), r = repairsPlan(releasing, now), planned = r.cost > 0 || now.reserve > 0;
      said.textContent = answer(r, now.reserve);
      said.classList.toggle('neg', planned && r.short.length > 0);
      render(table, planned ? [scrollWrap('table-wrap', planTable(r))] : []);
    },
    take() {
      const bare = rows.find((r) => unread(r.price.input) || (r.named() && !(r.price.value() > 0)));
      const at = bare ? bare.price.input : unread(reserve.input) ? reserve.input : null;
      if (!at) return plan();
      window.House.message(at, unread(at) ? 'Enter an amount, like 60,000.' : 'Enter what it costs.', bare ? { after: bare.node } : {});
      at.focus();
      return null;
    },
  };
}
