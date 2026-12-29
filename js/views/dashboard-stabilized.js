// views/dashboard-stabilized.js — the Income card's Once full button and its
// dialog: today's figures beside the same ones with the building full at market
// rent (js/stabilized.js). A dialog, so the dashboard stays on one screen (S11).
// Nothing is stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline, tableHead } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { marketOf } from '../markets.js';
import { rentPer, stabilized, stabilizedTerms, usualTerms } from '../stabilized.js';
import { exactInput } from './criteria-form.js';
import { cardButton, debtNote, facts, keepOwn, numCell } from './dashboard-dialogs.js';

function table(m, s) {
  const row = (label, now, full, show) => el('tr', {}, [el('th', { scope: 'row', text: label }),
    ...[now, full].map((v) => numCell(v, show))]);
  return el('table', { class: 'table stabilized-table' }, [
    tableHead(['', 'Today', 'Once full']),
    el('tbody', {}, [
      row('Rent a year', m.totalRent, s.rent, fmt.money),
      row('Held empty', null, 0 - s.held, fmt.money),
      row(m.billed > 0 ? 'Expenses you pay' : 'Expenses', m.billed - m.includedExpense, s.billed - m.includedExpense, fmt.money),
      row('NOI', m.noi, s.noi, fmt.money),
      row('DSCR', m.dscr, s.dscr, fmt.ratio),
      row('Cash on cash', m.cashOnCash, s.cashOnCash, fmt.percent2),
    ]),
  ]);
}

function answer(p, m, s) {
  if (s.missing) return [el('p', { class: 'releasing-answer', text: s.missing })];
  const per = rentPer(p), space = per === 'SF' ? `${fmt.integer(s.empty)} SF` : `${s.empty} ${per}${s.empty === 1 ? '' : 's'}`;
  const from = [s.raised > 0 && `${fmt.money(s.raised)} from raising rents`, s.filled > 0 && `${fmt.money(s.filled)} from ${space} now empty`].filter(Boolean);
  return [
    el('p', { class: 'releasing-answer', text: from.length ? `${fmt.money(s.raised + s.filled)} more rent a year: ${from.join(' and ')}.` : 'It is full at market rent already.' }),
    s.inTotal ? el('p', { class: 'view-note', text: 'The tenants listed do not match the rented units one for one, so their rent is compared with the market in total. A high rent can hide a low one.' }) : null,
    facts([
      ['Income on everything put in', fmt.percent2(s.onCost), `${fmt.money(s.noi)} of NOI on ${fmt.money(s.cost)}.`],
      ['Worth once full', fmt.money(s.value), s.value === null ? 'Type the market CAP to see it.' : `${fmt.money(Math.abs(s.gain))} ${s.gain < 0 ? 'less' : 'more'} than you put in.`],
    ]),
    scrollWrap('table-wrap', table(m, s)), debtNote(m),
  ];
}

export function stabilizedButton({ prop, onEdit }) {
  return cardButton('Once full', 'Once full', (opener) => {
    const m = compute(prop), usual = usualTerms(prop), now = stabilizedTerms(prop), market = marketOf(prop);
    const inputs = [
      ['rent', `Market rent, $ a month per ${rentPer(prop)}`, 'num'], ['vacancy', 'Held empty %', 'pct'],
      ['cap', 'Market CAP %', 'pct'], ['spend', 'More to spend to fill it $', 'money'],
    ].map(([key, label, kind]) => ({ key, label, ...exactInput(kind, now[key], key !== 'vacancy') }));
    const terms = () => Object.fromEntries(inputs.map((i) => [i.key, i.value()]));
    const said = el('div', { class: 'aftertax-answer', role: 'status' });
    const paint = () => render(said, answer(prop, m, stabilized(prop, m, terms())));
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Once full', className: 'stabilized-modal', opener,
      body: [
        el('p', { text: market ? `Starts from ${market.name}. A number you change here is kept for this deal only.` : 'Choose a market in Details and these fill in.' }),
        el('div', { class: 'desc-grid desc-grid--four' }, inputs.map((i) => field(i.label, i.input))),
        said,
        el('p', { class: 'view-note', text: 'Rent already above the market stays as it is, and expenses stay as today. What tenants pay back falls with the share held empty. None of this is in CAP, DSCR, IRR or the verdict.' }),
      ],
      footer: [cancelButton(), save],
    });
    paint();
    inputs.forEach((i) => i.input.addEventListener('input', paint));
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const next = terms();
      d.close();
      if (inputs.every((i) => next[i.key] === now[i.key])) return;
      keepOwn(prop, 'stabilized', next, usual);
      if (onEdit()) toast('Once full saved.');   // a refused save says so itself
    });
  });
}
