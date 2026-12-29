// docfile.js — a file the person picked → the pages js/docread.js reads (FR-57). It
// is read here, in the browser: nothing in it is sent anywhere, and no part of the
// file is run or shown as a page. The PDF reader (js/vendor/pdf.min.mjs, pdf.js
// 6.5.438, unchanged from npm's legacy build, which older iPads need) is loaded
// only when a PDF is picked.

import { gridPage, parseDelimited, piecesPage } from './doclines.js';
import { readWorkbook } from './xlsx.js';

/** The largest file taken. Nothing is stored, so this is only what a tablet can open. */
export const MOST_MB = 50;
const MOST_PAGES = 150;

/** The kinds the file picker offers. */
export const ACCEPT = '.pdf,.xlsx,.xlsm,.csv,.tsv,.txt,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// A reason to show the person, as opposed to a fault.
export class Unreadable extends Error {}
const refuse = (text) => { throw new Unreadable(text); };

const NOT_LOADED = 'The PDF reader could not be loaded. Check your connection, reload the page and try again.';
async function pdfPages(data, onPage) {
  let pdfjs;
  try { pdfjs = await import('./vendor/pdf.min.mjs'); } catch { refuse(NOT_LOADED); }
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdfjs.getDocument({ data, verbosity: 0, isEvalSupported: false, disableFontFace: true, enableXfa: false });
  // Without this pdf.js would wait for a password for ever.
  task.onPassword = () => { task.destroy(); };
  let doc;
  try { doc = await task.promise; }
  catch (e) {
    const locked = task.destroyed;
    task.destroy();
    if (e && /password/i.test(e.name + e.message) || locked) refuse('This PDF is locked with a password. Save an unlocked copy and choose that.');
    if (e && /worker|dynamically imported|module script/i.test(e.message)) refuse(NOT_LOADED);
    refuse('This PDF could not be opened. It may be damaged. Try saving it again.');
  }
  const pages = [];
  try {
    const count = Math.min(doc.numPages, MOST_PAGES);
    for (let n = 1; n <= count; n += 1) {
      if (onPage) onPage(n, count);
      const page = await doc.getPage(n), flip = page.getViewport({ scale: 1 }).transform;
      const { items } = await page.getTextContent();
      pages.push(piecesPage(items.filter((i) => i.str && i.str.trim()).map((i) => {
        const t = pdfjs.Util.transform(flip, i.transform);
        return { x: t[4], y: t[5], w: i.width, h: Math.hypot(t[2], t[3]), angle: Math.round(Math.atan2(t[1], t[0]) / (Math.PI / 2)) * 90, text: i.str };
      }), `page ${n}`));
      page.cleanup();
    }
  } finally { task.destroy(); }
  const on = pages.map((p) => p.lines.reduce((a, l) => a + l.cells.reduce((b, c) => b + c.text.length, 0), 0)), letters = on.reduce((a, b) => a + b, 0);
  // A scan has no words in it, or only a stamp on each page.
  if (letters < 40 * Math.min(pages.length, 5) || on.every((n) => n < 40)) refuse('This PDF is pictures of pages, with no words to read. Ask the broker for the Excel file, or for a PDF saved from it.');
  pages.of = doc.numPages;
  return pages;
}

/** The pages of `file`, with `of` the count of a PDF's own when only the first ones
 *  were read. `onPage(n, count)` is called as a PDF is read. Throws
 *  Unreadable with a sentence to show when there is nothing to read in it. */
export async function readFile(file, onPage) {
  if (file.size > MOST_MB * 1024 * 1024) refuse(`This file is over ${MOST_MB} MB. Choose a smaller copy.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = (...b) => b.every((x, i) => bytes[i] === x);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (head.includes('%PDF-')) return pdfPages(bytes, onPage);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) refuse('This is an older Office file, or one with a password. In Excel, save it as .xlsx with no password, then choose that.');
  if (starts(0x50, 0x4b, 0x03, 0x04)) {
    let sheets;
    try { sheets = await readWorkbook(bytes); }
    catch (e) {
      if (e.message === 'old browser') refuse('This browser is too old to open Excel files. Copy the cells and paste them here, or save the sheet as CSV.');
      if (e.message === 'too big') refuse('This workbook is too large to open here. Copy the sheet with the rent roll into a file of its own and choose that.');
      refuse(/not a workbook/.test(e.message) ? 'This is not a PDF, an Excel workbook or a CSV file.' : 'This workbook could not be opened. Save it again in Excel and try that copy.');
    }
    const pages = sheets.map((s) => gridPage(s.rows, `sheet ${s.name}`)).filter((p) => p.lines.length);
    return pages.length ? pages : refuse('This workbook has nothing in it to read.');
  }
  // Excel's "Unicode Text" is UTF-16, and says so in its first two bytes.
  const wide = starts(0xff, 0xfe) ? 'utf-16le' : starts(0xfe, 0xff) ? 'utf-16be' : '';
  if (wide) return textPages(new TextDecoder(wide).decode(bytes), 'the file');
  if (bytes.subarray(0, 4096).some((b) => b === 0)) refuse('This is not a PDF, an Excel workbook or a CSV file.');
  // Excel's plain CSV is in Windows' own letters, not UTF-8.
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  return textPages(text, 'the file');
}

/** The pages of a table pasted out of a spreadsheet, or of a CSV file's text. */
export function textPages(text, where = 'what you pasted') {
  const rows = parseDelimited(text), page = Object.assign(gridPage(rows, where), { over: rows.over || 0, guess: rows.guess || '' });
  if (!page.lines.length) refuse('There is nothing in it to read.');
  return [page];
}
