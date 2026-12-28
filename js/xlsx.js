// xlsx.js — the cells of an Excel workbook (.xlsx) as rows of strings, read in the
// browser with nothing but its own unzip (DecompressionStream). Only what a rent
// roll needs: the saved values, dates and percentages as they are shown, no
// formulas, styles or pictures. Hidden sheets, rows and columns are left out: what is
// read is what is seen. No DOM, so Node tests it.

const MOST = 60 * 1024 * 1024;   // unpacked, over all the parts read: past this it is not a rent roll

async function inflate(bytes, budget) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    budget.left -= value.length;
    if (budget.left < 0) { await reader.cancel(); throw new Error('too big'); }
    parts.push(value);
  }
  return new Blob(parts).text();
}

// The zip's own table of contents, at its end: name → where the part starts.
function entries(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('not a zip');
  const found = new Map();
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i -= 1) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('not a zip');
    const nameLen = v.getUint16(at + 28, true);
    found.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen)), {
      method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), start: v.getUint32(at + 42, true),
    });
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return {
    has: (name) => found.has(name),
    async text(name, budget) {
      const e = found.get(name);
      if (!e) return '';
      const from = e.start + 30 + v.getUint16(e.start + 26, true) + v.getUint16(e.start + 28, true);
      const raw = bytes.subarray(from, from + e.size);
      if (e.method !== 0) return inflate(raw, budget);
      budget.left -= raw.length;
      if (budget.left < 0) throw new Error('too big');
      return new TextDecoder().decode(raw);
    },
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e] ?? all;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const attr = (tag, name) => { const m = new RegExp(`\\s(?:\\w+:)?${name}="([^"]*)"`).exec(tag); return m ? plain(m[1]) : ''; };
// Every `name` element of `xml`, one after another. One pass: the first that is never closed ends it.
function all(xml, name) {
  const open = new RegExp(`<(?:\\w+:)?${name}(\\s(?:[^<>"]|"[^"<]*")*?)?(/?)>`, 'g'), close = new RegExp(`</(?:\\w+:)?${name}>`, 'g'), found = [];
  for (let m = open.exec(xml); m; m = open.exec(xml)) {
    const from = open.lastIndex;
    let end = from, to = from;
    if (!m[2]) {
      close.lastIndex = from;
      const c = close.exec(xml);
      if (!c) break;
      end = c.index; to = close.lastIndex;
    }
    found.push({ tag: m[1] || '', body: xml.slice(from, end), at: m.index, to });
    open.lastIndex = to;
  }
  return found;
}
// Text without its reading aids for Japanese.
function words(xml) {
  let kept = '', from = 0;
  for (const p of all(xml, 'rPh')) { kept += xml.slice(from, p.at); from = p.to; }
  return all(kept + xml.slice(from), 't').map((t) => plain(t.body)).join('');
}

// Which cell styles show a date, a percentage or dollars: Excel stores them all as bare numbers.
export function shownAs(styles) {
  const custom = new Map(all(styles, 'numFmt').map((f) => [attr(f.tag, 'numFmtId'), attr(f.tag, 'formatCode')]));
  const xfs = all(styles, 'cellXfs')[0]?.body || '';
  return [...xfs.matchAll(/<(?:\w+:)?xf(?=[\s/>])([^>]*)/g)].map((m) => {
    const id = attr(m[1], 'numFmtId'), n = Number(id);
    const own = custom.get(id) || '', code = own.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    if ((n >= 14 && n <= 17) || n === 22 || /[dy]/i.test(code)) return 'date';
    if (n === 9 || n === 10 || code.includes('%')) return 'percent';
    // "[$-409]" is a language, not a dollar.
    return (n >= 5 && n <= 8) || n === 42 || n === 44 || /\$/.test(own.replace(/\[\$(?!\$)[^\]]*\]/g, '')) ? 'dollar' : '';
  });
}
function show(value, as, from1904) {
  const n = Number(value);
  if (value === '' || !Number.isFinite(n)) return value;
  if (as === 'date' && n > 0 && n < 2958466) {
    const d = new Date(Date.UTC(1899, 11, 30) + (n + (from1904 ? 1462 : 0)) * 86400000);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
  }
  const round = (x) => String(Math.round(x * 1e6) / 1e6);
  if (as === 'dollar') return `${n < 0 ? '-' : ''}$${round(Math.abs(n))}`;
  return as === 'percent' ? round(n * 100) + '%' : round(n);
}
const columnOf = (ref) => [...ref.replace(/[^A-Z]/g, '')].reduce((c, ch) => c * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** The workbook in `bytes` → [{ name, rows }], visible sheets in order. Throws when
 *  it is not a workbook; `error.message` 'not a workbook' says it is some other zip,
 *  'old browser' that this one cannot unpack any. */
export async function readWorkbook(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('old browser');
  const zip = entries(bytes), budget = { left: MOST };
  if (!zip.has('xl/workbook.xml')) throw new Error('not a workbook');
  const book = await zip.text('xl/workbook.xml', budget);
  const rels = new Map(all(await zip.text('xl/_rels/workbook.xml.rels', budget), 'Relationship').map((r) => [attr(r.tag, 'Id'), attr(r.tag, 'Target')]));
  const shared = all(await zip.text('xl/sharedStrings.xml', budget), 'si').map((s) => words(s.body));
  const as = shownAs(await zip.text('xl/styles.xml', budget));
  const from1904 = /date1904="(1|true)"/.test(book);
  const sheets = [];
  for (const s of all(book, 'sheet')) {
    if (/hidden/i.test(attr(s.tag, 'state'))) continue;
    const target = rels.get(attr(s.tag, 'id')) || '';
    const xml = await zip.text(target.startsWith('/') ? target.slice(1) : 'xl/' + target, budget);
    const rows = [], isHidden = (tag) => /^(1|true)$/.test(attr(tag, 'hidden'));
    const away = all(xml, 'col').filter((c) => isHidden(c.tag)).map((c) => [Number(attr(c.tag, 'min')) - 1, Number(attr(c.tag, 'max')) - 1]);
    let at = 0;   // the number of the last row read
    for (const r of all(xml, 'row')) {
      if (isHidden(r.tag)) continue;
      const row = [];
      for (const c of all(r.body, 'c')) {
        const type = attr(c.tag, 't'), v = plain((all(c.body, 'v')[0] || { body: '' }).body);
        const col = attr(c.tag, 'r') ? columnOf(attr(c.tag, 'r')) : row.length;
        if (col > 200 || away.some(([a, b]) => col >= a && col <= b)) continue;
        row[col] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? words(c.body)
          : type === 'str' || type === 'b' ? v : type === 'e' ? '' : show(v, as[Number(attr(c.tag, 's')) || 0], from1904);
      }
      // Excel leaves empty rows out; they still set tables apart.
      for (let gap = Math.min(Number(attr(r.tag, 'r')) - 1 - at, 20); gap > 0; gap -= 1) rows.push([]);
      at = Number(attr(r.tag, 'r')) || at + 1;
      rows.push(Array.from(row, (x) => x ?? ''));
    }
    sheets.push({ name: attr(s.tag, 'name'), rows });
  }
  return sheets;
}
