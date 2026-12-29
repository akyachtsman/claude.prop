// geocode-frame.js — runs only inside geocode-frame.html: asks the address finder and hands the matches back.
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
