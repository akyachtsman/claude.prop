import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealChecks, checkTally, propertyClass, CHECK_COLUMNS, BARS } from '../js/checks.js';
import { compute } from '../js/model.js';
import { newProperty } from '../js/property.js';
import { sampleProperty } from '../js/sample.js';
import { setMarketData, newMarket, loanCost } from '../js/markets.js';

const NOW = new Date('2026-12-25T00:00:00Z');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

// $1,000,000 offer, 70% loan at 6.5% interest-only (cost 6.5% a year), $10,000 a
// month from two tenants, $20,000 of expenses: NOI $100,000, CAP 10%.
function deal(over = {}) {
  const p = newProperty({ id: 'x', info: { propertyType: 'Retail' }, offer: { offerPrice: 1000000 } });
  p.loans[0] = { ltv: 0.7, rate: 0.065, termYears: 25, maturityYears: 0, type: 'IO' };
  p.tenants[0] = { name: 'A', sf: 1000, monthlyIncome: 5000, leaseExpires: '2032-12-25', leaseOptions: '' };
  p.tenants[1] = { name: 'B', sf: 1000, monthlyIncome: 5000, leaseExpires: '2030-12-25', leaseOptions: '' };
  p.expenses.forEach((e) => { e.amount = 0; e.useDefault = false; });
  p.expenses[0].amount = 20000;
  return Object.assign(p, over);
}
const run = (p) => Object.fromEntries(dealChecks(p, compute(p), NOW).map((c) => [c.key, c]));

test('a sound commercial deal passes every check that applies, with the hand-worked figures', () => {
  const p = deal(), c = run(p);
  assert.deepEqual(Object.keys(c), ['leverage', 'debtYield', 'breakeven', 'stressedDscr', 'rollover', 'leaseTerm', 'largestTenant',
    'capSpread', 'cashSpread', 'refinance']);
  near(c.leverage.value, 0.10); near(c.leverage.barValue, 0.065);
  near(c.debtYield.value, 100000 / 700000);
  near(c.breakeven.value, (20000 + 45500) / 120000);
  near(c.stressedDscr.value, (114000 - 20000) / (700000 * 0.075));   // 5% collection loss, 7.5%
  assert.equal(c.rollover.value, 0);
  near(c.leaseTerm.value, 5, 0.01);
  near(c.largestTenant.value, 0.5);
  assert.deepEqual(checkTally(Object.values(c)), { passed: 9, failed: 0, judged: 9 });
  assert.equal(c.refinance.missing, 'No loan falls due early.');
});

test('the stressed DSCR raises both loans, and never changes the deal', () => {
  const p = deal();
  p.loans[1] = { ltv: 0.1, rate: 0.09, termYears: 25, maturityYears: 0, type: 'IO' };
  near(run(p).stressedDscr.value, 94000 / (700000 * 0.075 + 100000 * 0.10));
  assert.equal(p.loans[0].rate, 0.065);
  assert.equal(p.loans[1].rate, 0.09);
});

test('negative leverage fails when CAP is under the yearly loan cost', () => {
  const p = deal(); p.expenses[0].amount = 60000;   // NOI $60,000, CAP 6%
  assert.equal(run(p).leverage.pass, false);
});

test('a cash deal has no loan checks, and an unknown loan type is not guessed', () => {
  const cash = deal(); cash.loans[0].ltv = 0;
  for (const k of ['leverage', 'debtYield', 'stressedDscr']) {
    assert.equal(run(cash)[k].pass, null);
    assert.equal(run(cash)[k].missing, 'No loan on this deal.');
  }
  const odd = deal(); odd.loans[0].type = 'ARM';
  assert.equal(run(odd).leverage.pass, null);
  assert.equal(run(odd).stressedDscr.pass, null);
  const noYears = deal(); noYears.loans[0] = { ...noYears.loans[0], type: 'CONV', termYears: 0 };
  for (const k of ['leverage', 'debtYield', 'breakeven', 'stressedDscr']) assert.equal(run(noYears)[k].pass, null, k);
});

test('a deal with a price and a loan but no rent yet is unjudged, not failed', () => {
  const p = deal(); p.tenants.forEach((t) => { t.monthlyIncome = 0; });
  const checks = Object.values(run(p));
  assert.equal(checkTally(checks).judged, 0);
  assert.ok(checks.every((c) => /^Add rent/.test(c.missing)));
});

