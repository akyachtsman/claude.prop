// views/compare.js — compare saved properties two ways:
//   • Table  — one row per property, every metric across the top (spreadsheet
//     style, best value per column highlighted).
//   • Side by side — each property a column, every metric a row.
// Both share the property picker; best/worst is direction-aware, no-data neutral.

import { el, render, scrollWrap, download } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { verdict } from '../criteria.js';
import { mostToPay } from '../most.js';
import { stageOf } from '../property.js';
import { toCsv } from '../csv.js';
import { KPIS } from '../kpis.js';
import { CHECK_COLUMNS } from '../checks.js';
import { verdictPill } from './verdict-pill.js';

// The columns of both layouts: [label, selector(m, p), formatter, direction].
// The price and loan terms lead (context only, no winner), then every KPI with a direction, in
// the KPI strip's order (js/kpis.js), then the deal checks (js/checks.js).
// Direction drives best/worst (up = higher is better; down = lower is better;
// null = neutral).
export const METRICS = [
  ['Asking', (m, p) => p.info.askingPrice, fmt.money, null],
  ['Offer', (m, p) => p.offer.offerPrice, fmt.money, null],
  ['Most you can pay', (m, p) => mostToPay(p).price, fmt.money, null],
  ['Loan to value', (m, p) => p.loans.reduce((s, l) => s + (Number(l.ltv) || 0), 0), fmt.percent2, null],
  ['Loan 1 rate', (m, p) => (p.loans[0] ? Number(p.loans[0].rate) : null), fmt.percent2, null],
  ...KPIS.filter((k) => k.better).map((k) => [k.label, (m) => m[k.key], k.format, k.better]),
  ...CHECK_COLUMNS,
];

// True when a metric value has no data ("—"): null, undefined, NaN, ±Infinity,
// or anything that is not a number at all.
const fnum = (v) => !Number.isFinite(v);

// Best/worst value for a set given a direction; null when it can't be decided.
function extremes(vals, dir) {
  if (!dir) return { best: null, worst: null };
  const finite = vals.filter((v) => !fnum(v));
  if (finite.length < 2) return { best: null, worst: null };
  let best = dir === 'up' ? Math.max(...finite) : Math.min(...finite);
  let worst = dir === 'up' ? Math.min(...finite) : Math.max(...finite);
  if (best === worst) return { best: null, worst: null };   // all equal → neutral
  return { best, worst };
}

// Best/worst of every metric over a set of { p, m } rows, in METRICS order.
export function bestWorst(rows) {
  return METRICS.map(([, sel, , dir]) => extremes(rows.map(({ m, p }) => sel(m, p)), dir));
}

// One metric's <td>: "—" for no data, else the formatted value, marked best or
// worst against `ext` (from extremes); with no `ext` it stays plain.
function metricCell(v, f, ext) {
  if (fnum(v)) return el('td', { class: 'num', text: '—' });
  const mark = !ext ? '' : v === ext.best ? ' cell--best' : v === ext.worst ? ' cell--worst' : '';
  return el('td', { class: 'num' + mark, text: f(v) });
}

// A row's metric cells, in METRICS order. `bw` comes from bestWorst; null (an
// excluded row) leaves every cell plain.
export function metricCells(p, m, bw) {
  return METRICS.map(([, sel, f], ci) => metricCell(sel(m, p), f, bw && bw[ci]));
}

// compute(p) once per property object for the life of a view: sorting,
// toggling and switching layouts redraw the table but never change a deal.
export function metricsCache() {
  const memo = new WeakMap();
  return (p) => { let m = memo.get(p); if (!m) memo.set(p, (m = compute(p))); return m; };
}

// A row's name, the button that opens the deal (design.md §6).
export function prospect(p, open, openClass = '') {
  return el('button', { class: 'row-open' + (openClass ? ' ' + openClass : ''), type: 'button', onclick: () => open(p.id), text: p.name || 'Untitled' });
}

// The verdict column, after the name; blank when `m` is null (an excluded row).
export const verdictHeader = () => el('th', { scope: 'col', class: 'compare-verdict-col', text: 'Verdict' });
export const verdictCell = (m) => el('td', { class: 'compare-verdict-col' }, m ? verdictAndReason(m) : []);
// The verdict, then each number it misses on a line of its own.
const verdictAndReason = (m) => [verdictPill(m), ...verdict(m).reason.split(' · ').filter(Boolean).map((text) => el('p', { class: 'compare-reason', text }))];

// The house sortable header (design.md §6): a native .th-sort button inside the
// <th>, which carries aria-sort; House.sortable adds the " ▲" / " ▼" mark and
// fires "house:sort". data-key names what the column sorts by: 'name' or a
// METRICS index.
export function sortHeader(key, label, isNum, sortKey, sortDir) {
  const active = sortKey === key;
  const th = el('th', { scope: 'col', class: isNum ? 'num' : null, dataset: { key: String(key) } }, [
    el('button', { class: 'th-sort', type: 'button', text: label }),
  ]);
  if (active) th.setAttribute('aria-sort', sortDir === 'asc' ? 'ascending' : 'descending');
  return th;
}

