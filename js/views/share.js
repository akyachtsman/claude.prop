// views/share.js — a report behind a link. The owner's side: the Share a link dialog
// on the report's page, to make, copy and switch off links. The other side: the page
// a link opens (#/shared/<token>), with no sign-in. A link holds the report as it was
// when it was made (js/report.js), never the deal, and ends after 30 days.

import { live, showWindow } from '../live.js';
import { el, render, primaryButton, cancelButton, toast, viewOnlyOffline, busy, within, NO_ANSWER } from '../dom.js';
import * as fmt from '../format.js';
import { readReport } from '../report.js';
import { printReport, reportSheet } from './report-sheet.js';

const addressOf = (token) => `${location.origin}${location.pathname}#/shared/${token}`;

async function copy(address, input) {
  try { await navigator.clipboard.writeText(address); toast('Link copied.'); }
  catch (e) { input.focus(); input.select(); toast("Couldn't copy it. The link is selected, so you can copy it yourself.", { error: true }); }
}

/** ctx: { shares, dealId, now, renew } — `now()` is { report, own, otherPhoto }: the report as it would be
 *  shared, the parts of the person's own view ticked in it, so they are told before it leaves, and
 *  whether its photo is a file of theirs, which a link does not carry. `renew()` reads the deal again first. */
export function openShare(opener, ctx) {
  const links = el('ul', { class: 'share-links' }), told = el('div');
  const status = el('p', { class: 'view-note', role: 'status', text: 'Looking for links…' });
  const make = primaryButton('Make a link');
  let own, unsure = 0;   // unsure: when a link was asked for and no answer came, so it may be there
  function tell() {
    const { report, own: parts, otherPhoto } = ctx.now();
    own = parts.join(', ');
    render(told, [
      own ? el('p', { class: 'neg', text: `Your own view is ticked, so it will be in the link: ${own}.` }) : null,
      otherPhoto ? el('p', { class: 'view-note', text: `The photo is a file kept in your account, so the link ${report.photo ? 'shows the first of your photo links instead' : 'leaves it out'}.` }) : null,
    ]);
  }
  tell();
  const d = showWindow('share', opener, () => ({
    title: 'Share a link', className: 'share-modal',
    body: [
      el('p', { text: 'Anyone with the link sees this report without signing in, as it is right now. Later changes to the deal do not show. The link stops after 30 days, or when you switch it off.' }),
      told, links, status,
    ],
    footer: [cancelButton('Done'), make],
  }), null, (next) => { ctx = next; tell(); });
  const say = (text) => { status.textContent = text; status.hidden = !text; };
  const item = (token) => links.querySelector(`[data-token="${CSS.escape(token)}"]`);
  // The links there are now, newest first: ones made or switched off on another device come and go here.
  let shown = null;
  function draw(all) {
    shown = all;
    [...links.children].forEach((li) => { if (!all.some((l) => l.token === li.dataset.token)) li.remove(); });
    all.forEach((link, i) => { const li = item(link.token) || row(link); if (links.children[i] !== li) links.insertBefore(li, links.children[i] || null); });
    say(all.length ? '' : 'No links yet.');
  }
  const load = () => ctx.shares.list(ctx.dealId);
  let fresh = null;
  live(d.box, () => [read], () => { if (fresh) draw(fresh); });
  async function read() {
    const before = shown;
    fresh = await load();
    if (before !== shown) return read();   // one was made or switched off here meanwhile
    return JSON.stringify(fresh) !== JSON.stringify(shown);
  }
  function row(link) {
    const address = addressOf(link.token), made = fmt.shortDate(link.created_at), until = fmt.shortDate(link.expires_at);
    const ended = Date.parse(link.expires_at) <= Date.now();   // it opens nothing now, but the report is still kept until removed
    const input = el('input', { class: 'input', type: 'text', readonly: true, value: address, 'aria-label': `Link made ${made}` });
    const off = el('button', { class: 'btn', type: 'button', text: ended ? 'Remove' : 'Switch off', 'aria-label': ended ? `Remove the link made ${made}` : null });
    off.addEventListener('click', async () => {
      window.House.message(off, '');
      const done = busy(off, ended ? 'Removing…' : 'Switching off…', {
        why: ended ? NO_ANSWER : 'No answer came, so the link may still work. Try again.', after: off.closest('.share-row'),
      });
      try { await ctx.shares.remove(link.token); draw(shown.filter((l) => l.token !== link.token)); toast(ended ? 'Link removed.' : 'Link switched off.'); make.focus(); }
      catch (e) {
        done();
        window.House.message(off, ended ? "Couldn't remove it. Try again." : "Couldn't switch it off, so the link still works. Try again.", { after: off.closest('.share-row') });
        off.focus();
      }
    });
    return el('li', { 'data-token': link.token }, [
      el('span', { text: `Made ${made}, ${ended ? 'ended' : 'works until'} ${until}` }),
      el('div', { class: 'share-row' }, ended ? [off] : [input, el('button', { class: 'btn', type: 'button', text: 'Copy', onclick: () => copy(address, input) }), off]),
    ]);
  }
  make.addEventListener('click', async () => {
    window.House.message(make, '');
    d.setBusy(true);   // and not for longer than the button is
    const said = (text) => window.House.message(make, text, { after: status }), asked = Date.now();
    const done = busy(make, 'Making…', {
      why: 'No answer came. Press Make a link again: if it was made after all, it shows here and no other is made.',
      after: status, onLimit: () => { unsure = asked; d.setBusy(false); },
    });
    let link = null, words = 'Link made.', trouble = '';
    try {
      const all = unsure ? await load() : [], extra = all.find((l) => Date.parse(l.created_at) > unsure - 60 * 1000 && !(shown || []).some((had) => had.token === l.token));
      const changed = !extra && await ctx.renew(), were = own;
      if (extra) { link = extra; words = 'That link was made already. Here it is.'; draw(all); }
      else {
        tell();
        // More of the person's own view than they were told of: they say yes to that first.
        if (own !== were) trouble = 'The deal has changed, and so has what the link would show. Read it above, then make the link again.';
        else {
          link = await ctx.shares.create(ctx.dealId, ctx.now().report);
          draw([link, ...(shown || []).filter((l) => l.token !== link.token)]);
          if (changed) words = 'Link made, with the newest figures: the deal had changed since you opened this.';
        }
      }
      unsure = 0;
    } catch (e) { unsure = unsure || asked; trouble = "Couldn't make the link. Check your connection and try again."; }
    d.setBusy(false);
    done();
    if (trouble) said(trouble);
    const input = link && item(link.token).querySelector('.input');
    if (input) { input.focus(); input.select(); toast(words); } else make.focus();
  });
  within(load(), () => say('No answer came yet. Close this and try again.'))
    .then((all) => { if (!shown) draw(all); })
    .catch(() => { if (!shown) say("Couldn't load the links you have made. Close this and try again."); });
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
  const gone = () => say('This link no longer works.', 'It has ended or was switched off. Ask the person who sent it for a new one.');
  if (!report) { gone(); return; }
  const page = el('div', {}, [
    el('div', { class: 'report-controls report-controls--shared' }, [
      el('p', { class: 'view-note', text: `Shared with you. This link works until ${fmt.shortDate(found.until)}.` }),
      el('button', { class: 'btn', type: 'button', text: 'Print or save as PDF', onclick: (e) => printReport(report, e.currentTarget) }),
    ]),
    reportSheet(report),
  ]);
  render(container, [page]);
  // Its figures stay as they were sent; only whether the link still works is asked again.
  live(page, () => [ended], gone);
  async function ended() { return !(await load()); }
}
