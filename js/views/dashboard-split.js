// views/dashboard-split.js — Your share with partners, opened from Cash to close and
// shown above it: how the cash and the profit are split, and what you put in, get
// each year and earn (js/split.js). The deal's page has no button for it. Nothing is
// stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, viewOnlyOffline, tableHead } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { splitAnswer, splitDeal, splitTable, splitTerms } from '../split.js';
import { exactInput } from './criteria-form.js';
import { facts } from './dashboard-dialogs.js';

/** The line in Cash to close: what the split comes to. */
export function splitText(p) {
  const s = p.split && splitDeal(p, compute(p));
  return !s ? 'Split the cash, a preferred return and the profit with partners.'
    : s.missing || `You put in ${fmt.money(s.you.cashIn)}. ${s.you.irr === null ? splitAnswer(s) : s.you.irr < 0 ? `You lose ${fmt.percent2(-s.you.irr)} a year.` : `You earn ${fmt.percent2(s.you.irr)} a year.`}`;
}

function answer(s) {
  if (s.missing) return [el('p', { class: 'releasing-answer', text: s.missing })];
  const { you, year, rows } = s, { heads, rows: lines } = splitTable(s), last = rows[year];
  return [
    el('p', { class: 'releasing-answer', text: splitAnswer(s) }),
    facts([
      ['Your cash in', fmt.money(you.cashIn), `Of ${fmt.money(-rows[0].whole)}.${Math.round(you.added) > 0 ? ` You also pay in ${fmt.money(you.added)} in years that lose money.` : ''}`],
      ['Your cash flow in year 1', fmt.money(rows[1].you), year > 1 ? `${fmt.money(last.you)} in year ${year}.` : 'Before the sale.'],
      ['Your part of the sale', fmt.money(you.sale), `Of ${fmt.money(rows[year + 1].whole)} after costs and loans, at the end of year ${year}.`],
      ['Your own return', fmt.percent2(you.irr), `${you.irr === null ? 'No yearly rate to work out.' : 'A year (IRR).'} The whole deal earns ${fmt.percent2(s.whole.irr)}.`],
    ]),
    scrollWrap('table-wrap', el('table', { class: 'table exit-table split-table' }, [
      tableHead(heads),
      el('tbody', {}, lines.map((r) => el('tr', { class: r.total ? 'exit-chosen' : null }, [
        el('th', { scope: 'row', text: r.label }), ...r.cells.map((text) => el('td', { class: 'num' + (text.startsWith('-') ? ' neg' : ''), text })),
      ]))),
    ])),
  ];
}

/** `offer` is the one typed in Cash to close; `saved()` stores the deal. */
export function openSplit({ prop, offer, opener, saved }) {
  const p = { ...prop, offer }, m = compute(p), now = splitTerms(prop);
  // Blank is not 0: a partner can put in nothing, or take none of the profit.
  const number = (key, label) => {
    const box = exactInput('pct', now[key], false, 1);
    return { key, label, input: box.input, value: () => (box.input.value.trim() === '' ? null : box.value()) };
  };
  const boxes = [number('cash', 'Your share of the cash %'), number('pref', 'Preferred return % a year'), number('profit', 'Your share above that %')];
  const profit = boxes[2].input;
  const terms = () => { const t = Object.fromEntries(boxes.map((b) => [b.key, b.value()])); return { ...t, pref: t.pref || 0 }; };
  const out = el('div', { class: 'aftertax-answer', role: 'status' });
  const paint = () => {
    const t = terms();
    profit.placeholder = t.cash === null ? 'Same as cash' : `${fmt.percentInput(t.cash)}, same as cash`;
    render(out, answer(splitDeal(p, m, t)));
  };
  const save = primaryButton('Save');
  const d = houseDialog({
    title: 'Your share with partners', className: 'split-modal', opener,
    body: [
      el('div', { class: 'desc-grid' }, boxes.map((b) => field(b.label, b.input))),
      out,
      el('p', { class: 'view-note', text: 'Each year\'s cash pays the preferred return first, and what a year cannot pay is owed until a later one can. The rest is split. The sale, set in Sell or refinance, returns the cash put in before the last split. Before tax. No KPI or verdict changes.' }),
    ],
    footer: [cancelButton(), save],
  });
  paint();
  boxes.forEach((b) => {
    b.input.addEventListener('input', paint);
    b.input.addEventListener('change', () => { b.input.value = fmt.percentInput(terms()[b.key]); });   // the number counted, whatever was typed
  });
  viewOnlyOffline(d);
  save.addEventListener('click', async () => {
    const next = terms(), same = Object.keys(next).every((k) => next[k] === now[k]);
    if (!same && next.cash === null && !prop.split) { boxes[0].input.focus(); return; }   // the window says what is missing
    d.close();
    await d.done;
    if (same) return;
    if (next.cash === null) delete prop.split; else prop.split = next;   // no share is no partners
    saved();
  });
}
