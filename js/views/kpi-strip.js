// views/kpi-strip.js — the dashboard's headline numbers: one tile per js/kpis.js
// entry, under its group's heading, with the formula shown on hover or focus.

import { el, placeAbove } from '../dom.js';
import { KPIS, GROUPS } from '../kpis.js';

const verdictClass = (v) => (v === null ? '' : v ? ' kpi__value--pass' : ' kpi__value--fail');

/** { strip, tip, paint(m) }: the strip and its formula pop-up (both go in the
 *  page), and the repaint, which calls `onChanged(tile)` for each value that moved. */
export function kpiStrip(onChanged) {
  // Shared formula popup — position:fixed so it escapes the strip's overflow:hidden
  // and can be clamped to the viewport.
  const tip = el('div', { class: 'kpi-tip', role: 'tooltip' });
  function showTip(anchor, text) {
    tip.textContent = text;
    tip.classList.add('kpi-tip--on');
    tip.style.left = '0px'; tip.style.top = '0px';   // measure at origin
    placeAbove(tip, anchor, { gap: 6, margin: 8, align: 'center' });   // flips below if it would leave the viewport
  }
  const hideTip = () => tip.classList.remove('kpi-tip--on');
  // The formula the keyboard opened stays while its label has the focus. Scrolling to
  // that label slides tiles past a still mouse, so only a mouse that moves takes over,
  // and leaving a tile hands the formula back.
  let held = null;
  const release = () => { held = null; hideTip(); };

  const tiles = KPIS.map(({ label, formula }, i) => {
    const value = el('div', { class: 'kpi__value' });
    const note = el('div', { class: 'kpi__note' });
    // The tile itself is not a control (§4, §5): the keyboard reaches the
    // formula through the label, a native button that shows it on focus; a
    // pointer shows it anywhere over the tile.
    const labelBtn = el('button', { class: 'kpi__label kpi__info', type: 'button', 'aria-describedby': 'kpi-f' + i, text: label });
    const tile = el('div', { class: 'kpi kpi--info' }, [
      labelBtn, value, note,
      el('span', { class: 'sr-only', id: 'kpi-f' + i, text: 'Formula: ' + formula }),
    ]);
    tile.addEventListener('mouseenter', () => { if (!held) showTip(tile, formula); });
    tile.addEventListener('mousemove', (e) => { if (held && (e.movementX || e.movementY)) showTip(tile, formula); });
    tile.addEventListener('mouseleave', () => (held ? held() : hideTip()));
    labelBtn.addEventListener('pointerdown', () => { held = null; });   // from here it follows the pointer
    labelBtn.addEventListener('focus', () => {
      const open = () => showTip(tile, formula);
      if (labelBtn.matches(':focus-visible')) held = open;
      open();
    });
    labelBtn.addEventListener('blur', release);
    labelBtn.addEventListener('keydown', (e) => { if (e.key === 'Escape') release(); });
    return { tile, value, note };
  });
  const strip = el('section', { class: 'kpi-strip', 'aria-label': 'Key metrics' }, GROUPS.map((g) =>
    el('div', { class: `kpi-group kpi-group--${g.key}`, role: 'group', 'aria-label': g.label }, [
      el('div', { class: 'kpi-group__label', 'aria-hidden': 'true', text: g.label }),
      el('div', { class: 'kpi-group__tiles' }, tiles.filter((_, i) => KPIS[i].group === g.key).map((t) => t.tile)),
    ])));

  // A value too wide for its tile (a $10,000,000 NPV in a 1440px strip of 15)
  // steps its font down to 11px instead of painting over the next tile; if it
  // still does not fit it wraps. It is never cut (design.md §1.6).
  function fit() {
    if (!strip.isConnected) return;
    tiles.forEach(({ value }) => {
      value.style.fontSize = ''; value.style.whiteSpace = ''; value.style.overflowWrap = '';
      let size = parseFloat(getComputedStyle(value).fontSize);
      while (size > 11 && value.scrollWidth > value.clientWidth) value.style.fontSize = (--size) + 'px';
      if (value.scrollWidth > value.clientWidth) { value.style.whiteSpace = 'normal'; value.style.overflowWrap = 'anywhere'; }
    });
  }
  // Re-fit when the strip is mounted or its width changes (window resize, a
  // breakpoint); stop observing once the dashboard is gone.
  const resized = new ResizeObserver(() => {
    if (!strip.isConnected) { resized.disconnect(); return; }
    fit();
  });
  resized.observe(strip);

  function paint(m) {
    KPIS.forEach(({ key, format, note, verdict }, i) => {
      const { tile, value, note: noteNode } = tiles[i];
      const text = format(m[key]);
      if (value.textContent && value.textContent !== text) onChanged(tile);
      value.textContent = text;
      value.className = 'kpi__value' + (verdict ? verdictClass(verdict(m)) : '');
      noteNode.textContent = typeof note === 'function' ? note() : note;
    });
    fit();
  }
  return { strip, tip, paint };
}
