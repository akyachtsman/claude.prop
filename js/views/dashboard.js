// views/dashboard.js — the one-screen property dashboard: editable inputs,
// live recompute, KPI strip, 5yr pro-forma, expense toggles, methodology.
// Inputs stay mounted (focus preserved); only output nodes refresh on edit.

import { el, render, placeAbove } from '../dom.js';
import { mediaButtons } from './dashboard-media.js';
import { checksCard } from './dashboard-checks.js';
import { lenderButton } from './dashboard-dialogs.js';
import { leasesButton } from './dashboard-leases.js';
import { rolloverButton } from './dashboard-rollover.js';
import { stabilizedButton } from './dashboard-stabilized.js';
import { escrowButton } from './dashboard-escrow.js';
import { afterTaxButton } from './dashboard-aftertax.js';
import { cashButton } from './dashboard-cash.js';
import { letterButton } from './dashboard-letter.js';
import { logButton } from './dashboard-log.js';
import { kpiStrip } from './kpi-strip.js';
import { proformaCard } from './proforma.js';
import { card, tableWrap, labeledField, fieldNum, fieldMoney, fieldCount, fieldText, fieldPercent, fieldDate, fieldSelect } from './fields.js';
import * as fmt from '../format.js';
import { compute } from '../model.js';
import { mostToPay, againstAsking, offerForTarget } from '../most.js';
import { isItemised } from '../cash.js';
import { ESTIMATES, INSURANCE_RATE, STAGES, stageOf, customExpense, newTenant, isBlankTenant, USUAL_TENANTS } from '../property.js';
import { NOTES } from '../notes.js';
import { normalizeMedia } from '../media.js';

const DEBOUNCE = 120;

// The control whose `change` event is being handled right now, so a commit
// knows which cell it came from (design.md §12: a spreadsheet-style grid shows
// a brief "Saved" beside the cell). Set on the way down, cleared on the way up;
// a commit made outside a change event (the lock, a dialog's Save) has none.
let changing = null;
document.addEventListener('change', (e) => { changing = e.target; }, true);
document.addEventListener('change', () => { changing = null; });
const SAVED_MS = 1500;
// A scroll moves the cell away from its "Saved", so the cue goes (one listener
// for every render; it acts on the dashboard currently shown).
let activeCue = null;
window.addEventListener('scroll', () => { if (activeCue) activeCue.classList.remove('cell-saved--on'); }, { passive: true, capture: true });

