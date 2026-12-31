// views/dashboard-around.js — around this address (js/around.js): the lines near the
// top of the Deal checks dialog, and the dialog their button opens. Like Comps, it
// lives there, so the deal's page has nothing more on it. Nothing is sent before the
// button that says what goes where; what comes back is saved as one undo step.

import { fillWindow, showWindow } from '../live.js';
import { OPENS, el, render, field, houseDialog, scrollWrap, cancelButton, primaryButton, toast, viewOnlyOffline, tableHead, busy, within, NO_ANSWER } from '../dom.js';
import * as fmt from '../format.js';
import { CHECK_RING, FLOOD_WORDS, RINGS, aroundAddress, aroundOf, peopleWords } from '../around.js';
import { sameRecord } from '../markets.js';
import { incomeWords, isKey } from '../income.js';
import { findSpots, lookAround } from '../nearby.js';

const miles = (r) => `${r} ${r === 1 ? 'mile' : 'miles'}`;
const floodName = ({ zone, kind }) => `${FLOOD_WORDS[kind][0]}${zone ? ` (zone ${zone})` : ''}`;

/** Under the comps in the Deal checks dialog: one line of what was found, and the button. */
export function aroundLines(prop, open) {
  const a = aroundOf(prop);
  const said = a && `${a.flood ? floodName(a.flood) : 'Flood zone not known yet'}. ${a.people ? `${peopleWords(a.people[CHECK_RING])} people within ${miles(CHECK_RING)}` : 'People nearby not known yet'}.${a.income && a.income[CHECK_RING] ? ` Average household income there ${incomeWords(a.income[CHECK_RING]).toLowerCase()}.` : ''}`;
  return el('div', { class: 'around-lines' }, [
    el('div', {}, [el('h3', { text: 'Around this address' }), el('p', { class: 'view-note', text: said || 'The flood zone, and how many people live nearby.' })]),
    el('button', { class: 'btn', type: 'button', ...OPENS, text: 'Nearby', onclick: open }),
  ]);
}

const lookedUp = ({ on }) => (on ? `, looked up ${fmt.shortDate(on)}` : '');

function answer({ place, flood, people: n, income }) {
  return [
    place ? el('p', { text: `Found as ${place}.` }) : null,
    flood ? el('p', { class: 'releasing-answer', text: `${floodName(flood)}.` }) : null,
    flood ? el('p', { text: FLOOD_WORDS[flood.kind][1] }) : el('p', { text: 'Flood zone not known yet: FEMA did not answer.' }),
    n ? scrollWrap('table-wrap', el('table', { class: 'table' }, [
      tableHead(['Distance', 'People living there', ...(income ? ['Average household income'] : [])]),
      el('tbody', {}, RINGS.map((r) => el('tr', {}, [el('th', { scope: 'row', text: `Within ${miles(r)}` }), el('td', { class: 'num', text: peopleWords(n[r]) }), income ? el('td', { class: 'num', text: incomeWords(income[r]) }) : null]))),
    ])) : el('p', { text: 'People nearby not known yet: the Census Bureau did not answer.' }),
    el('p', { class: 'view-note', text: [
      flood && `Flood zone from FEMA’s flood map${lookedUp(flood)}, for a spot placed along the street: near the edge of a zone, look at the map itself.`,
      n && `People from the 2020 Census${lookedUp(n)}, in a straight line from the address, added up by census area, so an estimate.`,
      n && income && `Income from the Census Bureau’s survey for the five years to ${income.year}${lookedUp(income)}: all the income there over the number of homes, so a few high earners lift it.`].filter(Boolean).join(' ') }),
    flood ? el('p', {}, el('a', { class: 'link-open', href: 'https://msc.fema.gov/portal/home', target: '_blank', rel: 'noopener noreferrer', text: 'Open FEMA’s flood map' })) : null,
  ];
}

const today = () => new Date().toLocaleDateString('en-CA');
const missed = (flood, n) => (flood && n ? '' : `${!flood && !n ? 'FEMA and the Census Bureau' : flood ? 'The Census Bureau' : 'FEMA'} did not answer. Try again in a few minutes.`);

