// The deep review's own safety: what it may spend, what survives a bad run, what it keeps private.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { CAP, LAST_DAY, openCount, realCost, worstCase } from '../.github/scripts/deep-review/count.mjs';
import { githubStore } from '../.github/scripts/deep-review/github-store.mjs';
import { STAGES } from '../.github/scripts/deep-review/questions.mjs';
import { runStage } from '../.github/scripts/deep-review/review.mjs';
import { lockBox, seal, unseal } from '../.github/scripts/deep-review/seal.mjs';

const box = lockBox('a stand-in, not a key');
const pause = async () => {};

function memoryStore(value) {
  const kept = { text: value ? box.lock(value) : null, tag: 1, saves: 0, before: null, after: null };
  return {
    kept,
    async load() { return kept.text && { text: kept.text, tag: kept.tag }; },
    async create(text) { assert.equal(kept.text, null); kept.text = text; },
    async save(text, tag) {
      kept.before?.();
      if (tag !== kept.tag) throw new Error('409');
      kept.text = text; kept.tag += 1; kept.saves += 1;
      kept.after?.();
      return kept.tag;
    },
    value: () => box.open(kept.text),
  };
}
const state = (spent = 0, held = {}) => ({ v: 1, rev: 0, id: 'x', spent, held });
const open = (store, more = {}) => openCount({ store, box, pause, now: () => LAST_DAY - 1, ...more });

test('a report opens only with the private key, and any change to it shows', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const sealed = seal(publicKey, 'words é');
  assert.ok(!sealed.includes('words é'));   // the space matters: a short word turns up in 11 million letters by chance
  assert.equal(unseal(privateKey, sealed), 'words é');
  assert.equal(seal(publicKey, 'x'.repeat(90_000)).length, sealed.length, 'the size says nothing');
  const changed = JSON.parse(sealed);
  changed.body = Buffer.from('other!!').toString('base64');
  assert.throws(() => unseal(privateKey, JSON.stringify(changed)));
  assert.throws(() => lockBox('another').open(box.lock({ a: 1 })));
});

test('the worst case is never below the real cost', () => {
  const worst = worstCase('claude-fable-5-2', 100_000, 8000);
  const real = realCost('claude-fable-5-2', { input_tokens: 0, cache_creation_input_tokens: 105_000, cache_read_input_tokens: 0, output_tokens: 8000 });
  assert.equal(real, 105_000 * 16 + 8000 * 40);
  assert.ok(worst > real);
  assert.throws(() => worstCase('some-model', 1, 1));
  assert.throws(() => worstCase('claude-fable-5-2', undefined, 1));
  assert.equal(realCost('claude-fable-5-2', undefined), null);
  assert.equal(realCost('claude-fable-5-2', { input_tokens: 5 }), null);
});

test('no count, or one that cannot be read, stops the run; a new one starts only once', async () => {
  await assert.rejects(open(memoryStore()), /no count/);
  const store = memoryStore();
  await open(store, { startNew: true });
  assert.equal(store.value().spent, 0);
  await assert.rejects(open(store, { startNew: true }), /already exists/);
  store.kept.text = '{"spent":0}';
  await assert.rejects(open(store), /not readable/);
  await assert.rejects(open(memoryStore({ ...state(), spent: -5 })), /not readable/);
  await assert.rejects(open({ ...memoryStore(state()), load: async () => { throw new Error('500'); } }), /500/);
});

test('what is set aside is saved first, and stays counted when a run dies', async () => {
  const store = memoryStore(state(1000));
  const count = await open(store);
  const id = await count.reserve(500);
  assert.deepEqual(Object.values(store.value().held), [500]);
  const next = await open(store);
  assert.equal(next.summary().held, 500);
  await count.settle(id, 120);
  assert.equal(store.value().spent, 1120);
  assert.deepEqual(store.value().held, {});
});

test('the total limit holds across runs, and a kept amount is not given back', async () => {
  const store = memoryStore(state(CAP - 1000, { old: 600 }));
  const count = await open(store);
  await assert.rejects(count.reserve(401), /no room/);
  const id = await count.reserve(400);
  await count.settle(id, null);
  await assert.rejects(count.reserve(1), /no room/);
  assert.equal(store.value().spent, CAP - 1000);
});

test('a request waits for room that another one may give back', async () => {
  const count = await open(memoryStore(state(CAP - 1000)));
  const first = await count.reserve(900);
  const second = count.reserve(500);
  await count.settle(first, 100);
  await count.settle(await second, 500);
  assert.equal(count.summary().spent, CAP - 400);
});

test('a run has its own limit too', async () => {
  const count = await open(memoryStore(state()), { runCap: 1000 });
  await count.settle(await count.reserve(800), 700);
  await assert.rejects(count.reserve(301), /no room/);
  await count.reserve(300);
});

