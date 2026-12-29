// _site.js — the `test` every spec uses. Against the deployed site, a Chromium worker asks for
// each file of the app once and answers from memory after that. A page is about 90 files, every
// test starts with an empty browser, and Chromium gets through a test a second, so GitHub Pages
// answered "429 Rate limit exceeded" for minutes at a time (2026-12-28). Each file still comes
// from the live site. WebKit asks every time: it is too slow to reach the limit, and answering
// it from memory doubled its page loads. A local server is asked every time too.
// A run started by hand that a deploy overtakes can hold files from before and after it; the
// runs that follow a deploy are cancelled by the next one.
import { test as base, expect } from './lib/fixtures.js';

const LOCAL = /^(localhost|127\.0\.0\.1)$/;
const files = new Map();   // address -> { status, headers, body }, for this worker
let offlineHere = false;   // what test.use({ offline }) says for the test that is running

async function answer(route, state) {
  const url = route.request().url().split('#')[0];
  if (route.request().method() !== 'GET') return route.fallback();
  if (state.offline) return route.abort('internetdisconnected');   // memory must not hide what a person offline misses
  try {
    if (!files.has(url)) {
      const res = await route.fetch({ timeout: 30_000, maxRetries: 2, maxRedirects: 0 });   // a page's own limit, not a click's 10 s
      if (res.status() >= 300 && res.status() < 400) return await route.continue();   // the browser follows it, and its address changes
      const { 'content-encoding': _e, 'content-length': _l, ...headers } = res.headers();   // the body below is unpacked
      const file = { status: res.status(), headers, body: await res.body() };
      if (!res.ok()) return await route.fulfill(file);   // told as it is, and asked for again next time
      files.set(url, file);
    }
    await route.fulfill(files.get(url));
  } catch (error) {
    if (!state.closing) console.log(`[_site.js] ${url} did not load: ${error.message.split('\n')[0]}`);
    await route.abort().catch(() => {});   // the page sees a file that did not load, as it would without this
  }
}

export const test = base.extend({
  offlineNoted: [async ({ offline }, use) => { offlineHere = offline; await use(); offlineHere = false; }, { auto: true }],
  // Every context: the tests' own, and the ones a test opens for a visitor.
  browser: [async ({ browser, browserName }, use, { project }) => {
    const site = new URL(project.use.baseURL).href;   // written the way the browser writes it
    if (browserName !== 'chromium' || LOCAL.test(new URL(site).hostname)) return use(browser);
    const open = browser.newContext;
    browser.newContext = async (options = {}) => {
      const context = await open.call(browser, options);
      const state = { offline: Boolean('offline' in options ? options.offline : offlineHere), closing: false };
      const setOffline = context.setOffline;
      context.setOffline = (on) => { state.offline = on; return setOffline.call(context, on); };
      await context.route((url) => url.href.startsWith(site), (route) => answer(route, state));
      const close = context.close;
      context.close = async (...reason) => {   // a file still on its way must not fail the next test
        state.closing = true;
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
