// views/dashboard-aftertax.js — the Assumptions card's After tax button and its
// dialog: each year of the hold after income tax (js/aftertax.js). A dialog, so
// the dashboard stays on one screen (S11). Nothing is stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { UNKNOWN_DEBT } from '../criteria.js';
import { HOLD_YEARS, afterTax, taxTerms } from '../aftertax.js';
import { numberInput } from './criteria-form.js';
import { cardButton, facts } from './dashboard-dialogs.js';

const COLUMNS = ['Year', 'NOI', 'Interest', 'Depreciation', 'Taxable', 'Tax', 'Cash flow', 'After tax', 'Cash on cash'];
const cell = (v, show = fmt.money) => el('td', { class: 'num' + (v < 0 ? ' neg' : ''), text: show(v) });

function table({ years }) {
  return el('table', { class: 'table aftertax-table' }, [
    el('thead', {}, el('tr', {}, COLUMNS.map((h, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: h })))),
    el('tbody', {}, years.map((y) => el('tr', {}, [
      el('th', { scope: 'row', text: `Year ${y.year}` }),
      cell(y.income), cell(y.interest), cell(y.depreciation), cell(y.taxable), cell(y.tax),
      cell(y.cash), cell(y.after), cell(y.onCash, fmt.percent2),
    ]))),
  ]);
}

function answer({ years, carried }, m, rate) {
  const tax = years.reduce((s, y) => s + y.tax, 0);
  const said = !m.debtKnown ? UNKNOWN_DEBT : !(rate > 0) ? 'Set your income tax rate in Assumptions to see the tax.'
    : tax > 0 ? `About ${fmt.money(tax)} of tax over ${HOLD_YEARS} years.`
      : tax < 0 ? `About ${fmt.money(-tax)} of tax saved over ${HOLD_YEARS} years.` : `No tax over ${HOLD_YEARS} years.`;
  return [
    el('p', { class: 'releasing-answer', text: said + (carried > 0 ? ` ${fmt.money(carried)} of losses are left to use later.` : '') }),
    facts([
      ['Cash on cash, year 1', fmt.percent2(m.cashOnCash), 'Before tax.'],
      ['After tax, year 1', fmt.percent2(years[0].onCash), `${fmt.money(years[0].after)} of cash.`],
    ]),
  ];
}

export function afterTaxButton({ prop, onEdit }) {
  return cardButton('After tax', 'After tax', (opener) => {
    const m = compute(prop), now = taxTerms(prop), rate = Number(prop.assumptions.taxRate) || 0;
    const land = numberInput('pct', now.land), writeOff = numberInput('pct', now.writeOff);
    const useLosses = el('input', { type: 'checkbox', class: 'checkbox', checked: now.useLosses ? true : null });
    const terms = () => ({ land: Math.min(1, land.value()), writeOff: Math.min(1, writeOff.value()), useLosses: useLosses.checked });
    const { life } = afterTax(prop, m);
    const said = el('div', { class: 'aftertax-answer', role: 'status' }), years = el('div', {});
    const paint = () => {
      const t = afterTax(prop, m, terms());
      render(said, answer(t, m, rate));
      render(years, [scrollWrap('table-wrap', table(t))]);
    };
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'After tax', className: 'aftertax-modal', opener,
      body: [
        el('p', { text: `An estimate at your ${fmt.percentInput(rate)}% tax rate, not tax advice. CAP, DSCR, IRR and the verdict stay before tax.` }),
        el('div', { class: 'desc-grid' }, [field('Land, % of the price', land.input), field('Building written off in year 1, %', writeOff.input)]),
        el('label', { class: 'escrow-tick' }, [useLosses, el('span', {}, ['I can use a loss against my other income', el('small', { text: 'Many investors cannot. Unticked, a loss waits for a later year with a profit.' })])]),
        said, years,
        el('p', { class: 'view-note', text: `The building and improvements are written off over ${life} years; land never is. Your property tax bill shows how the county splits land and building. The year 1 share is for parts with a short life, from a cost study; federal rules allow it, California's do not. Fees and the tax when you sell are not counted.` }),
      ],
      footer: [cancelButton(), save],
    });
    paint();
    [land.input, writeOff.input].forEach((i) => i.addEventListener('input', paint));
    useLosses.addEventListener('change', paint);
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const next = terms(), changed = Object.keys(next).some((k) => next[k] !== now[k]);
      d.close();
      if (!changed) return;
      prop.tax = next;
      if (onEdit()) toast('After tax saved.');   // a refused save says so itself
    });
  });
}