test('leases: the 24-month window, ended leases, and missing dates', () => {
  const p = deal();
  p.tenants[1].leaseExpires = '2028-12-25'; assert.equal(run(p).rollover.value, 0.5);   // on the last day
  p.tenants[1].leaseExpires = '2028-12-26'; assert.equal(run(p).rollover.value, 0);
  p.tenants[1].leaseExpires = '2020-01-01';
  assert.equal(run(p).rollover.value, 0.5);
  near(run(p).leaseTerm.value, 3, 0.01);          // an ended lease has 0 years left, not a negative
  p.tenants[1].leaseExpires = '';
  assert.equal(run(p).rollover.pass, null);       // could be either
  assert.equal(run(p).leaseTerm.missing, 'Add every lease end date.');
  p.tenants[0].leaseExpires = '2027-06-01';
  assert.equal(run(p).rollover.pass, false);      // already over the limit without it
});

test('the lease term must outlast the first loan to mature', () => {
  const p = deal(); p.loans[0].maturityYears = 7;
  assert.equal(run(p).leaseTerm.barValue, 7);
  assert.equal(run(p).leaseTerm.pass, false);
  p.loans[0].maturityYears = 2;
  assert.equal(run(p).leaseTerm.barValue, BARS.leaseYears);
  p.loans[0] = { ...p.loans[0], termYears: 5, maturityYears: 7 };   // interest-only: still owed in full at year 7
  assert.equal(run(p).leaseTerm.barValue, 7);
  p.loans[0].type = 'CONV';                                         // paid off by year 5: nothing falls due
  assert.equal(run(p).leaseTerm.barValue, BARS.leaseYears);
});

test('one tenant across two rows counts once; unnamed rows stay separate; vacant rows are ignored', () => {
  const p = deal(); p.tenants[1].name = ' a ';
  assert.equal(run(p).largestTenant.value, 1);
  p.tenants[0].name = ''; p.tenants[1].name = '';
  assert.equal(run(p).largestTenant.value, 0.5);
  p.tenants[2] = { name: 'vacant', sf: 500, monthlyIncome: 0, leaseExpires: '', leaseOptions: '' };
  assert.equal(run(p).leaseTerm.pass, true);
});

test('each property class gets its own checks', () => {
  for (const [type, cls] of [['Multifamily', 'multifamily'], ['Multi-Family', 'multifamily'], ['Apartments', 'multifamily'],
    ['Residential', 'residential'], ['Office', 'commercial'], ['Land', 'commercial'], [undefined, 'commercial']]) {
    assert.equal(propertyClass({ info: { propertyType: type } }), cls);
  }
  const mf = deal(); mf.info.propertyType = 'Multifamily';
  assert.deepEqual(Object.keys(run(mf)), ['leverage', 'debtYield', 'breakeven', 'stressedDscr', 'expenses', 'repairs', 'capSpread', 'cashSpread', 'refinance']);
  assert.equal(run(mf).expenses.pass, false);     // 16.7% of income: understated
  mf.expenses[0].amount = 48000; assert.equal(run(mf).expenses.pass, true);
  mf.expenses[0].amount = 72000; assert.equal(run(mf).expenses.pass, false);
  const home = deal(); home.info.propertyType = 'Residential';
  assert.equal(Object.keys(run(home)).length, 7);
});

test('an empty property judges nothing and prints no NaN', () => {
  const p = newProperty({ id: 'e' });
  const checks = dealChecks(p, compute(p), NOW);
  assert.equal(checkTally(checks).judged, 0);
  for (const c of checks) assert.doesNotMatch(c.text + c.bar + c.missing, /NaN|Infinity|undefined|null/);
  for (const [, sel] of CHECK_COLUMNS) assert.equal(sel(compute(p), p), null);
});

test('Compare columns: share passed, leverage spread, debt yield, stressed DSCR, CAP against the market', () => {
  const p = sampleProperty(), m = compute(p);
  const col = Object.fromEntries(CHECK_COLUMNS.map(([label, sel, f]) => [label, f(sel(m, p))]));
  assert.deepEqual(Object.keys(col), ['Checks Passed', 'CAP − Loan Cost', 'Debt Yield', 'DSCR at +1 pt', 'CAP − Market']);
  assert.equal(col['Checks Passed'], '0%');
  assert.equal(col['CAP − Market'], '—');   // no market chosen
  assert.equal(col['CAP − Loan Cost'], '-2.75%');
  assert.equal(col['Debt Yield'], '7.05%');
});

