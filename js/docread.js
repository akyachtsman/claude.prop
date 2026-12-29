// docread.js — what a rent roll or an offering memorandum says, out of the pages
// js/doclines.js makes of it (FR-57). Pure: no DOM, no storage, no network. It
// proposes; nothing is stored until the person has seen it (js/views/import-review.js).
//
// The rules came from real documents: figures sit right of, above or below their
// label, headers run over several lines, names wrap around their row, titles are
// set l i k e  t h i s. So words are compared squashed, and a table's columns are
// placed four ways and the way whose cells fit best is kept.

import { INSURANCE_RATE, applyEstimates, customExpense } from './property.js';
import { integer } from './format.js';

const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9#%$/]/g, '');
const sum = (list, of) => list.reduce((s, x) => s + (of(x) || 0), 0);
const near = (a, b, share) => Math.abs(a - b) <= share * Math.max(Math.abs(a), Math.abs(b));

// ── one value ────────────────────────────────────────────────────────────
/** "$1,234.50", "($500)", "$ (500)", "$1.54M", "5,800 SF" → { v, dollar, rough }, or null. */
export function readNumber(text) {
  const t = String(text).replace(/[±*~]|\+\/-|approx\.?|approximately/gi, '').trim().replace(/^(usd?|us)\s*(?=\$?\s*\d)/i, '');
  const m = /^(\(?-?)\s*(\$)?\s*([(-]?)\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\d+,\d{2}|\.\d+)\s*(k|m|mm|million)?\s*\)?\s*(?:(?:\/|per )?\s*(?:mo|month|yr|year|annum|annually)\.?)?$/i.exec(t);
  if (!m) return /^\$\s*[-–—]$/.test(t) ? { v: 0, dollar: true, rough: false } : null;   // how Excel shows $0
  const by = !m[5] ? 1 : /^k$/i.test(m[5]) ? 1e3 : 1e6;
  const v = Number(/^\d+,\d{2}$/.test(m[4]) ? m[4].replace(',', '.') : m[4].replace(/,/g, '')) * by;   // "2000,50" is cents after a comma
  return Number.isFinite(v) ? { v: m[1] || m[3] ? -v : v, dollar: !!m[2], rough: by > 1 } : null;
}
/** How many of a figure's own period make a year, "$1,000/mo": 12, 1, or 0 when it does not say. */
const timesAYear = (text) => (/\d[km]?\s*(\/|per )?\s*mo(nth)?\.?$/i.test(text) ? 12 : /(yr|year|annum|annually)\.?$/i.test(text) ? 1 : 0);
// "$24.00/SF/yr" as "$24.00/yr": in a column of rents by the square foot, the unit is known.
const byFoot = (text) => bareRent(text).replace(/\s*(\/|per )?\s*(r?sf|psf|sq\.?\s*ft\.?|square foot)(?![a-z])\.?/i, '');
// "1,000 RSF" as "1,000"; "$2,000 NNN" as "$2,000".
const bareSize = (text) => String(text).replace(/\s*(n?r|[nug])?(sf|sq\.?\s*ft\.?|square feet)\.?$/i, '');
const TYPE_AFTER = /([^a-z])[\s+,(]*\b(n{1,3}|mg|fsg?|(modified |triple |double )?(gross|net)|full service)\)?$/i;
const bareRent = (text) => String(text).trim().replace(TYPE_AFTER, '$1').trim();
const typeAfter = (text) => TYPE_AFTER.exec(String(text).trim())?.[2] || '';
const readPercent = (text) => { const m = /^±?\s*(\d{1,3}(?:\.\d+)?)\s*%/.exec(String(text).trim()); return m ? Number(m[1]) / 100 : null; };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthOf = (word) => MONTHS.findIndex((m) => m.startsWith(word.toLowerCase())) + 1;   // "Sept", not "Market"
const fullYear = (y) => (y.length === 4 ? Number(y) : (y >= '70' ? 1900 : 2000) + Number(y));
function isoDate(y, m, d) {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (!(y >= 1950 && y <= 2150 && m >= 1 && m <= 12) || (d && d > last)) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d || last).padStart(2, '0')}`;
}
// The dates in `text` as YYYY-MM-DD, in the order they stand. A month with no day is its last day.
function datesIn(text) {
  const t = String(text), found = [], days = [];
  const add = (m, iso) => { if (iso) found.push([m.index, iso]); };
  for (const m of t.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d/.-])/g)) add(m, isoDate(+m[1], +m[2], +m[3]));
  for (const m of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) add(m, +m[1] > 12 ? isoDate(fullYear(m[3]), +m[2], +m[1]) : isoDate(fullYear(m[3]), +m[1], +m[2]));   // "30.06.2031" has its day first
  for (const m of t.matchAll(/(^|[^\d/])(\d{1,2})\/(\d{4})\b/g)) add(m, isoDate(+m[3], +m[2]));
  for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+(?:of )?([a-z]{3,})(?:\.\s*|[\s,-]+)(\d{4}|\d{2})\b/gi)) {
    const month = monthOf(m[2]);
    if (month) { add(m, isoDate(fullYear(m[3]), month, +m[1])); days.push([m.index, m.index + m[0].length]); }
  }
  for (const m of t.matchAll(/\b([a-z]{3,})(?:\.\s*|[\s,-]+)(?:(\d{1,2})(?:st|nd|rd|th)?(?:,\s*|[\s-]+))?['’]?(\d{4}|\d{2})\b/gi)) {
    const month = monthOf(m[1]);
    // "June 30" is a day with no year; "Jun-30" and "Jun '30" are a month and its year.
    if (!m[2] && m[3].length === 2 && +m[3] <= 31 && !/['’-]/.test(m[0])) continue;
    // "Jan-2025" within "01-Jan-2025" is not a date of its own.
    if (month && !days.some(([from, to]) => m.index >= from && m.index < to)) add(m, isoDate(fullYear(m[3]), month, m[2] ? +m[2] : 0));
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, iso]) => iso);
}
/** The last date in `text`, or ''. */
export const readDate = (text) => datesIn(text).pop() || '';
const isNothing = (t) => /^(?:[-–—]+|n\/?a|none|tbd|nil)\.?$/i.test(t.trim());
// A dash or "N/A" leaves a thing unsaid as much as an empty cell does.
const says = (t) => !!t.trim() && !isNothing(t);
// A lease the document says has no end. Any other words with no date in them are only not understood.
const NO_END = /^\W*(mtm|m-t-m|m\/m|month(ly)?\b|year[- ]to[- ]year|hold(ing)?[- ]?over|(tenan(t|cy) )?at will)/i;
const endOf = (t) => ({ end: NO_END.test(t), unclear: says(t) && !NO_END.test(t) && !readDate(t) });

/** A yearly increase as a ratio, or undefined: "3%", "3% annually", not "10% every 5 years",
 *  nor a bare "10%", which is the size of a step at an option. */
export function readIncrease(text) {
  const t = String(text), m = /(\d{1,2}(?:\.\d+)?)\s*%/.exec(t);
  if (!m || /every\s+(?!year)|\d\s*-?\s*y(ea)?rs?\b|cpi|option/i.test(t)) return undefined;
  const bare = /^\s*\d{1,2}(\.\d+)?\s*%\s*$/.test(t), yearly = /ann|year|yr|p\.?a\.?/i.test(t);
  const v = Number(m[1]) / 100;
  return (yearly ? v <= 0.15 : bare && v <= 0.06) ? Math.round(v * 1e5) / 1e5 : undefined;
}
// Renewal options as their count and length; the rent in each is left to the lease.
const readOptions = (text) => (isNothing(text) ? '' : text.split(/\s+(?=Option 1\b)/i)[0].slice(0, 120));
// Whether the tenant pays its share of taxes, insurance and upkeep.
// Whether the words name a lease type at all: a "Type" column may say "Office" or "2BR".
const leaseType = (t) => !isNothing(t) && /\bn{1,3}\b|\bnet\b|triple|gross|absolute|modified|full service|\b(mg|fsg?|ig)\b/i.test(t);
const paysShare = (t) => !/\b(non|not)\b[\s-]*(a |an )?(n{1,3}\b|net\b|triple)/i.test(t) && /\bn{2,3}\b|triple|\bnet\b/i.test(t) && !/gross/i.test(t);

// ── the rent roll ────────────────────────────────────────────────────────
const HEADER_WORDS = new Set(('tenant tenants name unit suite ste space apt bay no number rent rents rental rate price base current monthly annual month months year years yr mo per sf rsf psf sq ft feet foot square footage gla nra area size leased rentable '
  + 'lease expiration expires expiry exp end ends ending start commence commencement commenced date dates term terms remaining type structure recovery recoveries reimb reimbursement reimbursements ann increase increases incr escalation escalations '
  + 'bump bumps amount amounts options option renewal renewals market pro forma proforma approx approximate bldg building additional total totals share rata status bd ba br bed beds bath baths floor sales tax scheduled actual in place deposit security other charges cam nnn notation notes of occupancy '
  + 'thru through maturity dt opts occupied potential from to move out resident lessee occupant annualized or and the s annually leases building gross net').split(' '));
const headerCell = (t) => { if (/\d/.test(t)) return false; const w = t.toLowerCase().replace(/[^a-z]+/g, ' ').trim(); return w ? w.split(' ').every((x) => HEADER_WORDS.has(x)) : /^[#%$/ ]+$/.test(t); };
const isTitle = (t) => /^(rentroll|rentdetails|tenantsummary|leasesummary|scheduleofleases|rentschedule|commercialrentroll)$/.test(squash(t));

const UNIT = /^(unit|suite|ste|space|apt|bay)(#|no|number|name|s)?(or(unit|suite)#?)?$|^#$|^(unit\/suite|suite\/unit)#?$/;
function kindOf(label) {
  const k = squash(label);
  if (/^(recovery|recoveries|reimbursements?|reimbursement(type|structure)|expenserecovery|recovery\/?(lease)?type|leasetype|leasestructure|type|structure|expensestructure)$/.test(k)) return { kind: 'pays' };
  if (/^(remaining)?(options?|opts?|extensions?)(remaining)?$/.test(k)) return { kind: 'options' };
  if (/reimb|recover|charges|deposit|prorata|share|notation|%of|salestax$|remaining/.test(k)) return { kind: '' };
  if (/increase|escalat|bump|incr/.test(k) && /option|date/.test(k)) return { kind: '' };
  if (/expir|(^|lease|term|rent)exp(s|d|dt|date|on)?$|^(current)?(lease|term)?(thru|through|maturity|ending)(date)?$|leaseend|termends?$|^lxp$|^lxd$|enddate|^ends?$|leaseto|^to$|termination|moveout|^exp$/.test(k)) return { kind: 'end' };
  if (/commenc|start|movein|leasefrom|^from$/.test(k)) return { kind: 'start' };
  if (/increase|escalat|bump|incr/.test(k)) return { kind: 'increase' };
  if (/option|renewal/.test(k)) return { kind: 'options' };
  if (/^(leaseterm|term|leasedates?|leaseterms)$/.test(k)) return { kind: 'end', weak: true };
  if (/status|^occupied$/.test(k)) return { kind: 'status' };
  if (UNIT.test(k)) return { kind: 'unit' };
  const yearly = /annual|year|\byrs?\b|\/ann/i.test(label), monthly = /month|\bmn?th?ly\b|\b(mo|mn?th)\b/i.test(label);   // on the words: "monthlyrent" holds a "yr"
  const period = yearly === monthly ? '' : yearly ? 'yr' : 'mo';
  const guess = /market|proforma|potential/.test(k);
  if (/rent(?!able)|rate|price|base|\$/.test(k) && /psf|\/r?sf|persf|persq|\/sq/.test(k)) return guess ? { kind: '' } : { kind: 'psf', period, rank: /total|gross/.test(k) ? 0 : /base/.test(k) ? 2 : 1 };
  if (/rent|^(monthly|annual|annually|permonth|peryear|monthlyamount|annualamount|monthlyincome|annualincome|leaseamount)$/.test(k) && !/rentable/.test(k)) {
    return guess ? { kind: '' } : { kind: 'rent', period, rank: /base/.test(k) ? 2 : /total|gross/.test(k) ? 0 : 1 };
  }
  if (k === 'total') return { kind: 'rent', period: '', rank: -1 };   // an apartment rent roll's rent and charges
  if (/sqft|squaref|footage|sf|gla|nra|area|^size$|unitsize/.test(k)) return { kind: 'sf' };
  if (/tenant|lessee|occupant|resident|^leasee(name)?$|^name$|^(company|business|customer|dba)(name)?$|^(trade|lease)name$/.test(k) && !/total/.test(k)) return { kind: 'name' };
  if (/^(first|given)(name)?$/.test(k)) return { kind: 'first' };
  if (/^(last|family)(name)?$|^surname$/.test(k)) return { kind: 'last' };
  if (/^bd|^br$|bed/.test(k)) return { kind: 'beds' };
  return { kind: '' };
}

// "10 units, 1BR/1BA, 600 SF, $1,500": a table of the kinds of unit, one line for many tenants.
const isMix = (labels, has) => !has('name') && !has('end') && !has('start') && !has('status')
  && labels.some((k) => /^(#|no|numberof|total|unit)?(of)?(units|count)#?$|^(qty|quantity)$|^(avg|average)(unit)?(sf|sqft|size|rent|squarefeet)/.test(k));

// The header around line `i`: its lines, and one column for each stack of words.
function headerAt(page, i) {
  const { lines } = page, line = lines[i];
  if (line.cells.filter((c) => !isTitle(c.text)).length < 3) return null;
  // A row of figures is a tenant's, whatever stands above it; a year may be a heading.
  if (line.cells.filter((c) => readDate(c.text) || (readNumber(c.text) && !/^20\d\d$/.test(c.text.trim()))).length > 1) return null;
  const band = [line];
  const joins = (l, next) => l && Math.abs(l.y - next.y) <= 2.2 * Math.max(l.h, next.h) && l.cells.every((c) => headerCell(c.text) || isTitle(c.text));
  let from = i, to = i;
  while (from > 0 && i - from < 4 && joins(lines[from - 1], lines[from])) { from -= 1; band.unshift(lines[from]); }
  while (to < lines.length - 1 && to - i < 4 && joins(lines[to + 1], lines[to])) { to += 1; band.push(lines[to]); }
  const widest = band.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
  const cols = widest.cells.map((c) => ({ x0: c.x0, x1: c.x1, parts: [[widest.y, c.text]] }));
  for (const l of band) {
    if (l === widest) continue;
    for (const c of l.cells) {
      if (isTitle(c.text)) continue;
      const over = cols.filter((col) => Math.min(col.x1, c.x1) - Math.max(col.x0, c.x0) > 0);
      if (over.length > 1 && l.y < widest.y) continue;   // a heading over several columns
      const col = over[0];
      if (!col) cols.push({ x0: c.x0, x1: c.x1, parts: [[l.y, c.text]] });
      else { col.parts.push([l.y, c.text]); col.x0 = Math.min(col.x0, c.x0); col.x1 = Math.max(col.x1, c.x1); }
    }
  }
  cols.sort((a, b) => a.x0 - b.x0);
  for (const col of cols) { col.label = col.parts.sort((a, b) => a[0] - b[0]).map((p) => p[1]).join(' '); Object.assign(col, kindOf(col.label)); }
  const has = (k) => cols.some((c) => c.kind === k);
  // Without a list of units, "Total" is the rent and charges together, and not the rent.
  if (!(has('sf') && has('unit'))) for (const c of cols) if (c.rank === -1) Object.assign(c, { kind: '', rank: undefined });
  if (isMix(cols.map((c) => squash(c.label)), has)) return null;
  const ok = cols.length >= 3 && (has('name') || has('unit') || has('last')) && (has('rent') || has('psf')) && (has('sf') || has('end') || has('beds') || has('name') || has('pays') || page.grid);
  return ok ? { from, to, cols } : null;
}

// Which column a cell stands in: a PDF centres or right-aligns its figures under a
// header that starts elsewhere, so each way of reading is tried.
const mid = (c) => (c.x0 + c.x1) / 2;
const PLACINGS = {
  overlap: (cols) => (c) => {
    const o = cols.map((k) => Math.min(k.x1, c.x1) - Math.max(k.x0, c.x0));
    return o.indexOf(Math.max(...o));
  },
  left: (cols) => (c) => { let i = 0; while (i + 1 < cols.length && cols[i + 1].x0 <= mid(c)) i += 1; return i; },
  right: (cols) => (c) => { const i = cols.findIndex((k) => mid(c) <= k.x1); return i < 0 ? cols.length - 1 : i; },
  centre: (cols) => (c) => { const d = cols.map((k) => Math.abs(mid(k) - mid(c))); return d.indexOf(Math.min(...d)); },
};
const TOTAL = /\b(center|property|portfolio|complex|overall|grand) totals?$|^(grand|sub[- ]?)?totals?\b|^(total|gross|occupied|leased|average|avg)\b|^\d+ units?$/i;
// "Total Wine & More" is a tenant: words a total line would not use, in the names, over
// figures that are not the rows above added up.
const TOTAL_WORDS = /^(sum|sub|subtotals?|totals?|grand|average|avg|vacant|occupied|leased|units?|spaces?|suites?|tenants?|center|centre|property|portfolio|complex|overall|project|scheduled|income|revenue|effective|leasable|rentable|weighted|r?sf|nnn)$/;
const inTotals = (text) => /totals?$/i.test(text) || text.toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').every((w) => TOTAL_WORDS.test(w) || HEADER_WORDS.has(w));
// "Gross" or "Occupied" in a first column of lease types or statuses, with a tenant beside it.
const hasTenant = (l, place, cols) => !/total/i.test(l.cells[0].text) && l.cells.slice(1).some((c) => {
  const { kind } = cols[place(c)];
  return /[a-z\d]/i.test(c.text) && (kind === 'name' ? /[a-z]{2}/i.test(c.text) : kind === 'unit' && cols[place(l.cells[0])].kind !== 'name' && place(c) !== place(l.cells[0]));
});
// "Annual Rent 42,000" under the tenants: a sum with no "Total", and no figures of a tenant's own.
function isSummary(l, place, cols) {
  const { text } = l.cells[0], figures = l.cells.slice(1).filter((c) => readNumber(c.text)).length;
  if (!figures || !inTotals(text) || !/\b(rents?|rental|income|revenue|price|area|size|occupancy|r?sf)\b/i.test(text) || hasTenant(l, place, cols)) return false;
  return !l.cells.slice(1).some((c) => readDate(c.text) || /[a-z]{2}/i.test(c.text)) && (figures === 1 || /^(annual|yearly|monthly|gross|net|base|scheduled|current|potential|actual|effective)\b/i.test(text));
}
function isTotal(l, place, cols, above, sheet) {
  const { text } = l.cells[0];
  if (!TOTAL.test(text) || hasTenant(l, place, cols)) return false;
  if (cols[place(l.cells[0])].kind !== 'name' || inTotals(text)) return true;
  const figures = l.cells.slice(1).map((c) => ({ k: place(c), n: readNumber(c.text) })).filter(({ k, n }) => n && ['sf', 'rent'].includes(cols[k].kind));
  return (!figures.length && !sheet) || (figures.length > 0 && figures.every(({ k, n }) => near(n.v, sum(above, (row) => (row.anchor && row.at.has(k) ? (readNumber(row.at.get(k)) || { v: 0 }).v : 0)), 0.002)));
}
// Where the costs, the income or the notes begin. With figures beside it, only when the
// words are a cost's own: a tenant may be called "Income Tax Services".
const isSection = (l) => {
  const { text } = l.cells[0], figures = l.cells.slice(1).some((c) => readNumber(c.text));
  return /^(notes?:?$|operating expenses)/i.test(text) || (!figures ? /^(notations|gross income|(annual |property )?(expenses?|income)\b)/i.test(text)
    : /^((total )?expenses?|(gross )?income|((real estate|property) )?tax(es)?|(property )?insurance|utilities|repairs( (&|and) maintenance)?|cam|(property )?management( fees?)?)\W*$/i.test(text));
};
// One group's total: it says so, or more rows and a grand total come after it.
function partOnly(page, i, cols, place) {
  if (/^sub/i.test(page.lines[i].cells[0].text)) return true;
  if (/grand/i.test(page.lines[i].cells[0].text)) return false;
  for (let j = i + 1, rows = 0; j < page.lines.length && !headerAt(page, j); j += 1) {
    const { cells } = page.lines[j];
    if (/^grand total/i.test(cells[0].text)) { if (rows > 0) return true; break; }
    if (cells.length > 2 && !(TOTAL.test(cells[0].text) && inTotals(cells[0].text) && !hasTenant(page.lines[j], place, cols))) rows += 1;
  }
  // Or by the figures: a later total is this one and the rows between, or those rows alone.
  return cols.some(({ kind }, k) => {
    if (!['sf', 'rent'].includes(kind)) return false;
    const at = (l) => { const c = l.cells.find((x) => place(x) === k && readNumber(x.text)); return c ? readNumber(c.text).v : null; };
    const first = at(page.lines[i]);
    if (!first) return false;
    for (let j = i + 1, group = 0, all = first, rows = 0; j < page.lines.length && !headerAt(page, j) && !isSection(page.lines[j]); j += 1) {
      const l = page.lines[j], v = at(l);
      const sums = TOTAL.test(l.cells[0].text) && !hasTenant(l, place, cols);
      if (sums && rows && v && (near(v, all, 0.002) || near(v, group, 0.002))) return true;
      if (sums && inTotals(l.cells[0].text)) { if (rows) return false; continue; }
      if (l.cells.some((c) => cols[place(c)].kind === 'name') && l.cells.some((c) => ['sf', 'rent'].includes(cols[place(c)].kind) && readNumber(c.text)?.v > 0)) rows += 1;
      group += v || 0; all += v || 0;
    }
    return false;
  });
}
const SUBTOTAL = /\w[)\]]? totals?\W*$/i;   // one part's total, with more rows after it
const EMPTY = /^(?!.*\bno[nt]?\W+vacan)(\s*(vacant|available|vacancy)\b|.*\bvacant\b|\s*to be leased)/is;
// A tenant's name may hold the word ("The Vacant Lot Cafe"): with rent paid, and words an empty
// space would not have, it is one. "Vacant - north end" and "formerly Acme" are still empty.
const NO_ONE = /\b(vacant|vacancy|available|to be leased|to let|unoccupied|unleased|empty|spaces?|suites?|ste|units?|bays?|floors?|leas(e|es|ing)|for|now|immediately|currently|office|retail|warehouse|industrial|medical|restaurant|shell|spec|end ?cap|inline|market|asking|pro ?forma|rents?|projected|the|is|and|at|as of|sf)\b|\b(former|prev|was)[\s\S]*|[^a-z\s]+/gi;
const FREE = /\b(available|leasing|for (lease|rent)|to let|unoccupied|unleased|empty)\b/i;
const emptyName = (t, rent) => (!EMPTY.test(t) ? FREE.test(t) && !/[a-z]{2}/i.test(t.replace(NO_ONE, ' ')) : !(rent > 0 && !/\b(vacant|vacancy|available|leased)\s*[-–—:(,/]/i.test(t) && /[a-z]{2}/i.test(t.replace(NO_ONE, ' '))));
const isDateish = (t) => !!readDate(t) || isNothing(t) || /^(mtm|m-t-m|month[- ]to[- ]month|vacant)/i.test(t);

function fits(col, text) {
  const n = readNumber(col.kind === 'sf' ? bareSize(text) : bareRent(text));
  switch (col.kind) {
    case 'sf': return n && !n.dollar && n.v >= 50 && n.v < 5e6;
    case 'psf': { const r = readNumber(byFoot(text)); return !!r && r.v >= 0 && r.v < 1000; }
    case 'rent': return isNothing(text) || (!!n && n.v >= 0);
    case 'end': case 'start': return isDateish(text) || (col.weak && /\d/.test(text));
    case 'name': case 'first': case 'last': return /[a-z]/i.test(text) && !n;
    case 'unit': return text.length <= 12;
    default: return null;
  }
}

const FIGURES = ['sf', 'rent', 'psf'];
// On a sheet, the columns of figures and dates that hold their own: a cell beside one, in a
// column with no heading (a note, the year's rent), is not part of it. Where the figures
// themselves stand beside their heading (it is over the "$"), the column is not among them.
function keepers(page, cols, start, place) {
  const own = new Map(), off = new Map(), both = new Set(), count = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  if (page.grid) for (const l of page.lines.slice(start)) {
    const here = new Set();
    for (const c of l.cells) {
      const k = place(c), { kind, weak } = cols[k];
      if (!(FIGURES.includes(kind) || (['end', 'start'].includes(kind) && !weak)) || !fits(cols[k], c.text) || isNothing(c.text)) continue;
      if (here.has(k)) both.add(k);
      here.add(k);
      count(under(cols[k], c) ? own : off, k);
    }
  }
  return new Set([...own.keys()].filter((k) => both.has(k) || own.get(k) >= (off.get(k) || 0)));
}
const under = (col, c) => Math.min(col.x1, c.x1) - Math.max(col.x0, c.x0) > 0;

function rowsUnder(page, head, start, placing) {
  const place = PLACINGS[placing](head.cols), { cols } = head;
  const lines = [], totals = [], kept = keepers(page, cols, start, place);
  // A total's bare figures belong to the column they stand in; one with words says itself what it is.
  const total = (l) => totals.push(l.cells.map((c) => ({ text: c.text, kind: readNumber(c.text) ? cols[place(c)].kind : '' })));
  let score = 0, end = page.lines.length, closed = false;
  for (let i = start; i < page.lines.length; i += 1) {
    const l = page.lines[i], first = l.cells[0].text;
    if (isTotal(l, place, cols, lines, page.grid)) {
      if (partOnly(page, i, cols, place)) { total(l); continue; }
      closed = true; end = i;
      for (let j = i; j < Math.min(page.lines.length, i + 6); j += 1) if (TOTAL.test(page.lines[j].cells[0].text) || j <= i + (l.cells.length > 1 ? 0 : 2)) total(page.lines[j]);
      break;
    }
    // The next table's heading is not the end of the last tenant's name.
    if (i > start && l.cells.length === 1 && /rentroll|rentschedule|proforma|stabilized/.test(squash(first)) && [1, 2, 3].some((n) => i + n < page.lines.length && headerAt(page, i + n))) { end = i; break; }
    if ((isSection(l) && l.cells[0].x0 <= cols[1].x1) || (i > start && headerAt(page, i))) { end = i; break; }
    // On a sheet, below an empty row: another table's headings, or costs with no headings.
    if (page.grid && lines.some((r) => r.anchor) && l.y - page.lines[i - 1].y > l.h * 1.5 && ((l.cells.length > 1 && l.cells.every((c) => /[a-z%$]/i.test(c.text) && !readNumber(c.text) && !readDate(c.text) && readPercent(c.text) === null && !EMPTY.test(c.text)) && !l.cells.some((c) => cols[place(c)].kind === 'name' && page.lines[i + 1] && !page.lines[i + 1].cells.some((x) => readNumber(x.text))))
      || [l, page.lines[i + 1]].every((x) => x && x.cells.length > 1 && lineKey(x.cells[0].text) && !x.cells.some((c) => ['rent', 'psf'].includes(cols[place(c)].kind) && readNumber(c.text))))) { end = i; break; }
    if (l.cells.length > 1 && l.cells.slice(0, 2).some((c) => SUBTOTAL.test(c.text))) { total(l); continue; }
    if (lines.some((r) => r.anchor) && isSummary(l, place, cols)) { if (!/annual|year|month/i.test(first)) total(l); continue; }
    const at = new Map();
    let clash = 0;
    for (const c of l.cells) {
      const k = place(c);
      if (!page.grid && cols[k].kind === 'name' && k + 2 < cols.length && c.x1 > cols[k + 2].x0) continue;   // a sentence across the table
      if (kept.has(k) && !under(cols[k], c)) continue;
      if (!at.has(k)) { at.set(k, c.text); continue; }
      // Words beside a figure do not spoil it; a period after it is a part of it.
      const had = at.get(k), both = `${had} ${c.text}`, figure = FIGURES.includes(cols[k].kind) && !fits(cols[k], both);
      clash += 1;
      at.set(k, figure && fits(cols[k], had) && !fits(cols[k], c.text) ? had : figure && !fits(cols[k], had) && fits(cols[k], c.text) ? c.text : both);
    }
    // A total with no word for it: no name, no unit, and every figure the rows above added up.
    const summed = [...at].filter(([k, t]) => ['sf', 'rent'].includes(cols[k].kind) && readNumber(t));
    if (summed.length && lines.filter((r) => r.anchor).length > 1 && ![...at.keys()].some((k) => ['name', 'unit'].includes(cols[k].kind))
      && summed.every(([k, t]) => near(readNumber(t).v, sum(lines, (r) => (r.anchor && r.at.has(k) ? (readNumber(r.at.get(k)) || { v: 0 }).v : 0)), 0.002))) {
      total(l); closed = true; end = i; break;
    }
    const figures = [...at].filter(([k, t]) => ['sf', 'rent', 'psf'].includes(cols[k].kind) && fits(cols[k], t) && !isNothing(t)).length;
    for (const [k, t] of at) { const f = fits(cols[k], t); if (f !== null) score += f ? 1 : -1; }
    score -= 2 * clash;
    // A line of rent alone, with dates of its own, is a later step of the lease above it;
    // so is one called "Year 2", and on a sheet one with nothing else at all.
    const unlet = [...at].some(([k, t]) => cols[k].kind === 'rent' && EMPTY.test(t)) && [...at.keys()].some((k) => cols[k].kind === 'unit')   // "Vacant" where the rent would be
      || (page.grid && [...at].some(([k, t]) => cols[k].kind === 'name' && (/^\s*(vacant|available)\s*$/i.test(t) || (fits(cols[k], t) && [...at].some(([n, x]) => (cols[n].kind === 'unit' && !headerCell(x)) || (cols[n].kind === 'end' && readDate(x)))))));   // or a space or tenant with no size and no rent
    const bare = (kinds) => ![...at.keys()].some((k) => kinds.includes(cols[k].kind)), named = [...at].filter(([k]) => cols[k].kind === 'name').map(([, t]) => t).join(' ');
    const step = lines.length > 0 && figures > 0 && (/^(lease )?(years?|yrs?|months?|option)\.? *\d/i.test(named) ? bare(['sf', 'unit', 'status'])
      : bare(['sf', 'name', 'unit', 'status', 'end']) && cols.some((c) => c.kind === 'sf') && (page.grid || [...at.values()].some((t) => readDate(t))));
    lines.push({ y: l.y, h: l.h, at: step ? new Map() : at, anchor: (figures > 0 || unlet) && !step });
    // On a sheet a unit's number alone, between two tenants', is a space with nobody in it.
    if (page.grid && at.size === 1 && !figures && !unlet && [...at].every(([k, t]) => cols[k].kind === 'unit' && /^((unit|suite|ste|apt|bay|space)\b\.? ?)?#?[a-z]?-?\d+-?[a-z]?$/i.test(t))) lines[lines.length - 1].alone = true;
  }
  const lastOf = lines.findLastIndex((r) => r.anchor), firstOf = lines.findIndex((r) => r.anchor);
  lines.forEach((r, i) => { if (r.alone && i > firstOf && i < lastOf) r.anchor = true; });
  return { lines, totals, score, end, closed };
}

// The best reading of the lines under a header, as rows of text by column.
function readRows(page, head, start) {
  const ways = (page.grid ? ['overlap'] : Object.keys(PLACINGS)).map((p) => rowsUnder(page, head, start, p));
  const best = ways.reduce((a, b) => (b.score > a.score ? b : a));
  const rows = best.lines.filter((l) => l.anchor).map((l) => ({ y: l.y, own: l.at, words: [...l.at].map(([k, text]) => ({ k, y: l.y, text })).filter(() => page.grid) }));
  if (rows.length) {
    if (!page.grid) for (let k = 0; k < head.cols.length; k += 1) gather(best.lines, rows, k);
  }
  const marks = head.cols.some((c) => c.kind === 'unit') ? -1 : head.cols.findIndex((c) => c.kind === 'name');   // where a small "1" is a footnote's
  const text = (row, k) => {
    const all = row.words.filter((w) => w.k === k).sort((a, b) => a.y - b.y).map((w) => w.text);
    const kept = k === marks && all.length > 1 ? all.filter((t) => !/^[\d*†]{1,2}$/.test(t)) : all;
    return kept.join(' ').trim();
  };
  return { ...best, rows: rows.map((r) => ({ ran: !page.grid, sheet: page.grid, at: `${page.where} ${r.y}`, from: Math.min(...head.cols.map((c) => c.x0)), to: Math.max(...head.cols.map((c) => c.x1)), own: r.own, of: (k) => (k < 0 ? '' : text(r, k)) })) };
}

// A column's words, given to the rows they belong to. Lines set close together are
// one piece of text and go to one row whole, the one it runs past or stands nearest
// (it may be centred on its row, or start beside it and run on below). Where the
// text of several rows touches, each line goes to the row nearest it.
function gather(lines, rows, k) {
  const runs = [];
  for (const l of lines) {
    if (!l.at.has(k)) continue;
    const run = runs[runs.length - 1], last = run && run[run.length - 1];
    if (last && l.y - last.y < 1.7 * Math.max(l.h, last.h)) run.push(l); else runs.push([l]);
  }
  const closest = (y) => rows.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
  // Text that starts beside its row and runs on below it, in every row: the rows'
  // figures stand level with the first line, never above the last.
  const below = rows.every((r) => !lines.some((l) => l.at.has(k) && l.y < rows[0].y)) && rows.every((r) => lines.some((l) => l.y === r.y && l.at.has(k)));
  for (const run of runs) {
    const from = run[0].y, to = run[run.length - 1].y, past = rows.filter((r) => r.y >= from - 1 && r.y <= to + 1);
    for (const l of run) {
      const row = below ? rows.filter((r) => r.y <= l.y + 1).pop() || rows[0] : past.length === 1 ? past[0] : past.length ? closest(l.y) : closest((from + to) / 2);
      row.words.push({ k, y: l.y, text: l.at.get(k) });
    }
  }
}

// Of two columns of names ("Resident" may hold the manager's own codes), the one with names in it.
const isName = (t) => /[a-z]{2}/i.test(t) && !/^[a-z]{0,3}[-_]?\d{3,}$/i.test(t.trim());
function tenantsFrom(rows, cols) {
  const nameAt = cols.map((c, i) => ({ i, n: c.kind === 'name' ? rows.filter((r) => isName(r.of(i))).length : -1 })).reduce((a, b) => (b.n > a.n ? b : a), { i: -1, n: -1 }).i;
  const col = (kind, more = () => true) => cols.findIndex((c) => c.kind === kind && more(c));
  const best = (period) => cols.map((c, i) => ({ c, i })).filter(({ c }) => c.kind === 'rent' && c.period === period).sort((a, b) => b.c.rank - a.c.rank)[0]?.i ?? -1;
  const at = {
    name: nameAt, unit: col('unit'), sf: col('sf'), beds: col('beds'), pays: col('pays'), options: col('options'), status: col('status'),
    end: col('end', (c) => !c.weak) >= 0 ? col('end', (c) => !c.weak) : col('end'), increase: col('increase', (c) => !/date/i.test(c.label)),
    mo: best('mo'), yr: best('yr'), rent: best(''), psf: cols.map((c, i) => ({ c, i })).filter(({ c }) => c.kind === 'psf').sort((a, b) => b.c.rank - a.c.rank || (b.c.period === 'yr') - (a.c.period === 'yr'))[0]?.i ?? -1,
  };
  const num = (r, k) => { const n = k < 0 ? null : readNumber((k === at.sf ? bareSize : bareRent)(r.own.get(k) ?? '')); return n ? n.v : null; };
  const read = rows.map((r) => {
    let name = r.of(at.name) || [col('first'), col('last')].map((k) => r.of(k)).filter(Boolean).join(' '), unit = r.of(at.unit);
    const lead = r.ran && /^(\d{1,4}[a-z]?)\s+(?=\D)(?!(hours?|hrs?|cents?|days?|eleven|dollars?)\b)/i.exec(name);   // a PDF may run the two columns together
    if (at.unit >= 0 && !unit && lead) { unit = lead[1]; name = name.slice(lead[0].length); }
    return { r, name, unit, sf: num(r, at.sf) || 0, mo: num(r, at.mo), yr: num(r, at.yr), rent: num(r, at.rent), psf: at.psf < 0 ? null : readNumber(byFoot(r.own.get(at.psf) ?? ''))?.v ?? null };
  });
  // Rent with no "month" or "year" in its header: over $6 a square foot is a year's.
  const byYear = (list) => { const s = list.filter((x) => x.v > 0).sort((a, b) => a.v - b.v); return s.length > 0 && s[Math.floor(s.length / 2)].v > 6; };
  // Or the figures say it themselves: "$24,000/yr".
  const words = rows.map((r) => String(r.own.get(at.rent) ?? '')).join(' '), saidYear = /(\/|per )\s*(yr|year|ann)|annually/i.test(words), saidMonth = /(\/|per )\s*mo|monthly/i.test(words);
  const spoken = at.rent >= 0 && saidYear !== saidMonth;
  const rentIsYearly = spoken ? saidYear : byYear(read.filter((x) => x.sf > 0 && x.rent > 0).map((x) => ({ v: x.rent / x.sf })));
  const psfIsYearly = at.psf >= 0 && (cols[at.psf].period ? cols[at.psf].period === 'yr' : byYear(read.map((x) => ({ v: x.psf || 0 }))));
  // Base rent before gross, whichever the period; then the month's, the year's, the one that does not say.
  const paid = [['mo', 1], ['yr', 12], ['rent', rentIsYearly ? 12 : 1]].filter(([k]) => at[k] >= 0).sort((a, b) => cols[at[b[0]]].rank - cols[at[a[0]]].rank);
  // A base rent by the square foot goes before a gross one in dollars, not before any other: it is the rounder figure.
  const byFeet = at.psf >= 0 && cols[at.psf].rank === 2 && paid.length > 0 && cols[at[paid[0][0]]].rank <= 0;
  const tenants = read.map((x) => {
    const { r } = x;
    const empty = emptyName(x.name, Math.max(x.mo || 0, x.yr || 0, x.rent || 0, x.psf || 0)) || EMPTY.test(r.of(at.status)) || (!x.name && EMPTY.test(r.of(at.end))) || ['mo', 'yr', 'rent'].some((k) => at[k] >= 0 && EMPTY.test(r.own.get(at[k]) ?? ''))
      || (!!x.unit && !x.name && ![x.mo, x.yr, x.rent, x.psf].some((v) => v > 0));   // no name and no rent
    const from = byFeet && x.psf !== null && x.sf ? null : paid.find(([k]) => x[k] !== null);
    const own = timesAYear(byFoot(r.own.get(from ? at[from[0]] : at.psf) ?? ''));
    const month = from ? x[from[0]] / (own ? 12 / own : from[1]) : (x.psf !== null && x.sf ? (x.psf * x.sf) / (own ? 12 / own : psfIsYearly ? 12 : 1) : 0);
    const where = x.unit ? `Unit ${x.unit.replace(/^(units?|suites?|ste|apts?)\b\.?\s*/i, '')}` : '';
    const t = {
      name: empty ? (where ? `Vacant (${where})` : 'Vacant') : x.name && !isNothing(x.name) ? x.name : where || 'Tenant',
      sf: Math.round(x.sf), monthlyIncome: empty ? 0 : Math.round(month * 100) / 100,
      leaseExpires: empty || NO_END.test(r.of(at.end)) ? '' : readDate(r.of(at.end)),   // "MTM since 1/1/2020"
      leaseOptions: empty ? '' : readOptions(r.of(at.options)),
    };
    // "7%" under "Annual Increase" is a yearly one, though a bare 7% might be a step.
    const each = at.increase >= 0 && /ann|year|yr/i.test(cols[at.increase].label) ? ' a year' : '';
    const increase = empty ? undefined : readIncrease(r.of(at.increase) + each);
    if (increase !== undefined) t.increase = increase;
    const type = at.pays >= 0 ? r.of(at.pays) : typeAfter(r.own.get(from ? at[from[0]] : at.psf) ?? '');
    if (!empty && paysShare(type)) t.pays = 'share';
    // Whether its rent rests on the guess below about months and years.
    const loose = !own && (from ? from[0] === 'rent' && !spoken : x.psf !== null && !cols[at.psf].period && (byFeet || at.rent < 0));
    return { tenant: t, empty, loose, unpriced: r.sheet && !!x.name && (!!x.unit || !!t.leaseExpires), exact: empty ? 0 : month, asking: empty ? Math.round(month * 100) / 100 : 0, said: { rent: !!from || (x.psf !== null && x.sf > 0), ...endOf(r.of(at.end)), options: says(r.of(at.options)) || /^none\W*$/i.test(r.of(at.options)), pays: leaseType(type) } };
  }).filter((x) => x.empty || x.tenant.monthlyIncome > 0 || x.tenant.sf > 0 || x.unpriced);
  const byRent = byFeet ? undefined : at.mo >= 0 !== at.yr >= 0 ? at.mo >= 0 : at.mo < 0 && at.rent >= 0 ? !rentIsYearly : undefined;
  return { list: tenants, at, monthly: byRent, byFeet, assumed: !spoken && tenants.some((x) => x.loose) && (byFeet || paid[0]?.[0] === 'rent' || (at.mo < 0 && at.yr < 0)) && (at.rent >= 0 && !byFeet ? (rentIsYearly ? 'yr' : 'mo') : at.psf >= 0 && !cols[at.psf].period ? (psfIsYearly ? 'yr' : 'mo') : '') };
}

const pageWords = (page) => page.lines.slice(0, 6).flatMap((l) => l.cells.map((c) => squash(c.text))).join(' ');
// A page of other buildings' sales or rents says so in a title, not in a sentence or a tenant's name.
const isComps = (page) => page.lines.slice(0, 6).some((l) => l.cells.some((c) => c.text.split(/\s+/).filter((w) => w.length > 1).length <= 7
  && /comparables|comps($|[^a-z]|map|summary|table|overview|analysis|continued)|comparable($|\W|sale|sold|rent|lease|propert|transaction|listing|building|center|multifamily|apartment|retail|office|industrial)|(sales?|rent(al)?|lease)comp(s|arison|$)|marketsurvey/.test(squash(c.text))));

// A rent roll set as two tables side by side, as the pages it would be one above the
// other: its header says every label twice.
function sideBySide(page) {
  if (page.grid) return [page];
  const at = page.lines.findIndex((l) => {
    const t = l.cells.map((c) => squash(c.text)), half = t.length / 2;
    return half >= 3 && Number.isInteger(half) && t.slice(0, half).join('|') === t.slice(half).join('|') && l.cells.every((c) => headerCell(c.text));
  });
  if (at < 0) return [page];
  const { cells } = page.lines[at], x = cells[cells.length / 2].x0 - 2;
  const part = (from, keep) => ({ ...page, lines: page.lines.slice(from).map((l) => ({ ...l, cells: l.cells.filter(keep) })).filter((l) => l.cells.length) });
  return [part(0, (c) => c.x0 < x), part(at, (c) => c.x0 >= x)];
}

// One lease's own terms beside its rent by year look like a table of tenants; these
// "names" give it away.
const LEASE_WORDS = /^(original )?(lease (type|term|guarant|commence|expir|start|end)|rent (commence|expir)|building size|options?$|(rental )?increases?$|property tax|type of ownership|roof|landlord resp)/i;

// What a table of rents is headed, above its header or as the top line of it: the
// rents hoped for, the rents now, or nothing said.
const HOPED = /proforma|stabilized|projected/, NOW = /current|inplace|actual|existing/;
function headed(page, head) {
  const first = head.cols[0], text = page.lines.slice(Math.max(0, head.from - 2), head.to + 1)
    .filter((l, i) => i + Math.max(0, head.from - 2) < head.from || (l.cells.length === 1 && l.cells[0].x0 <= first.x1))
    .flatMap((l) => l.cells.map((c) => squash(c.text))).join(' ');
  return HOPED.test(text) ? 'hoped' : NOW.test(text) ? 'now' : '';
}

function rentRolls(pages) {
  const found = [];
  pages.forEach((whole, p) => { if (!isComps(whole)) sideBySide(whole).forEach((page, half) => {
    // A roll that runs on to the next page, which may not repeat its header.
    const open = found[found.length - 1];
    let first = 0;
    if (open && !open.closed && open.page === p - 1 && !page.grid && !half) {
      const start = page.lines.findIndex((l) => l.cells.length >= 3);
      if (start >= 0 && start < 8 && !page.lines.slice(0, start + 3).some((l, j) => headerAt(page, j))) {
        const more = readRows(page, { cols: open.cols }, start);
        if (more.rows.length && more.score >= 2 * more.rows.length) {
          open.rows.push(...more.rows); open.page = p; open.closed = more.closed; open.totals = more.totals; first = more.end;
        }
      }
    }
    for (let i = first; i < page.lines.length; i += 1) {
      const head = headerAt(page, i);
      if (!head) continue;
      const got = readRows(page, head, head.to + 1);
      const label = headed(page, head), signature = head.cols.map((c) => `${c.kind}${c.period || ''}`).join();
      const last = found[found.length - 1];
      // The same columns again are the same roll, unless they are headed as another.
      const apart = last && (label === 'hoped' ? !last.guess : label === 'now' && last.guess);
      if (last && !apart && last.signature === signature && (half ? last.page === p : !last.closed && last.page >= p - (page.grid ? 0 : 1))) {   // each sheet is its own
        last.rows.push(...got.rows); last.page = p; last.closed = got.closed || !!half; last.totals = [...(half ? last.totals : []), ...got.totals];
      } else if (got.rows.length && got.score > 0) {
        found.push({ page: p, where: page.where, cols: head.cols, signature, rows: got.rows, totals: got.totals, closed: got.closed, guess: label === 'hoped' });
      }
      i = Math.max(i, got.end - 1, head.to);
    }
  }); });
  return found.map((f) => ({ ...f, ...tenantsFrom(f.rows, f.cols) })).filter((f) => f.list.some((x) => x.tenant.monthlyIncome > 0 || x.empty)
    && f.list.filter((x) => LEASE_WORDS.test(x.tenant.name)).length < 2);
}

// A rent roll against its own total line, the best check there is: 'rent', 'size',
// 'no' when they disagree, '' when it has no total.
function checked(roll) {
  const rent = sum(roll.list, (x) => x.tenant.monthlyIncome), asked = sum(roll.list, (x) => x.asking), size = sum(roll.list, (x) => x.tenant.sf);
  const said = roll.totals.flatMap((l) => l.flatMap((c) => [...c.text.matchAll(/(\$?)\s*(\d[\d,]*(?:\.\d+)?)(?![\d%])/g)].map((m) => {
    // In words, "2,000 SF" is a size whatever else the line gives.
    const size = !c.kind && !m[1] && (/^\s*(r?sf|sq)\b/i.test(c.text.slice(m.index + m[0].length)) || /\b(sf|gla|area|size|square feet)\W*$/i.test(c.text.slice(0, m.index)));
    return { kind: size ? 'area' : c.kind, dollar: !!m[1], v: Number(m[2].replace(/,/g, '')) };
  }))).filter((n) => n.v > 0);
  const has = (list, ...sums) => list.some((n) => sums.some((v) => v > 0 && near(n.v, v, 0.005)));
  // Rents against what stands under the rents; where nothing does, against anything but the size.
  const under = said.filter((n) => n.kind === 'rent'), rents = under.length ? under : said.filter((n) => n.kind !== 'area' && !(n.kind === 'sf' && has([n], size)));
  // By the period its rents are in, so that a year's rent never passes for a month's.
  const by = roll.monthly === undefined ? [1, 12] : [roll.monthly ? 1 : 12];
  if (has(rents, ...by.flatMap((k) => [rent * k, (rent + asked) * k]))) return 'rent';
  if (roll.list.length < 2 || !said.length) return '';
  if (roll.byFeet) return has(said, size) ? 'size' : '';   // its totals are of the gross rents, which were not read
  return !under.length && !said.some((n) => n.dollar || n.v > size * 1.01) && has(said, size) ? 'size' : 'no';
}

// ── labels and their values ──────────────────────────────────────────────
const money = (least, most) => (t) => { const n = readNumber(t.replace(/\s*\([^)]*(sf|unit|foot)\)$/i, '')); return n && n.v >= least && n.v <= most ? n : null; };
const area = (t) => {
  const n = readNumber(t.replace(/\s*(rentable\s*)?(sf|sq\.?\s*ft\.?|square feet)\.?.*$/i, ''));
  return n && !n.dollar && n.v >= 200 && n.v <= 2e7 ? n : null;
};
const whole = (least, most) => (t) => { const m = /^±?\s*([\d,]+)(?!\.\d)(?=$|[^\d%])/.exec(t); const v = m ? Number(m[1].replace(/,/g, '')) : NaN; return v >= least && v <= most ? { v } : null; };
const words = (re, most = 60) => (t) => (re.test(t) && t.length <= most ? { v: t } : null);
const share = (least, most) => (t) => { const v = readPercent(t); return v !== null && v >= least && v <= most ? { v } : null; };

// What an offering says about itself. `label` is compared squashed; `stack` lets
// the value stand above or below its label (only where it can be told from others).
const FACTS = [
  { key: 'price', label: /^(asking|list|listing|offering|offered|purchase|sale)?price$|^offeredat$/, read: money(5e4, 2e9), stack: true, dollar: true },
  { key: 'noi', label: /^(currentannual|current|asis|inplace|annual|year1|actual|estimated)?(noi|netoperatingincome)(actual|current)?$/, read: money(1e3, 2e8), stack: true, dollar: true },
  { key: 'noi', label: /^(proforma|stabilized|projected)(noi|netoperatingincome)$/, read: money(1e3, 2e8), stack: true, dollar: true, less: 2 },
  { key: 'cap', label: /^(current|asis|inplace|goingin|year1|actual)?cap(rate)?$|^capitalizationrate$/, read: share(0.01, 0.2), stack: true },
  { key: 'cap', label: /^(proforma|stabilized|projected)caprate$/, read: share(0.01, 0.2), stack: true, less: 2 },
  { key: 'occupancy', label: /^(current|physical|economic)?(occupancy|occupied|%?leased)(actual|current)?$/, read: share(0, 1), stack: true },
  { key: 'rentableSF', label: /^(sf|sqft|size|area|squarefeet|squarefootage)$/, read: area, less: 1 },
  { key: 'rentableSF', label: /^(total|net|gross|approximate)?(rentable|leasable|leaseable|building|property)(sf|sqft|squarefeet|squarefootage|area|size|gla)$|^total(sf|sqft|squarefeet|area|size)$|^(gla|nra|rsf|gba|rentablesf|grossleas(e)?ablearea|netrentablearea|totalrentablearea|buildingsqft|buildingsize\/?sf|improvements)$/, read: area, stack: true, sf: true },
  { key: 'yearBuilt', label: /^(year|yr)built(\/?reno(v?ated|vated)?|\/?remodeled)?$|^built(in)?$/, read: (t) => { const m = /\b(18[5-9]\d|19\d\d|20[0-4]\d)\b/.exec(t); return m && t.length < 40 ? { v: m[1] } : null; }, stack: true },
  { key: 'lotSize', label: /^(lot|land|site|parcel)(size|area|acreage|acres|sizeacres|sizeac|areaacres|sqft|sf|sizesf)$|^acreage$|^acres$/, read: words(/\d/) },
  { key: 'zoning', label: /^(current)?zon(ing|ed)$/, read: words(/^[\w][\w .,/()&-]*$/, 40) },
  { key: 'parking', label: /^(total)?parking(spaces|stalls|ratio)?$/, read: words(/\d/, 40) },
  { key: 'apn', label: /^(apn|ain|parcel(number|no|#|id)?s?|parcelnumbers|assessorsparcel(number|no)?s?|taxid)(#|s)?$/, read: words(/\d[\d\s.-]{5,}/, 60) },
  { key: 'units', label: /^(total)?(numberof|#of|no\.?of)?units$/, read: whole(2, 2000) },
];

function facts(pages) {
  const votes = new Map();
  const vote = (f, got, weight, where, text) => {
    if (!got) return;
    if (!votes.has(f.key)) votes.set(f.key, []);
    const list = votes.get(f.key), w = weight - (f.less || 0) - (got.rough ? 0.5 : 0);
    const same = list.find((x) => (typeof got.v === 'number' ? near(x.v, got.v, got.rough || x.rough ? 0.01 : 0.0005) : x.v === got.v));
    if (!same) list.push({ v: got.v, w, where, text, rough: got.rough });
    else { same.w += w; if (same.rough && !got.rough) Object.assign(same, { v: got.v, rough: false, where, text }); }
  };
  for (const page of pages) {
    if (isComps(page)) continue;
    // In a list of each tenant's charges, "parking 50" is a fee.
    const charges = page.lines.some((l) => l.cells.length >= 3 && l.cells.some((c) => /^charges?(code|type|description)?$/.test(squash(c.text))));
    const table = new Set();   // a rent roll's own header says nothing about the building
    page.lines.forEach((l, li) => { const h = headerAt(page, li); if (h) for (let j = h.from; j <= h.to; j += 1) table.add(j); });
    page.lines.forEach((l, li) => table.has(li) || l.cells.forEach((c, ci) => {
      const inline = /^([^:|]{2,40}?)\s*(?:[:|]|\s[–—-])\s*(.+)$/.exec(c.text) || /^([a-z%][a-z% ]{2,30}?)\s+([$±]?\d.*)$/i.exec(c.text);
      const flipped = /^(\$?[\d.,]+[%mk]?)\s+(cap rate|noi|occupied|occupancy|leased)$/i.exec(c.text);
      const label = squash(c.text);
      for (const f of FACTS) {
        if (charges && f.key === 'parking') continue;
        if (inline && f.label.test(squash(inline[1]))) vote(f, f.read(inline[2].split(/\s[|]\s/)[0].trim()), 4, page.where, inline[2]);
        else if (flipped && f.label.test(squash(flipped[2]))) vote(f, f.read(flipped[1]), 4, page.where, flipped[1]);
        else if (f.label.test(label)) {
          const right = l.cells.slice(ci + 1).find((x) => /[a-z0-9]/i.test(x.text));
          const got = right && f.read(right.text);
          if (got) { vote(f, got, 3, page.where, right.text); continue; }
          if (!f.stack) continue;
          const reach = [1, -1].map((step) => {
            for (let j = li + step, n = 0; page.lines[j] && n < 3; j += step, n += 1) {
              const away = Math.abs(page.lines[j].y - l.y);
              if (away > (page.grid ? 10 : 4 * Math.max(l.h, page.lines[j].h))) return null;
              const over = page.lines[j].cells.find((x) => Math.min(x.x1, c.x1) - Math.max(x.x0, c.x0) > 0);
              if (!over) continue;
              const v = f.read(over.text), n2 = readNumber(over.text);
              const right2 = v && (!f.dollar || (n2 && n2.dollar)) && (!f.sf || /sf|sq/i.test(over.text) || step > 0);
              return right2 ? { got: v, away, text: over.text } : null;
            }
            return null;
          }).filter(Boolean).sort((a, b) => a.away - b.away)[0];
          if (reach) vote(f, reach.got, 2, page.where, reach.text);
        }
      }
    }));
  }
  const top = {}, first = (key) => votes.get(key)?.reduce((a, b) => (b.w > a.w ? b : a));
  // Of several incomes, the one the price and cap rate are made of is the property's.
  const [asked, capped] = [first('price'), first('cap')];
  if (asked && capped) for (const n of votes.get('noi') || []) if (near(n.v, asked.v * capped.v, 0.01)) n.w += 4;
  for (const key of votes.keys()) top[key] = first(key);
  // A price often stands alone, beside the income and cap rate that make it.
  if (!top.price && top.noi && top.cap) {
    const want = top.noi.v / top.cap.v;
    for (const page of pages) for (const l of page.lines) for (const c of l.cells) {
      const n = readNumber(c.text);
      if (!top.price && n && n.dollar && !n.rough && near(n.v, want, 0.005)) top.price = { v: n.v, where: page.where };
    }
  }
  return top;
}

// ── where it is ──────────────────────────────────────────────────────────
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ').join('|');
const SUFFIX = '(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Hwy|Highway|Pkwy|Parkway|Expy|Expressway|Ct|Court|Pl|Place|Cir|Circle|Ter|Terrace|Trl|Trail|Loop|Plaza|Route|Pike|Sq|Square)';
const TAIL = `,?\\s+(${STATES})\\.?,?\\s+(\\d{5})(?:-\\d{4})?(?!\\d)`;
const WITH_COMMA = new RegExp(`(\\d{1,6}(?:\\s?[-–&]\\s?\\d{1,6})?\\s+[\\w.'’#\\- ]{3,50}?)\\s*[,|·]\\s*([A-Za-z][A-Za-z.'’() ]{1,40}?)${TAIL}`, 'i');
const WITH_SUFFIX = new RegExp(`(\\d{1,6}(?:\\s?[-–&]\\s?\\d{1,6})?\\s+[\\w.'’#\\- ]{1,40}?\\b${SUFFIX}\\b\\.?(?:\\s+(?:N|S|E|W|NE|NW|SE|SW)\\b)?)[,|·]?\\s+([A-Za-z][A-Za-z.'’ ]{1,40}?)${TAIL}`, 'i');
// An address with no ZIP, its state in short or in full: read only when no other is given.
export const STATE_NAMES = { alabama: 'AL', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY',
  louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY' };
const NO_ZIP = new RegExp(`(\\d{1,6}(?:\\s?[-–&]\\s?\\d{1,6})?\\s+[\\w.'’#\\- ]{1,40}?\\b${SUFFIX}\\b\\.?(?:\\s+(?:N|S|E|W|NE|NW|SE|SW)\\b)?)\\s*[,|·]\\s*([A-Za-z][A-Za-z.'’ ]{1,40}?),\\s*(${STATES}|${Object.keys(STATE_NAMES).join('|')})\\b`, 'i');
const proper = (s) => (s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Nw|Ne|Sw|Se)\b/g, (d) => d.toUpperCase()) : s);
const DULL = /tenant|memorandum|offering|brochure|confidential|exclusiv|listed|for sale|price|cap rate|summary|address|overview|presented|contents|invest|^\W*$/i;

const place = (pages) => addressIn(pages, (t) => WITH_COMMA.exec(t) || WITH_SUFFIX.exec(t)) || addressIn(pages, (t) => NO_ZIP.exec(t));
function addressIn(pages, match) {
  const seen = new Map();
  pages.forEach((page, p) => {
    if (isComps(page)) return;
    page.lines.forEach((l, li) => l.cells.forEach((c, ci) => {
      const under = page.lines.slice(li + 1, li + 3).flatMap((b) => (b.y - l.y > (page.grid ? 10 : 3.5 * Math.max(b.h, l.h)) ? [] : b.cells.filter((x) => Math.abs(x.x0 - c.x0) < 12 || Math.abs(mid(x) - mid(c)) < 12)));
      const beside = l.cells[ci + 1];
      const tries = [c.text, ...(beside ? [`${c.text}, ${beside.text}`] : []), ...under.map((u) => `${c.text}, ${u.text}`)];
      for (const t of tries) {
        const m = match(t);
        if (!m) continue;
        // Whose address it says it is: the broker's is not the property's, however often it is printed.
        const said = `${ci ? l.cells[ci - 1].text : ''} ${t.slice(0, m.index)}`;
        if (/\b(brokers?|brokerage|contacts?|agents?|(presented|listed|marketed) by|corporate|headquarters)\b/i.test(said)) break;
        const key = squash(m[1] + (m[4] || m[2]));
        const had = seen.get(key) || { n: 0, street: m[1].trim(), city: m[2].trim(), state: STATE_NAMES[m[3].toLowerCase()] || m[3].toUpperCase(), zip: m[4] || '', where: page.where, page: p, line: li, cell: c, title: '', at: new Set() };
        // A footer, the same place on page after page, counts once.
        const at = Math.round(l.y / 4), again = !page.grid && li >= page.lines.length - 3 && had.at.has(at);
        had.at.add(at);
        had.n += (again ? 0 : p < 4 ? 2 : 1) + (/\b(property|subject|site|building)( street)? (address|location)\b/i.test(said) ? 1000 : 0);
        // The property's name is the line set just above its address.
        const above = page.lines[li - 1];
        const over = above && !page.grid && l.y - above.y < 4 * Math.max(above.h, l.h) && above.cells.find((x) => Math.abs(x.x0 - c.x0) < 12 || Math.abs(mid(x) - mid(c)) < 12);
        if (!had.title && over && over.text.length <= 50 && !/\d{3}|@|:/.test(over.text) && !DULL.test(over.text) && !/^(\S )+\S$/.test(over.text)) had.title = over.text;
        seen.set(key, had);
        break;
      }
    }));
  });
  const best = [...seen.values()].sort((a, b) => b.n - a.n)[0];
  if (!best) return null;
  return { ...best, street: proper(best.street), city: proper(best.city), title: best.title ? proper(best.title) : '' };
}

// The kind of property, by the words it uses most; null when it hardly says.
const TYPES = [['Multifamily', /multi-?family|apartment/gi], ['Industrial', /industrial|manufactur|flex space/gi], ['Warehouse', /warehouse|distribution cent/gi],
  ['Office', /office (?:building|space|park|property|suite|tower|condo)|medical office/gi], ['Retail', /retail|shopping cent|strip cent|storefront|restaurant/gi]];
function typeOf(pages) {
  const own = pages.filter((p) => !isComps(p)), text = (own.length ? own : pages).flatMap((p) => p.lines.map((l) => l.cells.map((c) => c.text).join(' '))).join(' \n');
  const counts = TYPES.map(([type, re]) => [type, (text.match(re) || []).length]).sort((a, b) => b[1] - a[1]);
  return counts[0][1] >= 3 && counts[0][1] >= 2 * counts[1][1] && counts[0][0] in INSURANCE_RATE ? counts[0][0] : null;
}

// ── expenses ─────────────────────────────────────────────────────────────
// Nor is what a tax is worked out from: its year, rate, parcel or the value taxed.
const NOT_EXPENSE = /^(property|realestate|re)?tax(year|able|id|parcel|rate|map|lot|block|code|basis|account|number|assess(ed|ment$))|value|millage|total|netoperating|^noi|vacan|debt|income|revenue|effective|cashflow|reimb|(^|[^n]|[^o]n|[^n]on)recover|perunit|caprate|^net|gross|principal|mortgage|loan|price|capital(?!reserve|repl)|depreciat|amorti[sz]|^interest|^(federal|state|corporate|and|&)*incometax/;
const NOT_RUNNING = /depreciat|amorti[sz]|^interest|incometax|principal|mortgage|debtservice|loan|capital/;   // costs, but not of running the building
const LINES = [
  // First what another row's words would catch: "Waste Management", "Payroll Taxes".
  [null, /(payroll|sales|income|franchise|employment|license|excise|business|receipts|occupancy|hotel|lodging|^use)(and)?tax|tax(return|prep|service|consult|appeal|advis|filing)|pest/], ['utilities', /waste|trash|garbage|refuse/],
  ['management', /manage|mgmt|^pmfee/], ['insurance', /insur|^ins(exp\w*)?$/], ['taxes', /tax|^ret$/], ['landscaping', /landscap|^garden(er|ing)|^grounds|^lawn/],
  ['cleaning', /janitor|cleaning|sweeping|washing/], ['cam', /^cam(?!era|pus|paign)|commonarea/], ['hoa', /^hoa|association/],
  ['maintenance', /maint|repair|waterproof/], ['utilities', /utilit|electric|water|sewer|^gas|power/], ['misc', /misc|^other(expenses?)?$|admin|generalexp/],
];
const inFull = (text) => text.replace(/\b(r\s*(&|and|\/)\s*m|m\s*&\s*r)\b/i, 'repairs').replace(/\bg\s*&\s*a\b/i, 'administrative');   // "R&M", "G&A"
// "Per Mo", "Mthly", "Yr" in full.
const spelled = (text) => String(text).replace(/\bmo(s?)\b/gi, 'month$1').replace(/\bmn?th?ly\b/gi, 'monthly').replace(/\bmn?th(s?)\b/gi, 'month$1').replace(/\byrs?\b/gi, 'year').replace(/\bqtr(ly)?\b/gi, 'quarter$1');
const PERIOD = /annual|year|month|\bytd\b|\b[pm]td\b|to[\s-]date|\bt-?12\b|trailing|actual|budget|pro ?forma|quarter|\bq[1-4]\b|\b[1-4]q|\b20\d\d\b|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;
// "Taxes & Insurance" as one figure: a line of its own, in place of the deal's two.
const bothIn = (label) => !/payroll|wage|salar|employ|worker|labor|personnel|staff|(sales|income) tax/i.test(label) && /tax/i.test(label) && /insur|\bins\b/i.test(label);
const lineKey = (said) => { const text = inFull(said), k = squash(text.replace(/\(.*$/, '')) || squash(text); return NOT_EXPENSE.test(k) || k.length > 45 ? null : (LINES.find(([, re]) => re.test(k)) || [null])[0]; };

// How many months a heading or a title covers: "YTD June 2026" is 6, "Q1 2026" 3. 0 when it does not
// say, -1 for a year to date with no month, -2 for "T3", which may be a year's already.
const QUARTER = /\bq[1-4]\b|\b[1-4]q(\d\d)?\b|\b(1st|2nd|3rd|4th|first|second|third|fourth) quarter\b/i;
const LAST_FEW = /\bt-?([1-9]|1[01])\b/i;
const COUNTS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const TO_DATE = /\bytd\b|year[\s-]*to[\s-]*date/i, SO_FAR = /\b[pm]td\b|(period|month)[\s-]*to[\s-]*date|current period/i;
function monthsCovered(said) {
  const text = spelled(said), dates = datesIn(text), fit = (n) => (n >= 1 && n <= 12 ? n : 0);
  if (/annuali[sz]ed/i.test(text)) return 12;
  const count = new RegExp(`\\b(\\d{1,2}|${COUNTS.join('|')})[\\s-]*months?\\b`, 'i').exec(text);
  if (count) return fit(Number(count[1]) || COUNTS.indexOf(count[1].toLowerCase()) + 1);
  if (QUARTER.test(text) || /\bquarter\b/i.test(text)) return 3;
  if (dates.length === 2 && /\d\s*([-–—]|to|thru|through)\s*[a-z\d]/i.test(text)) {
    const [[y, m, d], [y2, m2, d2]] = dates.map((x) => x.split('-').map(Number));
    const days = /\d{1,2}[/.-]\d{1,2}[/.-]\d|[a-z] \d{1,2}(st|nd|rd|th)?,/i.test(text);   // "6/30/2025 to 6/30/2026", not "Jan 2026 to Feb 2026"
    return fit((y2 - y) * 12 + m2 - m + (days && d > 1 && (d === d2 || (d < 28 && d > d2)) ? 0 : 1));
  }
  const between = /\b([a-z]{3,9})\.?\s*(?:[-–—]|to|thru|through)\s*([a-z]{3,9})\b/i.exec(text), [a, b] = between ? [monthOf(between[1]), monthOf(between[2])] : [0, 0];
  if (a && b) return ((b - a + 12) % 12) + 1;
  if (/\bmonth (of|end(ed|ing))\b/i.test(text)) return 1;
  return TO_DATE.test(text) ? lastMonth(text) || -1 : LAST_FEW.test(text) ? -2 : 0;
}
// The month the words end in: "June 2026", "as of 6/30/2026", "YTD June", "6/30".
const lastMonth = (text) => Number((datesIn(text).pop() || '').slice(5, 7)) || (/\b(\d{1,2})\/\d{1,2}\b/.exec(text) || [])[1] % 13
  || (String(text).match(/[a-z]{3,9}/gi) || []).map(monthOf).filter(Boolean).pop() || 0;

// Words about the building that may stand straight below its costs: not "Permits" or "Land Lease".
const NOT_NEXT = /^(price|cost(per|basis)|rent|per(sf|sqft|r?sf|square|foot|unit|door|month|year)|cap(rate|ital|$)|year|size|units?|buildings?(size|area|sf|sqft|$)|(lot|land)(size|area|sf|acre|$)|parking(spaces|stalls|ratio|$))/;
const REMARKS = /^(notes?|comments?|remarks?|details?|descriptions?|vendors?|payees?|providers?|sources?|basis|paidby|paidto|frequency|status)$/;
// `size` and `units` are the building's, for a table that gives its costs only by the
// square foot or by the unit.
function expenses(pages, size, units, now, roll) {
  const blocks = [], tenants = new Map((roll ? roll.rows : []).map((r) => [r.at, r]));   // lines that are a tenant's
  pages.forEach((page, p) => {
    if (isComps(page)) return;
    const rows = [], aside = new Map();   // a sheet's columns of remarks, from their heading down
    if (page.grid) page.lines.forEach((l, li) => l.cells.forEach((c) => { if (REMARKS.test(squash(c.text)) && l.cells.length > 2 && l.cells[0] !== c && !aside.has(c.x0)) aside.set(c.x0, li); }));
    page.lines.forEach((l, li) => l.cells.forEach((c, ci) => {
      if (aside.get(c.x0) < li) return;
      const t = tenants.get(`${page.where} ${l.y}`);
      if (readNumber(c.text) || !/[a-z]/i.test(c.text) || (t && c.x1 > t.from - 40 && c.x0 < t.to)) return;
      const values = [];
      for (const x of l.cells.slice(ci + 1)) {
        const n = readNumber(x.text);
        if (n) values.push({ v: Math.abs(n.v), sign: Math.sign(n.v), x0: x.x0, x1: x.x1, year: timesAYear(x.text) }); else if (/[a-z]{2}/i.test(x.text) && !(aside.get(x.x0) < li)) break;
      }
      rows.push({ li, l, c, key: lineKey(c.text), total: /^total((operating|annual)*|(operating|annual|yearly|property|building|estimated)*(expenses?|costs?|opex))$/.test(squash(c.text)), income: /^(total|effective|gross|net)\w*(income|revenue)/.test(squash(c.text)), values });
    }));
    // Labels in one column start, or end, at the same place.
    const aligned = (a, b) => Math.abs(a.c.x0 - b.c.x0) < 14 || (!page.grid && Math.abs(a.c.x1 - b.c.x1) < 5);
    const seeds = [];
    for (const r of rows) if (r.key && r.values.length && !seeds.some((x) => aligned(x, r))) seeds.push(r);
    for (const seed of seeds) {
      const col = rows.filter((r) => aligned(r, seed));
      // A label that runs on: its figure stands on the first line, its words end on the next.
      col.forEach((r, i) => { const next = col[i + 1]; if (r.values.length && !r.key && !r.total && next && !next.values.length && lineKey(next.c.text) && next.l.y - r.l.y < 2 * r.l.h) Object.assign(r, { key: lineKey(next.c.text), text: next.c.text }); });
      // Or a bracket opened on one line and closed on the next, with the figure there.
      col.forEach((r, i) => { const last = col[i - 1]; if (last && r.values.length && !last.values.length && lineKey(last.c.text) && /\([^)]*$/.test(last.c.text) && /^[^(]*\)/.test(r.c.text)) Object.assign(r, { key: lineKey(last.c.text), text: last.c.text.replace(/[\s,]*\([^)]*$/, '') }); });
      // Expenses come after the income: nothing above its total is one.
      const cost = col.filter((r) => r.key && r.values.length && !col.some((x) => x.income && x.li > r.li && !col.some((t) => t.total && t.li > r.li && t.li < x.li) && col.some((y) => y.key && y.values.length && y.li > x.li && y.li < x.li + 12)));
      // One statement may stand under another in the same column: each is a block of its own.
      for (let start = 0, above = 0; ;) {
        const first = cost.find((r) => col.indexOf(r) >= start);
        if (!first) break;
        let from = col.indexOf(first), to = from;
        // Lines the app has no name for may come first, under the "Expenses" title.
        const title = col.findLastIndex((r, i) => i >= start && i < from && !r.values.length && /expenses?$/.test(squash(r.c.text)));
        if (title >= 0 && first.li - col[title].li < 8) from = title + 1;
        for (let i = from; i < col.length; i += 1) {
          // The same line again, under a heading of its own, begins the next statement.
          if (col[i].key && col[i].values.length && col.slice(from, i).some((r) => r.values.length && squash(r.c.text) === squash(col[i].c.text))
            && page.lines.slice(col[to].li + 1, col[i].li).some((l) => l.cells.some((c) => /expenses?$|^(actual|proforma)/.test(squash(c.text))))) break;
          if (col[i].total && col[i].values.length) { to = i; break; }
          if (col[i].key && col[i].values.length && (i === from || col[i].li - col[to].li < 8)) to = i;
          else if (/noi|netoperating/.test(squash(col[i].c.text))) break;
          // With no total to end on, the lines straight below go on being expenses.
          else if (col[i].values.length && i === to + 1 && !NOT_EXPENSE.test(squash(col[i].c.text)) && !NOT_NEXT.test(squash(col[i].c.text)) && col[i].l.y - col[to].l.y < 2.2 * Math.max(col[i].l.h, col[to].l.h)) to = i;
        }
        // Lines the app has no name for, straight above the first it knows: under a plain
        // heading of the table, or where the total is only right with them.
        let lead = from;
        while (lead > start && col[lead - 1].values.length && !col[lead - 1].total && !NOT_EXPENSE.test(squash(col[lead - 1].c.text)) && !/rent/.test(squash(col[lead - 1].c.text)) && col[lead].li - col[lead - 1].li < 3) lead -= 1;
        if (lead < from) {
          const adds = (i, v) => near(sum(col.slice(i, to).filter((x) => !NOT_EXPENSE.test(squash(x.c.text))), (x) => (x.values.find((w) => Math.min(w.x1, v.x1) - Math.max(w.x0, v.x0) >= 0) || { v: 0 }).v), v.v, 0.002);
          const headed = lead > 0 && !col[lead - 1].values.length && /^(description|categor(y|ies)|account(name)?|(line)?items?|type)$/.test(squash(col[lead - 1].c.text));
          if (headed || (col[to].total && col[to].values.some((v) => adds(lead, v) && !adds(from, v)))) from = lead;
        }
        const inside = col.slice(from, to + 1).filter((r) => r.values.length || r.key), last = inside[inside.length - 1];
        // A rent roll just above has headings of its own, "Monthly Rent" say: they are not these costs'.
        let under = Math.max(above, inside[0].li - 6);
        for (let i = under; i < inside[0].li; i += 1) {
          const t = tenants.get(`${page.where} ${page.lines[i].y}`), h = !t && headerAt(page, i), at = inside[0].c;
          if (t ? at.x1 > t.from - 40 && at.x0 < t.to : h && at.x1 > h.cols[0].x0 - 40 && at.x0 < h.cols[h.cols.length - 1].x1) under = t ? i + 1 : Math.min(h.to + 1, inside[0].li);
        }
        const heads = page.lines.slice(under, inside[0].li);
        const keys = new Set(inside.map((r) => r.key).filter(Boolean));
        // "Water", "Gas" and "Electric" are three costs, though one line of the deal.
        const known = Math.max(keys.size, Math.min(3, new Set(inside.filter((r) => r.key && r.values.length).map((r) => squash(r.c.text))).size));
        const titled = heads.some((l) => l.cells.some((c) => /expenses?$/.test(squash(c.text).replace(/\(.*$/, ''))));
        const guess = heads.some((l) => l.cells.some((c) => /proforma/.test(squash(c.text)))) || (!above && /proforma/.test(pageWords(page)));
        if (keys.size) blocks.push({ p, page, inside, heads, keys, known, closed: last.total ? last : null, score: known + (last.total ? 2 : 0) + (titled ? 1 : 0) - (guess ? 1 : 0) });
        start = to + 1; above = last.li + 1;
      }
    }
  });
  // A statement that runs on to the next page: the same labels' edge, other costs, and the total at last.
  for (const a of [...blocks].reverse()) {
    const b = !a.closed && !a.page.grid && blocks.find((x) => x.p === a.p + 1 && x.closed && Math.abs(x.inside[0].c.x0 - a.inside[0].c.x0) < 14 && ![...x.keys].some((k) => a.keys.has(k)));
    if (b) Object.assign(a, { inside: [...a.inside, ...b.inside], closed: b.closed, known: a.known + b.known, keys: new Set([...a.keys, ...b.keys]), score: a.score + b.score });
  }
  const best = blocks.filter((b) => b.known >= 2).reduce((a, b) => (!a || b.score > a.score ? b : a), null);
  if (!best || best.score < (best.page.grid ? 2 : 3)) return null;
  // Several figures on a line (a year, a month, a square foot): the year's.
  // What makes a figure a year's: "Trailing 12 Months" is one already.
  const yearOf = (h) => {
    if (/quarter/.test(h)) return 4;
    if (/semiannual/.test(h)) return 2;
    if (!/month/.test(h) || /annual|year|twelvemonth/.test(h)) return 1;
    const m = /(?:^|\D)(\d{1,2})months?(?!ly)/.exec(h);
    return 12 / (m && +m[1] >= 1 && +m[1] <= 12 ? +m[1] : 1);
  };
  const over = (l, v) => l.cells.filter((c) => Math.min(c.x1, v.x1) - Math.max(c.x0, v.x0) > -4);
  const before = best.page.lines.slice(0, best.inside[0].li).filter((l) => !tenants.has(`${best.page.where} ${l.y}`));
  // The headings over a figure. Above the income, when nothing stands closer.
  const headsOf = new Map();
  const headed = (v) => {
    const at = best.page.grid ? v.x0 : `${v.x0} ${v.x1}`;
    if (!headsOf.has(at)) {
      const near = best.heads.flatMap((l) => over(l, v));
      const far = near.some((c) => /[a-z]/i.test(c.text)) ? null : before.findLast((l, i) => l.cells.length > 1 && !headerAt(best.page, best.page.lines.indexOf(l)) && over(l, v).some((c) => c.text.length < 45 && PERIOD.test(c.text)));
      headsOf.set(at, far ? over(far, v) : near);
    }
    return headsOf.get(at);
  };
  const head = (v) => headed(v).map((c) => squash(spelled(c.text))).join(' ');
  // What the page's own title says of all its columns: "Six Months Ended June 30, 2026".
  const titles = before.filter((l) => (l.cells.length === 1 || (l.cells.length <= 3 && !best.inside.some((r) => r.values.some((v) => over(l, v).length)))) && !headerAt(best.page, best.page.lines.indexOf(l))).map((l) => l.cells.map((c) => c.text).join(' ')).filter((t) => t.length < 110).reverse();
  const span = titles.filter((t) => /\bend(ed|ing)\b|\bytd\b|to[\s-]date|\bperiod\b|statement|expenses?|operating|income|p ?& ?l|profit|cash flow|^\W*(for )?(the )?[a-z]{3,9}\.? *('?\d+,? *)*([-–—]|to|thru|through) *[a-z]{3,9}\.? *['\d, ]+$|^[\s\d/.-]+((to|thru|through)[\s\d/.-]+)?$/i.test(t)).map((t) => [t, monthsCovered(t)]).find(([, n]) => n);
  const asOf = titles.map((t) => (/\d/.test(t) && datesIn(t).length ? lastMonth(t) : 0)).find(Boolean) || 0;
  // The months a column's figures cover: 0 when nothing says it is not a year, -1 when that is all it says.
  const covered = (v) => {
    const said = headed(v).map((c) => c.text).join(' '), own = monthsCovered(said), h = head(v);
    if (own > 0) return own;
    if (own === -2) return own;
    if (own < 0) return (span && span[1] > 0 && span[1]) || asOf || -1;
    if (SO_FAR.test(said)) return span ? span[1] : -1;
    if (!span || /annual|month|quarter|t12|proforma|budget|market|stabil|(^|\D)year(\D|$)/.test(h)) return 0;
    const year = /20\d\d/.exec(h), whose = span[0].match(/20\d\d/g);
    return year && whose && !whose.includes(year[0]) && !/end(ed|ing)/i.test(span[0]) ? 0 : span[1];
  };
  // Of several years that happened, the last; a projection is read from its first.
  const dated = (h) => {
    const y = Number(/20\d\d/.exec(h)?.[0]) || 0;
    return /actual/.test(h) || (y < now.getFullYear() && !/year\d|proforma|stabil|budget|project|forecast|estimate/.test(h)) ? y : 0;
  };
  const latest = Math.max(...best.inside.flatMap((r) => r.values.map((v) => dated(head(v)))));
  const rate = (v, i, most) => {
    const h = head(v);
    if (/psf|persf|\/sf|%|perunit|\/unit/.test(h)) return -5;
    const said = headed(v).map((c) => c.text).join(' '), part = SO_FAR.test(said) ? 1.5 : TO_DATE.test(said) ? 0.5 : LAST_FEW.test(said) ? 1 : QUARTER.test(said) ? 1 : 0;
    return (/annual|year(?!todate)|total|actual|current|t12|amount/.test(h) ? 2 : 0) - part - (/proforma|stabil|market|budget/.test(h) ? 1 : 0) - (dated(h) ? (latest - dated(h)) * 0.3 : 0) - (yearOf(h) > 1 ? 1 : 0) - (v.v < most / 6 ? 2 : 0) - i * 0.1;
  };
  // Every line is read from one column, the best on the whole, so a year is never
  // mixed with another; a line with a single figure has only that one.
  const columns = [];
  for (const r of best.inside) {
    const most = Math.max(...r.values.map((v) => v.v));
    r.values.forEach((v, i) => {
      let c = columns.find((x) => (best.page.grid ? x.x0 === v.x0 : Math.min(x.x1, v.x1) - Math.max(x.x0, v.x0) > 0));
      if (!c) columns.push(c = { x0: v.x0, x1: v.x1, s: 0, n: 0 });
      c.s += rate(v, i, most); c.n += 1;
    });
  }
  const usual = columns.filter((c) => c.n * 2 >= Math.max(...columns.map((x) => x.n))).sort((a, b) => b.s / b.n - a.s / a.n)[0];
  // A line with nothing in the column read has a figure only where it is no other column's.
  const other = (v) => columns.some((c) => c !== usual && c.n * 2 >= usual.n && (best.page.grid ? c.x0 === v.x0 : Math.min(c.x1, v.x1) - Math.max(c.x0, v.x0) > 0)) && head(v) !== '';
  // Each month in a column of its own, and no total beside them: a year is all of them, twelve at most.
  const monthIn = (h) => (/^(\d{1,2})\/20\d\d$/.exec(h) || [])[1] % 13 || (/^([a-z]{3,9}?)(actuals?)?('?(20)?\d\d)?$/.test(h) && monthOf(/^[a-z]+/.exec(h.replace(/actuals?/, ''))?.[0] || '-')) || 0;
  const ofMonth = (v) => head(v).split(' ').map(monthIn).find(Boolean) || 0;
  const inColumn = (x, c) => (best.page.grid ? x.x0 === c.x0 : Math.min(x.x1, c.x1) - Math.max(x.x0, c.x0) > 0);
  const ofQuarter = (v) => QUARTER.test(headed(v).map((c) => c.text).join(' '));
  // Or a total beside them that is only of those few months.
  const partSum = (list) => list.length > 1 && best.inside.filter((r) => r.values.length > 2).every((r) => { const all = r.values.find((x) => inColumn(x, usual)); return !all || near(sum(r.values.filter((x) => list.some((c) => inColumn(x, c))), (x) => x.v * x.sign), all.v * all.sign, 0.01); });
  const spread = (is, most) => { const list = columns.filter(is).sort((a, b) => a.x0 - b.x0).slice(-most); return usual && (is(usual) || partSum(list)) ? list : []; };
  // The same month over and over, "Jun-24", "Jun-25", is where each year ends.
  const inYear = spread(ofMonth, 12), byMonth = new Set(inYear.map(ofMonth)).size === inYear.length ? inYear : [], byQuarter = byMonth.length ? [] : spread(ofQuarter, 4);
  const months = byQuarter.length > 1 ? byQuarter : byMonth, each = byQuarter.length > 1 ? 3 : 1;
  const covers = usual ? covered(usual) : 0;
  const pick = (r) => {
    if (months.length > 1) { const all = r.values.filter((x) => months.some((c) => inColumn(x, c))); return all.length ? Math.round(sum(all, (x) => x.v * (x.sign === -usually ? -1 : 1)) * 12 / (each * months.length)) : null; }
    const v = r.values.find((x) => (best.page.grid ? x.x0 === usual.x0 : Math.min(x.x1, usual.x1) - Math.max(x.x0, usual.x0) > 0)) || ((best.closed && best.closed.values.length > 1) || other(r.values[0]) ? null : r.values[0]);
    if (!v || (v.v <= 100 && /%|percent/.test(head(v)))) return null;   // a share of the income is not a cost
    const bySF = v.v < 100 && /psf|persf|\/sf|persq|\/sq/.test(head(v));
    const byUnit = !bySF && /perunit|\/unit|perapartment|perdoor/.test(head(v)), times = bySF ? size : byUnit ? units : 1;
    if (bySF || byUnit) rated = bySF ? 'SF' : 'units';
    const h = head(v), own = /month|quarter|annual|year/.test(h) ? '' : (/\b(month|quarter|year)(ly)?\b|\bannual/i.exec(spelled(r.text || r.c.text))?.[0] || '').toLowerCase();   // "Monthly Insurance"
    const year = v.year || (own ? (/^month/.test(own) ? 12 : /^quarter/.test(own) ? 4 : 1) : titled && !/month|annual|year/.test(h) ? 12 : covered(v) > 0 ? 12 / covered(v) : yearOf(h));
    const amount = Math.round(v.v * year * times) * (v.sign === -usually ? -1 : 1);
    return amount || v.v === 0 ? amount : null;   // a figure under half a dollar is a rate, not a cost
  };
  // "Monthly Expenses" over the table, with nothing about it in the column's own heading.
  const titled = best.heads.some((l) => l.cells.some((c) => { const t = squash(spelled(c.text)); return /monthly\w*expense|expenses?(monthly|permonth)/.test(t) && !/annual|year/.test(t); }));
  // Costs may all be written as negatives; one of the other sign is a refund.
  const usually = sum(best.inside, (r) => (r.values.find((v) => Math.min(v.x1, usual.x1) - Math.max(v.x0, usual.x0) > 0) || r.values[0] || { sign: 0 }).sign) < 0 ? -1 : 1;
  let rated = '';
  const read = [], blank = [], aside = [];
  for (const r of best.inside) {
    if (!r.values.length || r.total) continue;
    const label = (r.text || r.c.text).replace(/^[*•\s]+|[*:\s]+$/g, '').replace(/^estimated\s+/i, '').slice(0, 40);
    if (!r.key && NOT_EXPENSE.test(squash(label))) { const cost = NOT_RUNNING.test(squash(label)) && pick(r); if (cost) aside.push({ label, amount: cost }); continue; }
    const amount = pick(r);
    if (amount === null && r.key && other(r.values[0]) && !blank.includes(label)) blank.push(label);
    if (amount === null || (!amount && !r.key)) continue;   // a $0 matters only on a row the deal has
    read.push({ key: bothIn(label) ? null : r.key, amount, label });
  }
  const out = [];
  let total = best.closed ? pick(best.closed) : null, kept = withoutParts(read, total);
  // The document's total may count the costs left out here.
  const rest = total && aside.length ? total - sum(aside, (x) => x.amount) : 0;
  if (rest > 0 && !near(sum(kept, (x) => x.amount), total, 0.01) && near(sum(withoutParts(read, rest), (x) => x.amount), rest, 0.01)) { total = rest; kept = withoutParts(read, rest); }
  const parts = read.filter((x) => !kept.includes(x)).map((x) => x.label);
  for (const { key, amount, label } of kept) {
    const had = out.find((x) => (key ? x.key === key : !x.key && squash(x.label) === squash(label)));
    if (had) { had.amount += amount; had.labels.push(label); } else out.push({ key, amount, labels: [label], label });
  }
  return { list: out, where: best.page.where, total, rated, blank, parts, months: each * months.length, covers: months.length > 1 || titled ? 0 : covers, aside: aside.map((x) => x.label),
    unsaid: !!usual && !months.length && !titled && !covers && !rated && !headed(usual).some((c) => PERIOD.test(c.text)) && !best.inside.some((r) => r.values.some((v) => v.year) || /month|quarter|annual|year/i.test(spelled(r.text || r.c.text)))
      && !titles.some((t) => /annual|yearly|\byear end|budget|pro ?forma|12.months?|twelve|20\d\d.*(expens|operat|statement|budget|income)|(expens|operat|statement|budget|income).*20\d\d/i.test(t)) };
}

// "Utilities 5,000", then "Water 2,000" and "Electric 3,000": the parts of a line are left
// out. The document's own total decides; without one, only lines of the same cost are parts.
function withoutParts(lines, total) {
  const drop = (like) => {
    const parts = new Set();
    lines.forEach((whole, i) => {
      for (const step of [1, -1]) {
        if (parts.has(i)) return;
        for (let j = i + step, s = 0; lines[j] && !parts.has(j) && lines[j].amount > 0 && like(whole, lines[j]); j += step) {
          s += lines[j].amount;
          if (Math.abs(j - i) > 1 && Math.abs(s - whole.amount) <= 1) { for (let n = j; n !== i; n -= step) parts.add(n); break; }
          if (s > whole.amount) break;
        }
      }
    });
    return lines.filter((_, i) => !parts.has(i));
  };
  const general = (l) => /^(total )?(utilities|repairs?|maintenance|repairs? (and|&) maintenance|r ?& ?m|(property |real estate )?taxes|insurance|landscaping|cleaning|janitorial|cam|common area maintenance|misc(ellaneous)?|management)( expenses?| costs?)?$/i.test(l.label);
  const same = drop((a, b) => a.key && a.key === b.key && general(a) && !general(b));
  return (total && [lines, same, drop(() => true)].find((list) => near(sum(list, (x) => x.amount), total, 0.002))) || same;
}

// ── one tenant, no table ─────────────────────────────────────────────────
// A single-tenant offering lists its lease as labels, and its rent by lease years.
const RENT_LABEL = /(annual|yearly|monthly)(base|minimum|contract|net)*rent|^((base|minimum|contract|net)*rent)(annual|annually|yearly|monthly|peryear|permonth)$|^monthly$/, YEARLY = /annual|year/;
const NOT_YET = /proforma|projected|stabilized|potential|market|average|^avg|asking/;   // not what the tenant pays now
const isRent = (text) => { const k = squash(text); return RENT_LABEL.test(k) && !NOT_YET.test(k); };
function oneTenant(pages, now) {
  const at = { name: /^(tenant(trade)?names?|tenant|lessee)$/, end: /^(lease|rent|term)?exp(ir(ation|es|y|e))?(date)?$|^leaseexpirationdate$|^leaseend(date)?$/, pays: /^(leasetype|leasestructure)$/, options: /^(renewal)?options?(periods?|terms?)?$/, increase: /^(rent(al)?)?(increases?|escalations?)$/ };
  const got = {}; let rent = null, where = '', step = '';
  for (const page of pages) {
    if (isComps(page)) continue;
    page.lines.forEach((l, li) => {
      l.cells.forEach((c, ci) => {
        const next = l.cells.slice(ci + 1).find((x) => /[a-z0-9]/i.test(x.text));
        const inline = /^([^:|]{4,30}?)\s*(?:[:|]|\s[–—-])\s*(.+)$/.exec(c.text);
        for (const [k, re] of Object.entries(at)) if (!got[k] && inline && re.test(squash(inline[1]))) { got[k] = inline[2]; where = where || page.where; }
        for (const [k, re] of Object.entries(at)) if (!got[k] && next && (!headerCell(next.text) || (k === 'pays' && /^(n{1,3}|((absolute|triple|double|single|modified|full)*(net|gross)(lease)?))$/.test(squash(next.text)))) && re.test(squash(c.text))) { got[k] = next.text; where = where || page.where; }
      });
      const labels = l.cells.filter((c) => isRent(c.text));
      // The rent beside its label, or after it in the same words.
      l.cells.forEach((c, ci) => {
        const inline = /^([^:|]{4,40}?)\s*[:|]\s*(.+)$/.exec(c.text), label = squash(inline ? inline[1] : c.text);
        if (rent || !isRent(label)) return;
        const n = inline ? readNumber(inline[2]) : l.cells[ci + 1] && readNumber(l.cells[ci + 1].text);
        if (n && n.v > 200 && (n.dollar || page.grid)) { rent = YEARLY.test(label) ? n.v / 12 : n.v; where = page.where; }
      });
      if (!rent && labels.length) {
        // Or in the lines below it, under it, or under the nearest of a row of headings.
        const its = (c) => labels.some((k) => Math.min(k.x1, c.x1) - Math.max(k.x0, c.x0) > 0)
          || (l.cells.length > 2 && labels.includes(l.cells.reduce((a, b) => (Math.abs(mid(b) - mid(c)) < Math.abs(mid(a) - mid(c)) ? b : a))));
        const steps = [];
        for (const below of page.lines.slice(li + 1, li + 40)) {
          if (lineKey(below.cells[0].text)) break;
          const paid = below.cells.filter(its).map((c) => readNumber(c.text)).filter((n) => n && n.dollar && n.v > 200).map((n) => n.v).sort((a, b) => b - a);
          if (!paid.length) { if (steps.length || page.lines.indexOf(below) > li + 3) break; continue; }
          const yearly = paid.length > 1 ? near(paid[0], paid[1] * 12, 0.02) : labels.some((c) => YEARLY.test(squash(c.text)));
          const words = below.cells.filter((c) => !readNumber(c.text)).map((c) => c.text).join(' '), dates = datesIn(words);
          steps.push({ rent: yearly ? paid[0] / 12 : paid[0], dates, until: dates.length === 1 && /thru|through|until|\bto\b|ending|present|current|[-–—]\s*\w+[^-–—]*$/i.test(words.replace(/(\d)-(\d)/g, '$1/$2')) });
        }
        if (steps.length) {
          // The rent of the period today is in; a lease not begun yet, or run out, has its first or last.
          const today = now.toISOString().slice(0, 10), dated = steps.every((x) => x.dates.length);
          const begun = steps.filter((x) => !x.until && x.dates[0] <= today), open = steps.filter((x) => x.until && x.dates[0] >= today);
          const at = !dated ? steps[0] : begun.length ? begun[begun.length - 1] : open[0] || (steps[0].until ? steps[steps.length - 1] : steps[0]);
          rent = at.rent; where = page.where;
          if (steps.length > 1 && steps.some((x) => Math.abs(x.rent - rent) > 1)) step = dated ? 'now' : 'first';
        }
      }
    });
  }
  if (!rent || !(got.name || got.end || got.pays)) return null;
  const t = { name: (got.name || 'Tenant').slice(0, 60), sf: 0, monthlyIncome: Math.round(rent * 100) / 100, leaseExpires: NO_END.test(got.end || '') ? '' : readDate(got.end || ''), leaseOptions: readOptions(got.options || '') };
  const increase = readIncrease(got.increase || '');
  if (increase !== undefined) t.increase = increase;
  if (paysShare(got.pays || '')) t.pays = 'share';
  return { step, named: !!got.name, list: [{ tenant: t, empty: false, asking: 0, said: { rent: true, ...endOf(got.end || ''), options: says(got.options || '') || /^none\W*$/i.test(got.options || ''), pays: leaseType(got.pays || '') } }], where, assumed: '', totals: [], cols: [], rows: [] };
}

// ── the whole document ───────────────────────────────────────────────────
const INFO = { address: 'Address', propertyType: 'Type', askingPrice: 'Asking price', rentableSF: 'Rentable SF', units: 'Units', yearBuilt: 'Year built', lotSize: 'Lot size', zoning: 'Zoning', parking: 'Parking', apn: 'Parcel number' };
export const infoLabel = (key) => INFO[key];

/** What the pages say:
 *  name       what to call the deal, '' when there is nothing to go by
 *  info       [{ key, value, where }], the details of `prop.info` it states; the
 *             address carries its city, state and ZIP in `also`
 *  tenants    [{ tenant, empty, asking, where, of, let }], rows for `prop.tenants`; asking is
 *             the rent wanted for an empty space, which is brought in at $0; `of` counts the roll's rows, `let` those rented
 *  expenses   [{ key, label, amount, where }]; key '' is a line the app has no row for
 *  stated     { noi, cap, occupancy }, the seller's own, null when not given
 *  notes      sentences the person should read before saving; one with `as` holds only
 *             while the rents are taken by that period (see rentsBy)
 *  `now` tells the years of expenses that have passed from those to come. */
const few = (names) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
export function readDocument(pages, now = new Date()) {
  const top = facts(pages), at = place(pages), notes = [];
  const rolls = rentRolls(pages);
  const real = rolls.filter((r) => !r.guess);
  const worth = (r) => r.list.length + (['rent', 'size'].includes(checked(r)) ? 0.5 : 0);
  const roll = (real.length ? real : rolls).reduce((a, b) => (!a || worth(b) > worth(a) ? b : a), null) || ((x) => (x && (x.named || !top.units) ? x : null))(oneTenant(pages, now));
  const tenants = roll ? roll.list.map((x) => ({ ...x, where: roll.where, of: roll.list.length, let: roll.list.filter((y) => !y.empty).length })) : [];
  const mix = !roll && pages.find((p) => !isComps(p) && p.lines.some((l) => l.cells.length >= 3 && isMix(l.cells.map((c) => squash(c.text)), (k) => l.cells.some((c) => kindOf(c.text).kind === k)) && l.cells.some((c) => ['rent', 'psf'].includes(kindOf(c.text).kind))));
  const size = sum(tenants, (x) => x.tenant.sf);

  const info = [];
  const add = (key, value, where) => { if (value !== undefined && value !== null && value !== '') info.push({ key, value, where }); };
  if (at) info.push({ key: 'address', value: at.street, also: { city: at.city, state: at.state, zip: at.zip }, where: at.where });
  add('propertyType', typeOf(pages), 'the wording');
  if (top.price) add('askingPrice', top.price.v, top.price.where);
  // The rent roll's own total is the better size when the two disagree wildly, but for a
  // smaller one that may be the rented spaces alone.
  const wild = top.rentableSF && size > 0 && !near(size, top.rentableSF.v, 0.5);
  if (top.rentableSF && !(wild && (size > top.rentableSF.v || tenants.some((x) => x.empty)))) add('rentableSF', Math.round(top.rentableSF.v), top.rentableSF.where);
  else if (size > 0) add('rentableSF', size, `${roll.where}, added up`);
  if (top.units) add('units', top.units.v, top.units.where);
  if (top.yearBuilt) add('yearBuilt', top.yearBuilt.v, top.yearBuilt.where);
  if (top.lotSize) add('lotSize', /[a-z]/i.test(top.lotSize.v) ? top.lotSize.v : `${top.lotSize.v} ${Number(top.lotSize.v.replace(/[^\d.]/g, '')) < 500 ? 'acres' : 'SF'}`, top.lotSize.where);
  for (const key of ['zoning', 'parking', 'apn']) if (top[key]) add(key, top[key].v, top[key].where);
  if (tenants.length === 1 && !tenants[0].tenant.sf && top.rentableSF) tenants[0].tenant.sf = Math.round(top.rentableSF.v);

  if (roll) {
    const asked = sum(tenants, (x) => x.asking), total = checked(roll);
    if (total === 'rent') notes.push({ ok: true, as: roll.assumed, text: 'The rents read add up to the document\u2019s own total.' });
    else if (total === 'size') notes.push({ ok: true, text: 'The spaces read add up to the document\u2019s own total size.' });
    else if (total === 'no') notes.push({ ok: false, text: 'The rents read do not add up to the document\u2019s own total. Check each tenant below.' });
    if (top.units && roll.list.length > 4 && roll.list.every((x) => /^(Vacant \()?Unit /.test(x.tenant.name)) && top.units.v > roll.list.length * 1.1) notes.push({ ok: false, text: `The document speaks of ${top.units.v} units, and ${roll.list.length} were read.` });
    if (tenants.some((x) => x.tenant.name === 'Tenant')) notes.push({ ok: false, text: 'A tenant\u2019s name could not be read. Look for \u201cTenant\u201d below.' });
    if (roll.assumed) notes.push({ ok: false, as: roll.assumed, text: `The rent roll does not say whether its rents are by the month or the year. They are read as ${roll.assumed === 'yr' ? 'yearly' : 'monthly'}. Change that above if it is wrong.` });
    if (asked > 0) notes.push({ ok: true, text: `Empty space comes in at $0. The rent the seller hopes for on it is left out.` });
    // The same roll printed twice is nothing to warn about.
    const names = new Set(tenants.map((x) => squash(x.tenant.name)));
    const again = (r) => near(sum(r.list, (x) => x.tenant.sf), size, 0.01) && (r.guess || r.list.some((x) => names.has(squash(x.tenant.name))));
    if (rolls.some((r) => r !== roll && !again(r))) notes.push({ ok: false, text: `${rolls.length} rent rolls were found. The one on ${roll.where} is used. If the document covers more than one property, check the details below too.` });
  }

  const area = info.find((i) => i.key === 'rentableSF')?.value || 0, units = top.units ? top.units.v : 0, spent = expenses(pages, area, units, now, roll);
  if (spent && spent.rated && spent.list.length) notes.push({ ok: false, text: `The document gives expenses by the ${spent.rated === 'SF' ? 'square foot' : 'unit'}. They are worked out on ${integer(spent.rated === 'SF' ? area : units)} ${spent.rated}.` });
  if (mix) notes.push({ ok: false, text: `The table on ${mix.where} lists kinds of unit, not each tenant, so no rents are read from it. A rent roll has them.` });
  if (roll && roll.step) notes.push({ ok: roll.step === 'now', text: roll.step === 'now' ? 'The rent changes over the lease. The one for today\u2019s date is used.' : 'The rent changes over the lease, with no dates beside it. The first one is used: check that it is today\u2019s.' });
  const unclear = tenants.filter((t) => t.said && t.said.unclear && !t.empty).map((t) => t.tenant.name);
  if (unclear.length) notes.push({ ok: false, text: `The lease end given for ${few(unclear)} is not a date.` });
  const unpaid = tenants.filter((t) => t.said && !t.said.rent && !t.empty).map((t) => t.tenant.name);
  if (unpaid.length) notes.push({ ok: false, text: `The document gives no rent for ${few(unpaid)}.` });
  if (spent && spent.parts.length) notes.push({ ok: false, text: `Left out as parts of another line, which they add up to: ${few(spent.parts)}.` });
  if (spent && spent.months && spent.list.length) notes.push(spent.months === 12 ? { ok: true, text: 'The expenses are twelve months added up.' } : { ok: false, text: spent.months > 1 ? `The document gives expenses for ${spent.months} months. A year is worked out from them.` : 'The expenses stand under a single month\u2019s name, and are taken as a year\u2019s. Check that they are.' });
  if (spent && spent.list.length && !spent.months && spent.covers && spent.covers < 12) {
    notes.push({ ok: false, text: spent.covers === -2 ? 'The expenses are of the last few months, such as \u201cT3\u201d. They are taken as worked out to a year already: check that they are.'
      : spent.covers < 0 ? 'The expenses are for part of a year, and the document does not say how many months. They are taken as a whole year\u2019s: change them if they are not.'
      : `The document gives expenses for ${spent.covers === 1 ? 'one month' : `${spent.covers} months`}. A year is worked out from them.` });
  }
  if (spent && spent.unsaid && spent.list.length) notes.push({ ok: false, text: 'The document does not say what period its expenses cover. They are taken as a year\u2019s: check that they are.' });
  if (spent && spent.aside.length && spent.list.length) notes.push({ ok: false, text: `Left out, as not a cost of running the building: ${few(spent.aside)}.` });
  if (pages.some((p) => p.over)) notes.push({ ok: false, text: 'Some rows can be read two ways, because of commas inside their figures. Check each figure below, or save the file as Excel and choose that.' });
  const dotted = (pages.find((p) => p.guess) || {}).guess;
  if (dotted) notes.push({ ok: false, text: `Figures written like "1.500" are read as ${dotted}. Check that this is right.` });
  // With the period only assumed, each choice of it has its own low rents.
  const by = roll && roll.assumed;
  for (const as of by ? ['mo', 'yr'] : ['']) {
    const times = as === by || !by ? 1 : as === 'mo' ? 12 : 1 / 12;
    const low = tenants.filter((t) => !t.empty && t.exact > 0 && t.exact * (t.loose ? times : 1) < 20).map((t) => t.tenant.name);
    if (low.length) notes.push({ ok: false, ...(as ? { as } : {}), text: `The rent read for ${few(low)} is under $20 a month. Check it against the document.` });
  }
  if (!roll && !mix) notes.push({ ok: false, text: 'No tenants were found. If the document lists them, type them in on the property\u2019s page.' });
  if (spent && spent.blank.length && spent.list.length) notes.push({ ok: false, text: `The expenses are read from one column, which has no figure for ${spent.blank.join(', ')}.` });
  const costs = spent ? spent.list.map((e) => ({ key: e.key || '', label: e.key ? [...new Set(e.labels)].join(', ') : e.label, amount: e.amount, where: spent.where, ...(bothIn(e.label) ? { covers: ['taxes', 'insurance'] } : {}) })) : [];
  for (const e of costs) if (e.covers) notes.push({ ok: true, text: `\u201c${e.label}\u201d is one figure in the document. It comes in as a line of its own, in place of the deal\u2019s separate two.` });
  if (spent && spent.total) {
    if (near(sum(costs, (e) => e.amount), spent.total, 0.01)) notes.push({ ok: true, text: 'The expenses read add up to the document\u2019s own total.' });
    else notes.push({ ok: false, text: 'The expenses read do not add up to the document\u2019s own total. Check them below.' });
  }
  return {
    name: at ? at.title || at.street : '', info, tenants, expenses: costs, notes, assumed: (roll && roll.assumed) || '',
    stated: { noi: top.noi ? top.noi.v : null, cap: top.cap ? top.cap.v : null, occupancy: top.occupancy ? top.occupancy.v : null },
  };
}

/** The tenants read, with the rents the document gives no period for taken as by the
 *  `period` ('mo' or 'yr') instead of the one `reading.assumed`. */
export const rentsBy = (reading, period) => (!reading.assumed || period === reading.assumed ? reading.tenants
  : reading.tenants.map((x) => (x.loose ? { ...x, tenant: { ...x.tenant, monthlyIncome: Math.round(x.exact * (period === 'yr' ? 1 / 12 : 12) * 100) / 100 } } : x)));

/** Whether anything worth showing was read. */
export const readSomething = (r) => r.tenants.length > 0 || r.expenses.length > 0 || r.info.some((i) => i.key !== 'propertyType');

// ── onto a deal ──────────────────────────────────────────────────────────
// "12 North Oak Street" and "12 N. Oak St" are one address.
const SHORT = { street: 'st', avenue: 'ave', av: 'ave', boulevard: 'blvd', road: 'rd', drive: 'dr', lane: 'ln', highway: 'hwy', parkway: 'pkwy', expressway: 'expy', court: 'ct', place: 'pl', circle: 'cir', terrace: 'ter', trail: 'trl', square: 'sq', north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' };
const streetOf = (s) => inWords(s).split(' ').map((w) => SHORT[w] || w).join('');
const inWords = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The deal in `deals` at the address that was read, or null. The name counts only for a
 *  deal with no address. */
export function dealAt(deals, reading) {
  const at = reading.info.find((i) => i.key === 'address');
  if (!at || !squash(at.value)) return null;
  const { city = '', state = '', zip = '' } = at.also || {}, street = streetOf(at.value), other = (a, b) => !!a && !!b && squash(a) !== squash(b);
  // Another ZIP is another building, and so is another city or state where a ZIP is missing;
  // the same ZIP is surer than none, and the address than the name.
  const could = deals.filter(({ info: i }) => (zip && i.zip ? !other(zip, i.zip) : !other(city, i.city) && !other(state, i.state))), there = could.filter((d) => streetOf(d.info.address) === street);
  return there.find((d) => zip && d.info.zip) || there[0]
    || could.find((d) => !squash(d.info.address || '') && `${inWords(d.name)} `.startsWith(`${inWords(at.value)} `)) || null;
}

/** The deal's own row for the document's expense `c`, if it has one. */
export const costRow = (deal, c) => (c.key && deal.expenses.find((e) => e.key === c.key)) || deal.expenses.find((e) => e.custom && (squash(e.label) === squash(c.label) || (c.covers && bothIn(e.label))));

/** The tenants read, with what the document leaves unsaid about a lease (its rent, end, options,
 *  increase, share of the expenses) as the deal has it for the tenant of the same name.
 *  Each comes back with `kept`, whether anything was, and is then left as it is. */
export function keepTerms(deal, tenants) {
  const used = new Set();
  return tenants.map((x) => {
    if (x.kept !== undefined) return x;
    if (x.empty) return { ...x, kept: false };
    // Of two spaces under one name, the one of the same size.
    const named = (t) => squash(t.name) === squash(x.tenant.name), fits = (t, y) => near(t.sf, y.tenant.sf, 0.01);
    const same = deal.tenants.filter((t) => squash(t.name) && !used.has(t) && named(t));
    const had = same.find((t) => fits(t, x)) || same.find((t) => !tenants.some((y) => y !== x && named(y.tenant) && fits(t, y)));
    if (!had) return { ...x, kept: false };
    used.add(had);
    const said = x.said || {}, tenant = { ...had, ...x.tenant };
    if (!x.tenant.sf) tenant.sf = had.sf;
    if (said.rent === false) tenant.monthlyIncome = had.monthlyIncome;
    if (!said.end && !x.tenant.leaseExpires) tenant.leaseExpires = had.leaseExpires;
    if (!said.options && !x.tenant.leaseOptions) tenant.leaseOptions = had.leaseOptions;
    const { pays, billCap, ...rest } = tenant;   // for a lease type that shares nothing
    return { ...x, tenant: said.pays && !x.tenant.pays ? rest : tenant, kept: true };
  });
}

const PAIR = ['taxes', 'insurance'];
/** Of `costs`, the one the deal already counts in a single figure for taxes and insurance:
 *  it is stored, and not counted again. */
export const coveredBy = (deal, costs) => (deal && deal.expenses.some((e) => e.custom && e.included && bothIn(e.label)) && !costs.some((c) => c.covers)
  && !PAIR.every((k) => costs.some((c) => c.key === k)) ? costs.filter((c) => PAIR.includes(c.key)) : []);

/** `deal` with what was taken from the document: { info, tenants, expenses } hold only
 *  the ticked rows. Ticked tenants replace the deal's, but for keepTerms(); each ticked expense replaces
 *  its row's amount, counts in NOI and turns "use default" off; the rest stays, but for
 *  the default estimates, which follow the new price and size: what is shown before
 *  saving is what is saved. */
export function applyReading(deal, { info = [], tenants = [], expenses: costs = [] }) {
  const next = JSON.parse(JSON.stringify(deal));
  for (const { key, value, also } of info) {
    // The city, state and ZIP go with the street: a new street does not keep the old one's.
    const same = key === 'address' && (!deal.info.address || (streetOf(deal.info.address) === streetOf(value) && ['city', 'state'].every((k) => !deal.info[k] || !also?.[k] || squash(deal.info[k]) === squash(also[k]))));
    Object.assign(next.info, { [key]: value }, Object.fromEntries(Object.entries(also || {}).filter(([, v]) => v || !same)));
  }
  const price = info.find((i) => i.key === 'askingPrice');
  if (price && !(deal.offer.offerPrice > 0)) next.offer.offerPrice = price.value;   // no offer yet: it starts at asking
  if (tenants.length) next.tenants = keepTerms(deal, tenants).map((x) => ({ ...x.tenant }));
  // A roll of all the building's units says how many are rented.
  if (tenants.length && tenants[0].of > 1 && next.info.units === tenants[0].of) next.info.unitsRented = tenants[0].let;
  // The deal's one figure for taxes and insurance gives way to both, not to one of them.
  const apart = PAIR.every((k) => costs.some((c) => c.key === k)), held = coveredBy(deal, costs);
  costs.forEach((c, i) => {
    for (const e of next.expenses) if (c.covers ? c.covers.includes(e.key) : apart && e.custom && bothIn(e.label)) e.included = false;
    const had = costRow(next, c);
    if (had) { had.amount = c.amount; had.included = !held.includes(c); if (had.useDefault) had.useDefault = false; }
    else next.expenses.push({ ...customExpense(`custom-doc-${Date.now().toString(36)}-${i}`), label: c.label, amount: c.amount });
  });
  return applyEstimates(next);
}
