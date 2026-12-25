import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONDITIONS as C, MARKET_TYPES, MARKET_FIELDS, fieldsFor, newMarket, screenMarket, rankMarkets, neededCap, todaysLoan, loanCost, conditionsAge, sameRecord, setMarketData, marketData, marketOf, typeFits } from '../js/markets.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
// An apartment market that passes all eleven rules under the default conditions.
const good = (over = {}) => newMarket({ id: 'g', name: 'Good', type: 'Multifamily', capRate: 0.08, rentGrowth: 0.04, vacancy: 0.05, supply: 0.02,
  popGrowth: 0.01, jobGrowth: 0.01, taxRate: 0.01, insuranceRate: 0.005, price: 80000, buildCost: 200000, rent: 1200, income: 60000, homePrice: 300000, ...over });
const rule = (k, key, c = C) => screenMarket(k, c).rules.find((r) => r.key === key);

test('a market that passes everything is a Look for both reasons', () => {
  const s = screenMarket(good(), C);
  assert.deepEqual([s.verdict, s.reason, s.passed, s.judged, s.missing], ['Look', 'Both', 11, 11, 0]);
});

test('the yield bar: Treasury plus 2 points, and a year of payments on the loan for the type', () => {
  assert.deepEqual(todaysLoan('Retail', C), { rate: 0.0669, years: 25 });
  assert.deepEqual(todaysLoan('multifamily', C), { rate: 0.0676, years: 30 });
  assert.deepEqual(todaysLoan('Residential', C), { rate: 0.0721, years: 30 });
  near(loanCost({ rate: 0.06, years: 30 }), 0.0719461, 1e-6);       // $5.9955 a month per $1,000
  assert.equal(loanCost({ rate: null, years: 30 }), null);
  near(neededCap('Multifamily', C), loanCost(todaysLoan('Multifamily', C)));     // the loan is the higher bar
  near(neededCap('Multifamily', { ...C, treasury10: 0.07 }), 0.09);
  assert.equal(neededCap('Retail', { ...C, treasury10: null }), null);
  assert.equal(rule(good({ capRate: 0.0704 }), 'M1').pass, true);    // exactly at the bar
  assert.equal(rule(good({ capRate: 0.0703 }), 'M1').pass, false);
  assert.equal(rule(good({ capRate: 0.075 }), 'M2').pass, false);
});

test('each growth rule and caution turns on its own figure', () => {
  for (const [key, over] of [['M3', { rentGrowth: 0.014 }], ['M4', { rentGrowth: 0.036 }], ['M5', { vacancy: 0.08 }], ['M5', { vacancyRising: true }],
    ['M6', { supply: 0.04 }], ['M7', { popGrowth: 0.001 }], ['M7', { jobGrowth: 0 }], ['M8', { rent: 1501 }], ['M9', { homePrice: 180000 }],
    ['M10', { taxRate: 0.016 }], ['M11', { price: 160001 }]]) {
    assert.equal(rule(good(), key).pass, true, key);
    assert.equal(rule(good(over), key).pass, false, `${key} ${JSON.stringify(over)}`);
  }
});

test('the verdict: Look on either test, Watch near a miss or with two cautions, Skip otherwise', () => {
  const v = (over) => { const s = screenMarket(good(over), C); return [s.verdict, s.reason]; };
  const slow = { rentGrowth: 0.01, vacancy: 0.1 };                                  // three growth rules fail
  assert.deepEqual(v(slow), ['Look', 'Yield']);
  assert.deepEqual(v({ capRate: 0.05 }), ['Look', 'Growth']);
  assert.deepEqual(v({ capRate: 0.05, vacancy: 0.1 }), ['Look', 'Growth']);         // four of five
  assert.deepEqual(v({ capRate: 0.05, vacancy: 0.1, supply: 0.1 }), ['Watch', '']);  // three of five
  assert.deepEqual(v({ capRate: 0.075, ...slow }), ['Watch', '']);                   // clears Treasuries, not the loan
  assert.deepEqual(v({ capRate: 0.05, ...slow }), ['Skip', '']);
  assert.deepEqual(v({ taxRate: 0.03 }), ['Look', 'Both']);                          // one caution
  assert.deepEqual(v({ taxRate: 0.03, price: 190000 }), ['Watch', 'Both']);          // two
});

