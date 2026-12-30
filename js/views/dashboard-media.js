// dashboard-media.js — the Property Info card header's two buttons and the three
// overlays they open: the photo gallery, its full-size lightbox, and the
// Listing-details form.
//
// Split out of dashboard.js, which had reached 905 lines because almost
// everything lived inside one renderDashboard() closure. This block was the one
// part closing over nothing but `prop` and `onEdit`, so moving it NARROWS the
// seam rather than widening it: dashboard.js previously held eight interrelated
// bindings here (two buttons, two label refreshers, three openers and
// LISTING_FIELDS) and now makes a single call and places two buttons. Everything
// else is module-private.
//
// All three are house dialogs rather than inline fields because the dashboard
// must stay one-screen (S11) and touch inputs are 44px tall; the gallery/viewer
// layering and every dismissal path are S30/S40's subject.

import { OPENS, el, clear, toast, houseDialog, field, cancelButton, primaryButton, viewOnlyOffline, noFileDrop } from '../dom.js';
import { marketData, typeFits } from '../markets.js';
import { safeImageUrl, parsePhotoUrls } from '../media.js';
import { PICTURES, photoPath, photoRef } from '../dealfiles.js';
import { canKeep, showPhoto } from '../filestore.js';
import { focusNext, saveFiles, settle, sureToDelete, uploadBox } from './upload-box.js';

/** Build the Photos (N) and Listing-details buttons, each fully wired to
 *  its overlay. `onEdit` is the dashboard's commit + auto-save hook, called only
 *  when an overlay actually changed something. */
