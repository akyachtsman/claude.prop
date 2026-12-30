// views/owned-sold.js — the buildings you sold, under Owned: Mark sold on a
// property opens the sale, and the Sold table holds each 1031 exchange to its
// dates (js/exchange.js). Nothing is stored until Save.

import { OPENS, el, render, houseDialog, field, cancelButton, primaryButton, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { commitNumericInput } from '../mathinput.js';
import { ESTIMATE, soldOf, exchangeOf } from '../exchange.js';
import { boughtOn } from '../owned.js';
import { isLate } from '../property.js';
import { prospect } from './compare.js';
import { facts } from './dashboard-dialogs.js';
import { away, tick } from './dashboard-escrow.js';
import { keepNumber } from './fields.js';
import { headWithCalendar } from './home.js';
import { unchanged } from './markets.js';
import { nameOf, numCell, table } from './owned.js';

/** The sale of a building: when, for how much, and its exchange. */
export function openSale(p, opener, ctx) {
  const was = soldOf(p), fresh = !was.on, name = nameOf(p);
  const today = new Date().toLocaleDateString('en-CA');
  const on = el('input', { class: 'input', type: 'date', max: today, value: was.on });
  const money = (v, hint) => keepNumber(el('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: hint, value: v ? fmt.numberField(v) : '' }), true);
  const price = money(was.price, 'e.g. 1,500,000'), costs = money(was.costs, 'e.g. 90,000');
  const exchange = tick(fresh || was.exchange, 'This sale is part of a 1031 exchange', 'The tax waits while the money goes into another building.');
  const named = tick(was.named, 'Replacement named in writing');
  const extended = tick(was.extended, 'Tax return extended');
  const bought = tick(was.bought, 'Replacement bought', 'Ends the clock.');
  const figures = el('div');

  const amount = (input) => Math.max(0, commitNumericInput(input.value, { money: true }).value);
  // A tick counts only while it is shown: a corrected date can take its question away.
  const told = ({ box, node }) => box.checked && !node.hidden && !ticks.hidden;
  const read = () => ({ on: on.value, price: amount(price), costs: amount(costs), exchange: exchange.box.checked,
    named: told(named), extended: told(extended), bought: told(bought) });
  const draw = () => {
    const x = exchangeOf(read());
    clock.hidden = !exchange.box.checked;
    ticks.hidden = fresh && !(x && isLate(x.nameBy));
    extended.node.hidden = !(x && x.taxDay);
    render(figures, facts([
      ['Name it by', x ? fmt.shortDate(x.nameBy) : '—', '45 days after the sale closed.'],
      ['Close on it by', x ? fmt.shortDate(x.closeBy) : '—', !x || !x.taxDay ? '180 days after the sale closed.'
        : `180 days, but only if you extend your tax return. Without that it ends ${fmt.shortDate(x.taxDay)}, when the return is due.`],
      ['Buy for at least', x && x.atLeast ? fmt.money(x.atLeast) : '—', 'To put off all of the tax: the sale price less the selling costs, with all the cash going into it.'],
    ]));
  };
  // What is done is ticked later, from the Sold table, or at once for a sale already past its first date.
  const ticks = el('div', {}, [named.node, extended.node, bought.node]);
  const clock = el('div', { class: 'sale-clock' }, [
    figures,
    ticks,
    el('p', { class: 'view-note', text: `The money has to be held by an exchange company you hired before the sale closed. ${ESTIMATE}` }),
  ]);
  [on, price, costs].forEach((input) => input.addEventListener('input', draw));
  exchange.box.addEventListener('change', draw);
  draw();

  const saveBtn = primaryButton(fresh ? 'Mark sold' : 'Save');
  const undo = fresh ? null : el('button', { class: 'btn', type: 'button', text: 'Not sold' });
  const d = houseDialog({
    title: fresh ? `Mark ${name} sold` : `Sale of ${name}`, className: 'owned-modal', opener,
    body: [
      el('div', { class: 'owned-fields' }, [field('Sale closed on', on), field('Sale price $', price), field('Selling costs $', costs)]),
      exchange.node, clock,
      fresh ? el('p', { class: 'view-note', text: 'It leaves the Owned totals and moves to Sold. You can undo this.' }) : null,
    ],
    footer: [undo, cancelButton(), saveBtn],
  });
  viewOnlyOffline(d);
  if (undo) undo.disabled = document.body.classList.contains('is-readonly');

  const refuse = (input, why) => { window.House.message(input, why); input.focus(); };
  const save = (next) => {
    const now = ctx.current(p);
    if (!unchanged(p.sold, now ? now.sold : 'deleted', on)) return;
    if (ctx.saveSale(now, next)) d.close();
  };
  saveBtn.addEventListener('click', () => {
    const next = read();
    if (!next.on) return refuse(on, 'Enter the day the sale closed.');
    // A year typed with five digits sorts before this one.
    if (next.on > today || next.on.length > 10) return refuse(on, 'That day has not come yet. Mark it sold once the sale has closed.');
    if (next.on < boughtOn(p)) return refuse(on, `You bought it on ${fmt.shortDate(boughtOn(p))}. Enter a later day.`);
    if (next.exchange && !next.price) return refuse(price, 'Enter the sale price: the replacement is held against it.');
    if (next.exchange && next.costs >= next.price) return refuse(costs, 'The selling costs have to be less than the sale price.');
    save(next);
  });
  if (undo) undo.addEventListener('click', async () => {
    const yes = await window.House.confirm({ title: `${name} is not sold?`, body: 'The sale and what you ticked are cleared, and it counts in your Owned totals again.',
      confirm: 'Not sold', kind: 'danger', opener: undo });
    if (yes) save(null);
  });
}

// A date of the exchange: the day, and how far off it is, or that it is done.
function dateCell(date, done, more = '') {
  return el('td', { class: 'sale-date' }, [fmt.shortDate(date),
    el('span', { class: 'targets-sub' + (!done && isLate(date) ? ' neg' : ''), text: done || away(date) }),
    more && !done ? el('span', { class: 'targets-sub', text: more }) : null]);
}

/** The Sold part of the page: nothing with none sold. */
export function soldSection(sold, ctx) {
  if (!sold.length) return [];
  const rows = sold.map((p) => ({ p, s: soldOf(p) })).sort((a, b) => b.s.on.localeCompare(a.s.on));
  const none = () => el('td', { text: '—' });
  return [
    headWithCalendar('Sold', sold),
    table(['Property', 'Name a replacement by', 'Close on it by', 'Buy for at least', 'Sold', 'Actions'], 3, rows.map(({ p, s }) => {
      const x = exchangeOf(s), ended = s.bought ? 'Bought' : '';
      return el('tr', {}, [
        el('td', {}, [prospect(p, ctx.open)]),
        x ? dateCell(x.nameBy, ended || (s.named ? 'Named' : '')) : none(),
        x ? dateCell(x.closeBy, ended, x.ends === x.closeBy ? '' : isLate(x.taxDay) ? `Ended ${fmt.shortDate(x.taxDay)}, unless your tax return was extended`
          : `Extend your tax return by ${fmt.shortDate(x.taxDay)}`) : none(),
        numCell(x ? fmt.money(x.atLeast) : '—'),
        numCell(fmt.shortDate(s.on), { sub: s.price ? `for ${fmt.money(s.price)}` : '' }),
        el('td', { class: 'owned-actions' }, [el('div', { class: 'row-actions' }, [
          el('button', { class: 'btn', type: 'button', 'data-writes': '', 'aria-label': `Edit the sale of ${nameOf(p)}`, ...OPENS, onclick: (e) => openSale(p, e.currentTarget, ctx), text: 'Edit' }),
        ])]),
      ]);
    })),
    rows.some(({ s }) => s.exchange) ? el('p', { class: 'view-note', text: `The dates count from the day the sale closed. ${ESTIMATE}` }) : null,
  ];
}
