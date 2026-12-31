// views/archive.js — archived properties, shown as rows in a table exactly like
// the Compare "Table" layout (one row per property, every metric across the top,
// best value per column highlighted). The name opens the deal, and the last cell
// holds the row's actions, Restore and Delete permanently (design.md §6).
// Archiving hides a property from the Properties list and Compare without
// deleting it; this is where it lives until restored (an owner exception to
// design.md §7's Archived (N) pop-over, recorded in CLAUDE.md).

import { el, render, dragScroll, busy } from '../dom.js';
import { METRICS, bestWorst, metricCells, metricsCache, prospect, verdictHeader, verdictCell, sortHeader, bindSort, sortRows, backLink } from './compare.js';

let sortKey = null, sortDir = 'asc';   // 'name' or a METRICS index; null = as-listed order. Kept while the page is drawn again

export function renderArchive(container, ctx) {
  if (!ctx.refresh) { sortKey = null; sortDir = 'asc'; }
  const all = ctx.archived();

  if (all.length === 0) {
    const host = el('div');
    render(container, [backLink(ctx), el('h1', { text: 'Archive' }), host]);
    window.House.empty(host, {
      title: 'No archived properties yet.',
      text: 'Archive a property from its card on the Properties list to keep it here without deleting it.',
    });
    return;
  }

  const tableHost = el('div', { class: 'table-wrap compare-wrap' });
  dragScroll(tableHost);

  // The house buttons (design.md §3, §4, §8): a secondary text Restore, then the
  // trash-can Delete permanently, confirmed by app.js.
  function actions(p) {
    const name = p.name || 'property';
    const del = `Delete ${name} permanently`;
    const restore = el('button', { class: 'btn archive-restore', type: 'button', 'data-writes': '', 'aria-label': `Restore ${name}`, title: 'Restore to Properties', onclick: () => ctx.restore(p), text: 'Restore' });
    const remove = el('button', { class: 'btn btn-icon archive-del', type: 'button', 'data-writes': '', 'data-id': p.id, 'aria-label': del, title: del, onclick: (e) => ctx.remove(p, e.currentTarget) }, [window.House.icon('trash')]);
    if (ctx.removing(p.id)) { busy(remove, 'Deleting…'); restore.disabled = true; }   // the table drawn again meanwhile
    return el('div', { class: 'row-actions' }, [restore, remove]);
  }

  const metricsOf = metricsCache();
  function draw() {
    const cols = all.map((p) => ({ p, m: metricsOf(p) }));
    // best/worst over the full set — independent of row order.
    const bw = bestWorst(cols);
    const head = el('tr', {}, [
      sortHeader('name', 'Prospect', false, sortKey, sortDir),
      verdictHeader(),
      ...METRICS.map(([label], i) => sortHeader(i, label, true, sortKey, sortDir)),
      el('th', { scope: 'col', class: 'compare-actions-col', text: 'Actions' }),
    ]);
    head.firstChild.classList.add('compare-name-col');
    const body = sortRows(cols, sortKey, sortDir).map(({ p, m }) => el('tr', {}, [
      el('td', { class: 'compare-name-col' }, [prospect(p, ctx.open, 'archive-name')]),
      verdictCell(m),
      ...metricCells(p, m, bw),
      el('td', { class: 'compare-actions-col' }, [actions(p)]),
    ]));
    const table = el('table', { class: 'table compare-table compare-table--rows archive-table' }, [
      el('thead', {}, head), el('tbody', {}, body),
    ]);
    render(tableHost, [table]);
    bindSort(table, (k, d) => { sortKey = k; sortDir = d; return draw(); });
    return table;
  }

  render(container, [
    backLink(ctx),
    el('h1', { text: 'Archive' }),
    el('p', { class: 'view-note', text: 'Archived properties, laid out like Compare. Press a column header to sort; the best value for each metric is green and the worst is red. Restore returns a deal to Properties; Delete permanently removes it for good.' }),
    tableHost,
  ]);
  draw();
}
