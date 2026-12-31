// views/report.js — a deal's report (#/report/<id>), from the Progress card's Report
// button: what goes in, then the page itself (js/report.js), to print or save as a
// PDF, or to share as a link (js/views/share.js). Nothing leaves without that button.

import { OPENS, el, render, busy, toast } from '../dom.js';
import { fillWindow } from '../live.js';
import { buildReport, forLink, partsFor } from '../report.js';
import { printReport, reportSheet } from './report-sheet.js';
import { openShare } from './share.js';

/** ctx: { property, picks, back, shares, latest } — `shares` is null without an account. `picks` is changed in place, so a redraw of the
 *  same page keeps what was unticked. `latest()` reads the deal again, null once it is gone. */
export function renderReport(container, { property, picks, back, shares, latest }) {
  const host = el('div', {}), picking = el('div', { class: 'report-picking' });
  let shown, parts;
  const draw = () => { shown = buildReport(property, picks); render(host, [reportSheet(shown)]); };
  // What leaves is the deal as it is at the press. Resolves to whether its figures had changed; throws when it cannot be read.
  async function renew() {
    const now = await latest();
    if (!now) throw new Error('The deal is gone');
    property = now;   // even when it reads the same: a link's photo can differ from the one shown
    if (JSON.stringify(buildReport(now, picks)) === JSON.stringify(shown)) return false;
    pick(); draw();
    return true;
  }
  // Without an answer nothing is printed at first: pressing again prints the figures on screen.
  let asIs = false;
  async function print(button) {
    window.House.message(button, '');
    if (!asIs) {
      let late = false;   // given up: whatever this check answers after that prints nothing and says nothing
      const why = "Couldn't check for newer figures. Press again to print these.";
      const done = busy(button, 'Checking the figures…', { why, after: button.closest('.report-acts'), onLimit: () => { late = asIs = true; } });
      let newer, failed = false;
      try { newer = await renew(); } catch (e) { failed = true; }
      if (late || !button.isConnected) return;
      done();
      if (failed) { asIs = true; window.House.message(button, why, { after: button.closest('.report-acts') }); return; }
      if (newer) toast('The deal has changed since you opened this, so the newest figures are printed.');
    }
    asIs = false;
    printReport(shown, button);
  }
  const tick = ({ key, label }) => {
    const box = el('input', { type: 'checkbox', class: 'checkbox', checked: picks[key] ? true : null });
    box.addEventListener('change', () => { picks[key] = box.checked; draw(); });
    return el('label', { class: 'report-pick' }, [box, el('span', { text: label })]);
  };
  const group = (legend, list) => (list.length ? el('fieldset', { class: 'report-picks' }, [el('legend', { text: legend }), ...list.map(tick)]) : null);
  function pick() {
    parts = partsFor(property);
    render(picking, [group('What goes in', parts.filter((x) => !x.own)), group('Your own view, left out unless you tick it', parts.filter((x) => x.own))]);
  }
  // What a link would carry now, and what to say of it.
  const forShare = () => ({ report: forLink(shown, property), otherPhoto: forLink(shown, property).photo !== shown.photo, own: parts.filter((x) => x.own && picks[x.key]).map((x) => x.label) });
  const share = shares ? el('button', { class: 'btn', type: 'button', ...OPENS, text: 'Share a link', onclick: () => openShare(share, sharing) }) : null;
  const sharing = { shares, dealId: property.id, now: forShare, renew };
  render(container, [
    el('div', { class: 'report-controls' }, [
      el('button', { class: 'link-action view-back', type: 'button', text: '← Back to the deal', onclick: back }),
      el('div', { class: 'card' }, [
        picking,
        el('div', { class: 'report-acts' }, [
          el('button', { class: 'btn btn-primary', type: 'button', text: 'Print or save as PDF', onclick: (e) => print(e.currentTarget) }),
          share,
        ]),
      ]),
    ]),
    host,
  ]);
  pick(); draw();
  if (share) fillWindow('share', share, sharing);
}
