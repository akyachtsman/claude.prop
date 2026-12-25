// csv.js — a table as CSV text for a spreadsheet. Pure.

// Quoted when it needs to be. Text starting with = + - @ gets a leading
// apostrophe, so a pasted-in name is never run as a formula.
function csvCell(v) {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return '';
  if (typeof v === 'number') return String(Number(v.toFixed(6)));
  const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** `rows` (arrays of numbers, text or null) as CSV, one line each. */
export const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
