// format.js — number/date/rate formatting, single source of truth.
// Editorial rules from design.md: whole-% default, K/M above 999, "Jun 4"
// dates, "—" for no data. Pure functions; no DOM.

const DASH = '—'; // — no-data / not-measured

/** True for values that should render as "—" (null, undefined, NaN, non-finite). */
function isBlank(v) {
  return v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v));
}

/** Wrap a formatter so blanks become "—". */
function orDash(v, fmt) {
  return isBlank(v) ? DASH : fmt(v);
}

// "-$" or "$", then `digits` (formatted from the absolute value); never "-$0".
const dollars = (n, digits) => (n < 0 && /[1-9]/.test(digits) ? '-$' : '$') + digits;
// A loss too small to show is zero, not "-0.00".
const noMinusZero = (s) => (/[1-9]/.test(s) ? s : s.replace('-', ''));

/** $1,234 (no cents). */
export function money(v) {
  return orDash(v, (n) => dollars(n, Math.round(Math.abs(n)).toLocaleString('en-US')));
}

/** $1,234.56 (two cents) — used for rent/SF and similar. */
export function moneyCents(v) {
  return orDash(v, (n) => dollars(n, Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })));
}

/** $1,234.56, or $1,234 when there are no cents. */
export const moneyShort = (v) => moneyCents(v).replace(/\.00$/, '');

/** Whole-number percent from a ratio (0.073 → "7%"). design.md default. */
export function percent(v) {
  return orDash(v, (n) => Math.round(n * 100) + '%');
}

/** Two-decimal percent from a ratio (0.0730 → "7.30%") — for headline rates. */
export function percent2(v) {
  return orDash(v, (n) => noMinusZero((n * 100).toFixed(2)) + '%');
}

/** Two-decimal ratio (1.192 → "1.19") — DSCR, 1% rule. */
export function ratio(v) {
  return orDash(v, (n) => noMinusZero(n.toFixed(2)));
}

/** Editable percent field value: a stored ratio → the bare number the user
 *  reads/edits (0.0619 → "6.19"), float-representation cruft removed and no "%"
 *  sign (the field renders the sign separately). Blank/non-finite → "" so the
 *  input shows empty rather than "NaN". */
export function percentInput(v) {
  if (v === '' || v == null) return '';
  const n = typeof v === 'number' ? v : parseFloat(v);
  if (!Number.isFinite(n)) return '';
  return String(parseFloat((n * 100).toFixed(6)));
}

/** K/M suffix above 999 (1200 → "1.2K", 2400000 → "2.4M"); else the integer. */
export function compact(v) {
  return orDash(v, (n) => {
    const a = Math.abs(n), sign = n < 0 ? '-' : '';
    if (a >= 1e6) return sign + (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return sign + (a / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return sign + Math.round(a).toLocaleString('en-US');
  });
}

/** Compact money for card KPIs: "$1.2K", "$2.4M", "-$400". */
export function moneyCompact(v) {
  return orDash(v, (n) => dollars(n, compact(Math.abs(n))));
}

/** A stored amount as its field shows it at rest: "$1,300,000", with cents only
 *  when it has some. '' stays '' (an empty field). */
export function moneyField(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? dollars(n, numberField(Math.abs(n))) : '';
}
/** The same without the $: "11,562". */
export function numberField(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) : '';
}

/** "Jun 4", with the year when it is not this one. Takes a day ("2026-06-04", read
 *  as that calendar day) or a full timestamp. */
export function shortDate(v) {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00' : v);
  if (!v || Number.isNaN(d.getTime())) return DASH;
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
}

/** "Dec 2028", from a Date. */
export const monthYear = (d) => d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Plain integer with thousands separators (2400 → "2,400"). */
export function integer(v) {
  return orDash(v, (n) => Math.round(n).toLocaleString('en-US'));
}

