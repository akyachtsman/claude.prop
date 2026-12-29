// views/dashboard-exit.js — the Pro-Forma card's Sell or refinance button and its
// dialog: what a sale leaves you in a chosen year, or a new loan then
// (js/exit.js). A dialog, so the dashboard stays on one screen (S11). Nothing is
// stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { UNKNOWN_DEBT } from '../criteria.js';
import { EXIT_YEARS, exitTerms, refinance, sale, usualExit } from '../exit.js';
import { numberInput } from './criteria-form.js';
import { cardButton, facts } from './dashboard-dialogs.js';

const cell = (v, show = fmt.money) => el('td', { class: 'num' + (v < 0 ? ' neg' : ''), text: show(v) });

function saleTable({ years }, chosen) {
  return el('table', { class: 'table exit-table' }, [
    el('thead', {}, el('tr', {}, ['Sold in', 'Price', 'You keep', 'Profit', 'IRR'].map((h, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: h })))),
    el('tbody', {}, years.map((y) => el('tr', { class: y.year === chosen ? 'exit-chosen' : null }, [
      el('th', { scope: 'row', text: `Year ${y.year}` }), cell(y.price), cell(y.net), cell(y.profit), cell(y.irr, fmt.percent2),
    ]))),
  ]);
}

function saleAnswer(p, m, terms) {
  if (!m.debtKnown) return [el('p', { class: 'releasing-answer', text: UNKNOWN_DEBT })];
  const s = sale(p, m, terms), y = s.years[terms.year - 1];
  if (y.price === null) return [el('p', { class: 'releasing-answer', text: terms.cap > 0 ? 'There is no income to price at a CAP. Clear it to use the growth rate.' : 'Add an offer price.' })];
  const best = s.best === null ? '' : s.best === EXIT_YEARS ? ` The IRR is still rising in year ${EXIT_YEARS}.` : ` The IRR is highest in year ${s.best}.`;
  return [
    el('p', { class: 'releasing-answer', text: (y.net < 0 ? `The sale does not cover the loans: you would pay in ${fmt.money(-y.net)}.` : `You keep ${fmt.money(y.net)} from the sale.`) + best }),
    facts([
      ['Sale price', fmt.money(y.price), `Less ${fmt.money(y.costs)} to sell and ${fmt.money(y.owed)} of loans.`],
      [y.profit < 0 ? 'Loss, all years' : 'Profit, all years', fmt.money(y.profit), `${fmt.percent2(y.irr)} IRR on ${fmt.money(m.allInCost)} put in.`],
    ]),
    scrollWrap('table-wrap', saleTable(s, terms.year)),
  ];
}

function refinanceAnswer(p, m, terms) {
  const r = refinance(p, m, terms);
  if (r.missing) return [el('p', { class: 'releasing-answer', text: r.missing })];
  const sized = r.sizedBy === 'income' ? `The most the income carries at ${fmt.ratio(r.need)} DSCR.` : `${fmt.percent2(terms.ltv)} of the ${fmt.money(r.value)} it is worth then.`;
  return [
    el('p', { class: 'releasing-answer', text: r.out < 0 ? `The new loan falls short: you would pay in ${fmt.money(-r.out)}.` : `You take out ${fmt.money(r.out)}.` }),
    facts([
      ['New loan', fmt.money(r.loan), sized],
      ['Old loans paid off', fmt.money(r.owed), `Plus ${fmt.money(r.costs)} of new loan costs.`],
      ['Cash flow after', fmt.money(r.after), `A year. ${fmt.money(r.before)} with the old loans. DSCR ${fmt.ratio(r.dscr)}.`],
      r.left < 0 ? ['Your cash still in', fmt.money(0), `All of it is back, and ${fmt.money(-r.left)} more.`]
        : ['Your cash still in', fmt.money(r.left), r.out < 0 ? `${fmt.money(m.allInCost)} put in at the start, and this.` : `Of ${fmt.money(m.allInCost)} put in.`],
    ]),
  ];
}

export function exitButton({ prop, onEdit }) {
  return cardButton('Sell or refinance', 'Sell or refinance', (opener) => {
    const m = compute(prop), usual = usualExit(), now = exitTerms(prop);
    const year = el('select', { class: 'input' }, Array.from({ length: EXIT_YEARS }, (_, i) =>
      el('option', { value: String(i + 1), selected: now.year === i + 1 ? true : null, text: `Year ${i + 1}` })));
    const number = (key, label, kind, blankZero) => {
      const n = numberInput(kind, now[key], blankZero), shown = n.input.value;
      // Left alone, a number stays exact: the field may show it rounded.
      return { key, label, input: n.input, value: () => (n.input.value === shown ? now[key] : kind === 'pct' ? Math.min(1, n.value()) : n.value()) };
    };
    const cap = number('cap', 'Priced at CAP %', 'pct', true), selling = number('selling', 'Cost of selling %', 'pct');
    const loan = [number('ltv', 'Loan, % of value', 'pct'), number('rate', 'Interest rate %', 'pct'),
      number('termYears', 'Amortization, years', 'num'), number('costs', 'Loan costs %', 'pct')];
    const inputs = [cap, selling, ...loan];
    cap.input.placeholder = `${fmt.percentInput(Number(prop.assumptions.capitalAppr) || 0)}% growth`;
    const terms = () => ({ year: Number(year.value), ...Object.fromEntries(inputs.map((i) => [i.key, i.value()])) });

    const tab = (key, text, on) => el('button', { type: 'button', role: 'tab', id: `exit-tab-${key}`, 'aria-controls': `exit-panel-${key}`, 'aria-selected': String(on), text });
    const panel = (key, on, children) => el('div', { id: `exit-panel-${key}`, class: 'aftertax-answer', role: 'tabpanel', 'aria-labelledby': `exit-tab-${key}`, hidden: on ? null : true }, children);
    const tabs = el('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Sell or refinance' }, [tab('sell', 'Sell', true), tab('refi', 'Refinance', false)]);
    const sold = el('div', { class: 'aftertax-answer', role: 'status' }), refinanced = el('div', { class: 'aftertax-answer', role: 'status' });
    const paint = () => { const t = terms(); render(sold, saleAnswer(prop, m, t)); render(refinanced, refinanceAnswer(prop, m, t)); };
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Sell or refinance', className: 'exit-modal', opener,
      body: [
        el('div', { class: 'desc-grid desc-grid--two' }, [field('At the end of', year), field(cap.label, cap.input)]),
        tabs,
        panel('sell', true, [el('div', { class: 'desc-grid desc-grid--two' }, [field(selling.label, selling.input)]), sold]),
        panel('refi', false, [el('div', { class: 'desc-grid desc-grid--two' }, loan.map((i) => field(i.label, i.input))), refinanced]),
        el('p', { class: 'view-note', text: 'Before tax, and without any fee for paying a loan off early. The IRR at the top of the page is a different sum: it counts growth each year and never sells. No KPI or verdict changes.' }),
      ],
      footer: [cancelButton(), save],
    });
    window.House.segmented(tabs);
    paint();
    [year, ...inputs.map((i) => i.input)].forEach((i) => i.addEventListener('input', paint));
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const next = terms();
      d.close();
      if (Object.keys(next).every((k) => next[k] === now[k])) return;
      // Only what differs is kept, so the rest follows the buying criteria.
      const own = Object.fromEntries(Object.entries(next).filter(([k, v]) => Math.abs(v - usual[k]) > 1e-9));
      if (Object.keys(own).length) prop.exit = own; else delete prop.exit;
      if (onEdit()) toast('Sell or refinance saved.');   // a refused save says so itself
    });
  });
}
