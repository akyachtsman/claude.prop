// doclines.js — a document as pages of lines of cells, whatever file it came from,
// so js/docread.js reads a PDF, a workbook and a pasted table the same way. Pure.
//
//   page   { where, grid, lines }     where = 'page 6' or 'sheet Rent roll', as shown
//   line   { y, h, cells }            top to bottom; h is the height of its text
//   cell   { x0, x1, text }           left to right
// In a grid (workbook, CSV, pasted table) x is the column's place, not a measure.

const COL = 100;   // one grid column's width; the cell is a little narrower, so columns never touch
const LAST_COL = 200;   // columns past it are not read, in a workbook either (js/xlsx.js): no rent roll is that wide, and each one more slows the rest
const tidy = (s) => String(s ?? '').normalize('NFKC').replace(/[\u0000-\u001f\u007f\u00a0\u200b\ue000-\uf8ff]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Rows of strings → one page. */
export function gridPage(rows, where) {
  const lines = rows.map((row, r) => ({
    y: r * 10, h: 10,
    cells: row.slice(0, LAST_COL + 1).map((v, c) => ({ x0: c * COL, x1: c * COL + COL - 10, text: tidy(v) })).filter((c) => c.text),
  })).filter((l) => l.cells.length);
  return { where, grid: true, lines };
}

// "$2,000" with no quotes round it falls apart at its comma, and its row then has more cells than
// the headings. Such a row is put back where there is one way to do it, and unless "000" makes it
// certain the review says so. A row that has as many cells as the headings stays as it came. `quotes` says which cells stood in quotes: those are
// whole. `rows.over` counts the rows that can be read two ways.
const HEADING = /^\W*(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\W*(\d{2,4})?\W*$|tenant|name|rent|unit|suite|\bsf\b|\bsq|area|size|lease|amount|month|annual|year|total|expense|category|account|item|description|budget|actual|cost|\bytd\b|\bq[1-4]\b|\bt-?\d{1,2}\b|\bfy\s?'?\d{2,4}\b|\b(19|20)\d\d\b/i;
const AMOUNT = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b|rent(?!able)|amount|annual|month|year|total|cost|budget|actual|\bytd\b|\bq[1-4]\b|\bt-?\d{1,2}\b|\bfy\s?'?\d{2,4}\b|\bsf\b|\bsq|area|size|\b(19|20)\d\d\b/i;   // headings that figures stand under
// "Lot size (acres)" or "Cap rate" beside one figure; not a tenant named "Green Acres".
const LABEL = /^\W*((lot|land|site|parcel|total|gross|net|usable)\s+){0,2}((size|area)\s*)?(\(|in\s+)?acre(s|age)?\W*$|^\W*([\w-]+\s+){0,3}(cap rate|ratio|factor|dscr|percent)\W*$/i;
const MONEY = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b|rent(?!able)|rate|price|amount|annual|month|year|total|cost|charge|deposit|security|cam\b|nnn|tax|insur|fee|balance|income|budget|actual|expense|psf|\bper\b|[$/]|\d/i;
const CODE = /^\W*(unit|suite|ste|space|apt|bay|no|number|id|code|bldg|building|floor)\b|#/i;   // their "001" is no part of a figure
const figure = (c) => /\d/.test(c) && (/\$/.test(c) || !/[a-z]/i.test(c)) && !/^\s*(19|20)\d\d\s*$/.test(c);
const named = (r) => r.filter((c) => HEADING.test(c)).length > 1;
const isHead = (r) => !r.some(figure) && (!/\d/.test(r.join('')) || named(r));
const filled = (r) => (r || []).filter((c) => c.trim()).length;
const costsBegin = (r) => filled(r) === 1 && /expense|operating cost/i.test(r.join(''));   // a table with no headings of its own may follow
function rejoin(rows, quotes) {
  const full = (r) => r.findLastIndex((c) => c.trim()) + 1, cash = (c) => /\$/.test(c);
  let head = null, over = 0, band = false;
  const heads = rows.map((r) => {
    const n = full(r);
    if (costsBegin(r)) head = null;
    // Headings may take a few rows, of which the longest counts; "Beta,Vacant,MTM" is none.
    else if (n >= 2 && (isHead(r) || (!head && !r.some(figure))) && (!head || (band ? r.length > head.length : named(r) && r.some((c) => AMOUNT.test(c)) && !/vacant|available/i.test(r.join(' '))) || (n > 2 && full(head) < 3))) head = r;
    band = n > 0 && !costsBegin(r) && !r.some(figure);
    return head;
  });
  // A row as long as its headings, or a longer one that is filled to its end, says that no
  // comma is left over at the ends of the lines: there the count of cells can be trusted.
  const exact = rows.some((r, i) => heads[i] && r !== heads[i] && r.some(figure) && r.length >= heads[i].length && (r.length === heads[i].length || r[r.length - 1].trim()));
  // "$1200", or "$1,200" in quotes, in a column says that whoever wrote the file kept bare commas out of it.
  const seen = new Map();
  const neat = (top, k) => {
    if (!seen.has(top)) seen.set(top, new Set(rows.flatMap((r, i) => (heads[i] === top && r.length >= top.length ? r.flatMap((c, j) => (/^\s*\(?-?\$?\s?(\d{4,}|\d{1,3}(,\d{3})+)(\.\d+)?\)?\s*$/.test(c) && (quotes[i][j] || !c.includes(',')) ? [j] : [])) : []))));
    return seen.get(top).has(k);
  };
  const mended = rows.map((row, i) => {
    const top = heads[i];
    if (row === top || !row.some(figure)) return row;
    // Whether cell `k` can go on from the one before it: three digits after one to three.
    const goes = [];
    row.forEach((c, k) => {
      goes.push(k > 0 && /^\d{3}(\.\d+)?\)?\s*$/.test(c) && !quotes[i][k] && !quotes[i][k - 1]
        && (/^\s*\(?-?\$?\s?[1-9]\d{0,2}$/.test(row[k - 1]) || (/^\d{3}$/.test(row[k - 1]) && goes[k - 1])));
    });
    const fits = (k) => goes[k] === true;
    // "$25" before "000 NNN": one figure with words after it. It is not put back, only pointed out.
    if (row.some((c, k) => k > 0 && !quotes[i][k] && !quotes[i][k - 1] && /^\d{3}(\.\d+)?\s*[^\d\s.,)]/.test(c) && (/^000/.test(c) ? /^\D*\d{1,3}$/ : /^\s*\(?-?\$\s?\d{1,2}$/).test(row[k - 1]))) over += 1;
    const zero = (k, col) => /^000/.test(row[k]) || (/^0/.test(row[k]) && !(top && CODE.test(top[col] || '')));
    const loose = row.some((c, k) => fits(k) && cash(row[k - 1]));   // a "$950" with three digits after it
    // Words under "Monthly Rent", or dollars under "Notes", say that cells have moved. "Alpha, Inc."
    // with no quotes moves them too: its second half starts with a space, or is a company's ending.
    const words = (c, k) => /[a-z]{2}/i.test(c) && !/\d/.test(c) && AMOUNT.test(top[k] || '') && !/vacant|available/i.test(c);
    const moved = (out) => !!top && out.some((c, k) => (cash(c) && !MONEY.test(top[k] || '')) || words(c, k));
    const split = () => !top.some((c) => /^ /.test(c)) && row.some((c, k) => k > 0 && !quotes[i][k] && (/^ +[a-z]/i.test(c) || /^\s*(inc|llc|llp|corp|ltd|co|lp|pc|pllc|md|dds)\.?\s*$/i.test(c)) && AMOUNT.test(top[k] || ''));
    // Certain only where every piece put back is a "000" and none is left that could go on another.
    const done = (out) => {
      const put = row.filter((c) => c.trim()).length - out.filter((c) => c.trim()).length;
      if ((put && (moved(out) || row.filter((_, k) => fits(k)).length > put)) || out.some((c) => !row.includes(c) && !/^[^,]+(,000)+(\.\d+)?\)?\s*$/.test(c))) over += 1;
      return out;
    };
    // A row that fills its headings stays, but a comma may still have moved its cells where the last
    // one could be missing, where dollars stand under "SF" or a bare "900" under "Lease End", or a
    // "2" before three digits stands for a size or a rent.
    const doubt = (trust) => {
      const ends = AMOUNT.test(top[full(top) - 1]);
      const off = (c, k) => (cash(c) && !MONEY.test(top[k] || ''))
        || (/^\s*\d{1,3}(\.\d+)?\s*$/.test(c) && /\b(end|ends|expir\w*|start|commence\w*|dates?|until|through|thru|notes?|comments?|remarks?)\b/i.test(top[k] || ''));
      const slight = (k) => /^\D*\d{1,2}$/.test(row[k]) && (AMOUNT.test(top[k] || '') || MONEY.test(top[k] || ''));
      // Words or a date in the last cell: the row has all its cells, none went missing.
      const settled = trust && /[a-z]{2}|\d[-/]\d/i.test(row[top.length - 1] || '');
      return row.some((c, k) => fits(k) && (/^000/.test(c) || slight(k - 1) || ((cash(row[k - 1]) || !ends) && !settled && !(trust && neat(top, k - 1))))) || (row.some((_, k) => fits(k)) && row.some(off));
    };
    if (top && row.length === top.length) { if (doubt(true) || split()) over += 1; return row; }
    // Only what has to be one figure: "$2" before "000", and what stands between them in "$1,250,000".
    let last = 0;
    const kept = row.reduce((out, c, k) => {
      if (k > last && cash(c)) for (let j = k + 1; j < row.length && fits(j); j += 1) if (zero(j, out.length + 1)) last = j;
      if (k <= last && k > 0 && fits(k)) out[out.length - 1] += `,${c.trim()}`; else out.push(c);
      return out;
    }, []);
    if (!top) {
      // No headings to count by, as in a plain list of costs: a "$12" before three digits is taken as one figure.
      // So is a "12" where the row holds nothing else; "900" before "950" may be two years of a cost.
      const pair = full(row) === 3 && fits(2), two = pair && (/^\D*\d{1,2}$/.test(row[1]) || /^000/.test(row[2]));
      const whole = row.reduce((out, c, k) => { if (fits(k) && (two || cash(out[out.length - 1]))) out[out.length - 1] += `,${c.trim()}`; else out.push(c); return out; }, []);
      if (row.filter((_, k) => fits(k)).length > row.length - whole.length) over += 1;
      return done(whole);
    }
    if (kept.length === top.length) return done(kept);
    // Every way to put the first `n` cells back to `to` cells; a "$2" left alone before three digits is the worst.
    const back = (n, to) => {
      if (full(row) > 80) return null;   // no table of rents: too many ways to try
      let ways = [[[row[0]], 0]];
      for (let k = 1; k < n; k += 1) {
        ways = ways.flatMap(([out, left]) => {
          const end = out[out.length - 1], on = fits(k) && (end.includes(',') || !/^0/.test(end)) && !(cash(end) && end.split(',').length > 2), code = /^0/.test(row[k]) && !zero(k, out.length);
          return [...(on ? [[[...out.slice(0, -1), `${end},${row[k].trim()}`], left]] : []),
            ...(on && zero(k, out.length) ? [] : [[[...out, row[k]], left + (on && !code && cash(end) && !end.includes(',') ? 1 : 0)]])];
        }).filter(([out]) => out.length <= to && out.length + n - k - 1 >= to).slice(0, 500);
      }
      const best = Math.min(...ways.map(([, left]) => left)), at = ways.filter(([, left]) => left === best);
      return at.length === 1 && !at[0][0].some(words) ? at[0][0] : null;
    };
    const long = full(kept) > full(top);
    const more = kept.length > top.length, way = exact && more && (long || loose) ? back(row.length, top.length) : long ? back(full(row), full(top)) : null;
    if (way) return done(way);
    if (long || loose || doubt(!more) || split()) over += 1;
    return done(kept);
  });
  return Object.assign(mended, { over });
}

/** CSV or a table copied out of a spreadsheet (tabs) → rows of strings. */
export function parseDelimited(text) {
  const s = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');   // an old Mac's CSV ends its lines with \r alone
  // Commas stand inside cells too ("Alpha, Inc.", "1,000"), so tabs win where lines have
  // them, and else what stands on the most lines.
  const first = s.split('\n').filter((l) => l.trim()).slice(0, 10);
  const on = (d) => first.filter((l) => l.includes(d)).length, count = (d) => first.join('').split(d).length;
  const sep = on('\t') >= Math.min(2, first.length || 1) ? '\t' : on(';') > on(',') || (on(';') === on(',') && count(';') > count(',')) ? ';' : ',';
  // "Taxes: $12,000", a line each: the comma is the figure's own.
  const said = first.filter((l) => /^[^,:]{2,40}:\s/.test(l));
  if (sep === ',' && said.length * 2 >= first.length && said.some((l) => /[:$]\s*\d{1,3}(,\d{3})+/.test(l))) return s.split('\n').map((l) => { const m = /^([^:]{2,40}):\s+(.*)$/.exec(l); return m ? [m[1], m[2]] : [l]; });
  const rows = [], quotes = [[]];
  let row = [], cell = '', quoted = false;
  // A quote opens a cell only where another closes it; alone it is a mark like any other.
  const closed = new RegExp(`"(?:[^"]|"")*"(?=[ ]*(?:${sep}|\\n|$))`, 'y');
  const opens = (i) => { closed.lastIndex = i; return closed.test(s); };
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"' && !cell.trim() && opens(i)) { quoted = true; cell = ''; quotes[rows.length][row.length] = true; }
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); quotes.push([]); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  if (sep === ',') return rejoin(rows, quotes);
  // "1.500,00" is how much of Europe writes 1,500.00, with semicolons between the cells; "1.500"
  // is 1,500 there too, unless other figures have a dot before their cents or a comma in their
  // thousands. A percentage, a price per SF and "$1.500k" have decimals of their own and tell nothing here.
  let small = new Set(), band = [];
  const smalls = rows.map((r, i) => {   // the price-per-SF columns of the table each row stands in; its headings may take a few rows
    if (!filled(r) || r.some(figure)) { band = []; return small; }
    if (band.length > 5) return small;   // a list of words, not headings
    band.push(r);
    if (costsBegin(r)) small = new Set();
    if (band.some((x) => filled(x) > 1 && isHead(x) && (named(x) || filled(rows[i - band.length]) < 2))) {
      const words = band.flatMap((x) => x.map((_, k) => k)).reduce((m, k) => m.set(k, band.map((x) => x[k] || '').join(' ')), new Map());
      small = new Set([...words].filter(([, w]) => {   // "Rent/SF" or "PSF", not "Area/SF"
        const t = w.toLowerCase().replace(/[^a-z/$]/g, '').replace(/rentable/g, '');
        return /^\$?(per|p|\/)r?s[fq]/.test(t) || (/rent|rate|price|base|cost|charge|annual|month|year|\$/.test(t) && /psf|\/r?sf|persf|persq|\/sq/.test(t));
      }).map(([k]) => k));
    }
    return small;
  });
  const sure = rows.some((r) => r.some((c) => /\d\.\d{3},\d{2}\b/.test(c)));   // a price per SF has its comma there too
  const own = (c, k, i) => (!sure && (smalls[i].has(k) || LABEL.test(rows[i][0]))) || /%|\d\s*(k|m|mm|mn|mil|million|thousand)(?![\w²])/i.test(c);
  const any = (re) => rows.some((r, i) => r.some((c, k) => !own(c, k, i) && re.test(c.trim())));
  const maybe = !sure && any(/^[\s($€£-]*[1-9]\d{0,2}(\.\d{3})+\D*$/), guess = maybe && !any(/^[\s($€£-]*\d+\.\d{1,2}\D*$|\d,\d{3}\b/);
  if (sep === ';' && (sure || guess)) {
    const out = rows.map((r, i) => r.map((c, k) => (own(c, k, i) && !/\d\.\d{3},\d/.test(c) ? c.replace(/^(\D*\d+),(\d+\D*)$/, '$1.$2') : /^\D*\d{1,3}(\.\d{3})*(,\d+)?\D*$/.test(c) && (sure || !/[a-z][^\d]*\d/i.test(c)) ? c.replace(/\d{1,3}(\.\d{3})*(,\d+)?/, (v) => v.replace(/\./g, '').replace(',', '.')).replace(/[€£]/g, '') : c)));
    return Object.assign(out, { guess: !guess ? '' : rows.some((r, i) => r.some((c, k) => smalls[i].has(k) && /^\D*\d{1,3}\.\d{3}\D*$/.test(c))) ? '1,500, and as 1.5 in a price per SF' : '1,500' });   // the review tells of a guess
  }
  return Object.assign(rows, { guess: sep === ';' && maybe ? '1.5' : '' });
}

const VALUE = String.raw`\d{1,2}\/\d{1,2}\/\d{2,4}|\(?-?(?:\$\s?)?\d[\d,]*(?:\.\d+)?%?\)?`;   // a date before the numbers in it
const VALUES = new RegExp(`^(?:${VALUE})(?:\\s+(?:${VALUE}))+$`);
const isMoney = (t) => /^\(?-?\$\s?\d/.test(t);

// Two figures a PDF wrote as one piece of text are two cells.
function splitValues(it) {
  if (!VALUES.test(it.text) || !/[$%/]/.test(it.text)) return [it];
  const w = (it.x1 - it.x0) / it.text.length;
  return [...it.text.matchAll(new RegExp(VALUE, 'g'))].map((m) => ({ ...it, text: m[0].trim(), x0: it.x0 + m.index * w, x1: it.x0 + (m.index + m[0].length) * w }));
}

/** The pieces of text on a PDF page → one page. `pieces` are { x, y, w, h, angle, text }
 *  with y growing downwards; text set at another angle than most (a label up the
 *  side) is left out, and a page set sideways is turned upright. */
export function piecesPage(pieces, where) {
  const all = pieces.map((p) => ({ ...p, text: tidy(p.text), angle: p.angle === -180 ? 180 : p.angle })).filter((p) => p.text && p.h > 0);
  const turns = new Map();
  for (const p of all) turns.set(p.angle, (turns.get(p.angle) || 0) + p.text.length);
  const main = [...turns.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  const upright = ({ x, y }) => (main === 90 ? { x: y, y: -x } : main === -90 ? { x: -y, y: x } : main === 180 ? { x: -x, y: -y } : { x, y });
  const seen = new Set();
  const items = all.filter((p) => p.angle === main).map((p) => {
    const at = upright(p);
    return { x0: at.x, x1: at.x + p.w, y: at.y, h: p.h, text: p.text };
  }).filter((p) => {   // a shadow is the same words printed twice
    const key = `${Math.round(p.x0)}|${Math.round(p.y)}|${p.text}`;
    return !seen.has(key) && seen.add(key);
  }).flatMap(splitValues).sort((a, b) => a.y - b.y || a.x0 - b.x0);

  const lines = [];
  for (const it of items) {
    const line = lines.length && lines[lines.length - 1];
    if (line && Math.abs(it.y - line.y) < 0.35 * Math.min(it.h, line.h)) { line.items.push(it); line.h = Math.max(line.h, it.h); }
    else lines.push({ y: it.y, h: it.h, items: [it] });
  }
  return {
    where, grid: false,
    lines: lines.map(({ y, h, items: row }) => {
      const cells = [];
      for (const it of row.sort((a, b) => a.x0 - b.x0)) {
        const last = cells[cells.length - 1], gap = last ? it.x0 - last.x1 : 0;
        const sign = last && /^\(?-?\$$/.test(last.text) && /^[(-]?\d/.test(it.text);   // "$" set apart from its figure
        if (last && (sign || (gap < 0.7 * it.h && gap > -it.h && !(isMoney(last.text) && isMoney(it.text))))) {
          last.text += (sign || gap < 0.15 * it.h ? '' : ' ') + it.text;
          last.x1 = Math.max(last.x1, it.x1);
        } else cells.push({ x0: it.x0, x1: it.x1, text: it.text });
      }
      return { y, h, cells };
    }),
  };
}
