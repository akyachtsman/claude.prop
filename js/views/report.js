// views/report.js — a deal's report (#/report/<id>), from the Progress card's Report
// button: what goes in, then the page itself (js/report.js), to print or save as a
// PDF. Reading and printing only: nothing here is stored or sent.

import { el, render, scrollWrap } from '../dom.js';
import { buildReport, partsFor } from '../report.js';

const cellClass = (i, words, text) => [i >= words ? 'num' : '', i >= words && text.startsWith('-') ? 'neg' : ''].filter(Boolean).join(' ') || null;

function reportTable({ heads, words, rows }, label) {
  return scrollWrap('table-wrap', el('table', { class: 'table report-table', 'aria-label': label }, [
    el('thead', {}, el('tr', {}, heads.map((h, i) => el(h ? 'th' : 'td', { scope: h ? 'col' : null, class: i >= words ? 'num' : null, text: h })))),
    el('tbody', {}, rows.map(({ cells, total }) => el('tr', { class: total ? 'report-total' : null }, cells.map((text, i) => el('td', { class: cellClass(i, words, text), text }))))),
  ]));
}

/** The report as a page. Draws only what buildReport() returned. */
export function reportSheet(r) {
  const photo = r.photo ? el('img', { class: 'report-photo', src: r.photo, alt: `Photo of ${r.title}`, referrerpolicy: 'no-referrer' }) : null;
  if (photo) photo.addEventListener('error', () => photo.remove());   // a dead link leaves no hole
  return el('article', { class: 'report', 'aria-label': 'Deal report' }, [
    el('header', { class: 'report-head' }, [
      el('div', {}, [el('h1', { text: r.title }), r.place ? el('p', { text: r.place }) : null, el('p', { class: 'report-date', text: `Deal report, ${r.asOf}` })]),
      photo,
    ]),
    ...r.sections.map((s) => el('section', { class: `report-section report-section--${s.key}` }, [
      el('h2', { text: s.heading }),
      s.facts.length ? el('dl', { class: 'report-facts' }, s.facts.map(([label, value]) => el('div', {}, [el('dt', { text: label }), el('dd', { text: value })]))) : null,
      s.table ? reportTable(s.table, s.heading) : null,
      ...s.notes.map((text) => el('p', { class: 'report-note', text })),
    ])),
    el('p', { class: 'report-note report-end', text: "Estimates from the buyer's own figures. Not an appraisal, an offer, or financial advice." }),
  ]);
}

// The browser names the PDF after the page's title.
function printReport(r) {
  const was = document.title;
  document.title = `${r.title} - Deal report`;
  window.addEventListener('afterprint', () => { document.title = was; }, { once: true });
  window.print();
}

/** ctx: { property, picks, back } — `picks` is changed in place, so a redraw of the
 *  same page keeps what was unticked. */
export function renderReport(container, { property, picks, back }) {
  const host = el('div', {});
  let shown;
  const draw = () => { shown = buildReport(property, picks); render(host, [reportSheet(shown)]); };
  const parts = partsFor(property);
  const tick = ({ key, label }) => {
    const box = el('input', { type: 'checkbox', class: 'checkbox', checked: picks[key] ? true : null });
    box.addEventListener('change', () => { picks[key] = box.checked; draw(); });
    return el('label', { class: 'report-pick' }, [box, el('span', { text: label })]);
  };
  const group = (legend, list) => (list.length ? el('fieldset', { class: 'report-picks' }, [el('legend', { text: legend }), ...list.map(tick)]) : null);
  render(container, [
    el('div', { class: 'report-controls' }, [
      el('button', { class: 'link-action view-back', type: 'button', text: '← Back to the deal', onclick: back }),
      el('div', { class: 'card' }, [
        group('What goes in', parts.filter((x) => !x.own)),
        group('Your own view, left out unless you tick it', parts.filter((x) => x.own)),
        el('button', { class: 'btn btn-primary', type: 'button', text: 'Print or save as PDF', onclick: () => printReport(shown) }),
      ]),
    ]),
    host,
  ]);
  draw();
}
