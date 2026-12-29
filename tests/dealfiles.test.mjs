import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCUMENTS, MOST_MB, PICTURES, TYPES, acceptOf, filesOf, folderOf, judge, kindOf, opensHere, pathFor, pathsOf, photoPath, photoRef, sizeText, withoutFiles } from '../js/dealfiles.js';
import { logOf, withFile } from '../js/log.js';
import { normalizeMedia } from '../js/media.js';
import { buildReport, forLink, readReport } from '../js/report.js';
import { sampleProperty } from '../js/sample.js';
import { readFileSync } from 'node:fs';

const UID = '00000000-0000-0000-0000-000000000001';
const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));
const file = (deal = 'a', kind = 'pdf') => pathFor(UID, deal, kind);

test('kindOf: a file is what its own bytes say, whatever it is called', () => {
  assert.equal(kindOf(bytes('%PDF-1.7'), 'photo.jpg'), 'pdf');
  assert.equal(kindOf(Uint8Array.from([0xff, 0xd8, 0xff, ...bytes('made from %PDF-1.7')]), 'photo.jpg'), 'jpg');   // so it is redrawn
  assert.equal(kindOf(bytes([0xff, 0xd8, 0xff, 0xe0]), 'x.pdf'), 'jpg');
  assert.equal(kindOf(bytes([0x89, 0x50, 0x4e, 0x47])), 'png');
  assert.equal(kindOf(bytes('RIFF', [0, 0, 0, 0], 'WEBP')), 'webp');
  const zip = bytes([0x50, 0x4b, 3, 4]), old = bytes([0xd0, 0xcf, 0x11, 0xe0]);
  assert.deepEqual(['a.xlsx', 'a.XLSM', 'a.docx', 'a.zip', 'a'].map((n) => kindOf(zip, n)), ['xlsx', 'xlsx', 'docx', null, null]);
  assert.deepEqual(['a.xls', 'a.doc', 'a.xlsx', 'a.xlsm', 'a.msi'].map((n) => kindOf(old, n)), ['xls', 'doc', 'xlsx', 'xlsx', null]);
  assert.deepEqual(['a.csv', 'a.tsv', 'a.txt', 'a.html', 'a.js'].map((n) => kindOf(bytes('<b>hi</b>'), n)), ['csv', 'txt', 'txt', null, null]);
  assert.equal(kindOf(bytes('MZ', [0, 0]), 'a.csv'), null);   // a program called .csv
  assert.equal(kindOf(bytes([0xff, 0xfe, 0x41, 0]), 'a.csv'), 'csv');   // Excel's Unicode text
});

