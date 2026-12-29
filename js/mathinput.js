// The number as it was meant: a pasted "$1,300,000" or "5.5%" loses its sign (a percent
// field takes percent) and its thousands commas or spaces, a sum may start with "=" as in
// a spreadsheet, and "950k", "1.3M" or "$1.25 million" is the full amount. A lone "m" is
// millions only where `money`: "6m" of months is 6.
const SHORT = /(?<![\d.,])(\d*\.?\d+)\s*(k|thousand|mm|mn?|mil|million)(?![a-z\d]|\.\d)/gi;
const SPACED = /(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!,?\d|\s*%)/g;   // "1 300 000", never "1500 250" or "5,000 100%"
const plain = (raw, money) => String(raw ?? '').trim().replace(/^=/, '').replace(/\u2212/g, '-')
  .replace(SPACED, (n) => n.replace(/\D/g, '')).replace(/[$%]|,(?=\d{3})/g, '')
  .replace(SHORT, (all, n, word) => (!money && /^m$/i.test(word) ? all : String(Math.round(n * (/^[kt]/i.test(word) ? 1e3 : 1e6) * 100) / 100)));

// Excel-style arithmetic entry for numeric fields. A committed field value may be
// a plain number OR an arithmetic expression — `2+2` commits as `4`, `1300000/2`
// as `650000`. Pure (no DOM), so it unit-tests directly.
//
// Supports + - * / , parentheses, and unary sign, with normal precedence. Returns:
//   { empty: true }          — the field is blank
//   { ok: true, value }      — a valid number or expression (value is finite)
//   { ok: false }            — the text isn't parseable arithmetic
// A tiny recursive-descent parser, deliberately not `eval`, so only arithmetic
// runs — never arbitrary JS.
export function evalMath(raw, money) {
  const s = plain(raw, money);
  if (s === '') return { empty: true };
  // Reject anything outside the arithmetic alphabet up front (blocks `eval`-style input).
  if (!/^[-+*/().\d\s]+$/.test(s)) return { ok: false };
  const toks = s.match(/\d+\.?\d*|\.\d+|[-+*/()]/g);
  if (!toks) return { ok: false };

  let i = 0;
  const peek = () => toks[i];
  const eat = () => toks[i++];

  //  expr   := term (('+' | '-') term)*
  //  term   := factor (('*' | '/') factor)*
  //  factor := ('+' | '-') factor | number | '(' expr ')'
  function parseExpr() {
    let v = parseTerm();
    if (v === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = eat(); const r = parseTerm();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function parseTerm() {
    let v = parseFactor();
    if (v === null) return null;
    while (peek() === '*' || peek() === '/') {
      const op = eat(); const r = parseFactor();
      if (r === null) return null;
      if (op === '/') { if (r === 0) return null; v = v / r; } else v = v * r;
    }
    return v;
  }
  function parseFactor() {
    const t = peek();
    if (t === '+') { eat(); return parseFactor(); }
    if (t === '-') { eat(); const r = parseFactor(); return r === null ? null : -r; }
    if (t === '(') { eat(); const v = parseExpr(); if (v === null || eat() !== ')') return null; return v; }
    if (t !== undefined && /^[\d.]/.test(t)) { const n = Number(eat()); return Number.isFinite(n) ? n : null; }
    return null;
  }

  const v = parseExpr();
  if (v === null || i !== toks.length || !Number.isFinite(v)) return { ok: false };
  // "$1.2M - $1.4M" or "1.2 - 1.4M" is a range, not an amount below zero.
  if (money && v < 0 && !/^[-(]/.test(s) && /[$a-z]/i.test(raw)) return { ok: false };
  // Snap away binary float noise (0.1 + 0.2 → 0.3) without harming real precision.
  return { ok: true, value: Math.round(v * 1e9) / 1e9 };
}

// DOM-layer convenience: turn a committed raw string into the number to store and
// the text to show back in the field (Excel replaces the expression with its
// result). A blank field is 0. A number with only words or signs after it ("11,562 SF",
// "$1.25/SF", "450,000+", "5,000 SF (approx. 2019)") is that number. Anything else ("2*") is 0
// and `unread`: never NaN, and never a part of a number that was typed.
const LEAD = /^([-+]?(?:\d+\.?\d*|\.\d+))(?!\s*[-*/]\s*$)(?:\s*(?:ft|m)2(?!\d))?[^\d]*(?:\([^)]*[a-z][^)]*\)[^\d]*)?$/i;
export function commitNumericInput(raw, { money = false } = {}) {
  const r = evalMath(raw, money);
  if (r.empty) return { value: 0, display: '' };
  if (r.ok) return { value: r.value, display: String(r.value) };
  const lead = LEAD.exec(plain(raw, money));
  if (lead) return { value: Number(lead[1]), display: String(Number(lead[1])) };
  return { value: 0, display: '', unread: true };
}