// ── main render ─────────────────────────────────────────────────────────
export function renderDashboard(container, ctx) {
  const prop = ctx.property;               // working copy (mutable)
  prop.media = normalizeMedia(prop.media); // photos: string[] of validated image URLs (default [])
  const out = {};                          // output nodes we refresh
  let timer = null;
  let firstPaint = true;                   // suppress change-flash on initial render

  // Soft "this value just changed" cue: the values changed by the latest edit
  // keep a faint highlight until the next edit, which clears them and marks the
  // newly-changed ones. Suppressed on the initial render.
  const flashed = [];
  function clearFlashes() { flashed.forEach((n) => n.classList.remove('flash')); flashed.length = 0; }
  function flash(node) {
    if (!node) return;
    node.classList.add('flash');
    flashed.push(node);
  }
  function setText(node, value, noFlash) {
    const s = String(value);
    if (node.textContent === s) return;
    node.textContent = s;
    // noFlash: skip the corner-fold change marker for tiny inline annotations
    // (e.g. the "% share of NOI" labels), where the 12px fold overlaps the text.
    if (!firstPaint && !noFlash) flash(node);
  }

  function refresh() {
    const m = compute(prop);
    ctx.setHeaderVerdict(m);               // the top bar's verdict and its reason
    if (!firstPaint) clearFlashes();       // drop the prior edit's highlights before marking new ones
    kpis.paint(m);
    checks.paint(m);
    paintDerived(m);
    paintMost();
    paintTargetRows(m);                    // Target CAP/DSCR sliders + readouts track the live actual value
  }
  function onEdit() {
    const from = changing;
    const saved = ctx.onCommit ? ctx.onCommit() !== false : false;   // snapshot for undo + save (one call per committed edit)
    if (saved) showSaved(from);
    clearTimeout(timer); timer = setTimeout(refresh, DEBOUNCE);
    return saved;
  }
  // "Saved", briefly, just above the right end of the cell that was committed.
  // One live region for the whole dashboard, so a screen reader hears it too.
  const savedCue = el('div', { class: 'cell-saved', role: 'status', 'aria-live': 'polite' });
  let savedTimer = null;
  function showSaved(node) {
    if (!node || !node.isConnected || !node.matches('input, select, textarea')) return;
    const anchor = node.closest('.input-pct') || node;
    savedCue.textContent = 'Saved';
    savedCue.classList.add('cell-saved--on');
    placeAbove(savedCue, anchor, { gap: 2, margin: 4, align: 'right' });
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { savedCue.classList.remove('cell-saved--on'); savedCue.textContent = ''; }, SAVED_MS);
  }
  activeCue = savedCue;

  // Set the offer from outside its own field (Asking, a goal-seek). Fires no
  // change event, so no tax re-seed.
  function setOfferPrice(v) {
    prop.offer.offerPrice = v;
    offerPriceInput.setNumber(v);
  }
  function offerField(key, label) {
    return fieldMoney(prop.offer[key], (v) => {
      prop.offer[key] = v;
      if (key === 'offerPrice') seedFormulaExpenses(['taxes']);   // offer drives the tax estimate only
      onEdit();
    }, label);
  }
  const offerPriceInput = offerField('offerPrice', 'Offer price');

  // Estimated expense defaults (js/property.js ESTIMATES: tax scales with the
  // offer, insurance with SF at the property type's rate). Each such row has a
  // "use default" toggle: when it's on (e.useDefault), seedFormulaExpenses(keys)
  // recomputes that row when its driver just changed (offer/Asking → taxes;
  // SF/type → insurance), so an SF edit never disturbs a goal-sought offer's taxes.
  // A row with the toggle off holds whatever the user typed (or a fixture's real
  // figure) and is never touched. A goal-seek solves with the tax following the offer
  // (js/most.js), then calls this, so the target is met exactly.
  // Turn a row's "use default" on (fill it with the estimate) or off (zero it),
  // and show the amount in its field.
  function setUseDefault(e, input, on) {
    e.useDefault = on;
    e.amount = on ? ESTIMATES[e.key].amount(prop) : 0;
    input.setNumber(e.amount);
  }
  const expAmountNodes = [];   // the ESTIMATES rows
  function seedFormulaExpenses(keys) {
    // Recompute only the rows whose "use default" toggle is on and whose driver
    // just changed — a typed actual (useDefault false) is never touched.
    expAmountNodes.forEach(({ e, input, sync }) => {
      if (!keys.includes(e.key) || !e.useDefault) return;
      setUseDefault(e, input, true);
      sync();   // insurance formula text tracks the live property-type rate
    });
  }
  function dealCell(label, controls, modifier) {
    return el('div', { class: 'deal-cell' + (modifier ? ` deal-cell--${modifier}` : '') }, [
      el('span', { class: 'deal-cell__label', text: label }), ...[].concat(controls),
    ]);
  }
  // Goal-seek: typing a Desired CAP or DSCR back-solves the Offer Price that
  // achieves it (mirrors the workbook's Apps Script) and updates the offer
  // input in place. The resulting metric is at/above the target.
  // Desired ≤ 0 (or cleared) leaves the offer untouched.
  function goalSeekOffer(kind, target) {
    const offer = offerForTarget(prop, kind, target);
    if (offer === null) return;
    setOfferPrice(offer);
    seedFormulaExpenses(['taxes']);   // the offer was solved with this tax in it
  }
  const kpis = kpiStrip((tile) => { if (!firstPaint) flash(tile); });   // the headline numbers (js/kpis.js)

  // Property info ---------------------------------------------------------
  const PROPERTY_TYPES = Object.keys(INSURANCE_RATE);   // dropdown = the rate table's keys
  // Beds and Baths are asked for a home or an apartment building, and shown on
  // any deal that already has them.
  const isHome = (type) => /residential|family|apartment/i.test(type || '');
  const livesIn = isHome(prop.info.propertyType);
  const infoGroups = [
    ['Building', [
      ['Type', 'propertyType', 'select'], ['Rentable SF', 'rentableSF', 'count'], ['Built', 'yearBuilt', 'num'],
      ['Lot', 'lotSize', 'text'], ['Parking', 'parking', 'text'], ['Ceiling', 'ceilingHeight', 'text'],
      ['HVAC', 'hvacAge', 'text'], ['Roof', 'roofAge', 'text'], ['Zoning', 'zoning', 'text'],
      ...[['Beds', 'bedrooms', 'text'], ['Baths', 'baths', 'text']].filter(([, key]) => livesIn || !['', '—'].includes(prop.info[key] ?? '')),
    ]],
    ['Listing', [['Asking', 'askingPrice', 'money'], ['Appraised', 'appraisedValue', 'money'], ['APN', 'apn', 'text']]],
  ];
  // Deal summary — full-width band ABOVE the cards, mirroring the workbook's
  // Offer/All-In/Fees/Improvement header row: the one place these four are
  // shown. All-In Cost is derived. Built here, mounted in render() below.
  out.allInCell = el('div', { class: 'deal-cell__val' });
  // The highest offer that still meets the buying criteria (js/most.js), what
  // sets it, and how it sits against asking.
  out.mostCell = el('div', { class: 'deal-cell__val' });
  out.mostNote = el('div', { class: 'deal-cell__note' });
  function paintMost() {
    const { price, limit, missing } = mostToPay(prop);
    setText(out.mostCell, fmt.money(price));
    out.mostNote.textContent = price === null ? missing
      : [`${limit} sets it`, againstAsking(price, prop.info.askingPrice)].filter(Boolean).join(' · ');
  }
  // Reading or editing: one Edit / Done button in the top bar for the WHOLE
  // dashboard. While reading, .is-locked turns every field into plain text
  // (styles/project.css) and each is read-only or disabled, which also stops any
  // path fed by its onChange (the Target goal-seek, the Asking → Offer sync).
  // Pro-Forma's horizon slider is excluded: a view toggle, not deal data. A view
  // state app.js keeps (ctx.isLocked), never saved with the deal: opening one
  // must write nothing.
  const editBtn = el('button', { class: 'topbar__link topbar__action topbar__edit', type: 'button', 'data-writes': '' });
  function paintLock() {
    const locked = ctx.isLocked();
    container.classList.toggle('is-locked', locked);
    // A tenant row with nothing in it is hidden while reading.
    prop.tenants.forEach((t, i) => incomeRows[i].classList.toggle('tenant-row--unused', isBlankTenant(t)));
    container.querySelectorAll('input, select, textarea').forEach((node) => {
      if (node.classList.contains('pf-slider')) return;   // view-only horizon toggle, not deal data
      if (node.tagName === 'SELECT' || node.type === 'checkbox' || node.type === 'range') node.disabled = locked;
      else node.readOnly = locked;
    });
    editBtn.textContent = locked ? 'Edit' : 'Done';
    editBtn.title = locked ? 'Edit this deal' : 'Stop editing';
  }
  editBtn.addEventListener('click', () => {
    ctx.setLocked(!ctx.isLocked());
    paintLock();
  });
  // Target CAP/DSCR is a GOAL-SEEK ACTION, not a stored setting: a value
  // back-solves the offer price so the ACTUAL CAP/DSCR becomes that number
  // (offerForTarget in js/most.js). The verdict checks the buying criteria
  // (js/criteria.js), independent of this field.
  //
  // Target CAP / Target DSCR: a slider plus a directly-editable readout field,
  // both driving the SAME permanent back-solve (goalSeekOffer) — dragging the
  // slider to release, or typing a precise figure into the readout and
  // committing (Enter/blur), each move the real, saved Offer Price exactly
  // like the original goal-seek. No separate mode: the readout always shows
  // the deal's live actual CAP/DSCR (recomputed on every refresh, never a
  // separately stored "target"), and the slider position mirrors it
  // (clamped into its fixed range) — so both controls double as a live
  // display AND an editor for the same number.
  function makeTargetRow(kind, label, opts) {
    const { toTarget, fromTarget } = opts;
    function commit(target) { goalSeekOffer(kind, target); onEdit(); }
    const slider = el('input', {
      type: 'range', class: 'target-sweep-slider', 'aria-label': `${label} slider`,
      min: String(opts.min), max: String(opts.max), step: String(opts.step),
    });
    // 'input' (every drag tick) only updates the readout's displayed text —
    // cheap, local, just formatting the slider's own current position, so the
    // number visibly tracks the handle instead of freezing until release.
    // The actual permanent commit (which cascades through the whole
    // dashboard) stays on 'change' (fires once, on release) — one commit,
    // one undo step, per drag gesture, matching how every other field here
    // commits on Enter/blur rather than per keystroke.
    slider.addEventListener('input', () => {
      fieldInput.setNumber(opts.fieldDisplay(toTarget(parseFloat(slider.value))));
    });
    slider.addEventListener('change', () => { commit(toTarget(parseFloat(slider.value))); });
    const fieldWrap = opts.buildField(commit);
    const fieldInput = opts.getInput(fieldWrap);
    function paint(m) {
      const actual = opts.currentValue(m);
      const known = Number.isFinite(actual);                 // no number: an empty field, never the last one
      slider.value = String(known ? Math.min(opts.max, Math.max(opts.min, fromTarget(actual))) : opts.min);
      if (document.activeElement !== fieldInput) fieldInput.setNumber(known ? opts.fieldDisplay(actual) : '');
    }
    return { row: el('div', { class: 'target-row' }, [
      el('span', { class: 'target-row__label', text: label }), slider, fieldWrap,
    ]), paint };
  }
  const capRow = makeTargetRow('cap', 'Target CAP', {
    min: 1, max: 20, step: 0.05,
    toTarget: (v) => v / 100, fromTarget: (v) => v * 100,
    buildField: (onChange) => fieldPercent(null, onChange, 'Target CAP'),
    getInput: (wrap) => wrap.firstChild,
    fieldDisplay: (actual) => (actual * 100).toFixed(2),   // 2dp, matching the KPI strip's own CAP display
    currentValue: (m) => m.cap,
  });
  const dscrRow = makeTargetRow('dscr', 'Target DSCR', {
    min: 0.5, max: 5, step: 0.01,
    toTarget: (v) => v, fromTarget: (v) => v,
    buildField: (onChange) => fieldNum(null, onChange, 'Target DSCR'),
    getInput: (wrap) => wrap,
    fieldDisplay: (actual) => actual.toFixed(2),
    currentValue: (m) => m.dscr,
  });
  function paintTargetRows(m) { capRow.paint(m); dscrRow.paint(m); }
  paintTargetRows(compute(prop));
  // One typed number, or the total of the lines in Cash to close, where they are edited.
  const cash = cashButton({ prop, onEdit });
  const feesInput = offerField('fees', 'Fees');
  out.feesCell = el('div', { class: 'deal-cell__val' });
  function paintFees(m) {
    const lines = isItemised(prop.offer);
    feesInput.hidden = lines; out.feesCell.hidden = !lines;
    if (lines) setText(out.feesCell, fmt.money(m.fees));
    else if (document.activeElement !== feesInput) feesInput.setNumber(prop.offer.fees);
  }
  const dealStrip = el('div', { class: 'deal-strip', 'aria-label': 'Deal summary' }, [
    dealCell('Offer Price', offerPriceInput),
    dealCell('Most you can pay', [out.mostCell, out.mostNote], 'most'),
    dealCell('All-In Cost (equity)', [out.allInCell, cash.button], 'accent'),
    dealCell('Fees', [feesInput, out.feesCell]),
    dealCell('Improvements', offerField('improvements', 'Improvements')),
    el('div', { class: 'deal-cell deal-cell--target-combo' }, [capRow.row, dscrRow.row]),
    el('div', { class: 'deal-cell deal-cell--history' }, [ctx.undoButton, ctx.redoButton]),
  ]);
  // The Photos and Listing-details buttons, and the three overlays they open,
  // live in dashboard-media.js — its header says why that cut narrows this file's
  // seam rather than widening it.
  const { photosBtn, listingBtn } = mediaButtons({ prop, onEdit });
  const infoField = {
    // Property Type drives the insurance estimate, and which fields apply.
    select: (label, key) => fieldSelect(prop.info[key] || 'Commercial', PROPERTY_TYPES,
      (v) => {
        prop.info[key] = v; seedFormulaExpenses(['insurance']); onEdit();
        if (isHome(v) !== livesIn) { clearTimeout(timer); ctx.redraw(); document.querySelector('#view [aria-label="Type"]').focus(); }
      }, label),
    text: (label, key) => fieldText(prop.info[key], (v) => { prop.info[key] = v; onEdit(); }, label),
    num: (label, key) => fieldNum(prop.info[key], (v) => { prop.info[key] = v; onEdit(); }, label),
    // Rentable SF feeds the insurance estimate.
    count: (label, key) => fieldCount(prop.info[key], (v) => { prop.info[key] = v; seedFormulaExpenses(['insurance']); onEdit(); }, label),
    money: (label, key) => fieldMoney(prop.info[key], (v) => {
      prop.info[key] = v;
      // Workbook onEdit parity: editing Asking Price seeds the Offer Price to
      // it (the offer's starting point), which feeds the tax estimate.
      if (key === 'askingPrice') { setOfferPrice(v); seedFormulaExpenses(['taxes']); }
      onEdit();
    }, label),
  };
  const fieldGroup = (title, fields) => el('div', { class: 'form-group', role: 'group', 'aria-label': title }, [
    el('div', { class: 'form-group__title', 'aria-hidden': 'true', text: title }),
    el('div', { class: 'form-grid form-grid--3' }, fields),
  ]);
  // Where the deal stands and what happens next (the Properties page filters by it).
  const track = () => (prop.track = prop.track || { stage: STAGES[0], next: '', nextDate: '' });
  const setTrack = (key) => (v) => { track()[key] = v; escrow.paint(); letter.paint(); onEdit(); };
  const escrow = escrowButton({ prop, onEdit });   // there while the deal is under contract
  const letter = letterButton({ prop, onEdit });   // there before that
  const reportBtn = el('button', { class: 'photos-btn escrow-btn', type: 'button', title: 'A report to print or save as a PDF', text: 'Report', onclick: ctx.openReport });
  const tracked = prop.track || {};
  const progressCard = card('Progress', '', [el('div', { class: 'progress-fields' }, [
    labeledField('Stage', fieldSelect(stageOf(prop), STAGES, setTrack('stage'), 'Stage')),
    labeledField('Next step', fieldText(tracked.next, setTrack('next'), 'Next step')),
    labeledField('By', fieldDate(tracked.nextDate, setTrack('nextDate'), 'Next step by')),
  ])], { actions: [escrow.button, letter.button, logButton({ prop, onEdit }).button, reportBtn] });
  const infoCard = card('Property Info', 'col-3', [
    ...infoGroups.map(([title, defs]) => fieldGroup(title, defs.map(([label, key, kind]) => labeledField(label, infoField[kind](label, key))))),
  ], { actions: [listingBtn, photosBtn] });

  // Income ----------------------------------------------------------------
  const rentPerSFNodes = [];
  // On a phone each tenant is a small card, its cells named by data-label.
  const cell = (label, cls, kids) => el('td', { class: cls || null, 'data-label': label }, kids);
  // Past the usual four rows each row can be removed, and on a laptop the rows
  // scroll inside the card with the totals in view (.income-table--long).
  const longList = prop.tenants.length > USUAL_TENANTS;
  const addTenantBtn = el('button', { class: 'photos-btn edit-only add-tenant', type: 'button', 'data-writes': '', text: '+ Add tenant' });
  addTenantBtn.addEventListener('click', () => {
    prop.tenants.push(newTenant());
    redraw();
    focusAt('.tenant-row [aria-label="Tenant name"]', prop.tenants.length - 1);
  });
  function removeTenant(t) {
    return removeButton(`Remove ${t.name || 'this tenant'}`, () => {
      const at = prop.tenants.indexOf(t);
      prop.tenants.splice(at, 1);
      redraw();
      // The next row's ×, so a phone opens no keyboard; back at four rows there is none.
      if (!focusAt('.tenant-row .row-remove', Math.min(at, prop.tenants.length - 1))) focusAt('.add-tenant', 0);
    });
  }
  const incomeRows = prop.tenants.map((t, i) => {
    const rps = cell('Rent / SF', 'num', []);
    rentPerSFNodes.push(rps);
    const name = fieldText(t.name, (v) => { t.name = v; name.title = v; onEdit(); }, 'Tenant name');
    name.title = t.name || '';   // a name longer than its column, on hover
    return el('tr', { class: 'tenant-row' }, [
      cell('Tenant', '', [longList ? el('div', { class: 'tenant-name' }, [name, removeTenant(t)]) : name]),
      cell('SF', 'num', [fieldCount(t.sf, (v) => { t.sf = v; onEdit(); }, 'SF')]),
      cell('Rent / mo', 'num', [fieldMoney(t.monthlyIncome, (v) => { t.monthlyIncome = v; onEdit(); }, 'Rent/mo')]),
      rps,
      cell('Lease expires', '', [fieldDate(t.leaseExpires, (v) => { t.leaseExpires = v; onEdit(); }, 'Lease expires')]),
      cell('Lease options', '', [fieldText(t.leaseOptions, (v) => { t.leaseOptions = v; onEdit(); }, 'Lease options')]),
    ]);
  });
  // A long list says how many there are, since some are scrolled out of view.
  out.tenantCount = el('span', { text: 'Tenant' });
  out.totalSFCell = el('td', { class: 'num' });        // SF column
  out.totalMoRentCell = el('td', { class: 'num' });    // Rent/mo column
  out.avgRentCell = el('td', { class: 'num' });         // Rent/SF column
  // Each "/ yr" figure sits left-aligned in a colspan cell over the lease
  // columns, so the three tiers line up in one money rail.
  out.totalRentCell = el('td', { class: 'num income-yr', colspan: '2' });   // $90,000 / yr — gross (unchanged)
  out.rentLossCell = el('td', { class: 'num income-yr', colspan: '2' });    // −$4,500 / yr — collection-loss deduction
  out.rentLessCell = el('td', { class: 'num income-yr', colspan: '2' });    // $85,500 / yr — effective (feeds DSCR; NOI is before collection loss)
  out.collLossChip = el('span', { class: 'rt-chip rt-chip--loss' });        // the collection-loss rate, e.g. "5%"
  const incomeCard = card('Income', 'col-5', [
    tableWrap(el('table', { class: 'data-table data-table--dense income-table' + (longList ? ' income-table--long' : '') }, [
      el('thead', {}, el('tr', {}, [out.tenantCount, 'SF', 'Rent / mo', 'Rent / SF', 'Lease expires', 'Options']
        .map((h, i) => el('th', { scope: 'col', class: i >= 1 && i <= 3 ? 'num' : '' }, [h])))),
      el('tbody', {}, incomeRows),
      el('tfoot', {}, [
        // Totals footer: three tiers of one shaded band, separated by visible
        // rules — gross rent (kept as-is), the collection-loss deduction, then
        // the effective rent that feeds DSCR (emphasized). See .rent-totals.
        el('tr', { class: 'total rent-totals rent-totals--gross' }, [el('td', { text: 'Total rent' }), out.totalSFCell, out.totalMoRentCell, out.avgRentCell, out.totalRentCell]),
        el('tr', { class: 'rent-totals rent-totals--loss' }, [el('td', { colspan: '4' }, [el('span', { text: 'Less collection loss' }), out.collLossChip]), out.rentLossCell]),
        el('tr', { class: 'rent-totals rent-totals--eff' }, [el('td', { colspan: '4' }, [el('span', { class: 'rt-label--eff', text: 'Effective rent' }), el('span', { class: 'rt-chip rt-chip--noi', text: 'feeds DSCR' })]), out.rentLessCell]),
      ]),
    ])),
  ], { actions: [addTenantBtn, leasesButton({ prop, onEdit }).button, stabilizedButton({ prop, onEdit }), rolloverButton({ prop, onEdit })] });

  // Safari leaves the field Tab reaches behind the totals: bring its row out.
  if (longList) incomeCard.addEventListener('focusin', (e) => {
    if (e.target.closest('.tenant-row')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  // Expenses --------------------------------------------------------------
  out.shareNote = el('p', { class: 'fineprint' });
  const expPctNodes = [];
  // A line the person added themselves: a name they can type, and × to remove it.
  function customName(e) {
    const input = fieldText(e.label, (v) => { e.label = v.trim() || 'Other expense'; input.value = e.label; onEdit(); }, 'Expense name');
    input.classList.add('expense-name');
    return input;
  }
  const removeExpense = (e) => removeButton(`Remove ${e.label}`, () => { prop.expenses.splice(prop.expenses.indexOf(e), 1); redraw(); });
  const addExpenseBtn = el('button', { class: 'photos-btn edit-only', type: 'button', 'data-writes': '', text: '+ Add expense' });
  addExpenseBtn.addEventListener('click', () => {
    prop.expenses.push(customExpense('custom-' + Date.now().toString(36)));
    redraw();
    focusAt('.expense-name', document.querySelectorAll('.expense-name').length - 1);
  });
  // A row came or went: save it, then draw the page again.
  function redraw() { ctx.onCommit(); clearTimeout(timer); ctx.redraw(); }   // an edit just before must not repaint the old page
  // The × on a row that can be taken away.
  function removeButton(label, onRemove) {
    const btn = el('button', { class: 'row-remove', type: 'button', 'data-writes': '', 'aria-label': label, title: label }, [window.House.icon('x')]);
    btn.addEventListener('click', onRemove);
    return btn;
  }
  // The page was drawn again: put the focus on the i-th match, a field's text selected.
  function focusAt(selector, i) {
    const node = document.querySelectorAll(selector)[i];
    if (!node) return false;
    node.focus();
    if (node.select) node.select();
    return true;
  }
  const expRows = prop.expenses.map((e, i) => {
    let syncDefault = null;   // assigned below for tax/insurance; refreshes the toggle + formula text
    const chk = el('input', { type: 'checkbox', id: 'exp-' + e.key, checked: e.included ? true : null, 'aria-label': e.label + ' include in NOI' });
    chk.addEventListener('change', () => { e.included = chk.checked; rowEl.classList.toggle('check-row--off', !chk.checked); onEdit(); });
    // Share-of-NOI badge — omitted on the defaultable rows (tax/insurance), where
    // it carries no meaning for the owner.
    const labelKids = [e.label + ' '];
    if (!ESTIMATES[e.key]) { const pct = el('span', { class: 'pct' }); expPctNodes.push({ pct, i }); labelKids.push(pct); }
    const amount = fieldMoney(e.amount, (v) => {
      e.amount = v;
      // A typed figure is the user's own actual: it clears the default toggle so a
      // later driver change never overwrites it.
      if (ESTIMATES[e.key]) { e.useDefault = false; if (syncDefault) syncDefault(); }
      onEdit();
    }, e.label + ' amount');
    amount.classList.add('amount-input');
    const rowEl = el('div', { class: 'check-row' + (e.included ? '' : ' check-row--off') }, [
      chk,
      e.custom ? customName(e) : el('label', { for: 'exp-' + e.key }, labelKids),
      amount,
      e.custom ? removeExpense(e) : null,
    ]);
    if (!ESTIMATES[e.key]) return el('div', { class: 'exp-cell' }, [rowEl]);

    // Tax & insurance: a small "use default" checkbox. Checked pre-fills the
    // estimate (recomputed when its driver moves) and shows the formula in a tiny
    // font; cleared zeroes the field. Both sit on white like every other input.
    if (e.useDefault === undefined) e.useDefault = !!e.seeded;   // migrate the legacy seeded flag
    const dchk = el('input', { type: 'checkbox', checked: e.useDefault ? true : null, 'aria-label': 'Use default ' + e.label });
    const formula = el('span', { class: 'exp-default__formula' });
    syncDefault = () => {
      dchk.checked = !!e.useDefault;
      formula.textContent = e.useDefault ? '= ' + ESTIMATES[e.key].formula(prop) : '';
    };
    dchk.addEventListener('change', () => {
      setUseDefault(e, amount, dchk.checked);
      syncDefault();
      onEdit();
    });
    syncDefault();
    expAmountNodes.push({ e, input: amount, sync: syncDefault });
    return el('div', { class: 'exp-cell' }, [
      rowEl,
      el('label', { class: 'exp-default' }, [dchk, 'use default', formula]),
    ]);
  });
  out.totalInclCell = el('dd', {});
  const expenseCard = card('Expenses (yr), included in NOI', '', [
    el('div', { class: 'check-grid' }, expRows),
    el('dl', { class: 'facts facts--1col' }, [
      el('div', {}, [el('dt', { text: 'Total incl. (feeds NOI) / all cat.' }), out.totalInclCell]),
    ]),
    out.shareNote,
  ], { actions: [addExpenseBtn] });

  // Offer & debt service --------------------------------------------------
  // Loan 1 + Loan 2 (a secondary financing option, normalized onto every
  // property in app.js) share ONE compact grid — LTV/Rate/Amort/Maturity/Type
  // as rows, one column per loan — rather than two stacked title+field+facts
  // blocks, so both fit the one-screen dashboard budget (S11) and read like
  // the reference workbook's side-by-side Finance Amount 1/2 columns.
  out.debtNodes = {};
  function loanColsRow(label, cells, cls) {
    return el('div', { class: 'loan-cols__row' + (cls ? ' ' + cls : '') }, [
      el('span', { class: 'loan-cols__label', text: label }), ...cells,
    ]);
  }
  // One derived value per loan, painted later through out.debtNodes[name + i].
  const loanOutCells = (name) => prop.loans.map((_, i) => {
    const node = el('span', {}); out.debtNodes[name + i] = node;
    return el('span', { class: 'loan-cols__val' }, [node]);
  });
  // Loan Amount is derived (offer × LTV) — shown first, above the editable
  // params, so it reads as each loan's headline figure rather than buried in
  // a combined "amount · payment" fact line.
  const amountCells = loanOutCells('loanAmt');
  const loanCols = el('div', { class: 'loan-cols' }, [
    loanColsRow('', prop.loans.map((_, i) => el('span', { class: 'loan-cols__head', text: `Loan ${i + 1}` })), 'loan-cols__row--head'),
    loanColsRow('Amount', amountCells),
    loanColsRow('LTV', prop.loans.map((ln, i) => fieldPercent(ln.ltv, (v) => { ln.ltv = v; onEdit(); }, `Loan ${i + 1} LTV`))),
    loanColsRow('Rate', prop.loans.map((ln, i) => fieldPercent(ln.rate, (v) => { ln.rate = v; onEdit(); }, `Loan ${i + 1} rate`))),
    loanColsRow('Amort', prop.loans.map((ln, i) => fieldNum(ln.termYears, (v) => { ln.termYears = v; onEdit(); }, `Loan ${i + 1} amortization years`))),
    loanColsRow('Maturity', prop.loans.map((ln, i) => fieldNum(ln.maturityYears ?? 0, (v) => { ln.maturityYears = v; onEdit(); }, `Loan ${i + 1} maturity years`))),
    loanColsRow('Type', prop.loans.map((ln, i) => fieldSelect(ln.type, ['CONV', 'IO'], (v) => { ln.type = v; onEdit(); }, `Loan ${i + 1} type`))),
  ]);
  const loanFacts = el('div', { class: 'loan-cols loan-cols--facts' }, [
    loanColsRow('Pay / mo', loanOutCells('pay')),
    loanColsRow('Balloon', loanOutCells('balloon')),
  ]);
  out.totalMortgageCell = el('dd', {});
  // Offer, Fees, Improvement and All-In Cost live only in the deal-summary band
  // above; this card is loan data and the yearly debt total.
  const debtCard = card('Offer & Debt Service', 'col-3', [
    loanCols, loanFacts,
    el('dl', { class: 'facts facts--1col' }, [
      el('div', {}, [el('dt', { text: 'Total yearly mortgage' }), out.totalMortgageCell]),
    ]),
  ], { actions: [lenderButton({ prop, onEdit, redraw: ctx.redraw })] });

  // Pro-forma -------------------------------------------------------------
  const proforma = proformaCard({ prop, onEdit });

  // Assumptions + methodology --------------------------------------------
  const assumeDefs = [
    ['Min opp. equity', 'minOppCostEquity'], ['Tax (int. ded.)', 'taxRate'],
    ['Collection loss', 'collectionLoss'], ['Income appr. rate', 'cashflowAppr'],
    ['Property appr. rate', 'capitalAppr'],
  ];
  const assumeCard = card('Assumptions', '', [
    el('div', { class: 'form-grid' }, assumeDefs.map(([label, key]) =>
      labeledField(label, fieldPercent(prop.assumptions[key], (v) => { prop.assumptions[key] = v; onEdit(); }, label)))),
  ], { actions: [afterTaxButton({ prop, onEdit })] });
  const methodCard = el('section', { class: 'dash-card notes', 'aria-label': 'Methodology' }, [
    el('details', {}, [
      el('summary', { text: 'Methodology: definitions and rules' }),
      ...NOTES.map((n) => el('div', {}, [el('h3', { text: n.title }), el('p', { text: n.body })])),
    ]),
  ]);
  const checks = checksCard({ prop, onEdit, loadListings: ctx.loadListings, censusKey: ctx.censusKey });
  const rightStack = el('div', { class: 'col-3 stack' }, [assumeCard, checks.card, methodCard]);

  // Actions — rendered into the top bar (keeps the dashboard one-screen) ----
  // Edit alone: Undo and Redo sit in the deal strip. Edits save as they are
  // committed (no Save), and Archive lives on each Properties card.
  render(ctx.actionsHost, [editBtn]);

  render(container, [
    kpis.strip,
    dealStrip,
    el('div', { class: 'dash-grid' }, [infoCard, incomeCard, el('div', { class: 'col-4 stack' }, [progressCard, expenseCard]), debtCard, proforma.card, rightStack]),
    kpis.tip,
    savedCue,
  ]);
  paintLock();   // applied after every field exists in the DOM

  // ── output painting ────────────────────────────────────────────────
  function paintDerived(m) {
    // income
    prop.tenants.forEach((t, i) => { setText(rentPerSFNodes[i], fmt.moneyCents(m.tenantRentPerSF[i])); });
    if (longList) {
      const n = prop.tenants.filter((t) => !isBlankTenant(t)).length;
      out.tenantCount.textContent = `${fmt.integer(n)} ${n === 1 ? 'tenant' : 'tenants'}`;
    }
    setText(out.totalSFCell, fmt.integer(m.totalTenantSF));
    setText(out.totalMoRentCell, fmt.money(m.totalMonthlyRent));
    setText(out.avgRentCell, fmt.moneyCents(m.avgRentPerSF));
    setText(out.totalRentCell, fmt.money(m.totalRent) + ' / yr');                        // $90,000 / yr — gross
    out.collLossChip.textContent = fmt.percent(prop.assumptions.collectionLoss);         // 5%
    setText(out.rentLossCell, fmt.money(m.rentLessCollection - m.totalRent) + ' / yr');  // −$4,500 / yr — deduction
    setText(out.rentLessCell, fmt.money(m.rentLessCollection) + ' / yr');                // $85,500 / yr — effective
    // expenses
    // No badge on a line that costs nothing or is left out.
    expPctNodes.forEach(({ pct, i }) => {
      const e = prop.expenses[i];
      setText(pct, e.included && e.amount > 0 ? fmt.percent(m.expensePctOfNoi[i]) : '', true);
    });
    out.shareNote.textContent = (m.billed > 0 ? `Tenants pay back ${fmt.money(m.billed)} of it. ` : '') + '% = share of NOI';
    setText(out.totalInclCell, `${fmt.money(m.includedExpense)} / ${fmt.money(m.allExpense)}`);
    // debt
    m.loans.forEach((l, i) => {
      setText(out.debtNodes['loanAmt' + i], fmt.money(l.amount));
      setText(out.debtNodes['pay' + i], Number.isNaN(l.payment) ? (prop.loans[i].type === 'CONV' ? 'Add years' : 'Invalid type') : fmt.money(l.payment));
      const balloonNode = out.debtNodes['balloon' + i];
      if (balloonNode) {
        setText(balloonNode, l.hasBalloon ? fmt.money(l.balloon) : '—');   // when: Maturity, above
      }
    });
    setText(out.totalMortgageCell, fmt.money(m.annualDebt));
    setText(out.allInCell, fmt.money(m.allInCost));
    cash.paint(m);
    paintFees(m);
    proforma.paint(m);
  }
  refresh();          // initial paint
  firstPaint = false; // subsequent edits flash the values that change
}
