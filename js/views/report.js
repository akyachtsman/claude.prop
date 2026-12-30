// views/report.js — a deal's report (#/report/<id>), from the Progress card's Report
// button: what goes in, then the page itself (js/report.js), to print or save as a
// PDF, or to share as a link (js/views/share.js). Nothing leaves without that button.

import { OPENS, el, render } from '../dom.js';
import { buildReport, forLink, partsFor } from '../report.js';
import { printReport, reportSheet } from './report-sheet.js';
import { openShare } from './share.js';

/** ctx: { property, picks, back, shares } — `shares` is null without an account. `picks` is changed in place, so a redraw of the
 *  same page keeps what was unticked. */
export function renderReport(container, { property, picks, back, shares }) {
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
        el('div', { class: 'report-acts' }, [
          el('button', { class: 'btn btn-primary', type: 'button', text: 'Print or save as PDF', onclick: (e) => printReport(shown, e.currentTarget) }),
          shares ? el('button', { class: 'btn', type: 'button', ...OPENS, text: 'Share a link', onclick: (e) => openShare(e.currentTarget, {
            shares, dealId: property.id, report: forLink(shown, property), otherPhoto: forLink(shown, property).photo !== shown.photo, own: parts.filter((x) => x.own && picks[x.key]).map((x) => x.label) }) }) : null,
        ]),
      ]),
    ]),
    host,
  ]);
  draw();
}
