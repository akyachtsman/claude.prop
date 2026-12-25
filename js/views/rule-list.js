// views/rule-list.js — pass-or-fail rules as a list: the deal checks and a
// market's rules. Each result is a word as well as a colour.

import { el } from '../dom.js';

const PILL = new Map([
  [true, ['pill pill-success', 'Pass']], [false, ['pill pill-danger', 'Fail']], [null, ['pill', 'No data']],
]);

/** One group: [heading, note if any, list if any]. A rule is { label, why, pass,
 *  text, bar, missing }; `text` and `bar` say what was measured against what. */
export function ruleList(heading, rules, note = '') {
  return [
    el('h3', { class: 'check-group', text: heading }),
    note ? el('p', { class: 'view-note', text: note }) : null,
    rules.length ? el('ul', { class: 'check-list' }, rules.map(({ label, why, text, bar, pass, missing }) => {
      const [cls, word] = PILL.get(pass);
      return el('li', { class: 'check-item' }, [
        el('div', { class: 'check-item__head' }, [
          el('span', { class: cls, text: word }),
          el('span', { class: 'check-item__label', text: label }),
          el('span', { class: 'check-item__value', text: pass === null ? missing : bar ? `${text}, needs ${bar}` : text }),
        ]),
        el('p', { class: 'check-item__why', text: why }),
      ]);
    })) : null,
  ];
}
