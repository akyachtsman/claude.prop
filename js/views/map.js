// views/map.js — the Map page (#/map), from Properties and Targets: your deals and
// the listings still in play, each pin marked by its verdict or loan coverage.
// Nothing leaves the app until "Find … on the map" is pressed; then each address is
// looked up once (js/geocode.js) and kept. The map itself is Leaflet, loaded with
// the page, over OpenStreetMap's pictures.

import { el, render, busy, within } from '../dom.js';
import { TARGETS_ON } from '../config.js';
import { listingLink } from '../prospects.js';
import { byPlace, mapItems, placeItems, toneWord } from '../places.js';
import { findPlaces } from '../geocode.js';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const MARKS = { good: '✓', bad: '✕', unknown: '?' };
const KINDS = { deal: 'Your deal', listing: 'Listing' };

let leaflet = null;
let shown = null;   // the map on screen, let go of when another is drawn
let place = null;   // where it was looking, and the spot whose facts were open, for the page drawn again
function loadLeaflet() {
  if (!document.getElementById('leaflet-css')) document.head.append(el('link', { id: 'leaflet-css', rel: 'stylesheet', href: 'js/vendor/leaflet.css' }));
  leaflet = leaflet || import('../vendor/leaflet.js').then(() => window.L).catch((e) => { leaflet = null; throw e; });
  return leaflet;
}

const SILENT = 'No answer came from the address finder. Try again.';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pinClass = (x) => `map-pin map-pin--${x.tone} map-pin--${x.kind}`;

/** ctx: { signedIn, online(), deals(), loadListings(), known, refresh, places(), savePlaces(found), open(id) }; with
 *  `refresh` the page is drawn again (js/live.js), with the listings `known`. */
