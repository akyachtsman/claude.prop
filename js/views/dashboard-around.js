// views/dashboard-around.js — around this address (js/around.js): the lines near the
// top of the Deal checks dialog, and the dialog their button opens. Like Comps, it
// lives there, so the deal's page has nothing more on it. Nothing is sent before the
// button that says what goes where; what comes back is saved as one undo step.

import { el, render, houseDialog, scrollWrap, cancelButton, primaryButton, toast, viewOnlyOffline, tableHead } from '../dom.js';
import * as fmt from '../format.js';
import { CHECK_RING, FLOOD_WORDS, RINGS, aroundAddress, aroundOf, peopleWords } from '../around.js';
import { sameRecord } from '../markets.js';
import { findSpots, lookAround } from '../nearby.js';

const miles = (r) => `${r} ${r === 1 ? 'mile' : 'miles'}`;
const floodName = ({ zone, kind }) => `${FLOOD_WORDS[kind][0]}${zone ? ` (zone ${zone})` : ''}`;

/** Under the comps in the Deal checks dialog: one line of what was found, and the button. */
export function aroundLines(prop, open) {
  const a = aroundOf(prop);
  const said = a && `${a.flood ? floodName(a.flood) : 'Flood zone not known yet'}. ${a.people ? `${peopleWords(a.people[CHECK_RING])} people within ${miles(CHECK_RING)}` : 'People nearby not known yet'}.`;
  return el('div', { class: 'around-lines' }, [
    el('div', {}, [el('h3', { text: 'Around this address' }), el('p', { class: 'view-note', text: said || 'The flood zone, and how many people live nearby.' })]),
    el('button', { class: 'btn', type: 'button', 'aria-haspopup': 'dialog', text: 'Nearby', onclick: open }),
  ]);
}

const lookedUp = ({ on }) => (on ? `, looked up ${fmt.shortDate(on)}` : '');

function answer({ place, flood, people: n }) {
  return [
    place ? el('p', { text: `Found as ${place}.` }) : null,
    flood ? el('p', { class: 'releasing-answer', text: `${floodName(flood)}.` }) : null,
    flood ? el('p', { text: FLOOD_WORDS[flood.kind][1] }) : el('p', { text: 'Flood zone not known yet: FEMA did not answer.' }),
    n ? scrollWrap('table-wrap', el('table', { class: 'table' }, [
      tableHead(['Distance', 'People living there']),
      el('tbody', {}, RINGS.map((r) => el('tr', {}, [el('th', { scope: 'row', text: `Within ${miles(r)}` }), el('td', { class: 'num', text: peopleWords(n[r]) })]))),
    ])) : el('p', { text: 'People nearby not known yet: the Census Bureau did not answer.' }),
    el('p', { class: 'view-note', text: [
      flood && `Flood zone from FEMA’s flood map${lookedUp(flood)}, for a spot placed along the street: near the edge of a zone, look at the map itself.`,
      n && `People from the 2020 Census${lookedUp(n)}, in a straight line from the address, added up by census area, so an estimate.`].filter(Boolean).join(' ') }),
    flood ? el('p', {}, el('a', { class: 'link-open', href: 'https://msc.fema.gov/portal/home', target: '_blank', rel: 'noopener noreferrer', text: 'Open FEMA’s flood map' })) : null,
  ];
}

const today = () => new Date().toLocaleDateString('en-CA');
const missed = (flood, n) => (flood && n ? '' : `${!flood && !n ? 'FEMA and the Census Bureau' : flood ? 'The Census Bureau' : 'FEMA'} did not answer. Try again in a few minutes.`);

// Why there is nothing to look up.
const noAddress = ({ info }) => (String(info.address || '').trim()
  ? 'The address finder needs a street number, a city and a state, such as 100 Main St, Sacramento, CA. Complete the address in Listing details, then come back.'
  : 'This deal has no street address yet. Add its address, city and state in Listing details, then come back.');

