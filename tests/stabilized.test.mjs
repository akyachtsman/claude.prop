import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { stabilized, stabilizedTerms, usualTerms, rentPer } from '../js/stabilized.js';
import { compute } from '../js/model.js';
import { newMarket, setMarketData } from '../js/markets.js';
import { sampleProperty } from '../js/sample.js';

afterEach(() => setMarketData(null));
const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const run = (p, terms) => stabilized(p, compute(p), { ...stabilizedTerms(p), ...terms });
const TERMS = { rent: 1.25, vacancy: 0.05, cap: 0.07, spend: 40000 };

test('the sample by hand, at $1.25 a month per SF', () => {
  const s = run(sampleProperty(), TERMS);
  near(s.raised, 8883 * 15 - 90000);          // 8,883 SF pays $90,000 now
  near(s.filled, 2679 * 15); assert.equal(s.empty, 2679);
  near(s.rent, 173430); near(s.held, 8671.5); near(s.noi, 173430 - 8671.5 - 23373);
  near(s.cost, 1340000); near(s.onCost, 0.105512, 1e-6);
  near(s.value, 141385.5 / 0.07); near(s.gain, 679792.86);
});

test('a rent above the market stays, and a full building at market rent gains nothing', () => {
  const p = sampleProperty();
  p.tenants[0].monthlyIncome = 9000;          // $3.36 a SF
  const s = run(p, TERMS);
  near(s.raised, 12 * (3290 + 2914) * 1.25 - 60000);
  const full = { ...sampleProperty(), tenants: [{ sf: 11562, monthlyIncome: 11562 * 1.25 }] };
  const t = run(full, TERMS);
  near(t.raised, 0); assert.equal(t.filled, 0);
});

test('apartments go by the unit, a home as one', () => {
  const p = { ...sampleProperty(), tenants: [{ monthlyIncome: 9000 }] };
  p.info = { ...p.info, propertyType: 'Multifamily', units: 10, unitsRented: 8 };
  assert.equal(rentPer(p), 'unit');
  const s = run(p, { ...TERMS, rent: 1500 });
  near(s.raised, 12 * (8 * 1500 - 9000)); near(s.filled, 12 * 2 * 1500); assert.equal(s.empty, 2);
  p.info = { ...p.info, propertyType: 'Residential', units: null, unitsRented: null };
  assert.equal(rentPer(p), 'home');
  near(run(p, { ...TERMS, rent: 9500 }).raised, 6000);
  near(run({ ...p, tenants: [] }, { ...TERMS, rent: 9500 }).filled, 114000);
});

test('with a tenant per rented unit each rent is raised on its own; otherwise the total is, and it says so', () => {
  const p = { ...sampleProperty(), tenants: [{ monthlyIncome: 2000 }, { monthlyIncome: 1000 }] };
  p.info = { ...p.info, propertyType: 'Multifamily', units: 3, unitsRented: 2 };
  const s = run(p, { ...TERMS, rent: 1500 });
  near(s.raised, 12 * 500); near(s.rent, 12 * (2000 + 1500 + 1500)); assert.equal(s.inTotal, false);
  p.info = { ...p.info, units: 4, unitsRented: 4 };
  const t = run(p, { ...TERMS, rent: 700 });
  near(t.raised, 0); assert.equal(t.inTotal, true);
  assert.equal(run(sampleProperty(), TERMS).inTotal, false);
});

test('what is missing is named, never guessed', () => {
  const p = sampleProperty();
  assert.match(run(p).missing, /market rent/);
  assert.match(run({ ...p, info: { ...p.info, rentableSF: 0 } }, TERMS).missing, /rentable SF/);
  assert.match(run({ ...p, tenants: [{ sf: 0, monthlyIncome: 100 }] }, TERMS).missing, /SF of every tenant/);
  assert.match(run({ ...p, info: { ...p.info, propertyType: 'Multifamily', units: null } }, TERMS).missing, /number of units/);
  assert.match(run({ ...p, info: { ...p.info, propertyType: 'Multifamily', units: 4, unitsRented: null } }, TERMS).missing, /units rented/);
  const s = run(p, { ...TERMS, cap: 0 });
  assert.equal(s.value, null); assert.equal(s.gain, null);
});

test('the linked market gives the numbers, and the deal keeps only its own', () => {
  setMarketData({ markets: [newMarket({ id: 'k', name: 'Yuba City retail', type: 'Retail', rent: 1.1, vacancy: 0.08, capRate: 0.068 })] });
  const p = { ...sampleProperty(), marketId: 'k' };
  assert.deepEqual(usualTerms(p), { rent: 1.1, vacancy: 0.08, cap: 0.068, spend: 0 });
  assert.deepEqual(stabilizedTerms({ ...p, stabilized: { rent: 1.3 } }), { rent: 1.3, vacancy: 0.08, cap: 0.068, spend: 0 });
  assert.deepEqual(usualTerms(sampleProperty()), { rent: 0, vacancy: 0.05, cap: 0, spend: 0 });
});
