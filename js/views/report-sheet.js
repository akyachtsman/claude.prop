// views/report-sheet.js — a deal's report drawn as a sheet of paper, and printing it:
// the same for the person who made it (report.js) and one who opened its link (share.js).

import { el, scrollWrap, busy } from '../dom.js';
import { showPhoto } from '../filestore.js';

const cellClass = (i, words, text) => [i >= words ? 'num' : '', i >= words && text.startsWith('-') ? 'neg' : ''].filter(Boolean).join(' ') || null;

function reportTable({ heads, words, rows }, label) {
  return scrollWrap('table-wrap', el('table', { class: 'table report-table', 'aria-label': label }, [
    el('thead', {}, el('tr', {}, heads.map((h, i) => el(h ? 'th' : 'td', { scope: h ? 'col' : null, class: i >= words ? 'num' : null, text: h })))),
    el('tbody', {}, rows.map(({ cells, total }) => el('tr', { class: total ? 'report-total' : null }, cells.map((text, i) => el('td', { class: cellClass(i, words, text), text }))))),
  ]));
}

/** The report as a page. Draws only what buildReport() returned. */
export function reportSheet(r) {
  const photo = r.photo ? el('img', { class: 'report-photo', alt: `Photo of ${r.title}`, referrerpolicy: 'no-referrer' }) : null;
  if (photo) { photo.addEventListener('error', () => photo.remove()); showPhoto(photo, r.photo); }   // a dead link leaves no hole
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
let waiting = false;
export async function printReport(r, button) {
  if (waiting) return;
  // An uploaded photo's address is asked for first: wait for it to show, but not for long.
  const photo = document.querySelector('.report-photo');
  if (photo && !photo.naturalWidth) {
    waiting = true;
    const done = busy(button, 'Preparing…', { timed: false });   // 5 seconds at most, then it prints without the photo
    const at = location.hash;
    await new Promise((done) => { ['load', 'error'].forEach((type) => photo.addEventListener(type, done, { once: true })); setTimeout(done, 5000); });
    waiting = false;
    done();
    if (location.hash !== at || !document.querySelector('.report')) return;   // another page is up
  }
  const was = document.title;
  document.title = `${r.title} - Deal report`;
  window.addEventListener('afterprint', () => { document.title = was; }, { once: true });
  window.print();
}