/** ctx: { prop, onEdit } */
export function openAround({ prop, onEdit }, opener) {
  const address = aroundAddress(prop);
  const found = el('div', { class: 'aftertax-answer' }), said = el('p', { class: 'view-note around-said', role: 'status' });
  const wrong = el('p', { class: 'inline-msg err around-said', role: 'alert' });
  const say = (text, bad) => { said.textContent = bad ? '' : text; wrong.textContent = bad ? text : ''; };
  const pick = el('div', { class: 'around-pick' }), button = primaryButton('Look up this address');

  function paint() {
    const a = aroundOf(prop);
    render(found, a ? answer(a) : address ? [] : [el('p', { text: noAddress(prop) })]);
    if (a) button.textContent = 'Look it up again';
  }
  // Each press: false when the window was closed, or the page behind it changed, while waiting.
  function start(text) {
    if (!navigator.onLine) { say("You're offline. Reconnect to look it up.", true); return null; }
    render(pick, []);
    say(text);
    const ready = window.House.busy(button, 'Looking up…');
    return () => {
      if (!d.box.isConnected) return false;      // closed meanwhile: nothing is changed behind it
      if (!opener.isConnected) {                 // the deal's page was left (Back) or drawn again behind this window
        d.close();
        toast('The page changed during the lookup, so nothing was saved. Look the address up again.', { error: true });
        return false;
      }
      ready();
      button.focus();                            // the button pressed was off, or is gone
      return true;
    };
  }
  button.addEventListener('click', async () => {
    const back = start('Asking the address finder…');
    if (!back) return;
    const spots = await findSpots(address);
    if (!back()) return;
    if (!spots) say("Couldn't reach the address finder. Try again.", true);
    else if (!spots.length) say('The address finder does not know this address. Check it in Listing details.', true);
    else if (spots.length === 1 && spots[0].exact) await look(spots[0]);
    else choose(spots);
  });
  // Not the address word for word: nobody but the person knows whether it is the building.
  function choose(spots) {
    say('The address finder is not sure. Which of these is the building?');
    render(pick, [
      ...spots.map((s) => el('button', { class: 'btn', type: 'button', text: s.name, onclick: () => look(s, spots) })),
      el('p', { class: 'view-note', text: 'If none is, correct the address in Listing details.' }),
    ]);
    pick.querySelector('button').focus();
  }
  async function look({ at, name }, offered) {
    const back = start('Asking FEMA and the Census Bureau…');
    if (!back) return;
    const got = await lookAround(at);
    if (!back()) return;
    // What one service did not answer this time keeps what it said before of this same place, and its day.
    const held = aroundOf(prop), before = held && [name, ''].includes(held.place) ? held : {}, on = today();
    const flood = got.flood ? { ...got.flood, on } : before.flood || null, n = got.people ? { ...got.people, on } : before.people || null;
    const why = missed(got.flood, got.people);
    if (!got.flood && !got.people && offered) choose(offered);
    say(why, true);
    if (!got.flood && !got.people) return;
    const next = { address, place: name, flood, people: n };
    if (!sameRecord(prop.around, next)) prop.around = next;   // the same answer again is no new step for Undo
    const saved = onEdit();                      // when not saved, a message says why
    if (!opener.isConnected) { d.close(); return; }   // refused: a newer copy of the deal has been drawn behind this window
    paint();
    if (!why && saved) say('Saved with this deal.');
  }

  const d = houseDialog({
    title: 'Around this address', className: 'comps-modal around-modal', opener,
    body: [
      said, wrong, pick,                          // first, so a phone shows them without scrolling
      found,
      address ? el('p', { class: 'view-note', text: `The button sends ${address} to the US Census Bureau’s address finder, then the spot it gives back to FEMA and the Census Bureau. Nothing else goes: no name, price or note.` }) : null,
    ],
    footer: [cancelButton('Close'), ...(address ? [button] : [])],
  });
  paint();
  viewOnlyOffline(d);
}