export function mediaButtons({ prop, onEdit }) {
// Photos button — lives in the Property Info card header (not the top bar, so
// the mobile top bar can't overflow; and in an existing header row, so it adds
// no dashboard height). Opens the gallery modal (hoisted below).
// design.md §3: a photo act is the camera with the word.
const photosBtn = el('button', { class: 'photos-btn', type: 'button', ...OPENS, title: 'Photos' });
function refreshPhotosBtn() {
  const n = prop.media.photos.length;
  photosBtn.replaceChildren(window.House.icon('camera'), el('span', { text: `Photos (${n})` }));
  photosBtn.setAttribute('aria-label', `Photos (${n})`);
}
refreshPhotosBtn();
photosBtn.addEventListener('click', openGallery);
// Listing details — the extra descriptors imported from a source listing
// (location, subtype, broker, …) plus a free-text description. Kept in a modal
// rather than inline fields so the one-screen layout holds on every context
// (touch inputs are 44px tall, so extra inline rows would overflow on mobile).
const LISTING_FIELDS = [['Address', 'address'], ['City', 'city'], ['State', 'state'], ['ZIP', 'zip'],
  ['Subtype', 'subtype'], ['Broker', 'broker'], ['Source', 'source']];
// A word, not an emoji (§3: emoji are never an action's icon); the ✓ says the
// deal already carries some details.
const listingBtn = el('button', { class: 'photos-btn', type: 'button', ...OPENS, title: 'Listing details', 'aria-label': 'Listing details' });
function refreshListingBtn() {
  const filled = LISTING_FIELDS.some(([, k]) => (prop.info[k] || '').trim())
    || (prop.info.photosLink || '').trim() || (prop.info.description || '').trim();
  listingBtn.textContent = filled ? 'Details ✓' : 'Details';
}
refreshListingBtn();
listingBtn.addEventListener('click', openListing);

// The photo gallery — the house dialog (design.md §10, §12). It works on a copy:
// Add photos and each photo's × change only the copy, and Save stores it in one
// commit (one undo step); Cancel, × and (with nothing changed) Esc and the
// backdrop leave the deal's photos as they were. A photo is a file kept in the
// account (FR-65) or a link pasted into the box.
function openGallery() {
  const photos = [...prop.media.photos];
  const grid = el('div', { class: 'gallery__grid' });
  let d;
  function renderThumbs() {
    clear(grid);
    if (!photos.length) {
      grid.appendChild(el('p', { class: 'gallery__empty', text: 'No photos yet. Add yours below, or paste photo links.' }));
      return;
    }
    photos.forEach((url, i) => {
      const view = el('button', { class: 'gallery__open', type: 'button', ...OPENS, 'aria-label': `View photo ${i + 1}`, title: `View photo ${i + 1}` },
        [picture(url)]);
      view.addEventListener('click', () => openLightbox(photos, i, view));
      // × takes a photo off before Save (design.md §2, §3: Remove, ×). A link can be added again; an uploaded one is asked about.
      const del = el('button', { class: 'btn btn-icon gallery__del', type: 'button', 'aria-label': `Remove photo ${i + 1}`, title: `Remove photo ${i + 1}` }, [window.House.icon('x')]);
      del.addEventListener('click', async () => {
        if (photoPath(url) && !await sureToDelete('this photo', del)) return;
        photos.splice(i, 1);
        renderThumbs();
        d.setDirty(true);
        focusNext(grid.querySelectorAll('.gallery__del'), i, upload, ta);
      });
      grid.appendChild(el('figure', { class: 'gallery__cell' }, [view, del]));
    });
  }
  const picture = (ref) => { const img = el('img', { class: 'gallery__img', loading: 'lazy', alt: '' }); img.addEventListener('error', () => { img.alt = "This photo can't be shown."; }); showPhoto(img, ref); return img; };
  const upload = uploadBox({ takes: PICTURES, words: 'Drag photos here', onChange: () => d.setDirty(true) });
  const ta = el('textarea', { class: 'input gallery__ta', rows: '2', 'aria-label': 'Add photo links', placeholder: 'e.g. https://example.com/front.jpg, one per line' });
  const addBtn = el('button', { class: 'btn', type: 'button', text: 'Add photos' });
  addBtn.addEventListener('click', () => {
    const seen = new Set(photos);
    const fresh = parsePhotoUrls(ta.value).filter((u) => !seen.has(u));
    if (!fresh.length) {
      window.House.message(ta, 'No new photo links found. Paste links that start with http:// or https://.');
      ta.focus();
      return;
    }
    photos.push(...fresh);
    ta.value = '';
    renderThumbs();
    d.setDirty(true);
    window.House.message(ta, `${fresh.length} photo${fresh.length > 1 ? 's' : ''} added. Save to keep ${fresh.length > 1 ? 'them' : 'it'}.`, { kind: 'ok' });
  });
  const save = primaryButton('Save');
  d = houseDialog({
    title: 'Photos', className: 'gallery-modal', opener: photosBtn,
    body: [grid, canKeep() ? upload.node : null, field('Add photo links', ta), el('div', { class: 'gallery__add' }, [addBtn])].filter(Boolean),
    footer: [cancelButton(), save],
  });
  renderThumbs();
  viewOnlyOffline(d);
  noFileDrop(d.box);
  d.done.then(upload.close);
  save.addEventListener('click', async () => {
    const off = prop.media.photos.filter((ref) => photoPath(ref) && !photos.includes(ref)).map((ref) => ({ path: photoPath(ref), name: 'this photo' }));
    const kept = await saveFiles({ dialog: d, save, upload, dealId: prop.id });
    if (!kept) return;
    if (kept.length + off.length && !photosBtn.isConnected) {   // Back was pressed before Save or while it was uploading: another page is up, or this one anew
      settle(prop.id, kept, []); d.close(); toast('You left the deal, so its photos were not saved.', { error: true }); return;
    }
    photos.push(...kept.map((f) => photoRef(f.path)));
    const changed = photos.length !== prop.media.photos.length || photos.some((u, i) => u !== prop.media.photos[i]);
    prop.media.photos = photos;
    d.close();
    refreshPhotosBtn();
    if (!changed) return;
    const saved = onEdit();   // a refused save says so itself
    settle(prop.id, kept, off);
    if (saved) toast('Photos saved.');
  });
}

// The photo viewer — a read-only house dialog over the gallery (§10: a dialog
// opened from another sits above it, and Esc closes only the top one).
// Previous and Next sit beside × in the header, not in a footer, so the photo
// keeps the height on a short screen; ← and → step too.
function openLightbox(photos, start, opener) {
  let idx = start;
  const img = el('img', { class: 'lightbox__img', alt: '' });
  img.addEventListener('error', () => { img.alt = "This photo can't be shown."; });
  const prev = el('button', { class: 'btn', type: 'button', text: 'Previous' });
  const next = el('button', { class: 'btn', type: 'button', text: 'Next' });
  const d = houseDialog({
    title: '', className: 'lightbox-modal', opener, initialFocus: photos.length > 1 ? next : undefined,
    actions: photos.length > 1 ? [prev, next] : [],
    body: [img],
  });
  const title = d.box.querySelector('.dialog-title');
  const paint = () => {
    showPhoto(img, photos[idx]);
    title.textContent = `Photo ${idx + 1} of ${photos.length}`;
    img.alt = title.textContent;
  };
  const step = (n) => { idx = (idx + n + photos.length) % photos.length; paint(); };
  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  d.box.addEventListener('keydown', (e) => {
    if (photos.length < 2) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  });
  paint();
}

// Listing details — the house dialog (design.md §10, §12): labelled fields for
// the extra descriptors and a description. Nothing is stored until Save, which
// commits once (one undo step); Cancel, ×, Esc and the backdrop leave the deal
// as it was (Esc and the backdrop do nothing once something is typed).
function openListing() {
  const input = (key, attrs = {}) => {
    const inp = el('input', { class: 'input', type: 'text', ...attrs });
    inp.value = prop.info[key] || '';
    return inp;
  };
  const fields = LISTING_FIELDS.map(([label, key]) => [key, input(key, { 'aria-label': label })]);
  // A field that holds a web address gets a live "Open ↗" link beside its label.
  function openLink(inp, what) {
    const link = el('a', { class: 'link-open', target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${what}`, text: 'Open ↗' });
    const sync = () => { const u = safeImageUrl(inp.value); if (u) link.href = u; else link.removeAttribute('href'); link.hidden = !u; };
    inp.addEventListener('input', sync);
    sync();
    return [' ', link];
  }
  // Photos elsewhere: a gallery page, when it is not the listing itself.
  const linkInp = input('photosLink', { type: 'url', 'aria-label': 'Photos link', placeholder: 'e.g. https://www.crexi.com/properties/…' });
  if (linkInp.value === (prop.info.source || '')) linkInp.value = '';
  // What the deal is held against (js/checks.js): its market, and the unit counts
  // the apartment checks divide by.
  const counts = [['Units', 'units'], ['Units rented', 'unitsRented']].map(([label, key]) => {
    const inp = el('input', { class: 'input', type: 'number', min: '0', step: '1', inputmode: 'numeric' });
    inp.value = prop.info[key] ?? '';
    return { key, inp, node: field(label, inp) };
  });
  const fitting = marketData().markets.filter((k) => typeFits(prop.info.propertyType, k));
  const market = el('select', { class: 'input' }, [['', fitting.length ? 'None' : 'None yet (add on the Markets page)'],
    ...fitting.map((k) => [k.id, `${k.name}, ${k.type.toLowerCase()}`])].map(([value, text]) => el('option', { value, selected: value === prop.marketId, text })));
  const marketWas = market.value;   // a held market of another type is not listed, and stays unless one is chosen
  const ta = el('textarea', { class: 'input desc-ta', rows: '6', 'aria-label': 'Property description', placeholder: 'e.g. highlights, building and business extras' });
  ta.value = prop.info.description || '';
  const save = primaryButton('Save');
  const d = houseDialog({
    title: 'Listing details', className: 'desc-modal', opener: listingBtn,
    body: [
      el('div', { class: 'desc-grid' }, LISTING_FIELDS.map(([label, key], i) => field(label, fields[i][1], key === 'source' ? openLink(fields[i][1], 'the listing') : null))),
      field('Market to compare with', market),
      el('div', { class: 'desc-grid' }, counts.map((c) => c.node)),
      field('Photos link', linkInp, openLink(linkInp, 'the photos')),
      field('Description', ta),
    ],
    footer: [cancelButton(), save],
  });
  viewOnlyOffline(d);
  save.addEventListener('click', () => {
    const next = { photosLink: linkInp.value, description: ta.value };
    fields.forEach(([key, inp]) => { next[key] = inp.value; });
    // Blank stays unknown: 0 rented is an empty building.
    counts.forEach(({ key, inp }) => { next[key] = inp.value === '' ? '' : Math.max(0, Math.round(Number(inp.value))); });
    const changed = market.value !== marketWas || Object.keys(next).some((k) => (prop.info[k] ?? '') !== next[k]);
    counts.forEach(({ key }) => { if (next[key] === '') next[key] = null; });
    Object.assign(prop.info, next);
    if (market.value !== marketWas) prop.marketId = market.value;
    d.close();
    refreshListingBtn();
    if (changed && onEdit()) toast('Listing details saved.');
  });
}

  return { photosBtn, listingBtn };
}