test('judge: says why a file is refused, and the size limit is the storage\u2019s own', () => {
  const pdf = bytes('%PDF-1.7');
  assert.deepEqual(judge(pdf, { name: 'om.pdf', size: 9 }, DOCUMENTS), { kind: 'pdf', why: '' });
  assert.equal(judge(pdf, { name: 'om.pdf', size: 9 }, PICTURES).why, 'om.pdf is not a JPG, PNG or WebP photo.');
  assert.equal(judge(pdf, { name: 'om.pdf', size: 0 }, DOCUMENTS).why, 'om.pdf is empty.');
  assert.equal(judge(pdf, { name: 'om.pdf', size: 52428801 }, DOCUMENTS).why, 'om.pdf is over 50 MB. Choose a smaller copy.');
  const sql = readFileSync(new URL('../supabase/migrations/0008_deal_files.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes(String(MOST_MB * 1024 * 1024)));
  assert.deepEqual([...sql.split('array[')[1].split(']')[0].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort(), Object.values(TYPES).sort());
  assert.match(acceptOf(PICTURES), /^\.jpg,\.png,\.webp,\.jpeg,image\/jpeg/);
  assert.match(acceptOf(DOCUMENTS), /\.xlsm,\.tsv,/);   // what Import takes, the log offers
});

test('paths: under the account, then the deal, with a name that says nothing', () => {
  assert.match(file('p-abc'), new RegExp(`^${UID}/p-abc/[0-9a-f-]{36}\\.pdf$`));
  // A deal id from a hand-made backup cannot climb out of its folder or share another's.
  for (const odd of ['../x', 'a/b', '', 'a b', 'é']) assert.match(folderOf(UID, odd), new RegExp(`^${UID}/x[0-9a-f]*$`));
  assert.notEqual(folderOf(UID, 'a/b'), folderOf(UID, 'a b'));
  const long = '/'.repeat(120);   // two that start alike do not share a folder, and what is in it is read back
  assert.notEqual(folderOf(UID, `${long}1`), folderOf(UID, `${long}2`));
  assert.equal(pathsOf({ media: { photos: [photoRef(pathFor(UID, long, 'jpg'))] } }).length, 1);
  assert.deepEqual(pathsOf({ media: { photos: 'https://example.com/a.jpg' }, log: { files: {} } }), []);   // a hand-made backup may hold anything
});

test('filesOf and photos: only kept files\u2019 own paths are read back', () => {
  const good = { path: file(), name: 'Rent roll.pdf', size: 5, on: '2026-12-29' };
  assert.deepEqual(filesOf([good, { path: 'https://evil.example/x.pdf' }, { path: `${UID}/a/../../b.pdf` }, { path: file('a', 'exe') }, null, 'x']), [good]);
  assert.deepEqual(filesOf('nope'), []);
  const jpg = photoRef(file('a', 'jpg'));
  assert.equal(photoPath(jpg), jpg.slice(5));
  assert.deepEqual([photoRef(good.path), 'file:///etc/passwd', 'https://a.com/1.jpg', null].map(photoPath), [null, null, null, null]);
  assert.deepEqual(normalizeMedia({ photos: [jpg, 'https://a.com/1.jpg', jpg, 'file:x'] }).photos, [jpg, 'https://a.com/1.jpg']);
});

test('withFile and withoutFiles: one file on, and a deleted one off an older state', () => {
  const f = { path: file(), name: 'OM.pdf', size: 5, on: '2026-12-29' }, jpg = file('a', 'jpg');
  const deal = { ...withFile({ id: 'a' }, f), media: { photos: [photoRef(jpg), 'https://a.com/1.jpg'] } };
  assert.deepEqual(logOf(deal).files, [f]);
  assert.deepEqual(pathsOf(deal), [f.path, jpg]);
  assert.equal(withoutFiles(deal, new Set(['other'])), deal);
  const left = withoutFiles(deal, new Set([f.path, jpg]));
  assert.deepEqual(withoutFiles({ log: { files: [null, f] } }, new Set([f.path])).log.files, []);   // a hand-made backup
  assert.deepEqual([logOf(left).files, left.media.photos], [[], ['https://a.com/1.jpg']]);
  assert.deepEqual(pathsOf(deal), [f.path, jpg]);   // the one passed in is not changed
  assert.deepEqual(pathsOf({ id: 'old' }), []);
});

test('a report\u2019s link never carries a kept photo, or where it is', () => {
  const kept = photoRef(file('a', 'jpg')), deal = { ...sampleProperty(), media: { photos: [kept, 'https://a.com/1.jpg'] } };
  const report = buildReport(deal);
  assert.equal(report.photo, kept);
  assert.equal(forLink(report, deal).photo, 'https://a.com/1.jpg');
  assert.equal(forLink(report, { ...deal, media: { photos: [kept] } }).photo, '');
  assert.equal(forLink({ ...report, photo: '' }, deal).photo, '');   // unticked stays out
  assert.equal(readReport(report).photo, '');
});

test('sizes and how a file opens', () => {
  assert.deepEqual([10, 317440, 2516582].map(sizeText), ['1 KB', '310 KB', '2.4 MB']);
  assert.deepEqual(['pdf', 'jpg', 'txt', 'xlsx', 'docx', 'csv'].map((k) => opensHere(file('a', k))), [true, true, true, false, false, false]);
});