// Why there is nothing to look up.
const noAddress = ({ info }) => (/^\s*\d+[a-z]?-[nsew]\s/i.test(info.address || '')
  ? 'A letter joined to the street number can be a direction or a unit. Write 500 E Main St, or 500 Main St Unit E, in Listing details, then come back.'
  : String(info.address || '').trim() ? 'The address finder needs a street number, a city and a state, such as 100 Main St, Sacramento, CA. Complete the address in Listing details, then come back.'
  : 'This deal has no street address yet. Add its address, city and state in Listing details, then come back.');

/** The person's own Census key: where to get one and the box for it, or that it is saved.
 *  { box, keepTyped }: a key typed and not saved yet is meant to be used, so a lookup keeps
 *  it first; false when it cannot. */
function keyBox({ get, save }, changed) {
  const box = el('div', { class: 'around-key' });
  const said = el('p', { class: 'view-note around-said', role: 'status', tabindex: '-1' }), wrong = el('p', { class: 'inline-msg err around-said', role: 'alert' });
  const say = (text, bad) => { said.textContent = bad ? '' : text; wrong.textContent = bad ? text : ''; };
  let input;
  function paint(focus) {
    input = el('input', { class: 'input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const keep = el('button', { class: 'btn', type: 'button', text: 'Save key' }), drop = el('button', { class: 'btn', type: 'button', text: 'Remove key' });
    input.addEventListener('input', () => { say(''); changed(!!input.value.trim()); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keep.click(); } });
    keep.addEventListener('click', () => keepKey(keep, true));
    drop.addEventListener('click', () => store(drop, '', 'Key removed.', true));
    render(box, [el('h3', { text: 'Household income' }), ...(get() ? [
      el('p', { class: 'view-note', text: 'Your Census key is saved with your deals. It goes only to the Census Bureau, and never into a backup or a report.' }), drop,
    ] : [
      el('p', { class: 'view-note' }, ['The Census Bureau asks for a free key. ',
        el('a', { class: 'around-link', href: 'https://api.census.gov/data/key_signup.html', target: '_blank', rel: 'noopener noreferrer', text: 'Ask for one' }),
        ', press the link in its email, then paste the key here once.']),
      el('div', { class: 'around-key__row' }, [field('Census key', input), keep]),
    ]), said, wrong]);
    if (focus) (get() ? said : input).focus();   // never Remove key, which a second Enter would press
  }
  async function store(button, key, text, focus) {
    const ready = busy(button, key ? 'Saving…' : 'Removing…'), kept = await save(key);
    ready();
    if (!kept) return false;                     // a refused save says so itself
    paint(focus); say(kept === 'memory' && key ? 'This browser would not store the key, so it is kept only until the page is closed.' : text);
    changed(false, true);
    return true;
  }
  async function keepKey(button, focus) {
    const key = input.value.trim();
    if (isKey(key)) return store(button, key, focus ? 'Key saved. Look the address up to see the income.' : 'Key saved.', focus);
    say('That is not a Census key: one is 40 characters, all of them 0 to 9 or a to f.', true);
    input.focus();
    return false;
  }
  paint();
  return { box, keepTyped(button) {
    say('');                                     // what an earlier press said is done with
    return input.isConnected && input.value.trim() ? keepKey(button) : true;
  } };
}

/** The window open on this deal, if any, goes on with the page drawn anew. */
export const keepAround = (ctx, opener) => fillWindow(`around ${ctx.prop.id}`, opener, { ...ctx, opener });

/** ctx: { prop, onEdit, censusKey: { get, save } } */
export function openAround({ prop, onEdit, censusKey }, opener) {
  let address = aroundAddress(prop);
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
    if (!opener.isConnected) {                   // the page was left (Back) before the press: nothing is sent
      d.close();
      toast('The page changed, so nothing was looked up. Open the deal again to look its address up.', { error: true });
      return null;
    }
    if (!navigator.onLine) { say("You're offline. Reconnect to look it up.", true); return null; }
    render(pick, []);
    say(text);
    d.box.querySelector('.dialog-body').scrollTop = 0;   // the answer comes at the top
    const ready = busy(button, 'Looking up…', { onLimit: () => { say(NO_ANSWER, true); return false; } });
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
  // A key typed and not saved is kept first; false when it cannot be, or the window was closed meanwhile.
  let keeping = 0, presses = 0;                  // one press at a time: the one waiting, or 0
  async function keepKey(pressed) {
    if (keeping) return false;
    if (!navigator.onLine) return true;          // start() says so
    const mine = keeping = presses += 1;
    const free = () => { if (keeping === mine) keeping = 0; };
    const kept = await within(keys.keepTyped(pressed), free);   // no answer: it can be pressed again
    free();
    return !keeping && !!kept && d.box.isConnected;   // not when a later press has taken over
  }
  button.addEventListener('click', async () => {
    if (!(await keepKey(button))) return;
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
      ...spots.map((s) => el('button', { class: 'btn', type: 'button', text: s.name, onclick: async (e) => { if (await keepKey(e.currentTarget)) look(s, spots); } })),
      el('p', { class: 'view-note', text: 'If none is, correct the address in Listing details.' }),
    ]);
    pick.querySelector('button').focus();
  }
  async function look({ at, name }, offered) {
    const back = start('Asking FEMA and the Census Bureau…');
    if (!back) return;
    const key = censusKey.get(), got = await lookAround(at, key);
    if (!back()) return;
    // What one service did not answer this time keeps what it said before of this same place, and its day.
    const held = aroundOf(prop), before = held && [name, ''].includes(held.place) ? held : {}, on = today();
    const flood = got.flood ? { ...got.flood, on } : before.flood || null, n = got.people ? { ...got.people, on } : before.people || null;
    const told = got.income && RINGS.some((r) => got.income[r] !== null), income = got.income ? (told ? { ...got.income, on } : null) : before.income || null;
    const noIncome = !key || told || !got.people ? '' : got.income ? 'The Census Bureau has no income figures for this place.' : got.income === undefined ? 'No income came back. Try again in a few minutes.' : 'No income came back. Try again in a few minutes. If it happens again, check your Census key.';
    const why = [missed(got.flood, got.people), noIncome].filter(Boolean).join(' ');
    if (!got.flood && !got.people && offered) choose(offered);
    say(why, true);
    if (!got.flood && !got.people) return;
    const next = { address, place: name, flood, people: n, ...(income && { income }) };
    if (!sameRecord(prop.around, next)) prop.around = next;   // the same answer again is no new step for Undo
    const from = opener, saved = onEdit();       // when not saved, a message says why
    if (opener !== from || !opener.isConnected) { d.close(); return; }   // refused: a newer copy of the deal has been drawn behind this window
    paint();
    if (!why && saved) say('Saved with this deal.');
  }

  const sends = el('p', { class: 'view-note' });
  function tellSends(typed) {
    sends.textContent = `The button sends ${address} to the US Census Bureau’s address finder, then the spot it gives back to FEMA and the Census Bureau${typed || censusKey.get() ? ', and your key with the names of the counties around it to the Census Bureau' : ''}. Nothing else goes: no name, price or note.`;
  }
  tellSends();
  const save = async (key) => {
    const kept = await censusKey.save(key);
    if (!kept && !opener.isConnected) d.close();   // signed out: the sign-in page is behind this window
    return kept;
  };
  const keys = keyBox({ ...censusKey, save }, (typed, isKept) => { tellSends(typed); if (isKept) d.setDirty(false); });
  const d = houseDialog({
    title: 'Around this address', className: 'comps-modal around-modal', opener,
    initialFocus: address ? button : undefined,   // not the key's box, which is below what was found
    body: [
      said, wrong, pick,                          // first, so a phone shows them without scrolling
      found,
      ...(address ? [sends, keys.box] : []),
    ],
    footer: [cancelButton('Close'), ...(address ? [button] : [])],
  });
  showWindow(`around ${prop.id}`, opener, null, d, (next) => {
    ({ prop, onEdit, censusKey, opener } = next);
    const was = address;
    address = aroundAddress(prop);
    if (address !== was) { d.close(); openAround({ prop, onEdit, censusKey }, opener); return; }   // what is offered here is of the old one
    paint(); if (address) tellSends();
  });
  paint();
  viewOnlyOffline(d);
}
