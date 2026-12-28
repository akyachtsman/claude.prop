// views/dashboard-leases.js — the Income card's Leases button and its dialog: each
// tenant's own yearly increase, and whether it pays its share of the taxes,
// insurance and upkeep (js/lease-terms.js), beside what that does to the deal. A
// dialog, so the dashboard stays on one screen (S11). Nothing is stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline } from '../dom.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { hasLeaseTerms, paysShare } from '../lease-terms.js';
import { numberInput } from './criteria-form.js';
import { cardButton } from './dashboard-dialogs.js';

const TERMS = ['increase', 'pays', 'billCap'];
// The tenant with these terms and no others: one left blank is not kept.
function withTerms(t, terms = {}) {
  const { increase, pays, billCap, ...rest } = t;
  return { ...rest, ...Object.fromEntries(TERMS.filter((k) => terms[k] !== undefined).map((k) => [k, terms[k]])) };
}

function table(base, now) {
  const row = (label, of, show) => el('tr', {}, [el('th', { scope: 'row', text: label }),
    ...[base, now].map((m) => el('td', { class: 'num' + (of(m) < 0 ? ' neg' : ''), text: show(of(m)) }))]);
  return el('table', { class: 'table stabilized-table' }, [
    el('thead', {}, el('tr', {}, ['', 'Without these terms', 'With them'].map((h, i) => el('th', { scope: 'col', class: i ? 'num' : null, text: h })))),
    el('tbody', {}, [
      row('Paid back by tenants, a year', (m) => m.billed, fmt.money),
      row('NOI', (m) => m.noi, fmt.money), row('CAP', (m) => m.cap, fmt.percent2), row('DSCR', (m) => m.dscr, fmt.ratio),
      row('Cash flow, year 1', (m) => m.proforma.operating[0], fmt.money),
      row('Cash flow, year 5', (m) => m.proforma.operating[4], fmt.money),
      row('IRR, 5 years', (m) => m.irr, fmt.percent2), row('NPV, 5 years', (m) => m.npv, fmt.money),
    ]),
  ]);
}

export function leasesButton({ prop, onEdit }) {
  const button = cardButton('Leases', 'Lease terms', open);
  const paint = () => { button.textContent = hasLeaseTerms(prop) ? 'Leases ✓' : 'Leases'; };

  function open(opener) {
    const growth = fmt.percentInput(Number(prop.assumptions.cashflowAppr) || 0);
    // One group of fields per rent-paying tenant, by its place on the deal.
    const rows = prop.tenants.map((t, i) => ({ t, i })).filter(({ t }) => t.monthlyIncome > 0).map(({ t, i }) => {
      const increase = numberInput('pct', t.increase ?? 0), cap = numberInput('money', t.billCap ?? 0, true);
      if (t.increase === undefined) increase.input.value = '';
      increase.input.placeholder = `${growth}, the deal's rate`;
      cap.input.placeholder = 'No cap';
      const pays = el('select', { class: 'input' }, [['', 'You pay'], ['share', "Tenant's share"]]
        .map(([value, text]) => el('option', { value, text, selected: value === (t.pays || '') ? true : null })));
      const capField = field('Billing cap, $ a year', cap.input);
      const show = () => { capField.hidden = pays.value !== 'share'; };
      pays.addEventListener('change', show);
      show();
      const shown = increase.input.value;
      const terms = () => ({
        increase: increase.input.value === shown ? t.increase : increase.input.value.trim() === '' ? undefined : increase.value(),
        pays: pays.value || undefined,
        billCap: pays.value === 'share' && cap.value() > 0 ? cap.value() : undefined,
      });
      const name = t.name || `Tenant ${i + 1}`;
      return { i, terms, inputs: [increase.input, pays, cap.input], node: el('div', { class: 'lease-terms', role: 'group', 'aria-label': name }, [
        el('h3', {}, [name, el('small', { text: `${fmt.money(t.monthlyIncome)} a month${t.sf > 0 ? `, ${fmt.integer(t.sf)} SF` : ''}` })]),
        el('div', { class: 'desc-grid' }, [field('Yearly increase %', increase.input), field('Shared expenses', pays), capField]),
      ]) };
    });
    const typed = () => prop.tenants.map((t, i) => { const r = rows.find((x) => x.i === i); return r ? withTerms(t, r.terms()) : t; });
    const said = el('div', { class: 'aftertax-answer', role: 'status' });
    const paintAnswer = () => {
      const tenants = typed(), unsized = tenants.filter((t) => paysShare(t) && !(t.sf > 0)).length;
      render(said, [
        unsized ? el('p', { class: 'neg', text: `Add the SF of ${unsized === 1 ? 'the tenant' : `the ${unsized} tenants`} paying a share: without it nothing is billed.` }) : null,
        scrollWrap('table-wrap', table(compute({ ...prop, tenants: prop.tenants.map((t) => withTerms(t)) }), compute({ ...prop, tenants }))),
      ]);
    };
    const save = primaryButton('Save');
    const d = houseDialog({
      title: 'Lease terms', className: 'leases-modal', opener,
      body: rows.length ? [
        el('p', { text: `These change the deal's figures. A lease left blank grows at the deal's ${growth}%, and you pay its taxes, insurance and upkeep, as now.` }),
        ...rows.map((r) => r.node), said,
        el('p', { class: 'view-note', text: "A tenant's share is its SF over the building's, of the taxes, insurance, CAM, HOA, maintenance, landscaping and cleaning counted in NOI. An expense you have left out of NOI is not billed. A billing cap stays the same every year. A lease that ends is taken to renew on the same terms." }),
      ] : [el('p', { text: 'No tenant pays rent yet.' })],
      footer: rows.length ? [cancelButton(), save] : [],
    });
    if (!rows.length) return;
    paintAnswer();
    rows.forEach((r) => r.inputs.forEach((i) => i.addEventListener('input', paintAnswer)));
    viewOnlyOffline(d);
    save.addEventListener('click', () => {
      const next = typed(), changed = next.some((t, i) => TERMS.some((k) => t[k] !== prop.tenants[i][k]));
      d.close();
      if (!changed) return;
      // In place: the Income card's fields hold these same rows.
      next.forEach((t, i) => TERMS.forEach((k) => { if (t[k] === undefined) delete prop.tenants[i][k]; else prop.tenants[i][k] = t[k]; }));
      paint();
      if (onEdit()) toast('Lease terms saved.');   // a refused save says so itself
    });
  }
  paint();
  return { button };
}