test('nothing is set aside from the last day on', async () => {
  const count = await open(memoryStore(state()), { now: () => LAST_DAY });
  await assert.rejects(count.reserve(1), /last day/);
});

test('a save that fails means nothing is sent, now or later', async () => {
  const store = memoryStore(state());
  const count = await open(store);
  store.kept.before = () => { throw new Error('503'); };
  await assert.rejects(count.reserve(10), /503/);
  store.kept.before = null;
  await assert.rejects(count.reserve(10), /503/);
});

test('a save whose answer was lost is found, not made twice', async () => {
  const store = memoryStore(state());
  const count = await open(store);
  store.kept.after = () => { store.kept.after = null; throw new Error('lost'); };
  await count.reserve(10);
  assert.equal(store.kept.saves, 1);
  assert.deepEqual(Object.values(store.value().held), [10]);
});

test('another writer stops the run', async () => {
  const store = memoryStore(state());
  const count = await open(store);
  const other = await open(store);
  await other.reserve(10);
  await assert.rejects(count.reserve(10), /something else/);
});

test('a cost above its worst case is counted in full and stops the run', async () => {
  const store = memoryStore(state());
  const count = await open(store);
  await assert.rejects(count.settle(await count.reserve(10), 25), /more than its worst case/);
  assert.equal(store.value().spent, 25);
  await assert.rejects(count.reserve(1), /more than its worst case/);
});

test('GitHub: a missing file is no count, any other failure is an error', async () => {
  const answers = [{ status: 404, ok: false }, { status: 500, ok: false }];
  const store = githubStore({ repo: 'a/b', token: 't', fetch: async () => answers.shift() });
  assert.equal(await store.load(), null);
  await assert.rejects(store.load(), /500/);
});

const usage = { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 10 };
const says = (text, more = {}) => ({ model: 'claude-fable-5-2', stop_reason: 'end_turn', usage, content: [{ type: 'text', text }], ...more });
function standIn(answers) {
  const asked = [];
  return {
    asked,
    messages: {
      countTokens: async () => ({ input_tokens: 1000 }),
      stream: (body) => ({
        finalMessage: async () => {
          asked.push(body);
          const answer = answers.shift();
          if (answer instanceof Error) throw answer;
          return answer;
        },
      }),
    },
  };
}
const stage = { maxTokens: 100, questions: [{ id: 'a', text: 'A?' }, { id: 'b', text: 'B?' }] };
const run = async (client, more = {}) => {
  const store = memoryStore(state());
  const count = await open(store);
  return { store, count, ...await runStage({ client, count, stage, source: 'x', together: 1, pause, ...more }) };
};
const failure = (status) => Object.assign(new Error('no'), { status });

test('every answer gets a second look, so the number of requests tells nothing', async () => {
  const client = standIn([says('one defect'), says('CONFIRMED'), says('NOTHING FOUND'), says('NOTHING FOUND')]);
  const { items, store } = await run(client);
  assert.deepEqual(items.map((i) => [i.id, i.kind]), [['a', 'found'], ['a', 'checked'], ['b', 'found'], ['b', 'checked']]);
  assert.equal(store.value().spent, 4 * (10 * 8 + 10 * 40));
  assert.match(client.asked[1].messages[0].content, /one defect/);
  assert.match(client.asked[3].messages[0].content, /found nothing/);
});

test('a declined question goes to the second model, and both are counted', async () => {
  const client = standIn([says('', { stop_reason: 'refusal' }), says('NOTHING FOUND', { model: 'claude-opus-5-6' }), says('NOTHING FOUND')]);
  const { items, store } = await run(client, { only: ['a'] });
  assert.equal(items[0].text, 'NOTHING FOUND');
  assert.equal(items[0].first.stop, 'refusal');
  assert.equal(store.value().spent, 2 * (10 * 8 + 10 * 40) + 10 * 4 + 10 * 20);
});

test('turned away costs nothing and is tried again; a lost connection stays counted and is not', async () => {
  const { store, items } = await run(standIn([failure(429), says('NOTHING FOUND'), new Error('lost')]), { only: ['a'] });
  assert.deepEqual(items.map((i) => i.error), [undefined, 'lost']);
  assert.deepEqual(Object.values(store.value().held), [worstCase('claude-fable-5-2', 1000, 100)]);
});

test('an answer cut off at its limit is kept and checked, but marked', async () => {
  const { items } = await run(standIn([says('one def', { stop_reason: 'max_tokens' }), says('CONFIRMED')]), { only: ['a'] });
  assert.deepEqual(items.map((i) => [i.text, i.error]), [['one def', 'ended with max_tokens'], ['CONFIRMED', undefined]]);
});

test('an answer cut off before its first word is not paid for twice', async () => {
  const { items } = await run(standIn([says('', { stop_reason: 'max_tokens' })]), { only: ['a'] });
  assert.deepEqual(items.map((i) => [i.text, i.error]), [['', 'ended with max_tokens']]);
});