test("today's rates: CAP and cash against the Treasury, and a rate left blank judges nothing", () => {
  const c = run(deal());
  near(c.capSpread.barValue, 0.0704);
  near(c.cashSpread.value, 54500 / 300000); near(c.cashSpread.barValue, 0.0804);
  setMarketData({ conditions: { treasury10: 0.0801 } });
  assert.equal(run(deal()).capSpread.pass, false);            // 10% CAP, needs 10.01%
  setMarketData({ conditions: { treasury10: 0.08 } });
  assert.equal(run(deal()).capSpread.pass, true);             // exactly at the bar
  setMarketData({ conditions: { treasury10: null } });
  assert.equal(run(deal()).capSpread.pass, null);
  assert.match(run(deal()).cashSpread.missing, /Markets page/);
  setMarketData(null);
});

test('refinancing: what the income supports a point over today, against what falls due', () => {
  const p = deal(); p.loans[0].maturityYears = 10;           // interest-only: all $700,000 falls due
  const cost = loanCost({ rate: 0.0769, years: 25 });
  near(run(p).refinance.value, 94000 / 1.25 / cost, 0.01);
  assert.equal(run(p).refinance.barValue, 700000);
  assert.equal(run(p).refinance.pass, true);
  p.expenses[0].amount = 50000;                              // $64,000 after collection loss
  const r = run(p).refinance;
  assert.equal(r.pass, false);
  assert.match(r.bar, /\$700,000 due \(\$[\d,]+ short\)$/);
  // A second loan that stays in place is paid first.
  p.expenses[0].amount = 20000;
  p.loans[1] = { ltv: 0.1, rate: 0.06, termYears: 25, maturityYears: 0, type: 'IO' };
  near(run(p).refinance.value, (94000 / 1.25 - 6000) / cost, 0.01);
  // One paid off before then has no payments left to take out; one that is not, does.
  p.loans[1] = { ltv: 0.1, rate: 0.06, termYears: 5, maturityYears: 0, type: 'CONV' };
  near(run(p).refinance.value, 94000 / 1.25 / cost, 0.01);
  p.loans[1].termYears = 15;
  assert.ok(run(p).refinance.value < 94000 / 1.25 / cost - 1000);
});

test('refinancing with two due dates is judged on the harder one', () => {
  const p = deal();
  p.loans[0].maturityYears = 5;                              // $700,000 interest-only, due first
  p.loans[1] = { ltv: 0.2, rate: 0.065, termYears: 25, maturityYears: 20, type: 'CONV' };
  const cost = loanCost({ rate: 0.0769, years: 25 });
  const second = compute(p).loans[1];
  const r = run(p).refinance;                                // in year 5 the second loan is still being paid
  assert.equal(r.barValue, 700000);
  near(r.value, (94000 / 1.25 - second.payment * 12) / cost, 0.01);
  assert.equal(r.pass, false);
  p.loans[1].maturityYears = 5;                              // both at once: one new loan for both
  near(run(p).refinance.barValue, 700000 + compute(p).loans[1].balloon, 0.01);
  p.loans[0].ltv = 0.1; p.loans[1] = { ltv: 0.6, rate: 0.04, termYears: 30, maturityYears: 20, type: 'IO' };
  assert.equal(run(p).refinance.barValue, 700000);           // the later date is the harder: both are on new loans
});

test('apartment occupancy is units rented against the market', () => {
  setMarketData({ markets: [newMarket({ id: 'v', name: 'V', type: 'Multifamily', vacancy: 0.08 })] });
  const mf = deal({ marketId: 'v' }); mf.info.propertyType = 'Multifamily'; mf.info.units = 10;
  assert.equal(run(mf).occupancy.pass, null);
  mf.info.unitsRented = 9; assert.equal(run(mf).occupancy.pass, false);     // 90%, needs 92%
  mf.info.unitsRented = 10; assert.equal(run(mf).occupancy.pass, true);
  mf.info.unitsRented = 0; assert.equal(run(mf).occupancy.value, 0);        // empty is known, blank is not
  assert.equal(run(mf).occupancy.pass, false);
  setMarketData(null);
});

const RENO = newMarket({ id: 'k', name: 'Reno, NV', type: 'Retail', capRate: 0.08, rentGrowth: 0.03, vacancy: 0.05,
  taxRate: 0.012, insuranceRate: 0.004, price: 500, buildCost: 700, rent: 5 });

