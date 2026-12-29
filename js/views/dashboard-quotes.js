// views/dashboard-quotes.js — the Loan quotes dialog, opened from Lender view: up to
// four lenders' terms beside the deal's own Loan 1 (js/quotes.js), and what the deal
// does on each. A dialog, so the dashboard gains nothing and stays on one screen
// (S11). Nothing is stored until Save or Use this loan, each one undo step.

import { el, houseDialog, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { meets } from '../criteria.js';
import { MAX_QUOTES, quotesOf, loanToday, sameTerms, onQuote, quoteFigures, bestOf } from '../quotes.js';
import { exactInput } from './criteria-form.js';

// [key, label, kind, blank when 0, how the deal's own shows]
const TERMS = [
  ['ltv', 'Loan to value %', 'pct', false, fmt.percent2],
  ['rate', 'Interest rate %', 'pct', false, fmt.percent2],
  ['termYears', 'Amortization, years', 'num', false, String],
  ['maturityYears', 'Maturity, years', 'num', true, (v) => (v ? String(v) : '—')],
  ['type', 'Type'],
  ['points', 'Lender points %', 'pct', true, (v) => (v ? fmt.percent2(v) : '—')],
  ['fees', 'Lender fees $', 'money', true, (v) => (v ? fmt.money(v) : '—')],
];
// [key, label, format, which way is better, decimals it is shown to]
const FIGURES = [
  ['amount', 'Loan amount', fmt.money],
  ['payment', 'Payment a month', fmt.money],
  ['dscr', 'DSCR', fmt.ratio, 'up', 2],
  ['cash', 'Cash needed in all', fmt.money, 'down', 0],
  ['cashOnCash', 'Cash on cash', fmt.percent2, 'up', 4],
  ['cost', 'Rate with costs', fmt.percent2, 'down', 4],
  ['balloon', 'Owed at maturity', fmt.money],
];

/** One quote's boxes, and value(): the quote as typed. */
function quoteColumn(start, isNew) {
  const lender = el('input', { class: 'dash-input', type: 'text', autocomplete: 'off', placeholder: 'Lender' });
  lender.value = start.lender;
  const type = el('select', { class: 'dash-input' }, ['CONV', 'IO'].map((t) => el('option', { value: t, text: t, selected: t === start.type ? true : null })));
  const boxes = Object.fromEntries(TERMS.filter(([key]) => key !== 'type').map(([key, , kind, blank]) => {
    const box = exactInput(kind, start[key], blank);
    box.input.className = 'dash-input';
    return [key, box];
  }));
  boxes.type = { input: type, value: () => type.value };
  const value = () => ({ lender: lender.value.trim(), ...Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, b.value()])) });
  const first = JSON.stringify(value());
  return { lender, boxes, value, untouched: () => isNew && JSON.stringify(value()) === first, cells: {}, use: el('div') };
}

export const quotesLabel = (prop) => { const n = quotesOf(prop).length; return n ? `Loan quotes (${n})` : 'Compare loan quotes'; };