test('a question whose first answer was lost is asked again as it was', async () => {
  const client = standIn([new Error('lost'), says('NOTHING FOUND')]);
  await run(client, { only: ['a'] });
  assert.equal(client.asked[1].messages[0].content, 'A?');
});

test('a paid answer is kept when its cost cannot be saved, and nothing more is sent', async () => {
  const client = standIn([says('one defect')]);
  const store = memoryStore(state());
  const count = await open(store);
  const { items, stopped } = await runStage({ client, stage, source: 'x', pause, count: { ...count, settle: async () => { throw new Error('500'); } } });
  assert.equal(items[0].text, 'one defect');
  assert.equal(stopped, '500');
  assert.equal(client.asked.length, 1);
});

test('a count that cannot be saved ends the run at the first question', async () => {
  const store = memoryStore(state());
  const count = await open(store);
  store.kept.before = () => { throw new Error('503'); };
  const client = standIn([]);
  const { items, stopped } = await runStage({ client, stage, source: 'x', pause, count });
  assert.equal(stopped, '503');
  assert.equal(items.length, 1);
  assert.equal(client.asked.length, 0);
});

test('nothing found is understood in a sentence, and half a refusal is not an answer', async () => {
  const client = standIn([says('NOTHING FOUND.'), says('NOTHING FOUND'), says('I can', { stop_reason: 'refusal' }), new Error('lost'), says('NOTHING FOUND')]);
  await run(client);
  assert.match(client.asked[1].messages[0].content, /found nothing here/);
  assert.equal(client.asked[4].messages[0].content, 'B?');
});

test('counting the input is tried again', async () => {
  const client = standIn([says('NOTHING FOUND'), says('NOTHING FOUND')]);
  const bad = [failure(529), new Error('lost'), failure(429)];
  client.messages.countTokens = async () => { if (bad.length) throw bad.shift(); return { input_tokens: 1000 }; };
  const { items } = await run(client, { only: ['a'] });
  assert.deepEqual(items.map((i) => i.error), [undefined, undefined]);
});

test('time that runs out while waiting for room sends nothing and gives the room back', async () => {
  let clock = 0;
  const client = standIn([]);
  client.messages.countTokens = async () => { clock = 10; return { input_tokens: 1000 }; };
  const { store, stopped } = await run(client, { now: () => clock, until: 5 });
  assert.match(stopped, /out of time/);
  assert.equal(client.asked.length, 0);
  assert.deepEqual([store.value().spent, store.value().held], [0, {}]);
});

test('a refused key stops everything at once', async () => {
  const client = standIn([failure(401)]);
  const { stopped, items } = await run(client);
  assert.ok(stopped);
  assert.equal(items.length, 1);
  assert.equal(client.asked.length, 1);
});

test('an answer from a model we did not price keeps the whole amount', async () => {
  const { store } = await run(standIn([says('NOTHING FOUND', { model: 'other' }), says('NOTHING FOUND')]), { only: ['a'] });
  assert.equal(store.value().spent, 10 * 8 + 10 * 40);
  assert.equal(Object.keys(store.value().held).length, 1);
});

test('a question with its own files runs alone, only by name, and every file it names is there', async () => {
  const parts = { ...stage, parts: [{ id: 'p', text: 'P?', files: [/^x$/], effort: 'medium' }] };
  const client = standIn([says('NOTHING FOUND'), says('NOTHING FOUND')]);
  const { items } = await run(client, { stage: parts, only: ['p'] });
  assert.deepEqual([items.length, client.asked[0].output_config.effort], [2, 'medium']);
  await assert.rejects(run(standIn([]), { stage: parts, only: ['a', 'p'] }), /runs alone/);
  const there = readdirSync('js').map((name) => `js/${name}`);
  for (const { id, files } of STAGES.full.parts) for (const want of files) assert.ok(there.some((path) => want.test(path)), `${id} ${want}`);
});

test('an unknown question or a passed time sends nothing', async () => {
  const client = standIn([]);
  await assert.rejects(run(client, { only: ['zz'] }), /unknown question/);
  const { stopped } = await run(client, { until: 0 });
  assert.match(stopped, /out of time/);
  assert.equal(client.asked.length, 0);
});

test('the program prints no answer, amount or error text, and only main can start it', () => {
  const program = readFileSync('.github/scripts/deep-review/run.mjs', 'utf8');
  const printed = program.match(/console\.\w+\(.*\)/g);
  assert.equal(printed.length, 3);
  assert.ok(printed.every((line) => !/error|text|cost|summary|report/i.test(line)));
  const workflow = readFileSync('.github/workflows/deep-review.yml', 'utf8');
  assert.match(workflow, /^on:\n {2}workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /pull_request|push:|schedule/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.ok(Object.values(STAGES).every((s) => s.questions.every((q) => q.id && q.text)));
});
