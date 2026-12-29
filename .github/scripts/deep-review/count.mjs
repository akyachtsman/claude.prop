// The running count. Every request sets aside its worst case before it is sent, and the count is
// saved outside the run first, so a run that fails, is cancelled or is repeated can only leave the
// count too high, never too low. Amounts are whole millionths of a dollar.
import { randomUUID } from 'node:crypto';

export const CAP = 36_000_000;
export const LAST_DAY = Date.parse('2027-01-11T00:00:00Z');

// Dollars per million tokens, which is also millionths of a dollar per token.
// platform.claude.com/docs/en/about-claude/pricing, read 2026-12-29. `write` is the one-hour cache.
export const PRICES = {
  'claude-fable-5-2': { input: 8, write: 16, read: 0.2, output: 40 },
  'claude-opus-5-6': { input: 4, write: 8, read: 0.2, output: 20 },
};

export class Stop extends Error {}

const wholeCount = (n) => Number.isSafeInteger(n) && n >= 0;

export function worstCase(model, inputTokens, maxTokens) {
  const price = PRICES[model];
  if (!price || !wholeCount(inputTokens) || !inputTokens || !wholeCount(maxTokens) || !maxTokens) {
    throw new Stop('cannot work out the worst case');
  }
  return Math.ceil((inputTokens * 1.1 + 2000) * price.write + maxTokens * price.output);
}

// The real cost, or null when the answer does not say enough to know it.
export function realCost(model, usage) {
  const price = PRICES[model];
  const parts = usage && [usage.input_tokens, usage.cache_creation_input_tokens ?? 0,
    usage.cache_read_input_tokens ?? 0, usage.output_tokens];
  if (!price || !parts || !parts.every(wholeCount)) return null;
  const [input, write, read, output] = parts;
  return Math.ceil(input * price.input + write * price.write + read * price.read + output * price.output);
}

const sum = (held) => Object.values(held).reduce((a, b) => a + b, 0);

function check(state) {
  if (state?.v !== 1 || !wholeCount(state.rev) || !wholeCount(state.spent) || !state.held
    || typeof state.held !== 'object' || !Object.values(state.held).every(wholeCount)) {
    throw new Stop('the count is not readable');
  }
  return state;
}

// store: load() gives { text, tag } or null when there is none; create(text) and save(text, tag)
// give the new tag, and save fails when the stored copy is no longer the one `tag` names.
export async function openCount({ store, box, startNew = false, runCap = CAP, now = Date.now, pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const read = (found) => {
    try { return check(box.open(found.text)); } catch { throw new Stop('the count is not readable'); }
  };
  let found = await store.load();
  if (startNew && found) throw new Stop('a count already exists');
  if (!found) {
    if (!startNew) throw new Stop('there is no count');
    await store.create(box.lock({ v: 1, rev: 0, id: randomUUID(), spent: 0, held: {} }));
    found = await store.load();
    if (!found) throw new Stop('there is no count');
  }
  let state = read(found);
  let tag = found.tag;
  let runSpent = 0;
  let broken = null;
  const live = new Map();
  let waiting = [];
  let queue = Promise.resolve();

  async function save(change) {
    const next = { ...state, held: { ...state.held }, rev: state.rev + 1, id: randomUUID() };
    change(next);
    const text = box.lock(check(next));
    for (let tries = 0; ; tries += 1) {
      try {
        tag = await store.save(text, tag);
        break;
      } catch (error) {
        // The answer may have been lost after the save went through: look before trying again.
        if (tries === 4) throw error;
        await pause(1000 * 2 ** tries);
        const now = await store.load().catch(() => null);
        if (!now) continue;
        const there = read(now);
        tag = now.tag;
        if (there.id === next.id) break;
        if (there.id !== state.id) throw new Stop('something else changed the count');
      }
    }
    state = next;
  }

  // One save at a time; after one that fails nothing more is sent.
  const inTurn = (work) => {
    const turn = queue.then(async () => {
      if (broken) throw broken;
      try { return await work(); } catch (error) {
        if (!(error instanceof Stop) || error.fatal !== false) broken = Object.assign(error, { count: true });   // tells the caller to stop too
        throw error;
      }
    });
    queue = turn.catch(() => {});
    return turn;
  };

  const wake = () => { const all = waiting; waiting = []; all.forEach((go) => go()); };
  const liveSum = () => [...live.values()].reduce((a, b) => a + b, 0);

  return {
    summary: () => ({ spent: state.spent, held: sum(state.held), runSpent, saves: state.rev }),
    async reserve(amount) {
      if (!wholeCount(amount) || !amount) throw new Stop('cannot set that aside');
      for (;;) {
        const settled = new Promise((go) => waiting.push(go));
        const id = await inTurn(async () => {
          if (now() >= LAST_DAY) throw Object.assign(new Stop('past the last day'), { fatal: false });
          if (state.spent + sum(state.held) + amount > CAP || runSpent + liveSum() + amount > runCap) {
            if (live.size) return null;
            throw Object.assign(new Stop('no room left'), { fatal: false });
          }
          const fresh = randomUUID();
          await save((next) => { next.held[fresh] = amount; });
          live.set(fresh, amount);
          return fresh;
        });
        if (id) return id;
        await settled;
      }
    },
    // cost: a number replaces what was set aside; null keeps all of it counted.
    async settle(id, cost) {
      const amount = live.get(id);
      if (amount === undefined) throw new Stop('nothing was set aside');
      try {
        await inTurn(async () => {
          if (cost !== null) await save((next) => { delete next.held[id]; next.spent += cost; });
          live.delete(id);
          runSpent += cost ?? amount;
          if (cost !== null && cost > amount) throw new Stop('a request cost more than its worst case');
        });
      } finally {
        live.delete(id);
        wake();
      }
    },
  };
}
