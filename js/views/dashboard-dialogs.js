// views/dashboard-dialogs.js — what the dashboard cards' dialogs share (the
// button, the named figures) and the lender's view (Offer & Debt Service). Dialogs,
// so the dashboard itself stays on one screen (S11). Each works out its own numbers
// when opened: the press may be what commits an edit, before the page repaints.

import { OPENS, el, primaryButton } from '../dom.js';
import { fillWindow, showWindow } from '../live.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { lenderView } from '../lender.js';
import { criteria, UNKNOWN_DEBT } from '../criteria.js';
import { openQuotes, quotesLabel } from './dashboard-quotes.js';

export const yearsText = (v) => (v === null ? '—' : `${v.toFixed(1)} yr`);

export const facts = (rows) => el('dl', { class: 'dialog-facts' }, rows.map(([label, value, note]) =>
  el('div', {}, [el('dt', { text: label }), el('dd', { text: value }), note ? el('p', { text: note }) : null])));

/** A number in a table, marked when it is below zero. */
export const numCell = (v, show = fmt.money) => el('td', { class: 'num' + (v < 0 ? ' neg' : ''), text: show(v) });

/** Why a table's loan figures are blank, or null when they are not. */
export const debtNote = (m) => (m.debtKnown ? null : el('p', { class: 'view-note', text: UNKNOWN_DEBT }));

/** Keep on the deal, as `prop[key]`, only what differs from the `usual` numbers, so the rest follows them. */
export function keepOwn(prop, key, next, usual) {
  const own = Object.fromEntries(Object.entries(next).filter(([k, v]) => Math.abs(v - usual[k]) > 1e-9));
  if (Object.keys(own).length) prop[key] = own; else delete prop[key];
}

export function cardButton(text, label, open) {
  const btn = el('button', { class: 'photos-btn', type: 'button', ...OPENS, 'aria-label': label, text });
  btn.addEventListener('click', () => open(btn));
  return btn;
}

/** The Offer & Debt Service card's button; its dialog leads on to the loan quotes. */
export function lenderButton({ prop, onEdit, redraw }) {
  const button = cardButton('Lender view', 'Lender view', () => showWindow(`lender ${prop.id}`, button, view));
  const view = (close) => {
    const m = compute(prop), v = lenderView(prop, m, criteria().minDscr);
    const paid = (text) => (m.debtKnown ? text : UNKNOWN_DEBT);
    const room = v.room === null ? '' : v.room >= 0 ? `${fmt.money(v.room)} more than Loan 1 today.` : `${fmt.money(-v.room)} less than Loan 1 today.`;
    const quotes = primaryButton(quotesLabel(prop));
    quotes.addEventListener('click', async () => { await close(); openQuotes({ prop, onEdit, redraw, opener: button }); });
    return {
      title: 'Lender view', className: 'lender-modal',
      body: [facts([
        ['Debt yield', fmt.percent2(v.debtYield), 'NOI ÷ total loans. Many commercial lenders look for 8% to 10%.'],
        ['Loan to value', fmt.percent2(v.ltv), 'Total loans ÷ offer price.'],
        ['DSCR', fmt.ratio(v.dscr), paid(`Against the ${fmt.ratio(v.need)} minimum in your criteria.`)],
        [`Largest loan at ${fmt.ratio(v.need)} DSCR`, fmt.money(v.maxLoan), paid(`On Loan 1's rate and amortization. ${room}`.trim())],
        ...(v.due.length
          ? v.due.map((d) => [`Loan ${d.loan} balance when due`, fmt.money(d.balance), `Due in ${d.years} years, before it is paid off.`])
          : [['Balance when due', '—', 'No loan comes due before it is paid off. Enter a maturity to see it.']]),
      ])],
      footer: [quotes],
    };
  };
  fillWindow(`lender ${prop.id}`, button, view);
  return button;
}