// The table keeps its own row order (data-sort="manual": the excluded rows sit
// below their divider, outside the sort), so a header press re-renders through
// onSort(key, dir), which returns the new table; focus moves to the same header
// there, so a keyboard user stays where they pressed.
export function bindSort(table, onSort) {
  table.dataset.sort = 'manual';
  table.addEventListener('house:sort', (e) => {
    const k = table.tHead.rows[0].cells[e.detail.column].dataset.key;
    const next = onSort(k === 'name' ? 'name' : Number(k), e.detail.dir);
    const btn = next && next.querySelector(`thead th[data-key="${k}"] .th-sort`);
    if (btn) btn.focus();
  });
  window.House.sortable(table);
}

// Sorts { p, m } rows by a key from sortHeader, with the house comparator:
// blanks ("—") last in both directions, names in natural order.
export function sortRows(rows, sortKey, sortDir) {
  if (sortKey === null) return rows;
  const keyOf = sortKey === 'name'
    ? ({ p }) => p.name || ''
    : ({ p, m }) => { const v = METRICS[sortKey][1](m, p); return fnum(v) ? null : v; };
  return rows.slice().sort((a, b) => window.House.compare(keyOf(a), keyOf(b), sortDir));
}

// "← Properties": the page's one Back control, top-left of the content (§11).
export function backLink(ctx) {
  return el('button', { class: 'link-action view-back', type: 'button', onclick: () => ctx.goList(), text: '← Properties' });
}

let kept = {};   // what was picked here, kept while the page is drawn again: { layout, sortKey, sortDir, left: ids unchecked }

