// views/dashboard-repairs.js — the Big repairs part of the Lease rollover dialog
// (js/repairs.js): what each repair costs and when, the yearly set-aside, and the
// deal's cash flow after both and re-leasing. The dialog owns Save.

import { el, render, scrollWrap, field, tableHead } from '../dom.js';
import * as fmt from '../format.js';
import { USUAL_REPAIRS, repairsOf, repairsPlan, repairYear } from '../repairs.js';
import { HOLD_YEARS } from '../model.js';
import { evalMath } from '../mathinput.js';
import { exactInput } from './criteria-form.js';
import { numCell } from './dashboard-dialogs.js';

/** "year 2", "years 2, 3 and 5". */
export const yearsListed = (years) => (years.length === 1 ? 'year ' : 'years ') + years.map((y) => y.year).join(', ').replace(/, (\d+)$/, ' and $1');

// Something typed that is not an amount: "60k" would otherwise be kept as $60.
const unread = (input) => { const n = evalMath(input.value); return !n.empty && !(n.ok && n.value >= 0); };

// The answer in a sentence or two.
function answer(r, reserve) {
  if (!r.cost && !reserve) return 'Type what a repair costs, or a set-aside, to see whether the cash flow covers it.';
  const what = r.cost ? `Big repairs take ${fmt.money(r.cost)} over ${HOLD_YEARS} years${r.fromReserve ? `, and the set-aside pays ${fmt.money(r.fromReserve)} of it` : ''}.`
    : `The set-aside takes ${fmt.money(reserve * HOLD_YEARS)} over ${HOLD_YEARS} years, with no repair planned yet.`;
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
  const reserve = exactInput('money', saved.reserve, true);
  let rows = (saved.rows.length ? saved.rows : USUAL_REPAIRS.map((name) => ({ name, cost: 0 }))).map(rowOf);

  function rowOf({ name, cost, by }) {
    const what = el('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'e.g. Elevator' }), price = exactInput('money', cost, true);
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
    price.input.addEventListener('change', () => { if (unread(price.input)) ask(price.input, row.node); });
    when.addEventListener('change', () => changed(true));
    return row;
  }
  // Say beside a box what it needs: under its line, for a repair.
  function ask(input, after) { window.House.message(input, unread(input) ? 'Enter an amount, like 60,000.' : 'Enter what it costs.', { after }); }
  const add = el('button', { class: 'btn', type: 'button', text: '+ Add repair' });
  add.addEventListener('click', () => { const row = rowOf({ name: '', cost: 0 }); rows.push(row); list.append(row.node); row.what.focus(); });
  reserve.input.addEventListener('input', () => { window.House.message(reserve.input, ''); changed(true); });
  reserve.input.addEventListener('change', () => { if (unread(reserve.input)) ask(reserve.input); });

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
      // "60,0" on the way to 60,000: the last answer stands until it reads as an amount.
      if ([reserve, ...rows.map((x) => x.price)].some((box) => unread(box.input))) return;
      const now = plan(), r = repairsPlan(releasing, now), planned = r.cost > 0 || now.reserve > 0;
      said.textContent = answer(r, now.reserve);
      said.classList.toggle('neg', planned && r.short.length > 0);
      render(table, planned ? [scrollWrap('table-wrap', planTable(r))] : []);
    },
    take() {
      const bare = rows.find((r) => unread(r.price.input) || (r.named() && !(r.price.value() > 0)));
      const at = bare ? bare.price.input : unread(reserve.input) ? reserve.input : null;
      if (!at) return plan();
      ask(at, bare && bare.node);
      at.focus();
      return null;
    },
  };
}
