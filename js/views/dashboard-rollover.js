// views/dashboard-rollover.js — the Income card's Rollover button and its dialog:
// when the leases end (js/leases.js), what re-leasing the space would cost against
// the deal's cash flow (js/releasing.js), and the big repairs beside it
// (dashboard-repairs.js). The four re-leasing numbers can be changed for this deal;
// nothing is stored until Save.

import { el, render, houseDialog, scrollWrap, field, cancelButton, primaryButton, toast, viewOnlyOffline, tableHead } from '../dom.js';
import * as fmt from '../format.js';
import { HOLD_YEARS, compute } from '../model.js';
import { leaseSummary } from '../leases.js';
import { releasingCost, releasingTerms } from '../releasing.js';
import { criteria, UNKNOWN_DEBT } from '../criteria.js';
import { RELEASING, numberInput } from './criteria-form.js';
import { repairsOf } from '../repairs.js';
import { cardButton, facts, numCell, yearsText } from './dashboard-dialogs.js';
import { repairsPart, yearsListed } from './dashboard-repairs.js';

const orDash = (v) => (v ? fmt.money(v) : '—');

/** Leases by the year they end (byLeaseEnd). */
export function leaseTable(years) {
  return el('table', { class: 'table rollover-table' }, [
    tableHead(['Lease ends', 'Tenants', 'SF', 'Rent / yr', 'Share of rent', 'Running total'], 2),
    el('tbody', {}, years.map((y) => el('tr', {}, [
      el('th', { scope: 'row', text: y.year === null ? 'No date' : String(y.year) }),
      el('td', { text: y.tenants.join(', ') }),
      el('td', { class: 'num', text: fmt.integer(y.sf) }),
      el('td', { class: 'num', text: fmt.money(y.rent) }),
      el('td', { class: 'num', text: fmt.percent(y.share) }),
      el('td', { class: 'num', text: fmt.percent(y.running) }),
    ]))),
  ]);
}

// The answer in a sentence, then what was left out of it.
function answer(c, m) {
  if (!c.need) return `No dated lease ends in the next ${HOLD_YEARS} years, so there is nothing to re-lease.${m.debtKnown ? '' : ` ${UNKNOWN_DEBT}`}`;
  const total = `Re-leasing takes ${fmt.money(c.need)} over ${HOLD_YEARS} years. `;
  return total + (!m.debtKnown ? UNKNOWN_DEBT : c.short.length ? `The deal's cash flow does not cover it in ${yearsListed(c.short)}.` : "The deal's cash flow covers it every year.");
}

function releasingTable(c, billed) {
  return el('table', { class: 'table releasing-table' }, [
    tableHead(['Year', 'Leases ending', billed ? 'Rent and share of expenses lost' : 'Rent lost', 'Improvements', 'Commission', 'Cash needed', 'Cash flow', 'Left over'], 2),
    el('tbody', {}, c.years.map((y) => el('tr', {}, [
      el('th', { scope: 'row' }, [`Year ${y.year}`, el('small', { text: `to ${fmt.monthYear(y.ends)}` })]),
      el('td', { text: y.tenants.join(', ') || '—' }),
      ...[y.lostRent, y.improvements, y.commission, y.need, y.cash, y.left].map((v) => numCell(v, orDash)),
    ]))),
  ]);
}