test('missing figures: no verdict while they could change it, a verdict once they cannot', () => {
  assert.equal(screenMarket(newMarket({ id: 'n' }), C).verdict, null);
  assert.equal(screenMarket(good({ capRate: null, rentGrowth: null, vacancy: null }), C).verdict, null);
  assert.equal(screenMarket(good({ taxRate: null }), C).verdict, 'Look');            // at worst one caution
  const poor = newMarket({ id: 'p', type: 'Retail', capRate: 0.05, rentGrowth: 0.01, vacancy: 0.2 });
  assert.equal(screenMarket(poor, C).verdict, 'Skip');                               // supply and people cannot save it
  const r = rule(newMarket({ id: 'r', type: 'Residential', supply: 0.01 }), 'M6');
  assert.deepEqual([r.pass, r.missing], [null, 'Add the national figure in Market conditions.']);
  assert.equal(rule(newMarket({ id: 'r' }), 'M6').missing, 'Add its figures.');
});

test('the reason is only named when the missing figures cannot change it', () => {
  const s = screenMarket(good({ popGrowth: null, supply: null }), C);                // yield passes; growth is 3 of 5, unknown
  assert.deepEqual([s.verdict, s.reason], ['Look', 'Yield']);
});

test('housing rules and fields are for housing', () => {
  const shop = screenMarket(good({ type: 'Retail' }), C);
  assert.ok(!shop.rules.some((r) => r.key === 'M8' || r.key === 'M9'));
  const keys = (t) => fieldsFor(t).map((f) => f.key);
  assert.ok(!keys('Office').includes('income') && keys('Multifamily').includes('income'));
  assert.ok(keys('Residential').includes('monthsSupply') && !keys('Multifamily').includes('monthsSupply'));
  assert.equal(fieldsFor('Multifamily').find((f) => f.key === 'price').label, 'Typical price per unit');
  for (const [key] of MARKET_FIELDS) assert.equal(newMarket({ id: 'x' })[key], null);   // never zero
});

test('no rule prints NaN, whatever is missing or zero', () => {
  for (const type of MARKET_TYPES) for (const fill of [null, 0]) {
    const k = newMarket({ id: 'z', type, ...Object.fromEntries(MARKET_FIELDS.map(([key]) => [key, fill])) });
    for (const r of screenMarket(k, C).rules) assert.doesNotMatch(r.text + r.missing, /NaN|Infinity|undefined|null/);
  }
});

test('ranking: Look, Watch, needs data, Skip, then the share of rules passed', () => {
  const rows = [good({ name: 'skip', capRate: 0.05, rentGrowth: 0.01, vacancy: 0.1 }), newMarket({ id: 'n', name: 'new' }), good({ name: 'b', taxRate: 0.03 }), good({ name: 'a' })]
    .map((market) => ({ market, screen: screenMarket(market, C) }));
  assert.deepEqual(rankMarkets(rows).map((r) => r.market.name), ['a', 'b', 'new', 'skip']);
});

test('conditions go stale after 30 days; a missing or bad date is stale', () => {
  assert.equal(conditionsAge(C, new Date('2027-01-24T12:00:00Z')).stale, false);
  assert.equal(conditionsAge(C, new Date('2027-01-25T12:00:00Z')).stale, true);
  assert.equal(conditionsAge({ asOf: '' }).stale, true);
});

test('saved conditions go over the defaults; a cleared figure stays cleared', () => {
  setMarketData({ conditions: { treasury10: 0.04, inflation: null, national: { Retail: { vacancy: 0.1 } } } });
  const { conditions: c, markets } = marketData();
  assert.deepEqual([c.treasury10, c.inflation, c.mortgage30, c.national.Retail.vacancy, c.national.Retail.rentGrowth, c.national.Office.vacancy],
    [0.04, null, C.mortgage30, 0.1, C.national.Retail.rentGrowth, C.national.Office.vacancy]);
  assert.deepEqual(markets, []);
  setMarketData(null);
  assert.deepEqual(marketData().conditions, C);
});

test('two copies of a record are the same whatever order their keys came back in', () => {
  assert.ok(sameRecord({ a: 1, n: { x: 1, y: null } }, { n: { y: null, x: 1 }, a: 1 }));
  assert.ok(!sameRecord({ a: 1 }, { a: 2 }) && !sameRecord({ a: 1 }, undefined));
  assert.ok(sameRecord(undefined, undefined));
});

test("a deal's market must fit its type, in the listing site's own wording too", () => {
  const m = (type) => ({ id: type, type });
  assert.ok(typeFits('Multi-Family', m('Multifamily')) && typeFits('Warehouse', m('Industrial')) && typeFits('Land', m('Retail')));
  assert.ok(!typeFits('Retail', m('Office')) && !typeFits('Commercial', m('Residential')) && !typeFits('Residential', m('Multifamily')));
  setMarketData({ markets: [good()] });
  assert.equal(marketOf({ marketId: 'g', info: { propertyType: 'Multifamily' } }).name, 'Good');
  assert.equal(marketOf({ marketId: 'g', info: { propertyType: 'Office' } }), null);
  assert.equal(marketOf({ info: {} }), null);
  setMarketData(null);
});
