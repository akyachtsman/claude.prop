// One stage of the review: asks each question, then has each answer checked, also an empty one, so
// that the number of requests, which anyone can count, says nothing about what was found. Nothing
// it learns is printed; everything goes into `items`, which the caller seals.
import { AGAIN, CHECK, SYSTEM } from './questions.mjs';
import { Stop, realCost, worstCase } from './count.mjs';

const FIRST = 'claude-fable-5-2';
const SECOND = 'claude-opus-5-6';
const NOTHING = 'NOTHING FOUND';

export function sourceText(files) {
  return files.map(({ path, text }) => `<file path="${path}">\n${text}\n</file>`).join('\n\n');
}

export function chosen(stage, only) {
  const questions = only.length ? [...stage.questions, ...(stage.parts ?? [])].filter((q) => only.includes(q.id)) : stage.questions;
  if (!questions.length || (only.length && questions.length !== new Set(only).size)) throw new Stop('unknown question');
  // One run sends one source.
  if (questions.length > 1 && questions.some((q) => q.files)) throw new Stop('a question with its own files runs alone');
  return questions;
}

export async function runStage({ client, count, stage, source, only = [], together = 3, onItem = () => {}, now = Date.now,
  until = Infinity, pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const questions = chosen(stage, only);
  const system = [{ type: 'text', text: SYSTEM },
    { type: 'text', text: source, cache_control: { type: 'ephemeral', ttl: '1h' } }];
  const items = [];
  let stopped = null;

  async function send(model, text) {
    const messages = [{ role: 'user', content: text }];
    const mayGo = () => {
      if (stopped) throw stopped;
      if (now() >= until) throw new Stop('out of time');
    };
    const wait = (error, tries) => {
      const asked = Number(error.headers?.get?.('retry-after'));
      return pause(Math.min(asked > 0 ? asked : 30 * (tries + 1), 300) * 1000);
    };
    for (let tries = 0; ; tries += 1) {
      mayGo();
      let inputTokens;
      try {
        ({ input_tokens: inputTokens } = await client.messages.countTokens({ model, system, messages }));
      } catch (error) {
        // Counting is free, so anything that may pass is worth asking again.
        if (tries === 5 || (error?.status >= 400 && error.status < 500 && error.status !== 429)) throw error;
        await wait(error, tries);
        continue;
      }
      const held = await count.reserve(worstCase(model, inputTokens, stage.maxTokens));
      try { mayGo(); } catch (error) { await count.settle(held, 0); throw error; }   // the room may have been long in coming
      let answer;
      try {
        answer = await client.messages.stream({
          model, max_tokens: stage.maxTokens, system, messages, output_config: { effort: questions[0].effort ?? 'high' },
        }).finalMessage();
      } catch (error) {
        // Turned away before any work: free. Anything else may have been charged, so it stays counted.
        const free = (error?.status >= 400 && error.status < 500) || error?.status === 529;
        await count.settle(held, free ? 0 : null);
        if ((error?.status === 429 || error?.status === 529) && tries < 5) {
          await wait(error, tries);
          continue;
        }
        throw error;
      }
      const cost = answer.model?.startsWith(model) ? realCost(model, answer.usage) : null;
      // The answer is paid for: a count that cannot be saved stops the rest, not this.
      await count.settle(held, cost).catch((error) => { stopped ??= error; });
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
      if (error instanceof Stop || error?.count || [401, 402, 403].includes(error?.status)) stopped ??= error;
    }
    items.push(item);
    onItem(items);
    return item;
  }

  async function both({ id, text }) {
    const found = await put({ id, kind: 'found' }, text);
    // With no answer to check, the question itself is asked once more.
    const said = found.stop === 'refusal' ? '' : found.text;
    const next = !said ? text : said.length < 200 && said.includes(NOTHING) ? AGAIN(text) : CHECK(text, said);
    // Cut off before its first word: the same question would most likely end the same way, at the same price.
    const cut = found.stop === 'max_tokens' && !said;
    if (!stopped && !cut) await put({ id, kind: 'checked' }, next);
  }

  // The first one alone, so the others read the source from the cache instead of each paying to write it.
  const left = [...questions];
  await both(left.shift());
  await Promise.all(Array.from({ length: together }, async () => {
    while (left.length && !stopped) await both(left.shift());
  }));
  return { items, stopped: stopped && String(stopped.message ?? stopped), asked: questions.length };
}
