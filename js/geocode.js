// geocode.js — where an address is, from the US Census Bureau's address finder: a
// public service that needs no key. Called only when the person presses the
// button on the map, or the one in Around this address (js/nearby.js), and sent the
// address alone.
//
// It answers a browser only as a script to run (JSONP), so it runs inside a
// sandboxed frame: another origin, with no reach into this page, its storage or
// the sign-in. The frame hands back each match's spot and address, checked here.

const FINDER = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress';
const AT_ONCE = 4, WAIT_MS = 15000;

const FRAME = `<!doctype html><meta name="referrer" content="no-referrer"><script>
addEventListener('message', (e) => {
  const { n, url } = e.data, name = 'found' + n, s = document.createElement('script');
  const say = (hits) => { delete window[name]; s.remove(); parent.postMessage({ n, hits }, '*'); };
  window[name] = (d) => {
    const hits = d && d.result && d.result.addressMatches;
    say(hits ? hits.map((h) => ({ at: [h.coordinates.y, h.coordinates.x], name: h.matchedAddress })) : 'failed');
  };
  s.onerror = () => say('failed');
  s.src = url + '&format=jsonp&callback=' + name;
  document.head.append(s);
});
<\/script>`;

const isPlace = (at) => Array.isArray(at) && at.length === 2 && at.every(Number.isFinite) && Math.abs(at[0]) <= 90 && Math.abs(at[1]) <= 180;

/** Look up each address. Resolves to { [address]: [lat, lng], or null when not
 *  known }; one that could not be asked, even twice, is left out. `onStep(done)`
 *  after each; stops early once `stopped()` is true. The first match is taken,
 *  unless `every`: then each address has all of its matches, [{ at, name }]. */
export async function findPlaces(addresses, { onStep = () => {}, stopped = () => false, every = false } = {}) {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.hidden = true;
  frame.srcdoc = FRAME;
  const waiting = new Map(), found = {};
  const hear = (e) => {
    if (e.source !== frame.contentWindow || !e.data || !waiting.has(e.data.n)) return;
    waiting.get(e.data.n)(e.data.hits);
  };
  window.addEventListener('message', hear);
  await new Promise((ready) => { frame.addEventListener('load', ready, { once: true }); document.body.append(frame); });
  let n = 0;
  const ask = (address) => new Promise((resolve) => {
    const id = n++, end = (hits) => { clearTimeout(timer); waiting.delete(id); resolve(hits); };
    const timer = setTimeout(() => end('failed'), WAIT_MS);
    waiting.set(id, end);
    frame.contentWindow.postMessage({ n: id, url: `${FINDER}?benchmark=Public_AR_Current&address=${encodeURIComponent(address)}` }, '*');
  });
  const queue = [...addresses];
  let done = 0;
  const worker = async () => {
    while (queue.length && !stopped()) {
      const address = queue.shift();
      let hits = await ask(address);
      if (hits === 'failed' && !stopped()) hits = await ask(address);
      if (Array.isArray(hits) && hits.every((h) => h && isPlace(h.at))) {
        found[address] = every ? hits.map((h) => ({ at: h.at, name: String(h.name || '') })) : hits.length ? hits[0].at : null;
      }
      done += 1;
      onStep(done);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  window.removeEventListener('message', hear);
  frame.remove();
  return found;
}
