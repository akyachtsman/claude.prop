// views/proforma.js — the dashboard's Pro-Forma card: the yearly chart and table,
// at a 5- or 10-year horizon.

import { el, render } from '../dom.js';
import * as fmt from '../format.js';
import { UNKNOWN_DEBT } from '../criteria.js';
import { card, tableWrap } from './fields.js';
import { exitButton } from './dashboard-exit.js';

let years = { id: '', horizon: 5 };   // the horizon picked on this deal, kept while its page is drawn again

/** { card, paint(m) }. */
export function proformaCard({ prop, onEdit }) {
  // Horizon is user-selectable (5 default, 10). drawProforma() rebuilds the
  // chart/table/stats into pfBody on each recompute and on slider change; the
  // slider itself stays mounted so it keeps focus/position across edits.
  let horizon = years.id === prop.id ? years.horizon : 5;
  let lastM = null;
  const pfBody = el('div', {});
  const horizonSlider = el('input', {
    type: 'range', min: '5', max: '10', step: '5', value: String(horizon),
    class: 'pf-slider', 'aria-label': 'Pro-forma horizon (years)',
  });
  horizonSlider.addEventListener('input', () => {
    horizon = parseInt(horizonSlider.value, 10) || 5;
    years = { id: prop.id, horizon };
    if (lastM) drawProforma(lastM);
  });
  const box = card('Pro-Forma', 'col-6', [pfBody], { actions: [
    exitButton({ prop, onEdit }),
    el('span', { class: 'pf-head__lbl', text: '5 yr' }), horizonSlider,
    el('span', { class: 'pf-head__lbl', text: '10 yr' }),
  ] });

  function setCell(cell, v) {
    cell.textContent = fmt.money(v);
    cell.classList.toggle('neg', typeof v === 'number' && v < 0);
  }
  function barEl(kind, v, pxPerUnit, title) {
    const h = Math.max(2, Math.round(Math.abs(v) * pxPerUnit));
    // Bar length is magnitude; positive bars sit in the up-lane and negative
    // ones (e.g. a value-add deal that loses money early) drop into the
    // down-lane below the zero line, tinted red so a loss never reads as a gain.
    const b = el('div', { class: `chart__bar chart__bar--${kind}` + (v < 0 ? ' chart__bar--neg' : ''), title });
    b.style.height = h + 'px';
    return b;
  }
  function statRow(label, h, boundary) {
    return el('div', { class: 'pf-stat' + (boundary ? ' pf-stat--boundary' : '') }, [
      el('span', { class: 'pf-stat__label', text: label }),
      el('span', {}, [el('b', { text: fmt.money(h.npv) }), ' NPV']),
      el('span', {}, [el('b', { text: fmt.money(h.totalReturn) }), ' Total return']),
      el('span', {}, [el('b', { text: fmt.percent2(h.irr) }), ' IRR']),
    ]);
  }
  // Rebuild the pro-forma chart/table/stats for the selected horizon (5 or 10).
  function drawProforma(m) {
    lastM = m;
    const H = horizon;
    const pf = m.proforma;
    const hs = H === 10 ? pf.h10 : pf.h5;      // hold-series for the table (equity returned in YR H)
    const boundary = H === 10;                 // show the 5↔10 divider only when zoomed out
    // chart — operating cashflow + appreciation bars, years 1..H, on a shared
    // zero baseline: positives rise above the line, negatives drop below it.
    const op = pf.operating.slice(0, H), ap = pf.apprYear.slice(0, H);
    const H_PX = 70;   // keep in sync with .chart__plot height
    const vals = [...op, ...ap];
    const maxPos = Math.max(1, ...vals.filter((v) => v > 0));
    const maxNeg = Math.max(0, ...vals.filter((v) => v < 0).map((v) => -v));
    const span = maxPos + maxNeg;                       // one px-per-dollar scale, both directions
    const pxPerUnit = H_PX / span;
    const topPx = Math.round((maxPos / span) * H_PX);   // plot height above the zero line
    const botPx = H_PX - topPx;                         // …and below it
    const group = (c, apv, i) => {
      const cfBar = barEl('cf', c, pxPerUnit, `YR ${i + 1} cashflow ${fmt.money(c)}`);
      const apBar = barEl('ap', apv, pxPerUnit, `YR ${i + 1} appreciation ${fmt.money(apv)}`);
      const up = [], down = [];
      if (Number.isFinite(c)) (c >= 0 ? up : down).push(cfBar);
      (apv >= 0 ? up : down).push(apBar);
      // No floating per-year total over the bars — it read as a value for the
      // (taller, adjacent) green appreciation bar. Each bar carries its own
      // value in its tooltip, and the table below lists cashflow, appreciation,
      // and their sum per year.
      return el('div', { class: 'chart__group' + (boundary && i === 4 ? ' chart__group--boundary' : '') }, [
        el('div', { class: 'chart__lane chart__lane--up' }, up),
        el('div', { class: 'chart__lane chart__lane--down' }, down),
      ]);
    };
    const chartPlot = el('div', { class: 'chart__plot', role: 'img', 'aria-label': `${H}-year operating cashflow and appreciation` },
      op.map((c, i) => group(c, ap[i], i)));
    chartPlot.style.setProperty('--pf-top', topPx + 'px');
    chartPlot.style.setProperty('--pf-bot', botPx + 'px');
    const chart = el('div', { class: 'chart' }, [
      chartPlot,
      el('div', { class: 'chart__xlabels' }, op.map((_, i) => el('span', { text: `YR ${i + 1}` }))),
      // One entry per colour actually drawn: a loss-making year is red.
      el('div', { class: 'legend' }, [
        op.some((v) => v >= 0) && el('span', {}, [el('i', { class: 'sw-cf' }), 'Operating cashflow']),
        op.some((v) => v < 0) && el('span', {}, [el('i', { class: 'sw-neg' }), 'Operating loss']),
        el('span', {}, [el('i', { class: 'sw-ap' }), 'Appreciation']),
      ]),
    ]);
    // table — Initial + YR1..YRH; boundary border on the YR5 column when zoomed
    const heads = ['Series', 'Initial', ...Array.from({ length: H }, (_, i) => `YR ${i + 1}`)];
    const bCol = (i) => boundary && i === 6 ? ' cell--boundary' : '';   // header YR5 = index 6
    const row = (label, arr, cls) => el('tr', { class: cls || '' }, [el('td', { text: label }),
      ...arr.map((v, i) => { const c = el('td', { class: 'num' + (boundary && i === 5 ? ' cell--boundary' : '') }); setCell(c, v); return c; })]);
    const table = tableWrap(el('table', { class: 'data-table' }, [
      el('thead', {}, el('tr', {}, heads.map((h, i) => el('th', { scope: 'col', class: (i ? 'num' : '') + bCol(i), text: h })))),
      el('tbody', {}, [row('Cashflow', hs.cashflow), row('Appreciation', hs.appreciation), row('CF + appreciation', hs.combined, 'total')]),
    ]));
    // stats — only when zoomed out, to set the 10-year figures against the
    // 5-year ones; at 5 years the KPI strip already shows them.
    const stats = boundary
      ? el('div', { class: 'pf-stats' }, [statRow('5-year', pf.h5), statRow('10-year', pf.h10, true)])
      : null;
    const note = el('p', { class: 'fineprint', text: (m.debtKnown ? '' : `${UNKNOWN_DEBT} `) + `YR ${H} includes the return of equity (chart shows operating years); this series feeds IRR, NPV, and total return.` });
    render(pfBody, [chart, table, stats, note]);
  }

  return { card: box, paint: drawProforma };
}
