// One stage of the review: asks each question, then has each answer checked. Nothing it learns is
// printed; everything goes into `items`, which the caller seals.
import { CHECK, SYSTEM } from './questions.mjs';
import { Stop, realCost, worstCase } from './count.mjs';

const FIRST = 'claude-fable-5-2';
const SECOND = 'claude-opus-5-6';
const NOTHING = 'NOTHING FOUND';

export function sourceText(files) {
  return files.map(({ path, text }) => `<file path="${path}">\n${text}\n</file>`).join('\n\n');
}

export async function runStage({ client, count, stage, source, only = [], together = 3, onItem = () => {}, now = Date.now,
  until = Infinity, pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const questions = only.length ? stage.questions.filter((q) => only.includes(q.id)) : stage.questions;
  if (!questions.length || (only.length && questions.length !== new Set(only).size)) throw new Stop('unknown question');
  const system = [{ type: 'text', text: SYSTEM },
    { type: 'text', text: source, cache_control: { type: 'ephemeral', ttl: '1h' } }];
  const items = [];
  let stopped = null;

  async function send(model, text) {
    const messages = [{ role: 'user', content: text }];
    for (let tries = 0; ; tries += 1) {
      if (stopped) throw stopped;
      if (now() >= until) throw new Stop('out of time');
      const { input_tokens: inputTokens } = await client.messages.countTokens({ model, system, messages });
      const held = await count.reserve(worstCase(model, inputTokens, stage.maxTokens));
      let answer;
      try {
        answer = await client.messages.stream({
          model, max_tokens: stage.maxTokens, system, messages, output_config: { effort: 'high' },
        }).finalMessage();
      } catch (error) {
        // Turned away before any work: free. Anything else may have been charged, so it stays counted.
        const free = (error?.status >= 400 && error.status < 500) || error?.status === 529;
        await count.settle(held, free ? 0 : null);
        if ((error?.status === 429 || error?.status === 529) && tries < 5) {
          const asked = Number(error.headers?.get?.('retry-after'));
          await pause(Math.min(asked > 0 ? asked : 30 * (tries + 1), 300) * 1000);
          continue;
        }
        throw error;
      }
      const cost = answer.model?.startsWith(model) ? realCost(model, answer.usage) : null;
      await count.settle(held, cost);
      return {
        model: answer.model, stop: answer.stop_reason, usage: answer.usage, cost, inputCounted: inputTokens,
        text: answer.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim(),
      };
    }
  }

  async function put(item, text) {
    try {
      Object.assign(item, await send(FIRST, text));
      if (item.stop === 'refusal') Object.assign(item, { first: { ...item } }, await send(SECOND, text));
      // Cut off at its limit, or declined twice: kept, but the run does not count as finished.
      if (item.stop !== 'end_turn') item.error = `ended with ${item.stop}`;
    } catch (error) {
      item.error = String(error?.message ?? error);
      if (error instanceof Stop || [401, 402, 403].includes(error?.status)) stopped ??= error;
    }
    items.push(item);
    onItem(items);
    return item;
  }

  async function both({ id, text }) {
    const found = await put({ id, kind: 'found' }, text);
    if (!stopped && found.stop !== 'refusal' && found.text && found.text !== NOTHING) {
      await put({ id, kind: 'checked' }, CHECK(text, found.text));
    }
  }

  // The first one alone, so the others read the source from the cache instead of each paying to write it.
  const left = [...questions];
  await both(left.shift());
  await Promise.all(Array.from({ length: together }, async () => {
    while (left.length && !stopped) await both(left.shift());
  }));
  return { items, stopped: stopped && String(stopped.message ?? stopped), asked: questions.length };
}
