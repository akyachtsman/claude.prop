// views/dashboard-cash.js — the deal strip's Cash to close button, which says
// whether the deal fits the cash there is, and the dialog it opens: the fees line
// by line and what is due at closing (js/cash.js), and the way to the split with
// partners. A dialog, so the dashboard stays on one screen (S11). Nothing is stored until Save, one undo step.

import { el, houseDialog, field, cancelButton, primaryButton, toast, viewOnlyOffline, render } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { commitNumericInput } from '../mathinput.js';
import { criteria } from '../criteria.js';
import { FEE_LINES, feeLinesOf, cashNeeded, cashFit, ownCash } from '../cash.js';
import { numberInput } from './criteria-form.js';
import { cardButton, facts } from './dashboard-dialogs.js';
import { openSplit, splitText } from './dashboard-split.js';

export function cashButton({ prop, onEdit }) {
  const button = cardButton('Cash to close', 'Cash to close', open);
  button.classList.add('cash-btn');
  function paint(m) {
    const fit = cashFit(m.allInCost, ownCash(prop, m.allInCost));
    button.textContent = fit ? fit.text : 'Cash to close';
    button.classList.toggle('neg', !!fit && !fit.ok);
    button.setAttribute('aria-label', fit ? `Cash to close: ${fit.text}` : 'Cash to close');
  }

  function open(opener) {
    const now = feeLinesOf(prop.offer);
    const lines = FEE_LINES.map(([key, label, kind]) => ({ key, label, ...numberInput(kind, now[key], true) }));
    const other = numberInput('money', Number(prop.offer.fees) || 0, true);
    // The offer as typed here: no lines at all is the one number again.
    const typed = () => {
      const { feeLines, ...offer } = prop.offer;
      const next = Object.fromEntries(lines.map((l) => [l.key, l.value()]));
      return { ...offer, fees: commitNumericInput(other.input.value, { money: true }).value,   // may be below 0: a credit from the seller
        ...(Object.values(next).some((v) => v > 0) ? { feeLines: next } : {}) };
    };
    const answer = el('div', { role: 'status' }), share = el('p');
    // Above this window, on the deal as typed here, so nothing typed is lost.
    const shareButton = el('button', { class: 'btn', type: 'button', 'aria-haspopup': 'dialog', 'aria-label': 'Your share with partners', text: 'Your share', onclick: () => openSplit({
      prop, offer: typed(), opener: shareButton,
      saved: () => {
        if (onEdit()) toast('Your share with partners saved.');   // a refused save says so itself
        if (opener.isConnected) draw(); else d.close();           // refused: the page was redrawn with the newer deal
      },
    }) });
    const draw = () => {
      const p = { ...prop, offer: typed() }, c = cashNeeded(p, compute(p)), own = ownCash(p, c.total), fit = cashFit(c.total, own), have = criteria().cashToInvest;
      render(answer, [facts([
        ['Down payment', fmt.money(c.down), 'Offer price less the loans.'],
        ['Fees', fmt.money(c.fees), 'Every line above; points are on the loans.'],
        ['Due at closing', fmt.money(c.closing), c.deposit > 0 ? `${fmt.money(c.toBring)} still to bring after your ${fmt.money(c.deposit)} deposit.` : 'Down payment and fees.'],
        ['Cash needed in all', fmt.money(c.total), c.improvements > 0 ? `With ${fmt.money(c.improvements)} of improvements.` : 'No improvements entered.'],
        ['Your cash to invest', have > 0 ? fmt.money(have) : '—', !(have > 0) ? 'Set it in Buying criteria.' : fit && !fit.ok ? `${fmt.money(fit.over)} short.` : `${fmt.money(have - own)} left${prop.split ? ' after your share' : ''}.`],
      ])]);
      share.textContent = splitText(p);
    };
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Cash to close', className: 'cash-modal', opener,
      body: [
        el('div', { class: 'desc-grid' }, [...lines.map((l) => field(l.label, l.input)), field('Other fees $', other.input)]),
        answer, el('div', { class: 'comps-lines' }, [el('div', {}, [el('h3', { text: 'Partners' }), share]), shareButton]),
      ],
      footer: [cancelButton(), save],
    });
    [...lines, other].forEach(({ input }) => input.addEventListener('input', draw));
    draw();
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const next = typed(), was = { ...feeLinesOf(prop.offer), fees: Number(prop.offer.fees) || 0 };
      const changed = JSON.stringify({ ...feeLinesOf(next), fees: next.fees }) !== JSON.stringify(was);
      d.close();
      if (!changed) return;
      prop.offer = next;
      if (onEdit()) toast('Cash to close saved.');   // a refused save says so itself
    });
  }
  return { button, paint };
}
