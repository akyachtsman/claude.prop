// crexi-facts.mjs — a Crexi listing's size, lot, zoning, year, APN and ceiling height.
// Crexi sends them in `details`, words under the label its page shows; until about
// September 2026 they came in `summaryDetails`, under a key. A fact it keeps for people
// signed in to Crexi arrives as asterisks and is left empty. Plain JavaScript, so Node
// tests it (tests/import-listing.test.mjs).

const plain = (label) => String(label).toLowerCase().replace(/[^a-z]/g, '');

export function crexiFacts(asset) {
  const now = new Map(Object.entries(asset.details || {}).map(([label, v]) => [plain(label), v]));
  const before = new Map((asset.summaryDetails || []).map((d) => [d.key, d.display || d.value]));
  const words = (v) => { const s = String(v ?? '').trim(); return s.includes('*') ? '' : s; };
  const said = (labels, key) => labels.map((l) => words(now.get(l))).find(Boolean) || words(before.get(key));
  const unit = (v, u) => (/^[\d.,]+$/.test(v) ? `${v} ${u}` : v);   // a bare figure gets its unit

  const acres = said(['lotsizeacres', 'acreage']);
  return {
    // The first figure only: a range is not one number.
    sf: Number((said(['squarefootage'], 'SquareFootage').match(/\d[\d,]*(\.\d+)?/) || ['0'])[0].replace(/,/g, '')),
    lotSize: acres ? unit(acres, 'acres') : unit(said(['lotsizesqft'], 'LotSize'), 'SF'),
    zoning: said(['permittedzoning', 'zoning'], 'PermittedZoning'),
    yearBuilt: said(['yearbuilt'], 'YearBuilt'),
    apn: said(['apn'], 'Apn'),
    ceilingHeight: unit(said(['ceilingheight'], 'CeilingHeight'), 'ft'),
  };
}
