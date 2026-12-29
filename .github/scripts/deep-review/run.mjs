// Started only by .github/workflows/deep-review.yml. This repository's logs are public, so this
// prints progress and a step name, nothing else: no answer, no amount, no error text.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { CAP, openCount } from './count.mjs';
import { githubStore } from './github-store.mjs';
import { STAGES } from './questions.mjs';
import { chosen, runStage, sourceText } from './review.mjs';
import { lockBox, seal } from './seal.mjs';

const { RULES_TEST_API_KEY: apiKey, GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, STAGE, ONLY = '', START_COUNT, OUT } = process.env;
const HOURS = 60 * 60 * 1000;
const publicPem = readFileSync(new URL('./public-key.pem', import.meta.url), 'utf8');
const root = fileURLToPath(new URL('../../../', import.meta.url));

let step = 'start';
let report = { stage: STAGE };
const hide = (text) => [apiKey, token].filter(Boolean).reduce((t, secret) => t.replaceAll(secret, '[hidden]'), text);
const write = () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/report.sealed.json`, seal(publicPem, hide(JSON.stringify(report))));
};

try {
  const stage = Object.hasOwn(STAGES, STAGE) ? STAGES[STAGE] : null;
  if (!stage || !apiKey) throw new Error('nothing to run');
  const only = ONLY.split(',').map((id) => id.trim()).filter(Boolean);
  const questions = chosen(stage, only);   // before the count, which a first run creates
  const total = questions.length * 2;
  step = 'source';
  const paths = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter((path) => (questions[0].files ?? stage.files).some((want) => want.test(path))).sort();
  const source = sourceText(paths.map((path) => ({ path, text: readFileSync(`${root}/${path}`, 'utf8') })));
  report = { ...report, commit: process.env.GITHUB_SHA, files: paths.length, characters: source.length };
  step = 'count';
  const count = await openCount({
    store: githubStore({ repo, token }), box: lockBox(apiKey), startNew: START_COUNT === 'true', runCap: Math.min(stage.runCap, CAP),
  });
  report.before = count.summary();
  write();
  step = 'review';
  // No retries inside the library: every attempt has to be set aside first.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: HOURS, logLevel: 'off' });
  const result = await runStage({
    client, count, stage, source, only, until: Date.now() + 4 * HOURS,
    onItem: (items) => {
      report = { ...report, items, after: count.summary() };
      write();
      console.log(`${items.length} of ${total} requests done`);
    },
  });
  report = { ...report, ...result, after: count.summary() };
  write();
  if (result.stopped || result.items.some((item) => item.error)) throw new Error(result.stopped ?? 'an item failed');
  console.log('Finished');
} catch (error) {
  report = { ...report, failedAt: step, error: String(error?.stack ?? error) };
  try { write(); } catch { /* the step name below still says where */ }
  console.log(`Ended early at: ${step}`);
  process.exitCode = 1;
}
