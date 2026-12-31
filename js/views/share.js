// views/share.js — a report behind a link. The owner's side: the Share a link dialog
// on the report's page, to make, copy and switch off links. The other side: the page
// a link opens (#/shared/<token>), with no sign-in. A link holds the report as it was
// when it was made (js/report.js), never the deal, and ends after 30 days.

import { el, render, houseDialog, primaryButton, cancelButton, toast, viewOnlyOffline, busy, within, NO_ANSWER } from '../dom.js';
import * as fmt from '../format.js';
import { readReport } from '../report.js';
import { printReport, reportSheet } from './report-sheet.js';

const addressOf = (token) => `${location.origin}${location.pathname}#/shared/${token}`;

async function copy(address, input) {
  try { await navigator.clipboard.writeText(address); toast('Link copied.'); }
  catch (e) { input.focus(); input.select(); toast("Couldn't copy it. The link is selected, so you can copy it yourself.", { error: true }); }
}

/** ctx: { shares, dealId, report, own } — `own` names the parts of the person's own
 *  view that are ticked, so they are told before it leaves; `otherPhoto` says its photo
 *  is a file of theirs, which a link does not carry. */
export function openShare(opener, { shares, dealId, report, own, otherPhoto }) {
  const links = el('ul', { class: 'share-links' });
  const status = el('p', { class: 'view-note', role: 'status', text: 'Looking for links…' });
  const make = primaryButton('Make a link');
  const d = houseDialog({
    title: 'Share a link', className: 'share-modal', opener,
    body: [
      el('p', { text: 'Anyone with the link sees this report without signing in, as it is right now. Later changes to the deal do not show. The link stops after 30 days, or when you switch it off.' }),
      own.length ? el('p', { class: 'neg', text: `Your own view is ticked, so it will be in the link: ${own.join(', ')}.` }) : null,
      otherPhoto ? el('p', { class: 'view-note', text: `The photo is a file kept in your account, so the link ${report.photo ? 'shows the first of your photo links instead' : 'leaves it out'}.` }) : null,
      links, status,
    ],
    footer: [cancelButton('Done'), make],
  });
  const say = (text) => { status.textContent = text; status.hidden = !text; };
  const count = () => say(links.children.length ? '' : 'No links yet.');
  const add = (link, first) => {
    const address = addressOf(link.token), made = fmt.shortDate(link.created_at), until = fmt.shortDate(link.expires_at);
    const ended = Date.parse(link.expires_at) <= Date.now();   // it opens nothing now, but the report is still kept until removed
    const input = el('input', { class: 'input', type: 'text', readonly: true, value: address, 'aria-label': `Link made ${made}` });
    const off = el('button', { class: 'btn', type: 'button', text: ended ? 'Remove' : 'Switch off', 'aria-label': ended ? `Remove the link made ${made}` : null });
    const item = el('li', {}, [
      el('span', { text: `Made ${made}, ${ended ? 'ended' : 'works until'} ${until}` }),
      el('div', { class: 'share-row' }, ended ? [off] : [input, el('button', { class: 'btn', type: 'button', text: 'Copy', onclick: () => copy(address, input) }), off]),
    ]);
    off.addEventListener('click', async () => {
      window.House.message(off, '');
      const done = busy(off, ended ? 'Removing…' : 'Switching off…', {
        why: ended ? NO_ANSWER : 'No answer came, so the link may still work. Try again.', after: off.closest('.share-row'),
      });
      try { await shares.remove(link.token); item.remove(); count(); toast(ended ? 'Link removed.' : 'Link switched off.'); make.focus(); }
      catch (e) {
        done();
        window.House.message(off, ended ? "Couldn't remove it. Try again." : "Couldn't switch it off, so the link still works. Try again.", { after: off.closest('.share-row') });
        off.focus();
      }
    });
    if (first) links.prepend(item); else links.append(item);
    return input;
  };
  make.addEventListener('click', async () => {
    window.House.message(make, '');
    d.setBusy(true);   // and not for longer than the button is
    const done = busy(make, 'Making…', {
      why: 'No answer came. Before you make another, close this and open it again to see whether it was made.',
      after: status, onLimit: () => d.setBusy(false),
    });
    let input = null;
    try { input = add(await shares.create(dealId, report), true); }
    catch (e) { window.House.message(make, "Couldn't make the link. Check your connection and try again.", { after: status }); }
    d.setBusy(false);
    done();
    if (input) { count(); input.focus(); input.select(); toast('Link made.'); } else make.focus();
  });
  within(shares.list(dealId), () => say('No answer came yet. Close this and try again.'))
    .then((all) => { all.forEach((link) => add(link)); count(); })
    .catch(() => say("Couldn't load the links you have made. Close this and try again."));
  viewOnlyOffline(d);
}

/** The page a link opens. ctx: { load, isCurrent } — load() resolves { report, until }
 *  or null; isCurrent() is false once the visitor has gone elsewhere. */
export async function renderShared(container, ctx) {
  const { load, isCurrent } = ctx;
  const say = (title, words, action) => {
    const host = el('div', {});
    render(container, [host]);
    window.House.empty(host, { title, text: words, action });
  };
  render(container, [el('p', { class: 'view-note', role: 'status', text: 'Opening the report…' })]);
  let found, gaveUp = false;
  const retry = { label: 'Try again', onClick: () => renderShared(container, ctx), primary: true };
  const mute = () => ctx.answered || !isCurrent();   // once any try is answered, the others say nothing
  try { found = await within(load(), () => { gaveUp = true; if (!mute()) say('No answer came.', 'Check your connection and try again.', retry); }); }
  catch (e) {
    // After Try again was offered, a late failure has nothing to add.
    if (!mute() && !gaveUp) say("Couldn't open the report.", 'Check your connection and try again.', retry);
    return;
  }
  if (ctx.answered || !isCurrent()) return;
  ctx.answered = true;
  const report = found && readReport(found.report);
  if (!report) { say('This link no longer works.', 'It has ended or was switched off. Ask the person who sent it for a new one.'); return; }
  render(container, [
    el('div', { class: 'report-controls report-controls--shared' }, [
      el('p', { class: 'view-note', text: `Shared with you. This link works until ${fmt.shortDate(found.until)}.` }),
      el('button', { class: 'btn', type: 'button', text: 'Print or save as PDF', onclick: (e) => printReport(report, e.currentTarget) }),
    ]),
    reportSheet(report),
  ]);
}
