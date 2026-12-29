// doclines.js — a document as pages of lines of cells, whatever file it came from,
// so js/docread.js reads a PDF, a workbook and a pasted table the same way. Pure.
//
//   page   { where, grid, lines }     where = 'page 6' or 'sheet Rent roll', as shown
//   line   { y, h, cells }            top to bottom; h is the height of its text
//   cell   { x0, x1, text }           left to right
// In a grid (workbook, CSV, pasted table) x is the column's place, not a measure.

const COL = 100;   // one grid column's width; the cell is a little narrower, so columns never touch
const tidy = (s) => String(s ?? '').normalize('NFKC').replace(/[\u0000-\u001f\u007f\u00a0\u200b\ue000-\uf8ff]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Rows of strings → one page. */
export function gridPage(rows, where) {
  const lines = rows.map((row, r) => ({
    y: r * 10, h: 10,
    cells: row.map((v, c) => ({ x0: c * COL, x1: c * COL + COL - 10, text: tidy(v) })).filter((c) => c.text),
  })).filter((l) => l.cells.length);
  return { where, grid: true, lines };
}

// "$2,000" with no quotes round it falls apart at its comma. Its row then has more cells
// than the headings, and the pieces say where. `rows.over` counts the rows that cannot be mended.
function rejoin(rows) {
  let width = 0, over = 0;
  const mended = rows.map((row) => {
    const long = row.findLastIndex((c) => c.trim()) + 1, whole = row.slice(0, long);
    if (long >= 2 && !/\d/.test(whole.join('')) && (long > 2 || !width)) { width = long; return row; }
    if (long === width || !/\d/.test(whole.join(''))) return row;
    // A piece that goes on: three digits after one to three. One that starts with 0 has to.
    const head = /^\s*\(?-?\$?\s?\d{1,3}$/, more = /^\d{3}(\.\d+)?\)?\s*$/, dollar = (c) => /\$/.test(c);
    const fits = (k) => k > 0 && more.test(whole[k]) && head.test(whole[k - 1]);
    if (!width || long < width) {
      const put = whole.reduce((out, c, k) => { if (fits(k) && dollar(out[out.length - 1])) out[out.length - 1] += `,${c.trim()}`; else out.push(c); return out; }, []);
      return put.length < long ? put : row;
    }
    // Every way to put the row back to the headings' width; a lone "$2" before three digits is the worst.
    let ways = [[[whole[0]], 0]];
    for (let k = 1; k < long; k += 1) {
      ways = ways.flatMap(([out, lone]) => {
        const last = out[out.length - 1], on = fits(k) && !(last.includes(',') && dollar(last) && last.split(',').length > 2);
        const joined = [[...out.slice(0, -1), `${last},${whole[k].trim()}`], lone];
        return [...(on ? [joined] : []), ...(on && /^0/.test(whole[k]) ? [] : [[[...out, whole[k]], lone + (on && dollar(last) && !last.includes(',') ? 1 : 0)]])];
      }).filter(([out]) => out.length <= width && out.length + long - k - 1 >= width).slice(0, 500);
    }
    const best = Math.min(...ways.map(([, lone]) => lone)), at = ways.filter(([, lone]) => lone === best);
    if (at.length === 1) return at[0][0];
    over += 1;
    return row;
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
  const rows = [];
  let row = [], cell = '', quoted = false;
  // A quote opens a cell only where another closes it; alone it is a mark like any other.
  const closed = new RegExp(`"(?:[^"]|"")*"(?=[ ]*(?:${sep}|\\n|$))`, 'y');
  const opens = (i) => { closed.lastIndex = i; return closed.test(s); };
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"' && !cell.trim() && opens(i)) { quoted = true; cell = ''; }
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  if (sep === ',') return rejoin(rows);
  // "1.500,00" is how much of Europe writes 1,500.00, with semicolons between the cells; "1.500"
  // is 1,500 there too, unless other figures have a dot before their cents or a comma in their thousands.
  const any = (re) => rows.some((r) => r.some((c) => re.test(c.trim())));
  if (sep === ';' && (any(/\d\.\d{3},\d{2}\b/) || (any(/^\D*[1-9]\d{0,2}(\.\d{3})+\D*$/) && !any(/^\D*\d+\.\d{1,2}\D*$|\d,\d{3}\b/)))) return rows.map((r) => r.map((c) => (/^\D*\d{1,3}(\.\d{3})*(,\d+)?\D*$/.test(c) ? c.replace(/[.€£]/g, '').replace(',', '.') : c)));
  return rows;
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
