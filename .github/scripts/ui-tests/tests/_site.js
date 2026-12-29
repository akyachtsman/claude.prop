// _site.js — the `test` every spec uses. Against the deployed site a worker asks for each file
// of the app once and answers from memory after that. A page is about 90 files and every test
// starts with an empty browser, so the suite asked GitHub Pages for tens of thousands in 20
// minutes, and it answered "429 Rate limit exceeded" for minutes at a time (2026-12-28). Each
// file still comes from the live site. A local server is asked every time.
import { test as base, expect } from './lib/fixtures.js';

const LOCAL = /^(localhost|127\.0\.0\.1)$/;
const files = new Map();   // address -> { status, headers, body }, for this worker

async function answer(route) {
  const url = route.request().url().split('#')[0];
  if (route.request().method() !== 'GET') return route.fallback();
  if (!files.has(url)) {
    const res = await route.fetch();
    const { 'content-encoding': _e, 'content-length': _l, ...headers } = res.headers();   // the body below is unpacked
    const file = { status: res.status(), headers, body: await res.body() };
    if (!res.ok()) return route.fulfill(file);   // told as it is, and asked for again next time
    files.set(url, file);
  }
  return route.fulfill(files.get(url));
}

export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    if (!LOCAL.test(new URL(baseURL).hostname)) await context.route((url) => url.href.startsWith(baseURL), answer);
    await use(context);
  },
});
export { expect };