export function renderMap(container, ctx) {
  const host = el('div');
  render(container, [el('h1', { text: 'Map' }), host]);
  let listings = [], listingsFailed = '', searching = false, owed = false;   // owed: listings came during a search
  let again = ctx.refresh;   // the first drawing then looks where the last one did; later ones fit what they found
  if (ctx.known) { listings = ctx.known; draw(); } else load();

  async function load() {
    render(host, [el('p', { class: 'view-note', role: 'status', text: 'Loading…' })]);
    if (ctx.signedIn) {
      // With no answer the deals are drawn alone; listings that come later join them.
      try {
        listings = await within(ctx.loadListings(), () => { listingsFailed = 'No answer about your listings yet'; if (host.isConnected) draw(); });
        listingsFailed = '';
      } catch (e) { listingsFailed = "Couldn't load your listings"; }
    }
    if (!host.isConnected) return;
    if (searching) owed = true; else draw();
  }

  // A search ended with nothing to draw: listings that came meanwhile are drawn now, and
  // `why` goes beside the new button. False when there were none.
  function ended(why) {
    searching = false;
    if (!owed) return false;
    draw();
    const again = host.querySelector('.map-ask .btn-primary');
    if (again) { window.House.message(again, why); again.focus(); }
    return true;
  }

  function draw() {
    owed = false;
    const items = mapItems(ctx.deals(), listings), sorted = placeItems(items, ctx.places());
    if (!items.length) {
      window.House.empty(host, { title: 'Nothing to map yet.', text: TARGETS_ON ? 'Your deals, and the listings in Targets you have not dismissed, appear here.' : 'Your deals appear here.' });
      return;
    }
    const canvas = el('div', { class: 'map-canvas', role: 'region', 'aria-label': TARGETS_ON ? 'Map of your deals and listings' : 'Map of your deals' });
    render(host, [
      listingsFailed ? el('p', { class: 'view-note', role: 'status', text: `${listingsFailed}, so only your deals are here.` }) : null,
      sorted.toAsk.length ? askCard(sorted) : null,
      sorted.placed.length ? legend(sorted.placed) : null,
      sorted.placed.length ? canvas : null,
      leftOut('Not found by the address finder', sorted.unknown),
      leftOut('No street address to look up', sorted.bare),
    ]);
    if (sorted.placed.length) drawMap(canvas, sorted.placed);
  }

  // What is sent, to whom, and the button that sends it.
  function askCard({ toAsk, placed }) {
    const said = el('p', { class: 'view-note', role: 'status' });
    const words = `Find ${plural(toAsk.length, 'address', 'addresses')} on the map`;
    const button = el('button', { class: 'btn btn-primary', type: 'button', 'data-writes': '', text: words, onclick: async () => {
      if (!ctx.online()) { said.textContent = "You're offline. Reconnect to look them up."; return; }
      window.House.message(button, '');
      // Timed from the last address answered: a long list takes a while and is not lost.
      searching = true;
      const done = busy(button, 'Finding…', {
        why: SILENT,
        onLimit: () => { said.textContent = ''; return !ended(SILENT); },
      });
      said.textContent = `Looking up 0 of ${toAsk.length}…`;
      const found = await findPlaces(toAsk, { onStep: (n) => { done.moved(); said.textContent = `Looking up ${n} of ${toAsk.length}…`; }, stopped: () => !host.isConnected });
      const n = Object.keys(found).length;
      if (n) ctx.savePlaces(found);        // kept even if the page was left meanwhile
      if (!host.isConnected) return;
      if (n) { searching = false; draw(); return; }
      done();
      said.textContent = '';
      const why = "Couldn't reach the address finder. Try again.";
      if (!ended(why)) { window.House.message(button, why); button.focus(); }
    } });
    return el('div', { class: 'card map-ask' }, [
      el('p', { text: placed.length ? `${plural(toAsk.length, 'address is', 'addresses are')} not on the map yet.` : 'Your addresses are not on a map yet.' }),
      el('p', { class: 'view-note', text: 'Pressing the button sends each street address once to the US Census Bureau’s address finder, and nothing else: no names, prices or notes. Where each one is gets saved with your account. The map pictures come from OpenStreetMap, which can tell what area you are looking at.' }),
      button, said,
    ]);
  }

  function legend(placed) {
    const of = (tone) => placed.filter((x) => x.tone === tone).length;
    return el('ul', { class: 'map-legend', 'aria-label': 'What the pins mean' }, [
      ...Object.keys(MARKS).map((tone) => el('li', {}, [el('span', { class: `map-pin map-pin--${tone} map-pin--deal`, 'aria-hidden': 'true', text: MARKS[tone] }), `${toneWord(tone)} (${of(tone)})`])),
      TARGETS_ON ? el('li', { text: 'Square: your deals. Round: listings, by loan coverage.' }) : null,
      byPlace(placed).some((s) => s.items.length > 1) ? el('li', { text: 'A number: that many at one address.' }) : null,
    ]);
  }

  function leftOut(title, items) {
    return items.length ? el('details', { class: 'view-note' }, [
      el('summary', { text: `${title} (${items.length})` }), el('ul', {}, items.map((x) => el('li', { text: x.where ? `${x.name}, ${x.where}` : x.name }))),
    ]) : null;
  }

  // Everything at a spot, one after another.
  const popup = (s) => el('div', {}, s.items.map(entry));
  function entry(x) {
    return el('div', { class: 'map-popup' }, [
      el('strong', { text: x.name }), el('span', { text: x.where }), el('span', { text: `${MARKS[x.tone]} ${KINDS[x.kind]}` }), ...x.facts.map((f) => el('span', { text: f })),
      x.kind === 'deal' ? el('button', { class: 'btn', type: 'button', text: 'Open', 'aria-label': `Open ${x.name}`, onclick: () => ctx.open(x.id) }) : null,
      ...x.links.map((l) => { const { url, site } = listingLink(l.url) || {}; return url && el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: `${site} ↗`, 'aria-label': `${x.name} on ${site}, opens in a new tab` }); }),
    ]);
  }

  async function drawMap(canvas, placed) {
    let L;
    try { L = await loadLeaflet(); }
    catch (e) { canvas.replaceChildren(el('p', { class: 'view-note', text: "Couldn't load the map. Check your connection and open this page again." })); return; }
    if (!canvas.isConnected) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const before = again && place;
    again = false;
    if (shown) shown.remove();
    const map = shown = L.map(canvas, { zoomControl: false, zoomAnimation: !still, fadeAnimation: !still, markerZoomAnimation: !still });
    map.attributionControl.setPrefix('');
    L.control.zoom({ position: 'bottomleft' }).addTo(map);   // popups open upwards, so it stays clear of them
    L.tileLayer(TILES, { maxZoom: 19, attribution: CREDIT }).addTo(map);
    // In place first: a pin has no element to label until the map has a view.
    if (before) map.setView(before.center, before.zoom, { animate: false });
    else map.fitBounds(L.latLngBounds(placed.map((x) => x.at)), { padding: [32, 32], maxZoom: 14 });
    const look = (more) => { place = { ...place, center: map.getCenter(), zoom: map.getZoom(), ...more }; };
    look();
    map.on('moveend', () => look());
    const says = (x) => `${x.name}. ${KINDS[x.kind]}. ${toneWord(x.tone)}.`;
    const pins = L.featureGroup(byPlace(placed).map((s) => {
      const one = s.items.length === 1;
      const marker = L.marker(s.at, {
        icon: L.divIcon({ className: pinClass(s), html: one ? MARKS[s.tone] : String(s.items.length), iconSize: [28, 28] }),
        title: s.items.map((x) => x.name).join(', '), alt: (one ? '' : `${s.items.length} at one address. `) + s.items.map(says).join(' '),
        zIndexOffset: s.kind === 'deal' ? 1000 : 0,
      }).bindPopup(() => popup(s), { maxHeight: 260, autoPan: !before });
      return marker.on('popupopen', () => look({ open: String(s.at) })).on('popupclose', () => { if (map === shown) look({ open: null }); });
    })).addTo(map);
    if (before && before.open) pins.eachLayer((m) => { const { lat, lng } = m.getLatLng(); if (before.open === String([lat, lng])) m.openPopup(); });
    pins.eachLayer((m) => { const n = m.getElement(); n.setAttribute('aria-label', m.options.alt); });
  }
}
