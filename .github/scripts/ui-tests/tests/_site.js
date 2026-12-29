// _site.js — the `test` every spec uses. Against the deployed site a worker asks for each file
// of the app once and answers from memory after that. A page is about 90 files and every test
// starts with an empty browser, so the suite asked GitHub Pages for tens of thousands in 20
// minutes, and it answered "429 Rate limit exceeded" for minutes at a time (2026-12-28). Each
// file still comes from the live site. A local server is asked every time.
import { test as base, expect } from './lib/fixtures.js';

const LOCAL = /^(localhost|127\.0\.0\.1)$/;
const files = new Map();   // address -> { status, headers, body }, for this worker

async function answer(route, offline) {
  const url = route.request().url().split('#')[0];
  if (route.request().method() !== 'GET') return route.fallback();
  if (offline) return route.abort('internetdisconnected');   // memory must not hide what a person offline misses
  try {
    if (!files.has(url)) {
      const res = await route.fetch();
      const { 'content-encoding': _e, 'content-length': _l, ...headers } = res.headers();   // the body below is unpacked
      const file = { status: res.status(), headers, body: await res.body() };
      if (!res.ok()) return await route.fulfill(file);   // told as it is, and asked for again next time
      files.set(url, file);
    }
    await route.fulfill(files.get(url));
  } catch (error) {
    console.log(`[_site.js] ${url} did not load: ${error.message.split('\n')[0]}`);
    await route.abort().catch(() => {});   // the page sees a file that did not load, as it would without this
  }
}

export const test = base.extend({
  // Every context: the tests' own, and the ones a test opens for a visitor.
  browser: [async ({ browser }, use, { project }) => {
    const site = project.use.baseURL;
    if (LOCAL.test(new URL(site).hostname)) return use(browser);
    const open = browser.newContext;
    browser.newContext = async (...options) => {
      const context = await open.apply(browser, options);
      let offline = Boolean(options[0]?.offline);
      const setOffline = context.setOffline;
      context.setOffline = (on) => { offline = on; return setOffline.call(context, on); };
      await context.route((url) => url.href.startsWith(site), (route) => answer(route, offline));
      const close = context.close;
      context.close = async (...reason) => {   // a file still on its way must not fail the next test
        await context.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});   // closed already
        return close.apply(context, reason);
      };
      return context;
    };
    await use(browser);
    browser.newContext = open;
  }, { scope: 'worker' }],
});
export { expect };