test('a deal is held against its market, and only once it has one that fits its type', () => {
  setMarketData({ markets: [RENO] });
  const p = deal({ marketId: 'k' });
  p.info.rentableSF = 2000; p.expenses[0].amount = 4000;
  p.expenses.find((e) => e.key === 'taxes').amount = 12000;
  const c = run(p);
  near(c.marketCap.value, 0.104); assert.equal(c.marketCap.pass, true);
  assert.equal(c.marketPrice.value, 500); assert.equal(c.marketPrice.pass, true);     // at the market price
  assert.equal(c.buildCost.barValue, 560); assert.equal(c.buildCost.pass, true);
  assert.equal(c.marketRent.value, 1); assert.equal(c.occupancy.value, 1);
  assert.equal(c.vacancyBudget.pass, true);                                            // 5% budgeted, 5% vacant
  assert.equal(c.growthAssumed.pass, true);
  near(c.marketCosts.value, 0.016); assert.equal(c.marketCosts.pass, true);
  assert.equal(c.homeYield, undefined);
  // Untaxed: the seller's low tax bill is caught.
  p.expenses.find((e) => e.key === 'taxes').amount = 5000;
  assert.equal(run(p).marketCosts.pass, false);
  // Vacant space counts against occupancy, and leaves the rent per SF alone.
  p.info.rentableSF = 4000;
  assert.equal(run(p).occupancy.pass, false); assert.equal(run(p).marketRent.value, 1);
  // One tenant's SF missing: neither the rent per SF nor what is leased is known.
  p.tenants[1].sf = 0;
  assert.deepEqual([run(p).marketRent.pass, run(p).occupancy.pass], [null, null]);
  assert.equal(run(p).marketRent.missing, "Add each tenant's SF.");
  p.tenants[1].sf = 1000;
  // Under-rented passes and says so; over-rented fails.
  p.tenants[0].monthlyIncome = 2000; p.tenants[1].monthlyIncome = 2000;
  assert.equal(run(p).marketRent.pass, true); assert.match(run(p).marketRent.bar, /room to raise/);
  p.tenants[0].monthlyIncome = 9000;
  assert.equal(run(p).marketRent.pass, false);
  // Another type of market, a deleted one, and none: no market checks at all.
  p.info.propertyType = 'Office'; assert.equal(run(p).marketCap, undefined);
  p.info.propertyType = 'Commercial'; assert.ok(run(p).marketCap);                    // a general commercial deal fits
  p.marketId = 'gone'; assert.equal(run(p).marketCap, undefined);
  setMarketData(null);
});

test('apartments are measured a unit, homes against homes', () => {
  setMarketData({ markets: [
    newMarket({ id: 'a', name: 'A', type: 'Multifamily', price: 100000, rent: 1000 }),
    newMarket({ id: 'h', name: 'H', type: 'Residential', rent: 2000, homePrice: 300000, monthsSupply: 6 }),
  ] });
  const mf = deal({ marketId: 'a' }); mf.info.propertyType = 'Multifamily';
  assert.match(run(mf).marketPrice.missing, /number of units/);
  assert.equal(run(mf).repairs.pass, null);
  mf.info.units = 10; mf.expenses.find((e) => e.key === 'maintenance').amount = 2000;
  assert.equal(run(mf).marketPrice.value, 100000);
  // $10,000 over ten units: fine if all are rented, 25% over the market if only eight are.
  assert.match(run(mf).marketRent.missing, /units rented/);
  mf.info.unitsRented = 10; assert.equal(run(mf).marketRent.value, 1);
  mf.info.unitsRented = 8; assert.equal(run(mf).marketRent.pass, false);
  assert.equal(run(mf).occupancy.missing, 'Add this figure to the market.');
  mf.info.units = 9; mf.info.unitsRented = 0; assert.equal(run(mf).marketRent.pass, false);   // over it even if full
  mf.info.units = 10;
  assert.equal(run(mf).repairs.value, 200); assert.equal(run(mf).repairs.pass, false);
  assert.equal(run(mf).marketCap.missing, 'Add this figure to the market.');
  const home = deal({ marketId: 'h' }); home.info.propertyType = 'Single Family';
  home.offer.offerPrice = 300000; home.tenants[0].monthlyIncome = 2100; home.tenants[1].monthlyIncome = 0;
  const c = run(home);
  near(c.homeYield.value, 0.084); assert.equal(c.homeYield.pass, true);
  near(c.homeRent.value, 1.05); assert.equal(c.homeRent.pass, true);
  assert.equal(c.buyersMarket.pass, true); assert.equal(c.marketRent, undefined);
  setMarketData(null);
});