export function renderCompare(container, ctx) {
  const all = ctx.list();
  if (!ctx.refresh) kept = {};
  if (all.length < 2) {
    const host = el('div');
    render(container, [backLink(ctx), el('h1', { text: 'Compare' }), host]);
    window.House.empty(host, {
      title: 'Nothing to compare yet.',
      text: 'Add at least two properties to line them up side by side.',
      action: { label: '+ Add property', onClick: () => ctx.newProperty(), primary: true },
    });
    return;
  }

  const selected = kept.left ? all.filter((p) => !kept.left.includes(p.id)) : ctx.compareIds && ctx.compareIds.length
    ? all.filter((p) => ctx.compareIds.includes(p.id))
    : all.slice();   // default: line up every saved property
  // layout: 'table' (rows) | 'cols' (side by side). sortKey: 'name' or a METRICS index; null = selection order.
  let { layout = 'table', sortKey = null, sortDir = 'asc' } = kept;

  function toggleSelected(p, checked) {
    const idx = selected.findIndex((s) => s.id === p.id);
    if (checked) { if (idx < 0) selected.push(p); }
    else if (idx >= 0) selected.splice(idx, 1);
    draw();
  }
  // A checkbox for one property — used in front of its own row (Table layout)
  // or in the picker above its column (Side by side). Unchecking drops it out
  // of the comparison; re-checking brings it right back in.
  function pickerCheckbox(p, on) {
    const checkbox = el('input', {
      type: 'checkbox', class: 'checkbox', checked: on ? true : null,
      'aria-label': `Include ${p.name || 'Untitled'} in comparison`,
    });
    checkbox.addEventListener('change', () => toggleSelected(p, checkbox.checked));
    return checkbox;
  }
  const isSelected = (p) => selected.some((s) => s.id === p.id);
  const included = () => all.filter(isSelected);
  const excluded = () => all.filter((p) => !isSelected(p));
  const metricsOf = metricsCache();

  // The layout switch is the house segmented control (§11): two tabs, each
  // showing its own panel. Only the selected panel is drawn.
  const tabs = el('div', { class: 'segmented', role: 'tablist', 'aria-label': 'Comparison layout' }, [
    el('button', { type: 'button', role: 'tab', id: 'compare-tab-table', 'aria-controls': 'compare-panel-table', 'aria-selected': String(layout === 'table'), text: 'Table' }),
    el('button', { type: 'button', role: 'tab', id: 'compare-tab-cols', 'aria-controls': 'compare-panel-cols', 'aria-selected': String(layout === 'cols'), text: 'Side by side' }),
  ]);
  const tablePanel = el('div', { id: 'compare-panel-table', role: 'tabpanel', 'aria-labelledby': 'compare-tab-table', hidden: layout !== 'table' });
  const colsPanel = el('div', { id: 'compare-panel-cols', role: 'tabpanel', 'aria-labelledby': 'compare-tab-cols', hidden: layout !== 'cols' });
  tabs.addEventListener('house:select', (e) => { layout = e.detail.tab.id === 'compare-tab-cols' ? 'cols' : 'table'; draw(); });

  const tableWrap = (table) => scrollWrap('table-wrap compare-wrap', table);

  const keep = () => { kept = { layout, sortKey, sortDir, left: excluded().map((p) => p.id) }; };
  function draw() {
    keep();
    if (layout === 'table') { render(colsPanel, []); drawTable(); }
    else { render(tablePanel, []); drawSideBySide(); }
  }

  // Table: one row per property, metrics across the top; press any header to
  // sort. A checkbox leads every row, checked property or not — unchecking
  // excludes it from the comparison and sorting, and sinks its row below a
  // divider row; the divider only appears once something is excluded.
  function drawTable() {
    const cols = included().map((p) => ({ p, m: metricsOf(p) }));
    const out = excluded();
    // best/worst is computed over the included set only, independent of row order.
    const bw = bestWorst(cols);
    const colCount = METRICS.length + 3;   // checkbox + prospect + verdict + metrics
    const head = el('tr', {}, [
      el('th', { scope: 'col', class: 'compare-check-col', 'aria-label': 'Include in comparison' }),
      sortHeader('name', 'Prospect', false, sortKey, sortDir),
      verdictHeader(),
      ...METRICS.map(([label], i) => sortHeader(i, label, true, sortKey, sortDir)),
    ]);
    head.children[1].classList.add('compare-name-col');
    const includedRows = sortRows(cols, sortKey, sortDir).map(({ p, m }) => el('tr', {}, [
      el('td', { class: 'compare-check-col' }, [pickerCheckbox(p, true)]),
      el('td', { class: 'compare-name-col' }, [prospect(p, ctx.open)]),
      verdictCell(m),
      ...metricCells(p, m, bw),
    ]));
    let excludedRows = [];
    if (out.length) {
      excludedRows = [
        el('tr', { class: 'compare-divider-row' }, [
          el('td', { colspan: String(colCount), text: 'Not included in comparison' }),
        ]),
        ...out.map((p) => el('tr', { class: 'compare-table-row--off' }, [
          el('td', { class: 'compare-check-col' }, [pickerCheckbox(p, false)]),
          el('td', { class: 'compare-name-col' }, [prospect(p, ctx.open)]),
          verdictCell(null),
          ...metricCells(p, metricsOf(p), null),
        ])),
      ];
    }
    const table = el('table', { class: 'table compare-table compare-table--rows compare-table--check' }, [
      el('thead', {}, head), el('tbody', {}, [...includedRows, ...excludedRows]),
    ]);
    render(tablePanel, [tableWrap(table)]);
    bindSort(table, (k, d) => { sortKey = k; sortDir = d; keep(); return drawTable(); });
    return table;
  }

  // Side by side: each property a column, metrics down the rows. Properties are
  // columns here, so the include checkboxes sit in a picker above the table.
  function drawSideBySide() {
    const inc = included(), out = excluded();
    const pickerRow = (p, on) => el('label', { class: 'compare-row' + (on ? '' : ' compare-row--off') }, [
      pickerCheckbox(p, on), el('span', { class: 'compare-row__name', text: p.name || 'Untitled' }),
    ]);
    const picker = el('div', { class: 'compare-picker' }, [
      ...inc.map((p) => pickerRow(p, true)),
      ...(out.length ? [el('div', { class: 'compare-divider', text: 'Not included in comparison' }), ...out.map((p) => pickerRow(p, false))] : []),
    ]);
    const cols = selected.map((p) => ({ p, m: metricsOf(p) }));
    const headRow = el('tr', {}, [el('th', { scope: 'col', text: 'Metric' }),
      ...cols.map(({ p }) => el('th', { scope: 'col', class: 'num', text: p.name || 'Untitled' }))]);
    const verdictRow = el('tr', { class: 'compare-verdict-row' }, [el('th', { scope: 'row', text: 'Verdict' }),
      ...cols.map(({ p, m }) => el('td', { class: 'num' }, verdictAndReason(m)))]);
    const bw = bestWorst(cols);
    const rows = METRICS.map(([label, sel, f], ci) => el('tr', {}, [el('th', { scope: 'row', text: label }),
      ...cols.map(({ m, p }) => metricCell(sel(m, p), f, bw[ci]))]));
    render(colsPanel, [picker, tableWrap(el('table', { class: 'table compare-table compare-table--cols' }, [
      el('thead', {}, headRow), el('tbody', {}, [verdictRow, ...rows]),
    ]))]);
  }

  // The included deals, every metric unrounded, for a spreadsheet.
  const csvBtn = el('button', { class: 'btn', type: 'button', onclick: () => {
    const head = ['Property', 'Address', 'City', 'State', 'Stage', 'Verdict', 'Missed', ...METRICS.map(([label]) => label)];
    const rows = included().map((p) => {
      const m = metricsOf(p);
      return [p.name || 'Untitled', p.info.address, p.info.city, p.info.state, stageOf(p), verdict(m).word, verdict(m).reason, ...METRICS.map(([, sel]) => sel(m, p))];
    });
    download(toCsv([head, ...rows]), 'property-comparison', 'csv', 'text/csv');
  } }, [window.House.icon('download'), el('span', { text: 'Download CSV' })]);

  render(container, [
    backLink(ctx),
    el('h1', { text: 'Compare' }),
    el('div', { class: 'view-controls' }, [tabs, csvBtn]),
    el('p', { class: 'view-note', text: 'Uncheck a property to leave it out of the comparison, and check it back in anytime. Press a column header to sort. The best value for each metric is green and the worst is red; no data stays plain.' }),
    tablePanel, colsPanel,
  ]);
  window.House.segmented(tabs);
  draw();
}