export function openQuotes({ prop, onEdit, redraw, opener }) {
  const today = loanToday(prop), saved = quotesOf(prop);
  const fresh = () => quoteColumn({ ...today, lender: '' }, true);
  const columns = saved.length ? saved.map((q) => quoteColumn(q, false)) : [fresh()];
  const own = { cells: {} };
  const host = el('div', { class: 'table-wrap' });
  const add = el('button', { class: 'btn quotes-add', type: 'button', text: '+ Add a quote' });
  const save = primaryButton('Save');
  const typed = () => columns.filter((c) => !c.untouched()).map((c) => c.value());

  function paint() {
    const all = [[own, today], ...columns.map((c) => [c, c.value()])], figures = all.map(([, q]) => quoteFigures(prop, q));
    FIGURES.forEach(([key, , show, better, digits]) => {
      const values = figures.map((f) => f[key]);
      // On a loss, more cash in makes the share lost smaller, which is not better.
      const best = !better || (key === 'cashOnCash' && values.some((v) => v < 0)) ? [] : bestOf(values, better, digits);
      all.forEach(([column], i) => {
        const cell = column.cells[key], low = key === 'dscr' && meets({ dscr: values[i] }, 'dscr') === false;
        cell.textContent = show(values[i]);
        cell.className = 'num' + (best[i] ? ' cell--best' : low || values[i] < 0 ? ' neg' : '');
      });
    });
    columns.forEach((c, i) => {
      const inUse = sameTerms(c.value(), today);
      c.use.replaceChildren(inUse ? el('span', { class: 'quotes-used', text: 'Same as Loan 1' })
        : el('button', { class: 'btn', type: 'button', 'aria-label': `Use ${c.lender.value.trim() || `quote ${i + 1}`} as Loan 1`, text: 'Use this loan', onclick: () => use(c) }));
    });
  }

  function draw() {
    const row = (label, ownText, cell) => el('tr', {}, [el('th', { scope: 'row', text: label }), el('td', { class: 'num', text: ownText }), ...columns.map(cell)]);
    const boxed = (key, label) => (c, i) => { const { input } = c.boxes[key]; input.setAttribute('aria-label', `Quote ${i + 1} ${label}`); return el('td', {}, input); };
    const head = columns.map((c, i) => {
      c.lender.setAttribute('aria-label', `Quote ${i + 1} lender name`);
      const remove = el('button', { class: 'btn btn-icon', type: 'button', 'aria-label': `Remove quote ${i + 1}`, title: 'Remove', onclick: () => { columns.splice(i, 1); draw(); add.focus(); } }, [window.House.icon('x')]);
      return el('th', { scope: 'col' }, el('div', { class: 'quotes-head' }, [c.lender, remove]));
    });
    const figureCell = (column, key) => { column.cells[key] = el('td', { class: 'num' }); return column.cells[key]; };
    host.replaceChildren(el('table', { class: 'table compare-table compare-table--cols quotes-table' }, [
      el('thead', {}, el('tr', {}, [el('th', { scope: 'col', text: '' }), el('th', { scope: 'col', class: 'num', text: 'Loan 1 today' }), ...head])),
      el('tbody', {}, [
        ...TERMS.map(([key, label, , , show]) => row(label, show ? show(today[key]) : today[key], boxed(key, label))),
        ...FIGURES.map(([key, label], i) => el('tr', { class: i ? null : 'quotes-first' }, [el('th', { scope: 'row', text: label }), figureCell(own, key), ...columns.map((c) => figureCell(c, key))])),
        columns.length ? el('tr', {}, [el('th', { scope: 'row', text: '' }), el('td'), ...columns.map((c) => el('td', { class: 'quotes-use' }, c.use))]) : null,
      ].filter(Boolean)),
    ]));
    add.disabled = columns.length >= MAX_QUOTES;
    add.title = add.disabled ? `Up to ${MAX_QUOTES} quotes` : '';
    paint();
  }

  // Keep `quotes` (none: the key goes) and, with `loan`, make that one Loan 1.
  function keep(quotes, loan) {
    if (quotes.length) prop.quotes = quotes; else delete prop.quotes;
    if (loan) Object.assign(prop, onQuote(prop, loan));
    return onEdit();   // a refused save says so itself, and redraws the page as it was
  }
  async function use(c) {
    const loan = c.value(), quotes = columns.filter((x) => x === c || !x.untouched()).map((x) => x.value());
    d.close();
    await d.done;
    if (!keep(quotes, loan)) return;
    redraw();   // the card's loan boxes hold the old terms
    const again = document.querySelector('button[aria-label="Lender view"]');
    if (again) again.focus();
    toast(`${loan.lender || 'The quote'} is now Loan 1. Undo brings the old loan back.`);
  }

  const lump = Number(prop.offer.fees) > 0;
  const d = houseDialog({
    title: 'Loan quotes', className: 'quotes-modal', opener,
    body: [
      el('div', { class: 'quotes-top' }, [el('p', { text: 'Type what each lender offers. A new quote starts from Loan 1. Green is the best in its row.' }), add]),
      host,
      compute(prop).debtKnown ? null : el('p', { class: 'view-note', text: "One of the deal's own loans is missing its type or years, so what needs its payment is blank." }),
      el('p', { class: 'view-note', text: 'Rate with costs counts the points and lender fees, spread over 5 years or until the loan comes due if that is sooner. Using a quote replaces Loan 1 and the lender points and lender fees in Cash to close.'
        + (lump ? ` The ${fmt.money(Number(prop.offer.fees))} typed as Fees stays in every column, so take out any lender costs it includes.` : '') }),
    ],
    footer: [cancelButton(), save],
  });
  draw();
  host.addEventListener('input', paint);
  add.addEventListener('click', () => { const c = fresh(); columns.push(c); draw(); c.lender.focus(); });
  viewOnlyOffline(d);
  save.addEventListener('click', () => {
    const next = typed();
    d.close();
    if (JSON.stringify(next.map((q) => Object.entries(q).sort())) === JSON.stringify(saved.map((q) => Object.entries(q).sort()))) return;
    if (keep(next)) toast('Loan quotes saved.');
  });
}