export function rolloverButton({ prop, onEdit }) {
  return cardButton('Rollover', 'Lease rollover', (opener) => {
    const m = compute(prop);
    const s = leaseSummary(prop, m);
    const inputs = RELEASING.map(([label, [, key], kind]) => ({ key, label, ...numberInput(kind, releasingTerms(prop)[key]) }));
    const terms = () => Object.fromEntries(inputs.map((i) => [i.key, i.value()]));
    const said = el('p', { class: 'releasing-answer', role: 'status' });
    const table = el('div', {});
    let now;   // the re-leasing sums on the numbers typed
    const paint = () => {
      const c = now = releasingCost(prop, m, terms());
      said.textContent = answer(c, m);
      said.classList.toggle('neg', c.short.length > 0);
      render(table, [scrollWrap('table-wrap', releasingTable(c, m.billed > 0))]);
      repairs.paint(c);
    };
    const c = releasingCost(prop, m);
    const repairs = repairsPart(prop, c.years, (typed) => { repairs.paint(now); if (!typed) d.setDirty(true); });
    const left = [
      c.undated ? `${c.undated} ${c.undated === 1 ? 'lease has' : 'leases have'} no end date and ${c.undated === 1 ? 'is' : 'are'} left out.` : '',
      c.unsized ? `${c.unsized} ${c.unsized === 1 ? 'tenant has' : 'tenants have'} no SF, so no improvements are counted there.` : '',
    ].filter(Boolean).join(' ');
    const usual = el('button', { class: 'btn', type: 'button', text: 'Use my usual numbers' });
    const save = primaryButton('Save'), cancel = cancelButton();
    const d = houseDialog({
      title: 'Lease rollover', className: 'rollover-modal', opener, initialFocus: cancel,   // not a field: it would scroll past the leases
      body: [
        facts([
          ['Occupied', fmt.percent2(s.occupancy), 'Rent-paying SF ÷ rentable SF.'],
          ['Average lease left', yearsText(s.averageYears), s.undated ? 'Add every lease end date to work this out.' : 'Weighted by rent.'],
          ['Ending within 12 months', fmt.percent(s.within12), 'Share of the rent. A lease that has already ended counts.'],
          ['Ending before the loan is due', fmt.percent(s.beforeLoanDue),
            s.loanDue === null ? 'No loan on this deal comes due early. Enter a maturity to see it.' : `Share of the rent. The first loan is due in ${s.loanDue} years.`],
        ]),
        s.years.length ? scrollWrap('table-wrap', leaseTable(s.years)) : el('p', { text: 'No tenant pays rent yet.' }),
        ...(s.years.length ? [
          el('h3', { text: 'The cost of re-leasing' }),
          said,
          el('div', { class: 'desc-grid desc-grid--four' }, inputs.map((i) => field(i.label, i.input))),
          table,
          el('p', { class: 'view-note', text: `At today's rent, in the year each lease ends. Cash flow is after debt. None of this is in CAP, DSCR or IRR.${left ? ' ' + left : ''}` }),
        ] : []),
        ...repairs.body,
      ],
      footer: [cancel, ...(s.years.length ? [usual] : []), save],
    });
    paint();
    let touched = false;   // the re-leasing numbers stay as they are unless changed here
    inputs.forEach((i) => i.input.addEventListener('input', () => { touched = true; paint(); }));
    viewOnlyOffline(d);
    usual.addEventListener('click', () => { touched = true; inputs.forEach((i) => i.show(criteria().releasing[i.key])); paint(); d.setDirty(true); });
    save.addEventListener('click', () => {
      const plan = repairs.take();
      if (!plan) return;
      const next = terms(), same = (a) => inputs.every((i) => a[i.key] === next[i.key]);
      const usualNow = same(criteria().releasing);
      const releasingSame = !touched || (usualNow ? !prop.releasing : same(releasingTerms(prop)));
      const repairsSame = JSON.stringify(plan) === JSON.stringify(repairsOf(prop));
      d.close();
      if (releasingSame && repairsSame) return;
      // The usual numbers are not copied onto the deal: it follows them.
      if (!releasingSame) { if (usualNow) delete prop.releasing; else prop.releasing = next; }
      if (!repairsSame) { if (plan.rows.length || plan.reserve) prop.repairs = plan; else delete prop.repairs; }
      if (onEdit()) toast(repairsSame ? 'Re-leasing numbers saved.' : releasingSame ? 'Big repairs saved.' : 'Re-leasing numbers and big repairs saved.');   // a refused save says so itself
    });
  });
}
