import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gridPage, parseDelimited, piecesPage } from '../js/doclines.js';
import { readFile } from '../js/docfile.js';
import { readWorkbook, shownAs } from '../js/xlsx.js';
import { applyReading, costRow, coveredBy, dealAt, keepTerms, readDate, rentsBy, readDocument, readIncrease, readNumber, readSomething } from '../js/docread.js';
import { newProperty } from '../js/property.js';

// Every document here is invented. A line of a PDF: [y, [x, text], [x, text] …], 5 wide a letter.
const pdf = (where, ...lines) => piecesPage(lines.flatMap(([y, ...cells]) => cells.map(([x, text]) => ({ x, y, w: text.length * 5, h: 10, angle: 0, text }))), where);
const table = (text) => readDocument([gridPage(parseDelimited(text), 'sheet 1')]);
const rows = (r) => r.tenants.map((x) => [x.tenant.name, x.tenant.sf, x.tenant.monthlyIncome]);
const said = (r, re) => r.notes.find((n) => re.test(n.text));

test('one value: numbers, dates, yearly increases', () => {
  assert.equal(readNumber('$1,234.50').v, 1234.5);
  assert.equal(readNumber('($500)').v, -500);
  assert.equal(readNumber('$1.54M').v, 1540000);
  assert.equal(readNumber('12 Main St'), null);
  assert.equal(readDate('4/30/28'), '2028-04-30');
  assert.equal(readDate('15-Nov-2024'), '2024-11-15');
  assert.equal(readDate('Feb 2028'), '2028-02-29');           // a month with no day is its last
  assert.equal(readDate('1/1/2023 - 12/31/2027'), '2027-12-31');
  assert.equal(readDate('01-Jan-2025 - 31-Dec-2030'), '2030-12-31');
  assert.equal(readDate('2/30/2028'), '');
  assert.equal(readDate('month to month'), '');
  assert.equal(readIncrease('3% annually'), 0.03);
  assert.equal(readIncrease('2.5%'), 0.025);
  assert.equal(readIncrease('10%'), undefined);               // a step at an option, not a yearly raise
  assert.equal(readIncrease('10% every 5 years'), undefined);
});

test('a monthly rent is never taken for a yearly one, nor the other way round', () => {
  const head = 'Suite,Tenant,SF,';
  assert.deepEqual(rows(table(`${head}Monthly Rent\n1,Sample A,1000,2000\n2,Sample B,500,900`)), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  assert.deepEqual(rows(table(`${head}Annual Rent\n1,Sample A,1000,24000\n2,Sample B,500,10800`)), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  assert.deepEqual(rows(table(`${head}Rent / Yr.\n1,Sample A,1000,24000\n2,Sample B,500,10800`)), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  const bare = table(`${head}Rent\n1,Sample A,1000,24000\n2,Sample B,500,10800`);
  assert.deepEqual(rows(bare), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  assert.equal(said(bare, /read as yearly/).ok, false);       // worked out from the size of it, and said so
  const told = table('Tenant,SF,Rent\nSample A,1000,"$4,800/yr"\nSample B,500,"$2,400/yr"');
  assert.deepEqual(rows(told), [['Sample A', 1000, 400], ['Sample B', 500, 200]]);
  assert.equal(said(told, /read as/), undefined);
});

test('the document\u2019s own total is the check, in the period of its rents', () => {
  const roll = (total) => table(`Suite,Tenant,SF,Monthly Rent\n1,Sample A,1000,2000\n2,Sample B,500,900\nTotal,,1500,${total}`);
  assert.equal(said(roll('2900'), /rents read/).ok, true);
  assert.equal(said(roll('3400'), /rents read/).ok, false);
  assert.equal(said(roll('34800'), /rents read/).ok, false);  // twelve times out is not a match
  const same = (total) => table(`Tenant,SF,Monthly Rent\nSample A,1000,1000\nSample B,1000,1000\nTotal,2000,${total}`);
  assert.equal(said(same('2500'), /rents read/).ok, false);   // the size happens to equal the rents added up
  assert.equal(said(same('1500'), /rents read/).ok, false);
  assert.equal(said(same('2000'), /rents read/).ok, true);
});

test('a roll of rents hoped for is kept apart from the one of rents paid', () => {
  const now = 'Tenant,SF,Monthly Rent\nSample A,1000,2000', paid = [['Sample A', 1000, 2000]];
  assert.deepEqual(rows(table(`${now}\nPro Forma\nTenant,SF,Annual Rent\nSample A,1000,30000`)), paid);
  assert.deepEqual(rows(table(`${now}\nPro Forma Rent Roll\nTenant,SF,Monthly Rent\nSample A,1000,2500`)), paid);
  assert.deepEqual(rows(table(`${now}\n\nTenant,SF,Annual Rent\nSample A,1000,30000`)), paid);
  assert.deepEqual(rows(table(`Pro Forma Rent Roll\nTenant,SF,Monthly Rent\nSample A,1000,2500\nCurrent Rent Roll\n${now}`)), paid);
  const head = (y) => [y, [40, 'Tenant'], [200, 'SF'], [300, 'Monthly Rent']], line = (y, name, rent) => [y, [40, name], [200, '1,000'], [300, rent]];
  const page = readDocument([pdf('page 1', head(80), line(100, 'Sample A', '$2,000'), line(120, 'Sample B', '$2,100'),
    [160, [40, 'Pro Forma Rent Roll']], head(180), line(200, 'Sample A', '$2,500'), line(220, 'Sample B', '$2,600'))]);
  assert.deepEqual(rows(page), [['Sample A', 1000, 2000], ['Sample B', 1000, 2100]]);
});

test('empty space comes in at $0, its asking rent left out', () => {
  const r = table('Suite,Tenant,SF,Monthly Rent\n1,Sample A,1000,2000\n2,Vacant,500,900\n3,,700,');
  assert.deepEqual(rows(r), [['Sample A', 1000, 2000], ['Vacant (Unit 2)', 500, 0], ['Vacant (Unit 3)', 700, 0]]);
  assert.equal(r.tenants[1].asking, 900);
  assert.ok(said(r, /Empty space comes in at \$0/));
  assert.deepEqual(rows(table('Unit,Type,Rent\n1,2BR,1500\n2,1BR,1200\n3,1BR,Vacant')), [['Unit 1', 0, 1500], ['Unit 2', 0, 1200], ['Vacant (Unit 3)', 0, 0]]);
});

test('part totals, rent steps and footnote marks are not tenants', () => {
  const r = readDocument([pdf('page 3',
    [80, [40, 'Suite'], [100, 'Tenant'], [220, 'SF'], [300, 'Lease End'], [380, 'From'], [460, 'Monthly Rent']],
    [100, [40, '10'], [100, 'Sample A'], [220, '1,000'], [300, '5/31/2030'], [380, '6/1/2026'], [460, '$2,000.00']],
    [120, [380, '6/1/2027'], [460, '$2,060.00']],
    [140, [380, '6/1/2028'], [460, '$2,121.80']],
    [160, [40, '20'], [100, 'Sample B'], [220, '500'], [300, '1/31/2029'], [380, '2/1/2026'], [460, '$900.00']],
    [180, [100, 'North Side Total'], [220, '1,500'], [460, '$2,900.00']],
    [200, [40, '30'], [100, 'Sample C'], [220, '700'], [300, '8/31/2028'], [380, '9/1/2025'], [460, '$1,100.00']],
    [220, [40, 'Total'], [220, '2,200'], [460, '$4,000.00']])]);
  assert.deepEqual(rows(r), [['Sample A', 1000, 2000], ['Sample B', 500, 900], ['Sample C', 700, 1100]]);
  assert.equal(r.tenants[0].tenant.leaseExpires, '2030-05-31');
  assert.equal(said(r, /rents read/).ok, true);
});

test('a roll that runs on to the next page, and one set as two tables side by side', () => {
  const head = [80, [40, 'Unit'], [140, 'SF'], [240, 'Monthly Rent']];
  const line = (n) => [80 + n * 20, [40, `10${n}`], [140, '600'], [240, `$1,${n}00`]];
  const on = readDocument([pdf('page 1', head, line(1), line(2), line(3)), pdf('page 2', line(4), line(5))]);
  assert.equal(on.tenants.length, 5);
  const two = readDocument([pdf('page 1',
    [80, [40, 'Suite'], [90, 'Tenant'], [190, 'SF'], [230, 'Annual Rent'], [330, 'Suite'], [380, 'Tenant'], [480, 'SF'], [520, 'Annual Rent']],
    [100, [40, '1'], [90, 'Sample A'], [190, '1,000'], [230, '$24,000'], [330, '3'], [380, 'Sample C'], [480, '700'], [520, '$12,000']],
    [120, [40, '2'], [90, 'Sample B'], [190, '500'], [230, '$10,800'], [330, '4'], [380, 'Sample D'], [480, '900'], [520, '$18,000']],
    [140, [40, 'Total 3,100 SF'], [190, '$64,800']])]);
  assert.deepEqual(rows(two), [['Sample A', 1000, 2000], ['Sample B', 500, 900], ['Sample C', 700, 1000], ['Sample D', 900, 1500]]);
});

test('expenses come from one column, after the income, and are checked against their total', () => {
  const r = readDocument([pdf('page 9',
    [60, [240, '2025 Actual'], [340, '2026 Budget']],
    [80, [40, 'Base Rent'], [240, '$90,000'], [340, '$95,000']],
    [100, [40, 'Insurance and CAM Reimb.'], [240, '$8,000'], [340, '$9,000']],
    [120, [40, 'Total Revenue'], [240, '$98,000'], [340, '$104,000']],
    [140, [40, 'Expenses']],
    [160, [40, 'Pest control'], [240, '$700'], [340, '$900']],
    [180, [40, 'Real Estate Taxes'], [240, '$12,000'], [340, '$13,000']],
    [200, [40, 'Insurance'], [240, '$4,000'], [340, '$4,400']],
    [220, [40, 'Parking lot sweeping'], [240, '$300'], [340, '$3,000']],
    [240, [40, 'Total Expenses'], [240, '$17,000'], [340, '$21,300']],
    [260, [40, 'Net Operating Income'], [240, '$81,000'], [340, '$82,700']])]);
  assert.deepEqual(r.expenses.map((e) => [e.key, e.amount]), [['', 700], ['taxes', 12000], ['insurance', 4000], ['cleaning', 300]]);
  assert.equal(said(r, /expenses read/).ok, true);
});

test('details: the address with its city, the price, and the income the price is made of', () => {
  const r = readDocument([
    pdf('page 1', [100, [100, 'SAMPLE CORNER']], [120, [100, '100 Example Ave, Fairview, TX 75069']]),
    pdf('page 2', [80, [40, 'Price'], [200, '$2,000,000']], [100, [40, 'Cap Rate'], [200, '7.00%']], [120, [40, 'NOI'], [200, '$140,000']], [140, [40, 'Year Built'], [200, '1998']]),
    pdf('page 3', [80, [40, 'NOI'], [200, '$60,000']], [100, [40, 'NOI'], [200, '$60,000']])]);
  assert.equal(r.name, 'Sample Corner');
  assert.deepEqual(r.info.find((i) => i.key === 'address'), { key: 'address', value: '100 Example Ave', also: { city: 'Fairview', state: 'TX', zip: '75069' }, where: 'page 1' });
  assert.equal(r.info.find((i) => i.key === 'askingPrice').value, 2000000);
  assert.equal(r.stated.noi, 140000);
  const noZip = readDocument([pdf('page 1', [100, [40, '200 SAMPLE HIGHWAY'], [300, 'FAIRVIEW, GEORGIA']])]);
  assert.deepEqual(noZip.info[0].also, { city: 'Fairview', state: 'GA', zip: '' });
});

test('one tenant, whose lease is a list of terms beside its rent by year', () => {
  const r = readDocument([pdf('page 4',
    [80, [40, 'Tenant'], [180, 'Sample Coffee LLC'], [340, 'Term'], [440, 'Monthly'], [520, 'Annually']],
    [100, [40, 'Lease Type'], [180, 'Absolute NNN'], [340, 'Years 1 to 5'], [440, '$5,000'], [520, '$60,000']],
    [120, [40, 'Lease Term'], [180, '15 Years'], [340, 'Years 6 to 10'], [440, '$5,500'], [520, '$66,000']],
    [140, [40, 'Options'], [180, '(2) 5-Year'], [340, 'Years 11 to 15'], [440, '$6,050'], [520, '$72,600']],
    [160, [40, 'Lease Expiration'], [180, '5/31/2040']])]);
  assert.deepEqual(r.tenants.map((x) => x.tenant), [{ name: 'Sample Coffee LLC', sf: 0, monthlyIncome: 5000, leaseExpires: '2040-05-31', leaseOptions: '(2) 5-Year', pays: 'share' }]);
});

test('a page of comparables, or nothing at all, reads as nothing', () => {
  assert.equal(readSomething(table('a,b\n1,2')), false);
  const comps = readDocument([pdf('page 8', [40, [40, 'Rent Comparables']], [80, [40, 'Tenant'], [180, 'SF'], [260, 'Monthly Rent']], [100, [40, 'Elsewhere Co'], [180, '900'], [260, '$1,800']])]);
  assert.equal(comps.tenants.length, 0);
});

test('an Excel workbook: its dates, blanks and total', async () => {
  const sheets = await readWorkbook(new Uint8Array(fs.readFileSync(new URL('./fixtures/rent-roll.xlsx', import.meta.url))));
  const r = readDocument(sheets.map((s) => gridPage(s.rows, `sheet ${s.name}`)));
  assert.deepEqual(rows(r), [['Sample Dental', 2400, 4800], ['Test Kitchen Cafe', 1800, 3750], ['Vacant (Unit 103)', 1300, 0]]);
  assert.equal(r.tenants[0].tenant.leaseExpires, '2030-06-30');
  assert.equal(said(r, /rents read/).ok, true);
  await assert.rejects(readWorkbook(new Uint8Array([0x50, 0x4b, 5, 6, ...Array(18).fill(0)])));
});

test('applyReading: only what was ticked, tenants as a whole, the rest untouched', () => {
  const deal = newProperty({ offer: { offerPrice: 450000 }, id: 'x' });
  deal.tenants[0] = { ...deal.tenants[0], name: 'Old', monthlyIncome: 1 };
  deal.info.zip = '99999';
  const kept = JSON.stringify(deal);
  const tenant = { name: 'Sample A', sf: 10, monthlyIncome: 20, leaseExpires: '', leaseOptions: '' };
  const next = applyReading(deal, {
    info: [{ key: 'askingPrice', value: 500000 }, { key: 'address', value: '1 Example St', also: { city: 'Fairview', state: 'GA', zip: '' } }],
    tenants: [{ tenant }], expenses: [{ key: 'taxes', label: 'Taxes', amount: 9000 }, { key: '', label: 'Pest control', amount: 700 }],
  });
  assert.equal(JSON.stringify(deal), kept);
  assert.deepEqual(next.tenants, [tenant]);
  assert.equal(next.info.zip, '99999');                       // no ZIP in the document: the deal's stays
  assert.equal(next.offer.offerPrice, deal.offer.offerPrice); // the offer is the person's, on a deal already here
  const tax = next.expenses.find((e) => e.key === 'taxes');
  assert.deepEqual([tax.amount, tax.included, !!tax.useDefault], [9000, true, false]);
  assert.deepEqual(next.expenses.filter((e) => e.custom && e.label === 'Pest control').map((e) => e.amount), [700]);
  // A deal with no offer yet starts at the asking price, whether it is new or came from a listing without one.
  assert.equal(applyReading({ ...deal, offer: { ...deal.offer, offerPrice: 0 } }, { info: [{ key: 'askingPrice', value: 500000 }] }).offer.offerPrice, 500000);
  assert.deepEqual(applyReading(deal, {}).tenants, deal.tenants);
  // The default estimates follow the new price and size, so what is shown before saving is what is saved.
  const fresh = applyReading(newProperty({ id: 'n' }), { info: [{ key: 'askingPrice', value: 1000000 }, { key: 'rentableSF', value: 5000 }] });
  assert.equal(fresh.expenses.find((e) => e.key === 'taxes').amount, 12000);
  assert.equal(fresh.expenses.find((e) => e.key === 'insurance').amount, 4000);
});

test('a pasted table keeps its columns when names and figures hold commas', () => {
  const want = [['Alpha, Inc.', 1000, 2000], ['Beta, LLC', 2000, 3000]];
  assert.deepEqual(rows(table('Tenant\tSF\tMonthly Rent\nAlpha, Inc.\t1,000\t2,000\nBeta, LLC\t2,000\t3,000')), want);
  assert.deepEqual(rows(table('Tenant;SF;Monthly Rent\nAlpha, Inc.;1,000;2,000\nBeta, LLC;2,000;3,000')), want);
});

test('a cost the document puts at $0 is shown, and can replace the estimate', () => {
  const r = table('Expense,Annual Amount\nProperty Taxes,0\nInsurance,4000\nMaintenance,1000\nTotal Expenses,5000');
  assert.deepEqual(r.expenses.map((e) => [e.key, e.amount]), [['taxes', 0], ['insurance', 4000], ['maintenance', 1000]]);
  const deal = applyReading(newProperty({ id: 'z', offer: { offerPrice: 1000000 } }), { expenses: r.expenses });
  assert.equal(deal.expenses.find((e) => e.key === 'taxes').amount, 0);
});

test('one tenant set out as labels: its rent is beside its label, never a cost below it', () => {
  const lease = (...lines) => rows(table(['Tenant,Sample Coffee LLC', 'Lease Type,NNN', ...lines, 'Property Taxes,$12000'].join('\n')));
  assert.deepEqual(lease('Monthly Rent,$5000'), [['Sample Coffee LLC', 0, 5000]]);
  assert.deepEqual(lease('Annual Rent,60000'), [['Sample Coffee LLC', 0, 5000]]);
  assert.deepEqual(lease('Monthly Rent,'), []);
});

test('a tenant called Total is a tenant, and a total under the property\u2019s name is a total', () => {
  const shop = table('Tenant,SF,Monthly Rent\nSample A,1000,2000\nTotal Wine & More,3000,6000\nSample B,500,900\nTotal,4500,8900');
  assert.deepEqual(rows(shop), [['Sample A', 1000, 2000], ['Total Wine & More', 3000, 6000], ['Sample B', 500, 900]]);
  assert.equal(said(shop, /rents read/).ok, true);
  assert.equal(table('Tenant,SF,Monthly Rent\nSample A,1000,2000\nSample B,500,900\nTotal Oak Plaza,1500,2900').tenants.length, 2);
});

test('two dates a PDF wrote as one piece of text stay dates', () => {
  const r = readDocument([pdf('page 1', [80, [40, 'Tenant'], [200, 'SF'], [300, 'Monthly Rent'], [420, 'Lease Term']],
    [100, [40, 'Sample A'], [200, '1,000'], [300, '$2,000'], [400, '1/1/2025 12/31/2030']],
    [120, [40, 'Sample B'], [200, '500'], [300, '$900'], [400, '2/1/2025 1/31/2028']])]);
  assert.deepEqual(r.tenants.map((x) => x.tenant.leaseExpires), ['2030-12-31', '2028-01-31']);
});

test('expenses: twelve months are a year, and the last lines count without a total', () => {
  const amounts = (text) => table(text).expenses.map((e) => [e.key || e.label, e.amount]);
  const lines = 'Property Taxes,12000\nInsurance,4000\nTotal Expenses,16000';
  assert.deepEqual(amounts(`Expense,Trailing 12 Months\n${lines}`), [['taxes', 12000], ['insurance', 4000]]);
  assert.deepEqual(amounts(`Expense,3 Months\n${lines}`), [['taxes', 48000], ['insurance', 16000]]);
  assert.deepEqual(amounts(`Expense,2026 Monthly\n${lines}`), [['taxes', 144000], ['insurance', 48000]]);
  assert.deepEqual(amounts('Expense,Annual Amount\nProperty Taxes,12000\nInsurance,4000\nPest Control,700\nNet Income,50000'),
    [['taxes', 12000], ['insurance', 4000], ['Pest Control', 700]]);
  assert.deepEqual(amounts('Expenses,2024 Actual,2025 Actual,2026 Pro Forma\nReal Estate Taxes,11000,12000,13000\nInsurance,2000,2400,2600\nTotal Expenses,13000,14400,15600'),
    [['taxes', 12000], ['insurance', 2400]]);   // the last year that happened
});

test('a subtotal, or a group\u2019s total before the grand total, does not end the roll', () => {
  const head = 'Tenant,SF,Monthly Rent\nSample A,1000,2000\n', want = [['Sample A', 1000, 2000], ['Sample B', 500, 900]];
  for (const part of ['Subtotal', 'Total']) {
    const r = table(`${head}${part},1000,2000\nSample B,500,900\n${part},500,900\nGrand Total,1500,2900`);
    assert.deepEqual(rows(r), want);
    assert.equal(said(r, /rents read/).ok, true);
  }
});

test('costs given only by the square foot are worked out on the building, or left out', () => {
  const costs = 'Expense,Annual $/SF\nProperty Taxes,1.20\nInsurance,0.80\nTotal Expenses,2.00';
  const r = table(`Building Size,10000\n${costs}`);
  assert.deepEqual(r.expenses.map((e) => [e.key, e.amount]), [['taxes', 12000], ['insurance', 8000]]);
  assert.ok(said(r, /by the square foot\. They are worked out on 10,000 SF/));
  assert.deepEqual(table(costs).expenses, []);
  const each = table('Units,10\nExpense,Per Unit\nProperty Taxes,1200\nInsurance,240\nTotal Expenses,1440');
  assert.deepEqual(each.expenses.map((e) => [e.key, e.amount]), [['taxes', 12000], ['insurance', 2400]]);
});

test('the building\u2019s stated size stands when only the rented spaces are listed', () => {
  const r = table('Building Size,10000\nOccupancy,40%\n\nTenant,SF,Monthly Rent\nSample A,4000,8000');
  assert.equal(r.info.find((i) => i.key === 'rentableSF').value, 10000);
});

test('a yearly increase can be said by its heading', () => {
  const up = (head) => table(`Tenant,SF,Monthly Rent,${head}\nSample A,1000,2000,7%`).tenants[0].tenant.increase;
  assert.equal(up('Annual Increase'), 0.07);
  assert.equal(up('Increase'), undefined);
});

test('a second building\u2019s rent roll is spoken of, however short', () => {
  const part = (name, sf) => `Building ${name}\nTenant,SF,Monthly Rent\nSample ${name},${sf},2000\nTotal,${sf},2000`;
  assert.equal(said(table(`${part('A', 1000)}\n${part('B', 500)}`), /2 rent rolls were found/).ok, false);
});

test('two sheets are two buildings, and said so', () => {
  const sheet = (street, name) => gridPage(parseDelimited(`${street}\nTenant,SF,Monthly Rent\n${name},1000,2000`), `sheet ${name}`);
  const r = readDocument([sheet('"10 Juniper St, Reno, NV 89501"', 'Sample A'), sheet('"20 Juniper St, Reno, NV 89501"', 'Sample B')]);
  assert.deepEqual(rows(r), [['Sample A', 1000, 2000]]);
  assert.equal(said(r, /2 rent rolls were found/).ok, false);
});

test('bare years: the last one that has passed', () => {
  const page = gridPage(parseDelimited('Expenses,2024,2025,2026,2027\nTaxes,12000,15000,16000,17000\nInsurance,4000,6000,6100,6200\nTotal Expenses,16000,21000,22100,23200'), 'sheet 1');
  const taxes = (now) => readDocument([page], new Date(now)).expenses[0].amount;
  assert.equal(taxes('2026-06-01T12:00:00Z'), 15000);
  assert.equal(taxes('2027-06-01T12:00:00Z'), 16000);
});

test('base rent by the year comes before gross rent by the month', () => {
  assert.deepEqual(rows(table('Tenant,SF,Annual Base Rent,Monthly Gross Rent,Lease Type\nSample A,1000,24000,2500,NNN')), [['Sample A', 1000, 2000]]);
});

test('costs straight under a roll with no total are not tenants, and a tenant may be named like one', () => {
  const roll = 'Tenant,SF,Monthly Rent\nIncome Tax Services,1000,2000\nSample Insurance Agency,500,900\n', want = [['Income Tax Services', 1000, 2000], ['Sample Insurance Agency', 500, 900]];
  const costs = 'Property Taxes,4000\nInsurance,2000\nTotal Expenses,6000';
  for (const head of ['Expense,Annual Amount\n', '']) {
    const r = table(roll + head + costs);
    assert.deepEqual(rows(r), want);
    assert.deepEqual(r.expenses.map((e) => e.amount), [4000, 2000]);
  }
});

test('the kind of property is the subject\u2019s, not its comparables\u2019', () => {
  const page = (where, text) => gridPage(parseDelimited(text), where);
  const r = readDocument([page('page 1', 'Office building\nAn office building downtown\nThe office building has 10,000 SF'),
    page('page 2', `Sales Comparables\n${'Retail storefront\n'.repeat(6)}`)]);
  assert.equal(r.info.find((i) => i.key === 'propertyType').value, 'Office');
});

test('a total with no word for it is not a tenant', () => {
  const r = table('Tenant,SF,Monthly Rent\nSample A,1000,2000\nSample B,500,900\n,1500,2900');
  assert.deepEqual(rows(r), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  assert.equal(said(r, /rents read/).ok, true);
});

test('expenses under a title that says monthly are made a year\u2019s', () => {
  assert.deepEqual(table('Monthly Expenses\nReal Estate Taxes,1000\nInsurance,200\nTotal,1200').expenses.map((e) => e.amount), [12000, 2400]);
});

test('expenses: shares of the income are left out, and a period in the cells counts', () => {
  assert.deepEqual(table('Expense,% of Income\nProperty Taxes,12\nInsurance,4\nTotal Expenses,16').expenses, []);
  const r = table('Expense,Amount\nProperty Taxes,$1000/mo\nInsurance,$300/mo\nTotal Expenses,$1300/mo');
  assert.deepEqual(r.expenses.map((e) => e.amount), [12000, 3600]);
});

test('a sheet\u2019s later rent steps are not tenants', () => {
  const r = table('Suite,Tenant,SF,Lease End,From,Monthly Rent\n1,Sample A,1000,5/31/2030,6/1/2026,2000\n,,,,6/1/2027,2060\n2,Sample B,500,1/31/2029,2/1/2026,900');
  assert.deepEqual(rows(r), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  const called = table('Tenant,SF,Monthly Rent,Lease End\nSample A,1000,2000,5/31/2030\nYear 2,,2060,\n,,2120,\nSample B,500,900,1/31/2029');
  assert.deepEqual(rows(called), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
});

test('a period in the cell beats the heading\u2019s, for rents too', () => {
  assert.deepEqual(rows(table('Tenant,SF,Monthly Rent\nSample A,1000,"$24,000/yr"\nSample B,500,$900')), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
  assert.equal(table('Expense,Quarterly\nProperty Taxes,3000\nInsurance,1000\nTotal,4000').expenses[0].amount, 12000);
});

test('rents by the square foot: a period in the cell counts, and so does its unit', () => {
  assert.deepEqual(rows(table('Tenant,SF,Rent / SF\nSample A,1000,$4/yr')), [['Sample A', 1000, 333.33]]);
  assert.deepEqual(rows(table('Tenant,SF,Rent / SF\nSample A,1000,$24.00/SF/yr\nSample B,500,$1.80/SF/mo')), [['Sample A', 1000, 2000], ['Sample B', 500, 900]]);
});

test('a refund among the expenses comes off them, whichever sign the costs have', () => {
  const lines = (tax, insurance, refund, total) => table(`Expense,Annual Amount\nProperty Taxes,${tax}\nInsurance,${insurance}\nTax Refund,${refund}\nTotal Expenses,${total}`);
  for (const r of [lines('12000', '4000', '(2000)', '14000'), lines('(12000)', '(4000)', '2000', '(14000)')]) {
    assert.deepEqual(r.expenses.map((e) => [e.key, e.amount]), [['taxes', 10000], ['insurance', 4000]]);
    assert.equal(said(r, /expenses read/).ok, true);
  }
});

test('a PDF\u2019s tenants called after a cost are not costs', () => {
  const r = readDocument([pdf('page 1', [80, [40, 'Tenant'], [200, 'SF'], [300, 'Monthly Rent']],
    [100, [40, 'Acme Insurance'], [200, '1,000'], [300, '$2,000']], [120, [40, 'Tax Services'], [200, '1,000'], [300, '$2,500']], [140, [40, 'Total'], [200, '2,000'], [300, '$4,500']])]);
  assert.equal(r.tenants.length, 2);
  assert.deepEqual(r.expenses, []);
});

test('expenses that run on to the next page, and two lines of one name', () => {
  const line = (y, name, amount) => [y, [40, name], [300, amount]];
  const r = readDocument([pdf('page 1', [60, [40, 'Operating Expenses'], [300, 'Annual']], line(80, 'Real Estate Taxes', '$12,000'), line(100, 'Insurance', '$4,000'), line(120, 'Management', '$2,000'), line(140, 'Cleaning', '$1,000')),
    pdf('page 2', line(60, 'Utilities', '$3,000'), line(80, 'Repairs', '$5,000'), line(100, 'Total Expenses', '$27,000'))]);
  assert.equal(r.expenses.reduce((s, e) => s + e.amount, 0), 27000);
  assert.equal(said(r, /expenses read/).ok, true);
  const twice = table('Expense,Annual Amount\nProperty Taxes,12000\nInsurance,4000\nPest Control,700\nPest Control,300\nTotal Expenses,17000');
  assert.deepEqual(twice.expenses.map((e) => e.amount), [12000, 4000, 1000]);
});

test('of two expense statements in one column, the one that happened', () => {
  const two = (end) => table(`Pro Forma Expenses,Annual\nProperty Taxes,12000\nInsurance,4000${end(16000)}\nActual Expenses,Annual\nProperty Taxes,18000\nInsurance,6000${end(24000)}`);
  for (const r of [two((n) => `\nTotal Expenses,${n}`), two(() => '')]) assert.deepEqual(r.expenses.map((e) => e.amount), [18000, 6000]);
});

test('a lease type in a cell of its own', () => {
  const r = table('Tenant,Corner Cafe\nLease Type,NNN\nBuilding Size,1000\nAnnual Rent,60000\nProperty Taxes,12000\nInsurance,4000');
  assert.equal(r.tenants.length, 1);
  assert.equal(r.tenants[0].tenant.pays, 'share');
});

test('a base rent by the square foot goes before a gross rent in dollars', () => {
  const rent = (head, ...rows) => table([head, ...rows].join('\n')).tenants.map((t) => t.tenant.monthlyIncome);
  assert.deepEqual(rent('Tenant,SF,Annual Base Rent / SF,Monthly Gross Rent,Lease Type', 'Sample A,1000,24,2500,NNN', 'Sample B,2000,,3000,NNN'), [2000, 3000]);
  // Not before a rent that is not called gross.
  assert.deepEqual(rent('Tenant,SF,Annual Base Rent / SF,Monthly Rent,Lease Type', 'Sample A,1000,24.13,2011,NNN'), [2011]);
});

test('a cost with nothing in the year read is left out, and said to be', () => {
  const r = table('Expense,2024 Actual,2025 Actual\nProperty Taxes,12000,15000\nInsurance,4000,6000\nRepairs,5000,');
  assert.deepEqual(r.expenses.map((e) => e.amount), [15000, 6000]);
  assert.match(said(r, /no figure for/).text, /Repairs/);
});

test('one tenant\u2019s base rent, by the year or the month', () => {
  for (const line of ['Annual Base Rent,$60000', 'Monthly Base Rent,$5000', 'Base Rent (Annual),$60000']) {
    const r = table(`Tenant,Sample Coffee LLC\nLease Type,NNN\nBuilding Size,1000\n${line}`);
    assert.equal(r.tenants[0].tenant.monthlyIncome, 5000, line);
  }
});

test('a cell style with nothing in it still counts', () => {
  assert.deepEqual(shownAs('<styleSheet><cellXfs count="3"><xf/><xf numFmtId="14"/><xf numFmtId="9"><alignment/></xf></cellXfs></styleSheet>'), ['', 'date', 'percent']);
});

test('a tenant called Total, the size of the one above it', () => {
  const r = table('Tenant,SF,Monthly Rent\nSample A,1000,2000\nTotal Wine & More,1000,2500\nSample B,500,900\nTotal,2500,5400');
  assert.deepEqual(r.tenants.map((t) => t.tenant.monthlyIncome), [2000, 2500, 900]);
});

test('a size in the total\u2019s words is not a rent that agrees', () => {
  const roll = (total) => readDocument([pdf('page 1', [80, [40, 'Tenant'], [200, 'SF'], [300, 'Monthly Rent']],
    [100, [40, 'Sample A'], [200, '1,000'], [300, '$1,000']], [120, [40, 'Sample B'], [200, '1,000'], [300, '$1,000']], [140, [40, total]])]);
  assert.equal(said(roll('Total: 2,000 SF / Monthly Rent $2,500'), /rents? /).ok, false);
  assert.equal(said(roll('Total: 2,000 SF / Monthly Rent $2,000'), /rents? /).ok, true);
});

test('a cost the app has no name for may come first', () => {
  const amounts = (head, end) => table(`${head},Annual Amount\nPest Control,700\nProperty Taxes,12000\nInsurance,4000\nTotal Expenses,${end}`).expenses.map((e) => e.amount);
  assert.deepEqual(amounts('Description', 16700), [700, 12000, 4000]);
  assert.deepEqual(amounts('Vendor', 16700), [700, 12000, 4000]);
});

test('the broker\u2019s address on every page is not the property\u2019s', () => {
  const foot = (y) => [y, [40, 'Broker contact: 200 Broker Ave, Dallas, TX 75201']];
  const r = readDocument([pdf('page 1', [60, [40, 'Property Address: 100 Main St, Fairview, TX 75069']], foot(700)), pdf('page 2', foot(700)), pdf('page 3', foot(700))]);
  assert.equal(r.info.find((i) => i.key === 'address').value, '100 Main St');
  // Nor a footer that does not say whose it is.
  const plain = (y) => [y, [40, 'Acme Realty | 200 Broker Ave, Dallas, TX 75201']];
  const q = readDocument([pdf('page 1', [60, [40, '100 Main St']], [72, [40, 'Fairview, TX 75069']], plain(700)), pdf('page 2', plain(700)), pdf('page 3', plain(700))]);
  assert.equal(q.info.find((i) => i.key === 'address').value, '100 Main St');
});

test('an update keeps the lease terms the document does not give', () => {
  const deal = { ...newProperty({ id: 'x' }), tenants: [{ name: 'Alpha', sf: 1000, monthlyIncome: 1500, leaseExpires: '2030-01-31', leaseOptions: '2 x 5', pays: 'share', billCap: 5000, increase: 0.03 }] };
  const plain = applyReading(deal, table('Tenant,SF,Monthly Rent\nAlpha,1000,2000\nBeta,900,1500')).tenants;
  assert.deepEqual(plain[0], { ...deal.tenants[0], monthlyIncome: 2000 });
  assert.equal(plain[1].pays, undefined);
  // What it does say goes before the deal's.
  const [a] = applyReading(deal, table('Tenant,SF,Monthly Rent,Lease End,Lease Type\nAlpha,1000,2000,12/31/2031,Gross\nBeta,900,1500,12/31/2028,NNN')).tenants;
  assert.equal(a.leaseExpires, '2031-12-31');
  assert.equal('pays' in a || 'billCap' in a, false);
  assert.equal(a.increase, 0.03);
  const once = keepTerms(deal, table('Tenant,SF,Monthly Rent\nAlpha,1000,2000\nBeta,900,1500').tenants);
  assert.deepEqual(keepTerms(deal, once), once);
});

test('a tenant with the word vacant in its name', () => {
  const names = (...rows) => table(`Unit,Tenant,SF,Monthly Rent\n${rows.join('\n')}`).tenants.map((t) => [t.empty, t.tenant.monthlyIncome]);
  assert.deepEqual(names('1,The Vacant Lot Cafe,1000,2000', '2,Available Light Studio,900,1500', '3,Beta,900,1500'), [[false, 2000], [false, 1500], [false, 1500]]);
  assert.deepEqual(names('1,Vacant,1000,2000', '2,Vacant - North End,900,1500', '3,Vacant Retail Space,900,1500', '4,Vacant formerly Acme,900,1500', '5,Beta,900,1500').map((x) => x[0]), [true, true, true, true, false]);
});

test('a dollar style is a dollar, and one row matches a cost for showing and saving', () => {
  assert.deepEqual(shownAs('<styleSheet><numFmts><numFmt numFmtId="170" formatCode="&quot;$&quot;#,##0"/><numFmt numFmtId="171" formatCode="[$-409]0.0"/></numFmts><cellXfs><xf numFmtId="44"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="3"/></cellXfs></styleSheet>'), ['dollar', 'dollar', '', '']);
  const deal = { expenses: [{ key: 'c1', custom: true, label: 'Snow, ice', amount: 100 }] };
  assert.equal(costRow(deal, { key: '', label: 'Snow ice' }), deal.expenses[0]);
});

test('a use in a "Type" column is not a lease type', () => {
  const deal = { ...newProperty({ id: 'x' }), tenants: [{ name: 'Alpha', sf: 1000, monthlyIncome: 1500, leaseExpires: '', leaseOptions: '', pays: 'share', billCap: 500 }] };
  const [a] = applyReading(deal, table('Unit,Tenant,Type,SF,Monthly Rent\n1,Alpha,Office,1000,2000\n2,Beta,Retail,900,1500')).tenants;
  assert.deepEqual([a.monthlyIncome, a.pays, a.billCap], [2000, 'share', 500]);
});

test('the deal at the address read, and no other', () => {
  const d = (id, name, address, zip, city = '', state = '') => ({ id, name, info: { address, zip, city, state } });
  const read = (also) => ({ info: [{ key: 'address', value: '100 Main St', also }] });
  const at = (deals, also) => dealAt(deals, read(also))?.id;
  const il = { city: 'Springfield', state: 'IL', zip: '62701' };
  assert.equal(at([d('a', '100 Main St - Retail', '', '10001'), d('b', 'Shops', '100 Main St', '62701')], il), 'b');
  assert.equal(at([d('a', '100 Main St - Retail', '', '10001')], il), undefined);
  assert.equal(at([d('a', 'Salem', '100 Main St', '', 'Salem', 'OR')], il), undefined);
  assert.equal(at([d('a', 'x', '100 Main St', ''), d('b', 'y', '100 Main St', '62701', 'Spfld', 'IL')], il), 'b');
  assert.equal(at([d('a', '100 Main St - Retail', '', '')], il), 'a');
});

test('a new street does not keep the old ZIP, the same street does', () => {
  const deal = { ...newProperty({ id: 'x' }) };
  Object.assign(deal.info, { address: '1 Old Rd', city: 'Oldtown', state: 'CA', zip: '90000' });
  const zip = (value) => applyReading(deal, { info: [{ key: 'address', value, also: { city: 'Oldtown', state: 'CA', zip: '' } }] }).info.zip;
  assert.equal(zip('9 New St'), '');
  assert.equal(zip('1 Old Rd'), '90000');
});

test('R&M is the maintenance row', () => {
  for (const label of ['R&M', 'R & M', 'R/M', 'Repairs & Maintenance']) {
    const r = table(`Operating Expenses,Annual\nProperty Taxes,12000\n${label},5000\nTotal Expenses,17000`);
    assert.deepEqual(r.expenses.map((e) => [e.key, e.amount]), [['taxes', 12000], ['maintenance', 5000]], label);
  }
});

test('hidden rows and columns of a workbook are not read, empty ones hold their place', async () => {
  // A zip with its parts stored as they are.
  const zip = (parts) => {
    const bytes = [], list = [], enc = (s) => [...new TextEncoder().encode(s)], n = (v, size) => Array.from({ length: size }, (_, i) => (v >>> (8 * i)) & 255);
    for (const [name, text] of Object.entries(parts)) {
      const nm = enc(name), body = enc(text), sizes = [...n(0, 4), ...n(body.length, 4), ...n(body.length, 4), ...n(nm.length, 2), ...n(0, 2)];
      list.push(...n(0x02014b50, 4), ...n(20, 2), ...n(20, 2), ...n(0, 8), ...sizes, ...n(0, 2), ...n(0, 2), ...n(0, 2), ...n(0, 4), ...n(bytes.length, 4), ...nm);
      bytes.push(...n(0x04034b50, 4), ...n(20, 2), ...n(0, 8), ...sizes, ...nm, ...body);
    }
    const count = Object.keys(parts).length;
    return new Uint8Array([...bytes, ...list, ...n(0x06054b50, 4), ...n(0, 4), ...n(count, 2), ...n(count, 2), ...n(list.length, 4), ...n(bytes.length, 4), ...n(0, 2)]);
  };
  const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
  const row = (r, values, more = '') => `<row r="${r}"${more}>${values.map((v, i) => cell('ABCD'[i] + r, v)).join('')}</row>`;
  const sheets = await readWorkbook(zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Roll" sheetId="1" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><cols><col min="3" max="3" hidden="1"/></cols><sheetData>${row(1, ['Tenant', 'SF', 'Notes', 'Monthly Rent'])}${row(2, ['Sample A', 1000, 'x', 2000])}${row(3, ['Gone Co', 2000, 'x', 4000], ' hidden="1"')}${row(5, ['Sample B', 900, 'x', 1500])}</sheetData></worksheet>`,
  }));
  assert.deepEqual(sheets[0].rows, [['Tenant', 'SF', '', 'Monthly Rent'], ['Sample A', '1000', '', '2000'], [], [], ['Sample B', '900', '', '1500']]);
  assert.deepEqual(readDocument([gridPage(sheets[0].rows, 'sheet Roll')]).tenants.map((t) => t.tenant.name), ['Sample A', 'Sample B']);
});

test('a comma before cents, a quote with no other, and a file in UTF-16', async () => {
  const rents = (r) => r.tenants.map((t) => t.tenant.monthlyIncome);
  assert.deepEqual(rents(table('Tenant;SF;Monthly Rent\nAcme;1000;2000,50\nBeta;900;1500,00')), [2000.5, 1500]);
  assert.deepEqual(['1,234,567.5', '$1,234', '12345', '1,23,4', '.5'].map((t) => readNumber(t)?.v ?? null), [1234567.5, 1234, 12345, null, 0.5]);
  const text = 'Tenant\tSF\tMonthly Rent\n"Big Sample\t1000\t2000\n"Alpha, ""A"" Inc."\t900\t1500\nBeta\t800\t1400';
  assert.deepEqual(rents(table(text)), [2000, 1500, 1400]);
  assert.equal(table(text).tenants[1].tenant.name, 'Alpha, "A" Inc.');
  const pages = await readFile(new Blob([new Uint8Array([0xff, 0xfe]), Uint16Array.from([...text].map((c) => c.charCodeAt(0)))]));
  assert.deepEqual(rents(readDocument(pages)), [2000, 1500, 1400]);
});

test('a cost read twice into a deal without its row is one line', () => {
  const deal = { ...newProperty({ id: 'x' }) };
  deal.expenses = deal.expenses.filter((e) => e.key !== 'misc');
  const taken = { expenses: [{ key: 'misc', label: 'Miscellaneous', amount: 12000 }] };
  const twice = applyReading(applyReading(deal, taken), taken);
  assert.deepEqual(twice.expenses.filter((e) => /misc/i.test(e.label)).map((e) => e.amount), [12000]);
});

test('two spaces under one name: what is shown is what is saved', () => {
  const had = { name: 'Alpha', sf: 1000, monthlyIncome: 1500, leaseExpires: '2030-01-31', leaseOptions: '2 x 5', pays: 'share', increase: 0.03 };
  const deal = { ...newProperty({ id: 'x' }), tenants: [had] };
  for (const [sizes, whose] of [[[1000, 500], 0], [[500, 1000], 1], [[700, 500], 0]]) {
    const read = table(`Suite,Tenant,SF,Monthly Rent\n100,Alpha,${sizes[0]},2000\n200,Alpha,${sizes[1]},900`).tenants, shown = keepTerms(deal, read);
    assert.deepEqual(shown.map((t) => t.tenant.leaseExpires === had.leaseExpires), [whose === 0, whose === 1]);
    assert.deepEqual(applyReading(deal, { tenants: shown }).tenants, shown.map((t) => t.tenant));
  }
});

test('a lease that is not net shares nothing', () => {
  const r = table('Tenant,SF,Monthly Rent,Lease Type\nA,1000,2000,Non-NNN\nB,900,1500,NNN\nC,900,1500,Not net');
  assert.deepEqual(r.tenants.map((t) => t.tenant.pays), [undefined, 'share', undefined]);
});

test('costs under a short rent roll are not by its month', () => {
  const roll = 'Tenant,Monthly Rent,SF\nAlpha,2000,1000\nBeta,2000,1000\nTotal,4000,2000\n';
  for (const title of ['\nAnnual Expenses\n', 'Annual Expenses\n', '\nExpenses\n']) {
    assert.deepEqual(table(`${roll}${title}Property Taxes,12000\nInsurance,3000\nUtilities,2400`).expenses.map((e) => e.amount), [12000, 3000, 2400], title);
  }
  assert.deepEqual(table(`${roll}\nMonthly Expenses\nProperty Taxes,1000\nInsurance,250\nUtilities,200`).expenses.map((e) => e.amount), [12000, 3000, 2400]);
});

test('the headings a rent roll may give its lease ends, tenants and options', () => {
  for (const h of ['Lease Exp', 'Exp. Date', 'Lease Exp Date', 'Expires', 'Lease Thru', 'Term Ending', 'Lease Maturity']) {
    assert.equal(table(`Tenant,SF,Monthly Rent,${h}\nAlpha,1000,2000,5/31/2030\nBeta,900,1500,6/30/2031`).tenants[0].tenant.leaseExpires, '2030-05-31', h);
  }
  for (const h of ['Company', 'Business Name', 'DBA', 'Customer']) assert.equal(table(`${h},SF,Monthly Rent\nAlpha,1000,2000\nBeta,900,1500`).tenants[0].tenant.name, 'Alpha', h);
  assert.ok(table('Tenant,SF,Monthly Rent,Remaining Options\nAlpha,1000,2000,2 x 5\nBeta,900,1500,').tenants[0].tenant.leaseOptions);
});

test('a rent the document leaves blank is said, and the deal keeps its own', () => {
  const r = table('Tenant,SF,Monthly Rent\nAlpha,1000,\nBeta,1000,2000');
  assert.match(said(r, /no rent for/).text, /Alpha/);
  const deal = { ...newProperty({ id: 'x' }), tenants: [{ name: 'Alpha', sf: 1000, monthlyIncome: 1800, leaseExpires: '', leaseOptions: '' }] };
  assert.deepEqual(applyReading(deal, r).tenants.map((t) => t.monthlyIncome), [1800, 2000]);
});

test('a name stands for an address only where there is none, and as whole words', () => {
  const at = (name, address) => !!dealAt([{ id: 'a', name, info: { address } }], { info: [{ key: 'address', value: '12 Main St', also: {} }] });
  assert.deepEqual([at('12 Main St', ''), at('12 Main St - Retail', ''), at('12 Main St', '900 Oak Ave'), at('12 Main Stage Plaza', '')], [true, true, false, false]);
});

test('the short names costs go by', () => {
  for (const [label, key] of [['Mgmt. (4%)', 'management'], ['Ins.', 'insurance'], ['Lawn Care', 'landscaping'], ['Waste', 'utilities'], ['G&A', 'misc']]) {
    const r = table(`Operating Expenses,Annual\nReal Estate Taxes,12000\n${label},5000\nTotal Expenses,17000`);
    assert.deepEqual(r.expenses.map((e) => e.key), ['taxes', key], label);
  }
});

test('a table of unit types is not a rent roll', () => {
  for (const [head, a, b] of [['Units,Unit Type,Avg SF,Current Rent', '10,1BR/1BA,600,$1500', '6,2BR/1BA,900,$1900'], ['Unit Type,Units,SF,Monthly Rent', '1BR/1BA,10,600,$1500', '2BR/1BA,6,900,$1900'], ['Units,Bed/Bath,SF,Rent', '10,1/1,600,$1500', '6,2/1,900,$1900']]) {
    const r = table(`${head}\n${a}\n${b}`);
    assert.deepEqual([r.tenants, /kinds of unit/.test((said(r, /kinds of unit/) || {}).text)], [[], true], head);
  }
  assert.equal(table('Unit,Type,SF,Monthly Rent\n101,1BR/1BA,600,1500\n102,2BR/1BA,900,1900').tenants.length, 2);
});

test('rents with no period can be taken either way', () => {
  const r = table('Tenant,SF,Rent\nA Co,20000,100000\nB Co,10000,50000');
  assert.equal(r.assumed, 'mo');
  assert.deepEqual(rentsBy(r, 'yr').map((t) => t.tenant.monthlyIncome), [8333.33, 4166.67]);
  assert.deepEqual(rentsBy(r, 'mo'), r.tenants);
  const sure = table('Tenant,SF,Monthly Rent\nA Co,20000,8000\nB Co,10000,5000');
  assert.deepEqual([sure.assumed, rentsBy(sure, 'yr')], ['', sure.tenants]);
});

test('waste is not management, and payroll tax is not property tax', () => {
  const r = table('Operating Expenses,Annual\nProperty Taxes,10000\nPayroll Taxes,1000\nTrash / Waste Management,2400\nManagement,6000\nTotal Annual Operating Expenses,19400');
  assert.deepEqual(r.expenses.map((e) => [e.key, e.amount]), [['taxes', 10000], ['', 1000], ['utilities', 2400], ['management', 6000]]);
  assert.equal(said(r, /expenses read/).ok, true);
});

test('a dash or N/A leaves the deal\u2019s lease terms, None under options does not', () => {
  const had = { name: 'Alpha', sf: 1000, monthlyIncome: 1500, leaseExpires: '2031-01-31', leaseOptions: '2 x 5 years', pays: 'share', billCap: 5 };
  const deal = { ...newProperty({ id: 'x' }), tenants: [had] };
  const row = (end, options, pays) => applyReading(deal, table(`Tenant,SF,Monthly Rent,Lease End,Options,Recovery\nAlpha,1000,1500,${end},${options},${pays}\nBeta,900,1500,12/31/2028,1 x 5,NNN`)).tenants[0];
  for (const nothing of ['-', 'N/A', 'n/a', 'TBD', '']) assert.deepEqual(row(nothing, nothing, nothing), had, nothing);
  assert.equal(row('-', 'None', '-').leaseOptions, '');
  assert.equal(row('MTM', '-', 'Gross').leaseExpires, '');
  assert.equal('pays' in row('-', '-', 'Gross'), false);
});

test('a CSV in Windows letters, and one that starts with PK', async () => {
  const names = async (text) => readDocument(await readFile(new Blob([Uint8Array.from([...text].map((c) => c.charCodeAt(0)))]))).tenants.map((t) => t.tenant.name);
  assert.deepEqual(await names('Tenant,SF,Monthly Rent\nCaf\u00e9 R\u00edo,1000,2000\nBeta,900,1500'), ['Caf\u00e9 R\u00edo', 'Beta']);
  assert.deepEqual(await names('PKG Tenant,SF,Monthly Rent\nAlpha,1000,2000\nBeta,900,1500'), ['Alpha', 'Beta']);
});

test('what a tax is worked out from is not a cost, and costs by those names still are', () => {
  const costs = (rows) => table(`Item,Amount\n${rows}\nInsurance,3000\nUtilities,2000\nRepairs,1000`).expenses.map((e) => [e.key, e.amount]);
  const rest = [['insurance', 3000], ['utilities', 2000], ['maintenance', 1000]];
  for (const row of ['Tax Year,2025', 'Taxable Value,2500000', 'Tax ID,123456789', 'Assessed Value,900000', 'Property Tax Rate,12', 'Tax Assessment,900000']) assert.deepEqual(costs(row), rest, row);
  assert.deepEqual(costs('Tax Year,2025\nReal Estate Taxes,12000'), [['taxes', 12000], ...rest]);
  for (const row of ['Taxes & Assessments,12000', 'Property Tax,12000', 'RE Taxes (tax year 2025),12000']) assert.deepEqual(costs(row), [['taxes', 12000], ...rest], row);
});

test('a month is a month by its whole word', () => {
  for (const t of ['Marina 2030', 'Market 2025', 'Mayor 2030', 'Decor 25']) assert.equal(readDate(t), '', t);
  assert.equal(readDate('Sept. 2030'), '2030-09-30');
  assert.equal(readDate('March 5, 2030'), '2030-03-05');
  assert.equal(readDate('01-Jan-2025'), '2025-01-01');
});

test('a parking fee among the charges is not the property\u2019s parking', () => {
  const read = table('Unit,Resident,SF,Charge,Amount,Lease End\n1,John,600,rent,1400,3/31/2027\n,,,parking,50,\n2,Jane,600,rent,1500,4/30/2027');
  assert.equal(read.info.some((i) => i.key === 'parking'), false);
});

test('a note that holds for one period only says which', () => {
  const read = table('Tenant,SF,Rent,Lease End\nAlpha,1000,2000,1/31/2030\nBeta,2000,4000,1/31/2031\nTotal,3000,6000,');
  assert.equal(read.assumed, 'mo');
  assert.deepEqual(read.notes.filter((n) => n.as === 'mo').map((n) => n.ok).sort(), [false, true]);
});

test('an upside-down page is turned upright, whichever way its angle is written', () => {
  for (const angle of [180, -180]) {
    const page = piecesPage([{ x: 200, y: 100, w: 40, h: 10, angle, text: 'Tenant' }, { x: 100, y: 100, w: 20, h: 10, angle, text: 'SF' }], 'page 1');
    assert.deepEqual(page.lines.map((l) => l.cells.map((c) => c.text)), [['Tenant', 'SF']]);
  }
});

test('a lease end that cannot be read leaves the deal\u2019s own, and is said', () => {
  const had = { name: 'Alpha', sf: 1000, monthlyIncome: 1500, leaseExpires: '2030-06-30', leaseOptions: '' };
  const deal = { ...newProperty({ id: 'x' }), tenants: [had] };
  const read = (end) => table(`Tenant,SF,Monthly Rent,Expires\nAlpha,1000,1500,${end}\nBeta,900,1500,12/31/2028`);
  const kept = (end) => applyReading(deal, read(end)).tenants[0].leaseExpires;
  for (const end of ['2030', 'Upon notice', 'see lease']) {
    assert.equal(kept(end), '2030-06-30', end);
    assert.ok(read(end).notes.some((n) => n.text === 'The lease end given for Alpha is not a date.'), end);
  }
  for (const end of ['MTM', 'Month-to-Month', 'Holdover', 'Tenancy at will', 'Year to Year']) assert.equal(kept(end), '', end);
  assert.equal(kept('30.06.2031'), '2031-06-30');
  assert.equal(kept('6/30/2031'), '2031-06-30');
});

test('a column with no heading beside the figures is not part of them', () => {
  const rents = (text) => table(text).tenants.map((t) => [t.tenant.name, t.tenant.sf, t.tenant.monthlyIncome, t.tenant.leaseExpires]);
  const plain = [['Alpha', 1000, 2000, ''], ['Beta', 900, 1500, '']];
  assert.deepEqual(rents('Tenant,SF,Monthly Rent\nAlpha,1000,2000,new roof\nBeta,900,1500'), plain);
  assert.deepEqual(rents('Tenant,SF,Monthly Rent,\nAlpha,1000,2000,"$24,000"\nBeta,900,1500,"$18,000"'), plain);
  assert.deepEqual(rents('Tenant,SF,,Monthly Rent\nAlpha,1000,ground floor,2000\nBeta,900,,1500'), plain);
  // No rent of its own: the year's beside it is not the month's.
  assert.deepEqual(rents('Tenant,SF,Monthly Rent,\nAlpha,1000,2000,24000\nBeta,900,,18000').map((t) => t[2]), [2000, 0]);
  assert.deepEqual(rents('Tenant,SF,Monthly Rent,Lease End,\nAlpha,1000,2000,1/31/2030,called 3/1/2026\nBeta,900,1500,1/31/2031,').map((t) => t[3]), ['2030-01-31', '2031-01-31']);
  // The heading over the "$", the figures beside it.
  assert.deepEqual(rents('Tenant,SF,Monthly Rent,,Lease End\nAlpha,1000,$,2000,\nBeta,900,$,1500,'), plain);
});

test('a month and a day are not a month and its year', () => {
  for (const t of ['December 15', 'Mar 31', 'Jun 30', 'through May 31']) assert.equal(readDate(t), '', t);
  for (const [t, want] of [['Dec-31', '2031-12-31'], ['Dec \u201931', '2031-12-31'], ["Jun '30", '2030-06-30'], ['December 15, 2030', '2030-12-15'], ['Jun 2030', '2030-06-30']]) assert.equal(readDate(t), want, t);
});

test('the parts of a cost are not added to it again', () => {
  const costs = (rows) => table(`Item,Amount\n${rows.replaceAll(';', '\n')}`).expenses.map((e) => [e.key || e.label, e.amount]);
  const right = [['taxes', 12000], ['utilities', 5000], ['insurance', 3000]];
  assert.deepEqual(costs('Taxes,12000;Utilities,5000;Water,2000;Electric,3000;Insurance,3000;Total Expenses,20000'), right);
  assert.deepEqual(costs('Taxes,12000;Water,2000;Electric,3000;Utilities,5000;Insurance,3000'), right);
  assert.deepEqual(costs('Taxes,12000;Utilities,5000;Water,2000;Hot tub,3000;Insurance,3000;Total Expenses,20000'), right);
  // Round figures that only happen to add up stay, by the document's total or by their names.
  const all = [['taxes', 5000], ['insurance', 3000], ['utilities', 2000]];
  assert.deepEqual(costs('Taxes,5000;Insurance,3000;Utilities,2000;Total Expenses,10000'), all);
  assert.deepEqual(costs('Taxes,5000;Insurance,3000;Utilities,2000'), all);
  assert.deepEqual(costs('Taxes,5000;Water,1000;Electric,2000;Insurance,900'), [['taxes', 5000], ['utilities', 3000], ['insurance', 900]]);
});

test('a name on a sheet that starts with a number keeps it', () => {
  assert.deepEqual(table('Suite,Tenant,SF,Monthly Rent\n,24 Hour Fitness,900,1500\n101,99 Cents Only,900,1500\n,3 Amigos,900,1500').tenants.map((t) => t.tenant.name), ['24 Hour Fitness', '99 Cents Only', '3 Amigos']);
});

test('the other period works from the figure itself, not from its rounding', () => {
  const read = table('Tenant,SF,Rent\nAlpha,2000,15000\nBeta,1000,7000');
  assert.equal(read.assumed, 'yr');
  assert.deepEqual(rentsBy(read, 'mo').map((t) => t.tenant.monthlyIncome), [15000, 7000]);
});

test('a Total column beside the rent loses no tenant, and is not the rent', () => {
  const rents = (text) => table(text).tenants.map((t) => [t.tenant.name, t.tenant.monthlyIncome]);
  const want = [['Alpha', 2000], ['Beta', 1500], ['Gamma', 1400]];
  for (const text of [
    'Tenant,SF,Base Rent,CAM,Total\nAlpha,1000,2000,200,2200\nBeta,900,1500,180,1680\nGamma,800,1400,100,1500',
    'Suite,Tenant,Monthly Rent,Total\n1,Alpha,2000,2200\n2,Beta,1500,1680\n3,Gamma,1400,1500',
    'Tenant,SF,Lease End,Monthly Rent,Total\nAlpha,1000,1/31/2030,2000,2200\nBeta,900,1/31/2030,1500,1680\nGamma,800,1/31/2030,1400,1500',
    'Unit,Tenant,SF,Base Rent,Total\n1,Alpha,1000,2000,2200\n2,Beta,900,1500,1680\n3,Gamma,800,1400,1500',
  ]) assert.deepEqual(rents(text), want, text);
  // No heading it knows for the rent: nothing is read, not all but the first.
  assert.deepEqual(rents('Tenant,SF,Zzz\nAlpha,1000,2000\nBeta,900,1500\nGamma,800,1400'), []);
});

test('a minus or a bracket after the $ is a negative', () => {
  for (const [t, v] of [['$-1000', -1000], ['$(500)', -500], ['$ (12,000)', -12000], ['$ (12,000 )', -12000], ['($500)', -500], ['-$5', -5], ['(500)', -500], ['$ 1,000', 1000]]) assert.equal(readNumber(t)?.v, v, t);
  const read = table('Expense,Annual\nTaxes,"$ (12,000)"\nInsurance,"$ (3,000)"\nUtilities,$-1000\nTotal Expenses,"$ (16,000)"');
  assert.deepEqual(read.expenses.map((e) => [e.key, e.amount]), [['taxes', 12000], ['insurance', 3000], ['utilities', 1000]]);
});

test('a repair is upkeep whatever is repaired, and a camera is not CAM', () => {
  const key = (label) => table(`Item,Amount\nTaxes,12000\nInsurance,3000\nLandscaping,900\n${label},700`).expenses[3]?.key;
  for (const [label, want] of [['Electrical Repairs', 'maintenance'], ['Water Heater Repair', 'maintenance'], ['Power Washing', 'cleaning'], ['Electricity', 'utilities'], ['Water & Sewer', 'utilities'],
    ['Camera Monitoring', ''], ['Pest Management', ''], ['CAM', 'cam'], ['CAM Charges', 'cam']]) assert.equal(key(label), want, label);
});

test('a CSV whose lines end the old Mac way', () => {
  assert.deepEqual(table('Tenant,SF,Monthly Rent\rAlpha,1000,2000\rBeta,900,1500\r').tenants.map((t) => t.tenant.name), ['Alpha', 'Beta']);
});

test('an expense list loses no line', () => {
  const costs = (text) => table(text).expenses.map((e) => [e.key || e.label, e.amount]);
  // "Permits" is not "per unit"; what follows it counts too.
  assert.deepEqual(costs('Item,Amount\nInsurance,3000\nLandscaping,900\nUtilities,800\nPermits,200\nPest Control,300\nLand Lease,400'),
    [['insurance', 3000], ['landscaping', 900], ['utilities', 800], ['Permits', 200], ['Pest Control', 300], ['Land Lease', 400]]);
  // A short list, and one of utilities alone.
  assert.deepEqual(costs('Item,Amount\nTaxes,12000\nInsurance,3000\nSnow Removal,700'), [['taxes', 12000], ['insurance', 3000], ['Snow Removal', 700]]);
  assert.deepEqual(costs('Item,Amount\nWater,1000\nGas,2000\nElectric,4000'), [['utilities', 7000]]);
  // A column of remarks between the label and its figure.
  assert.deepEqual(costs('Item,Vendor,Annual\nTaxes,County,12000\nInsurance,Acme Mutual,3000\nUtilities,Water Works,900\nTotal Expenses,,15900'), [['taxes', 12000], ['insurance', 3000], ['utilities', 900]]);
  // Written as negatives, beside a column that is not.
  assert.deepEqual(costs('Item,2025 Actual,2024 Actual\nTaxes,(12000),11000\nInsurance,(3000),2900\nUtilities,(900),800'), [['taxes', 12000], ['insurance', 3000], ['utilities', 900]]);
});

test('a rent roll with no total ends at the next table on its sheet', () => {
  const roll = 'Suite,Tenant,SF,Monthly Rent,Lease End\n1,Alpha,1000,2000,1/31/2030\n2,Beta,900,1500,1/31/2031\n';
  for (const next of ['\nItem,% of Income,Amount\nGas,5.8%,17503\nTaxes,4.9%,14750\nInsurance,0.3%,755', '\nTaxes,12000\nInsurance,3000\nUtilities,900']) {
    const read = table(roll + next);
    assert.deepEqual(read.tenants.map((t) => t.tenant.name), ['Alpha', 'Beta'], next);
    assert.equal(read.expenses.length, 3, next);
  }
  // An empty row within the roll does not end it.
  assert.deepEqual(table(`${roll}\n3,Gamma,800,1400,MTM\n4,Vacant,700,,\n\n5,Delta,600,1300,`).tenants.map((t) => t.tenant.name), ['Alpha', 'Beta', 'Gamma', 'Vacant (Unit 4)', 'Delta']);
});

test('rows after an empty one, and empty space with no size or rent, are read', () => {
  const read = table('Tenant,Rent,Lease End\nAlpha,4000,1/31/2030\nVacant,,\n\nGas & Go,4869,1/28/2032\nClean Water Co,3225,MTM\nTax Pros,4748,5/28/2032');
  assert.deepEqual(read.tenants.map((t) => [t.tenant.name, t.tenant.monthlyIncome]), [['Alpha', 4000], ['Vacant', 0], ['Gas & Go', 4869], ['Clean Water Co', 3225], ['Tax Pros', 4748]]);
});

test('one tenant whose rent steps up pays the rent of today\u2019s period', () => {
  const read = (rows, day = '2026-12-28') => readDocument([gridPage(parseDelimited(`Tenant,Acme\nLease Expiration,12/31/2033\n\nRent Period,Annual Rent,Monthly Rent\n${rows}`), 'x')], new Date(day));
  const steps = '1/1/2019 - 12/31/2023,"$100,000","$8,333"\n1/1/2024 - 12/31/2028,"$110,000","$9,167"\n1/1/2029 - 12/31/2033,"$121,000","$10,083"';
  const rent = (...a) => read(...a).tenants[0].tenant.monthlyIncome;
  assert.equal(rent(steps), 9166.67);
  assert.equal(rent(steps, '2018-05-01'), 8333.33);
  assert.equal(rent(steps, '2031-05-01'), 10083.33);
  assert.equal(rent(steps, '2035-05-01'), 10083.33);
  assert.equal(rent('1/1/2019,"$100,000","$8,333"\n1/1/2024,"$110,000","$9,167"\n1/1/2029,"$121,000","$10,083"'), 9166.67);   // each from its date
  assert.equal(rent('Through 12/31/2023,"$100,000","$8,333"\nThrough 12/31/2028,"$110,000","$9,167"\nThrough 12/31/2033,"$121,000","$10,083"'), 9166.67);
  assert.ok(read(steps).notes.some((n) => n.ok && /for today/.test(n.text)));
  const years = read('Year 1,"$100,000","$8,333"\nYear 2,"$110,000","$9,167"');
  assert.equal(years.tenants[0].tenant.monthlyIncome, 8333.33);
  assert.ok(years.notes.some((n) => !n.ok && /The first one is used/.test(n.text)));
});

test('a hoped-for or average rent is not the one tenant\u2019s', () => {
  const rent = (text) => table(text).tenants.map((t) => t.tenant.monthlyIncome);
  for (const label of ['Pro Forma Annual Rent', 'Projected Annual Rent', 'Market Annual Rent']) assert.deepEqual(rent(`Tenant,Sample Pharmacy\n${label},"$200,000"\nAnnual Rent,"$120,000"\nLease Expiration,12/31/2031`), [10000], label);
  assert.deepEqual(rent('Lease Type,Gross\nAverage Monthly Rent,"$1,500"\nUnits,24'), []);
  assert.deepEqual(rent('Lease Type,Gross\nMonthly Rent,"$1,500"\nUnits,24'), []);
});

test('sizes and rents with more words after them, and months in short', () => {
  const rows = (text) => table(text).tenants.map((t) => [t.tenant.sf, t.tenant.monthlyIncome, t.tenant.pays]);
  for (const sf of ['RSF', 'NRSF', 'USF', 'GSF', 'SF', 'sq. ft.']) assert.deepEqual(rows(`Tenant,Size,Monthly Rent\nAlpha,"1,000 ${sf}",2000\nBeta,900 ${sf},1500`), [[1000, 2000, undefined], [900, 1500, undefined]], sf);
  assert.deepEqual(rows('Tenant,SF,Monthly Rent\nAlpha,1000,"$2,000 NNN"\nBeta,900,"$1,500 Gross"'), [[1000, 2000, 'share'], [900, 1500, undefined]]);
  assert.deepEqual(rows('Tenant,SF,Rent/SF\nAlpha,1000,$24.00/SF NNN\nBeta,900,$20.00 NNN'), [[1000, 2000, 'share'], [900, 1500, 'share']]);
  for (const head of ['Per Mo', 'Cost/Mo.', 'Mthly', 'Monthly', 'Per Month']) assert.deepEqual(table(`Expense,${head}\nProperty Taxes,1000\nInsurance,250\nTotal,1250`).expenses.map((e) => e.amount), [12000, 3000], head);
});

test('a tenant is not taken for the start of the costs, and a list of units alone is read', () => {
  for (const name of ['Notations Music', 'Gross Income Tax Services']) assert.deepEqual(table(`Tenant,SF,Monthly Rent\nAcme,1000,2000\n${name},900,1500\nBeta,800,1200\nTotal,2700,4700`).tenants.map((t) => t.tenant.name), ['Acme', name, 'Beta']);
  assert.deepEqual(table('Unit #,Unit Type,Current Rent,Pro Forma Rent\n1,2BR/1BA,1400,1700\n2,1BR/1BA,1200,1500\n3,2BR/1BA,1450,1700').tenants.map((t) => [t.tenant.name, t.tenant.monthlyIncome]), [['Unit 1', 1400], ['Unit 2', 1200], ['Unit 3', 1450]]);
});

test('one address spelled two ways is one deal', () => {
  const deal = (address) => ({ ...newProperty({ id: 'x' }), info: { ...newProperty({ id: 'x' }).info, address, city: 'Yuba City', state: 'CA', zip: '95991' } });
  const at = (value) => ({ info: [{ key: 'address', value, also: { city: 'Yuba City', state: 'CA', zip: '95991' } }] });
  for (const [a, b] of [['12 Oak St', '12 Oak Street'], ['12 N. Oak Ave.', '12 North Oak Avenue']]) { assert.ok(dealAt([deal(a)], at(b)), a); assert.ok(dealAt([deal(b)], at(a)), b); }
  assert.equal(dealAt([deal('12 Oak St')], at('12 Oak Avenue')), null);
});

test('one date, however it is written', () => {
  for (const t of ['12/31/2030', '12/31/30', '12-31-2030', '12.31.2030', '31.12.2030', '2030-12-31', '2030/12/31', 'Dec 31, 2030', 'Dec 31,2030', 'December 31 2030', 'Dec. 31, 2030', 'Dec-31-2030', 'Dec-31-30', '31-Dec-2030', '31-Dec-30', '31 December 2030',
    '31st December, 2030', 'December 31st, 2030', 'Dec 2030', 'Dec-2030', 'Dec, 2030', 'Dec-30', "Dec '30", '12/2030', 'Expires 12/31/2030', '1/1/2026 - 12/31/2030', 'January 1, 2026 to December 31, 2030']) assert.equal(readDate(t), '2030-12-31', t);
  assert.equal(readDate('1/31/99'), '1999-01-31');
  assert.equal(readDate('Jun-15-2028'), '2028-06-15');
});

test('a tenant with neither size nor rent stays, whatever its name, and is named in a note', () => {
  const read = table('Tenant,SF,Monthly Rent,Lease End\nAlpha,1000,2000,\nTotal Fitness,,,1/31/2030\nDelta,900,1500,\nEcho,950,1600,');
  assert.deepEqual(read.tenants.map((t) => [t.tenant.name, t.tenant.monthlyIncome]), [['Alpha', 2000], ['Total Fitness', 0], ['Delta', 1500], ['Echo', 1600]]);
  assert.ok(read.notes.some((n) => /gives no rent for Total Fitness/.test(n.text)));
  assert.deepEqual(table('Tenant,SF,Monthly Rent\nAlpha,1000,2000\nTotal Fitness,,\nDelta,900,1500').tenants.map((t) => t.tenant.name), ['Alpha', 'Delta']);
});

test('rents that each say their own period leave nothing to ask', () => {
  const read = table('Tenant,SF,Rent\nAlpha,1000,"$2,000/mo"\nBeta,900,"$1,500/mo"\nGamma,800,"$18,000/yr"');
  assert.deepEqual(read.tenants.map((t) => t.tenant.monthlyIncome), [2000, 1500, 1500]);
  assert.equal(read.assumed, '');
});

test('an apartment roll: names not codes, empty units, and how many are rented', () => {
  const names = (text) => table(text).tenants.map((t) => t.tenant.name);
  const rows = ['101\t750\tt0001234\tJohn Doe\t1400\t12/31/2026', '102\t750\tt0001235\tJane Roe\t1450\t11/30/2026'].join('\n');
  assert.deepEqual(names(`Unit\tSq Ft\tResident\tName\tActual Rent\tLease Expiration\n${rows}`), ['John Doe', 'Jane Roe']);
  assert.deepEqual(names('Unit,Resident,SF,Rent\n101,John Doe,750,1400\n102,Jane Roe,750,1450'), ['John Doe', 'Jane Roe']);
  const read = table('Unit,SF,Rent\n1,600,1500\n2,600,1500\n3,600,0');
  assert.deepEqual(read.tenants.map((t) => t.empty), [false, false, true]);
  const base = newProperty({ id: 'x' }), deal = (units) => ({ ...base, info: { ...base.info, units, unitsRented: units } });
  assert.equal(applyReading(deal(3), read).info.unitsRented, 2);
  assert.equal(applyReading(deal(10), read).info.unitsRented, 10);   // not all of them: nothing is known
});

test('only the tax on the property is property tax', () => {
  const costs = table('Item,Amount\nReal Estate Taxes,12000\nBusiness License Tax,300\nInsurance,3000\nTax Return Fee,500\nTotal Expenses,15800').expenses.map((e) => [e.key || e.label, e.amount]);
  assert.deepEqual(costs, [['taxes', 12000], ['Business License Tax', 300], ['insurance', 3000], ['Tax Return Fee', 500]]);
  for (const label of ['Taxes', 'RE Taxes', 'Property Tax', 'County Taxes', 'School Tax', 'Current Taxes', 'Taxes (2025)', 'Personal Property Tax', 'Reassessed Taxes']) assert.equal(table(`Item,Amount\n${label},12000\nInsurance,3000\nUtilities,900`).expenses[0].key, 'taxes', label);
});

test('a cost that says its own period is taken by it', () => {
  const amounts = (text) => table(text).expenses.map((e) => e.amount);
  assert.deepEqual(amounts('Item,Amount\nMonthly Property Taxes,1000\nInsurance per month,200\nUtilities (monthly),50\nQuarterly Landscaping,300\nHOA,400'), [12000, 2400, 600, 1200, 400]);
  assert.deepEqual(amounts('Item,Annual\nMonthly Property Taxes,12000\nInsurance,2400\nUtilities,600'), [12000, 2400, 600]);
});

test('an empty space by any of its names is empty, with a rent hoped for or not', () => {
  const read = (name, rent) => table(`Tenant,SF,Monthly Rent\nAlpha,1000,2000\n${name},800,${rent}\nBeta,900,1500`).tenants[1];
  for (const name of ['Space Available', 'Suite Available', 'Retail Space Available', 'Suite 200 - Available', 'Unit 3 (Available)', 'Now Leasing', 'Space For Lease', 'For Rent', 'To Let', 'Available Space', 'Vacant', 'Unoccupied']) for (const rent of ['1500', '', '-']) assert.equal(read(name, rent).empty, true, `${name} ${rent}`);
  for (const name of ['Available Light Photography', 'The Vacant Lot Cafe', 'Empty Nest Gifts', 'Leasing Solutions Inc', 'First Available Staffing']) assert.equal(read(name, 1500).empty, false, name);
});

test('a roll in groups is read to its end', () => {
  const sizes = (text) => { const r = table(text); return [r.tenants.map((t) => t.tenant.sf), r.info.find((i) => i.key === 'rentableSF')?.value]; };
  const a = 'Suite,Tenant,SF,Monthly Rent\n1,Alpha,1000,2000\n2,Beta,900,1500\n';
  for (const [one, two] of [['Total Floor 1', 'Total Floor 2'], ['Total Building A', 'Total Building B'], ['Subtotal', 'Subtotal'], ['Total', 'Total'], ['Floor 1 Total', 'Floor 2 Total'], ['Sub-Total Floor 1', 'Sub-Total Floor 2'], ['Elm Street Total', 'Oak Street Total']]) assert.deepEqual(sizes(`${a}${one},,1900,3500\n3,Gamma,800,1400\n4,Delta,700,1300\n${two},,1500,2700\nTotal,,3400,6200`), [[1000, 900, 800, 700], 3400], one);
  assert.deepEqual(sizes(`${a}Total Occupied,,1900,3500\n3,Vacant,700,\n4,Vacant,500,\nTotal,,3100,3500`), [[1000, 900, 700, 500], 3100]);
  // What follows the roll's own total is not more of it.
  assert.deepEqual(sizes(`${a}Total,,1900,3500\nTaxes,County,12000,1000\nInsurance,Acme,3000,250\nTotal Expenses,,15000,1250`)[0], [1000, 900]);
});

test('only a title makes a page one of other buildings\u2019 sales', () => {
  const rows = '1/1/2030\nBeta,900,1500,1/1/2031';
  for (const name of ['Valley Auto Sales Company', 'Current Company', 'Comparable Company']) assert.equal(table(`Tenant,SF,Monthly Rent,Lease End\n${name},1000,2000,${rows}`).tenants.length, 2, name);
  assert.equal(table(`In-place rents are well below those of comparable centers\nTenant,SF,Monthly Rent,Lease End\nAlpha,1000,2000,${rows}`).tenants.length, 2);
  for (const title of ['Sales Comparables', 'Rent Comps', 'COMPARABLE SALES', 'L E A S E  C O M P A R A B L E S', 'Market Survey']) assert.equal(table(`${title}\nTenant,SF,Monthly Rent,Lease End\nAlpha,1000,2000,${rows}`).tenants.length, 0, title);
});

test('taxes and insurance as one figure take the place of the deal\u2019s two', () => {
  const read = table('Item,Amount\nTaxes & Insurance,15000\nRepairs,3000\nCapital Reserves,1000\nTotal Expenses,19000');
  assert.deepEqual(read.expenses.map((e) => [e.key || e.label, e.amount]), [['Taxes & Insurance', 15000], ['maintenance', 3000], ['Capital Reserves', 1000]]);
  const on = (p) => p.expenses.filter((e) => e.included && e.amount).map((e) => [e.label, e.amount]);
  const once = applyReading(newProperty({ id: 'x' }), { ...read, info: [{ key: 'askingPrice', value: 2000000 }] });
  assert.deepEqual(on(once), [['Maintenance', 3000], ['Taxes & Insurance', 15000], ['Capital Reserves', 1000]]);
  assert.deepEqual(on(applyReading(once, read)), on(once));
  // A later document that gives them apart turns the one figure off.
  const later = applyReading(once, table('Item,Amount\nTaxes,12000\nInsurance,4000\nRepairs,3000'));
  assert.deepEqual(on(later), [['Insurance', 4000], ['Property taxes', 12000], ['Maintenance', 3000], ['Capital Reserves', 1000]]);
});

test('lines that only happen to add up stay, and parts left out are named', () => {
  const read = (rows) => { const r = table(`Operating Expenses,Amount\n${rows}`); return [r.expenses.map((e) => e.amount), r.notes.filter((n) => /Left out/.test(n.text)).map((n) => n.text)]; };
  assert.deepEqual(read('Property Taxes,12000\nElectric,5000\nWater,3000\nSewer,2000\nInsurance,4000'), [[12000, 10000, 4000], []]);
  assert.deepEqual(read('Property Taxes,12000\nUtilities,5000\nWater,3000\nSewer,2000\nInsurance,4000'), [[12000, 5000, 4000], ['Left out as parts of another line, which they add up to: Water, Sewer.']]);
});

test('a column for each month adds up to a year', () => {
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const read = (heads, extra = '', add = () => '') => table([`Expenses,${heads.join()}${extra}`, ...[['Property Taxes', 1000], ['Insurance', 300], ['Utilities', 100]].map(([l, v]) => `${l},${heads.map(() => v).join()}${add(v)}`)].join('\n'));
  const amounts = (r) => r.expenses.map((e) => e.amount);
  assert.deepEqual(amounts(read(names.map((m) => `${m} 2026`))), [12000, 3600, 1200]);
  assert.deepEqual(amounts(read(names)), [12000, 3600, 1200]);
  assert.deepEqual(amounts(read(names.map((m, i) => `${i + 1}/2026`))), [12000, 3600, 1200]);
  assert.deepEqual(amounts(read(names, ',Total', (v) => `,${v * 12}`)), [12000, 3600, 1200]);
  const six = read(names.slice(0, 6));
  assert.deepEqual(amounts(six), [12000, 3600, 1200]);
  assert.ok(six.notes.some((n) => !n.ok && /for 6 months/.test(n.text)));
  assert.ok(read(['Dec 2025']).notes.some((n) => !n.ok && /single month/.test(n.text)));
  assert.deepEqual(amounts(read(['2025'])), [1000, 300, 100]);
});

test('one of taxes and insurance alone does not undo the deal\u2019s figure for both', () => {
  const both = applyReading(newProperty({ id: 'x' }), { expenses: [{ key: '', label: 'Taxes & Insurance', amount: 15000, covers: ['taxes', 'insurance'] }] });
  const one = [{ key: 'insurance', label: 'Insurance', amount: 3000 }], next = applyReading(both, { expenses: one });
  assert.deepEqual(next.expenses.filter((e) => e.included && e.amount).map((e) => [e.label, e.amount]), [['Taxes & Insurance', 15000]]);
  assert.equal(next.expenses.find((e) => e.key === 'insurance').amount, 3000);
  assert.deepEqual(coveredBy(both, one), one);
  assert.deepEqual(coveredBy(newProperty({ id: 'y' }), one), []);
});

test('month to month since a date, a new city, and figures the European way', () => {
  assert.deepEqual(table('Tenant,SF,Monthly Rent,Lease End\nAlpha,1000,2000,MTM since 1/1/2020\nBeta,900,1500,1/31/2030').tenants.map((t) => t.tenant.leaseExpires), ['', '2030-01-31']);
  const base = newProperty({ id: 'x' }), deal = { ...base, info: { ...base.info, address: '100 Main St', city: 'Reno', state: 'NV', zip: '89501' } };
  const zip = (city) => applyReading(deal, { info: [{ key: 'address', value: '100 Main St', also: { city, state: 'NV', zip: '' } }] }).info.zip;
  assert.equal(zip('Sparks'), '');
  assert.equal(zip('Reno'), '89501');
  assert.deepEqual(table('Tenant;SF;Monthly Rent\nAlpha;1.000;2.000,50\nBeta;900;1.500,00').tenants.map((t) => [t.tenant.sf, t.tenant.monthlyIncome]), [[1000, 2000.5], [900, 1500]]);
});

test('a lease type or a status in the first column ends nothing', () => {
  const names = (text) => table(text).tenants.map((t) => t.tenant.name);
  assert.deepEqual(names('Lease Type,Tenant,SF,Monthly Rent\nNNN,Alpha,1000,2000\nNNN,Delta,900,1500\nGross,Beta,800,1400\nNNN,Gamma,700,1300\nTotal,,3400,6200'), ['Alpha', 'Delta', 'Beta', 'Gamma']);
  assert.deepEqual(names('Status,Unit,Tenant,SF,Monthly Rent\nOccupied,1,Alpha,1000,2000\nOccupied,2,Beta,900,1500\nOccupied,3,Gamma,800,1400'), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(names('Status,Tenant,SF,Monthly Rent\nCurrent,Alpha,1000,2000\nCurrent,Beta,900,1500\nLeased,Gamma,800,1400'), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(names('Status,Unit,SF,Monthly Rent\nOccupied,1,1000,2000\nOccupied,2,900,1500\nVacant,3,800,\nOccupied,4,700,1300\nTotal,,3400,4800'), ['Unit 1', 'Unit 2', 'Vacant (Unit 3)', 'Unit 4']);
});

test('first and last names, and a date the way a workbook may store it', () => {
  assert.deepEqual(table('Unit,First Name,Last Name,Rent,SF\n1,John,Smith,1500,600\n2,Jane,Roe,1450,600').tenants.map((t) => t.tenant.name), ['John Smith', 'Jane Roe']);
  assert.equal(readDate('2030-06-30T00:00:00'), '2030-06-30');
});

test('one figure for taxes and insurance replaces another spelled otherwise', () => {
  const combined = (label, amount) => ({ expenses: [{ key: '', label, amount, covers: ['taxes', 'insurance'] }] });
  const next = applyReading(applyReading(newProperty({ id: 'x' }), combined('Taxes and insurance', 20000)), combined('Taxes & Insurance', 21000));
  assert.deepEqual(next.expenses.filter((e) => e.included && e.amount).map((e) => e.amount), [21000]);
});

test('a broken workbook is given up on quickly', () => {
  const started = performance.now();
  assert.deepEqual(shownAs('<cellXfs>'.repeat(200000)), []);
  assert.deepEqual(shownAs('<numFmt '.repeat(200000)), []);
  assert.ok(performance.now() - started < 2000);
  assert.deepEqual(shownAs('<numFmts><numFmt numFmtId="164" formatCode="[>100]0.0%"/></numFmts><cellXfs><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs>'), ['percent', 'date']);
});

test('expenses for part of a year are worked out to a whole one, and it says so', () => {
  const costs = [['Real Estate Taxes', 600], ['Insurance', 300], ['Utilities', 300]];
  const read = (heads, f, titles = []) => {
    const got = readDocument([gridPage([...titles.map((t) => [t]), ['Item', ...heads], ...costs.map(([l, v]) => [l, ...f(v).map(String)]), ['Total Expenses', ...f(1200).map(String)]], 'x')], new Date('2026-12-28'));
    return [got.expenses.reduce((s, e) => s + e.amount, 0), got.notes.filter((n) => !n.ok && !/^No tenants/.test(n.text)).map((n) => n.text).join(' ')];
  };
  const one = (v) => [v];
  for (const head of ['YTD June 2026', 'Year to Date 6/30/2026', 'Jan - Jun 2026', '6 Months']) assert.deepEqual(read([head], one), [2400, 'The document gives expenses for 6 months. A year is worked out from them.'], head);
  for (const title of ['Six Months Ended June 30, 2026', 'Period = Jan 2026-Jun 2026']) assert.equal(read(['Amount'], one, ['Sample Plaza', title])[0], 2400, title);
  assert.equal(read(['Q1 2026'], one)[0], 4800);
  assert.equal(read(['Jan', 'Feb', 'Mar', 'YTD Total'], (v) => [v, v, v, v * 3])[0], 14400);
  assert.deepEqual(read(['Q1', 'Q2', 'Q3', 'Q4'], (v) => [v, v, v, v]), [4800, '']);
  assert.deepEqual(read(['2025 Actual', 'YTD June 2026'], (v) => [v * 2, v]), [2400, '']);
  assert.deepEqual(read(['Dec 2027', 'Dec 2028', 'Dec 2029'], (v) => [v, v * 2, v * 3]), [1200, '']);
  assert.match(read(['YTD'], one)[1], /does not say how many months/);
  for (const title of ['Twelve Months Ended June 30, 2026', 'Offered June 2026', 'Rent Roll as of June 30, 2026']) assert.deepEqual(read(['Amount'], one, [title]), [1200, title.startsWith('Twelve') ? '' : 'The document does not say what period its expenses cover. They are taken as a year\u2019s: check that they are.'], title);
  assert.match(read(['T3'], one)[1], /worked out to a year already/);
});

test('a sum under the tenants with no "Total" is no tenant', () => {
  for (const last of ['Annual Rent,,42000', 'Monthly Rent,,3500', 'Annual Income,,42000', 'Rent per SF,,22', 'Leasable Area,1900,']) {
    assert.deepEqual(table(`Tenant,SF,Monthly Rent\nAlpha,1000,2000\nBeta,900,1500\n${last}`).tenants.map((t) => t.tenant.name), ['Alpha', 'Beta'], last);
  }
  const roll = table('Tenant,SF,Monthly Rent,Status\nAlpha,1000,2000,Not Vacant\nBeta,900,1500,Vacant');
  assert.deepEqual(roll.tenants.map((t) => t.tenant.name), ['Alpha', 'Vacant']);
});

test('units rented go by the spaces read, whichever are ticked', () => {
  const read = table('Unit,Tenant,SF,Monthly Rent\n1,Alpha,500,900\n2,Beta,500,900\n3,Vacant,500,');
  const deal = newProperty({ id: 'x' });
  deal.info.units = 3; deal.info.unitsRented = 3;
  assert.equal(applyReading(deal, { tenants: read.tenants.filter((t) => !t.empty) }).info.unitsRented, 2);
});

test('what is not a cost of running the building is left out, and said', () => {
  const got = table('Operating Expenses,Annual\nProperty Taxes,12000\nInsurance,3000\nRepairs,2000\nDepreciation,40000\nInterest Expense,30000\nAmortization,1000\nTotal Expenses,88000');
  assert.equal(got.expenses.reduce((s, e) => s + e.amount, 0), 17000);
  assert.ok(got.notes.some((n) => /Left out, as not a cost/.test(n.text)) && got.notes.some((n) => n.ok && /add up/.test(n.text)));
});

test('payroll taxes and insurance are not the building\u2019s', () => {
  const got = table('Operating Expenses,Annual\nProperty Taxes,12000\nInsurance,3000\nUtilities,2000\nPayroll Taxes & Insurance,5000\nTotal Expenses,22000');
  const next = applyReading(newProperty({ id: 'x' }), { expenses: got.expenses });
  assert.equal(next.expenses.filter((e) => e.included).reduce((s, e) => s + (['taxes', 'insurance'].includes(e.key) ? e.amount : 0), 0), 15000);
});

test('a unit with nobody named in it is an empty space, with no size given too', () => {
  for (const row of ['2,,0', '2,,']) {
    const got = table(`Unit,Tenant,Monthly Rent\n1,John Smith,1400\n${row}\n3,Jane Doe,1800`);
    assert.deepEqual(got.tenants.map((t) => t.tenant.name), ['John Smith', 'Vacant (Unit 2)', 'Jane Doe'], row);
  }
});

test('rent by the square foot keeps its year when the other rents change period', () => {
  const got = table('Tenant,SF,Rent,Rent/SF\nAcme,1000,2000,24\nBeta,900,,20');
  assert.equal(got.assumed, 'mo');
  assert.deepEqual(rentsBy(got, 'yr').map((t) => t.tenant.monthlyIncome), [166.67, 1500]);
});

test('a text file of labels and figures keeps its commas', () => {
  const got = readDocument([gridPage(parseDelimited('Property Taxes: $12,000\nUtilities: $2,500\nManagement: $4,800'), 'x')]);
  assert.deepEqual(got.expenses.map((e) => e.amount), [12000, 2500, 4800]);
});

test('figures a CSV file writes its own way: "1.500", and "$2,000" with no quotes', async () => {
  const read = async (text) => readDocument(await readFile(new File([text], 'x.csv')));
  const rents = async (text) => (await read(text)).tenants.map((t) => [t.tenant.sf, t.tenant.monthlyIncome]);
  assert.deepEqual(await rents('Unit;SF;Monthly Rent\n1;600;1.500\n2;1.700;1.800 €'), [[600, 1500], [1700, 1800]]);
  assert.deepEqual(await rents('Unit;SF;Monthly Rent\n1;600;1500.50\n2;700;$1,800'), [[600, 1500.5], [700, 1800]]);
  // What is put back on a count alone is told; "$2,000" is certain.
  const told = async (text) => (await read(text)).notes.some((n) => /two ways/.test(n.text));
  assert.deepEqual([await told('Tenant,SF,Monthly Rent\nA Co,1500,950,100\nB Co,1800,975,125'), await told('Tenant,SF,Monthly Rent\nA Co,1000,$2,000\nB Co,900,$3,000'), await told('Tenant,Monthly Rent,SF,Lease End\nA Co,$25,500,900\nB Co,$950,500,6/30/2028')], [true, false, true]);
  assert.deepEqual([await told('Expense,Annual,Notes\nTaxes,$12,500\nInsurance,$3,500'), await told('Tenant,Monthly Rent,SF\nAlpha,$25,500'), await told('Tenant,Monthly Rent,SF\nAlpha,$950,500\nBeta,$1200,900')], [true, true, false]);
  assert.deepEqual(await rents('Tenant,SF,Monthly Rent\nAlpha,1000,950\nBeta,900,975,\nGamma,800,900'), [[1000, 950], [900, 975], [800, 900]]);
  assert.deepEqual([await told('Tenant,SF,Monthly Rent,Notes\nAlpha,800,25,000\nBeta,900,975,ok'), await told('Tenant,SF,Monthly Rent,Notes\nAlpha,25,000,950\nBeta,900,975,ok'), await told('Tenant,SF,Monthly Rent\nAlpha,800,950,\nBeta,900,975,')], [true, true, false]);
  for (const rows of ['101,Beta,2,500,$1,000\n102,Alpha,600,$900,ok', '101,Beta,2,500,1,000\n102,Gamma,600,12,000,ok', '101,Gamma,1,200,$900,\n102,Alpha,2500,$900,', '101,Gamma,1,200,$900\n102,Alpha,2500,$900,ok', '101,Gamma,1,200,900\n102,Alpha,2500,900,ok']) assert.ok(await told(`Unit,Tenant,Size,Monthly Rent,Notes\n${rows}`), rows);
  for (const text of ['Tenant,SF,Monthly Rent,Start,End,Notes\nA,900,25,000\nB,800,32,500', 'Tenant,SF,Annual Rent,Start,End,Notes\nA,9000,360,000', 'Expense,Amount,Vendor,Notes\nTaxes,25,000\nInsurance,30,500']) assert.ok(await told(text), text);
  assert.equal(await told('Tenant,SF,Monthly Rent,Start,End,Notes\nA,900,2500\nB,1200,950'), false);
  assert.equal(await told('Unit,Beds,SF,Monthly Rent\n101,2,950,1400\n102,1,700,1200'), false);
  // A cell with no heading, or a row of words, moves nothing.
  assert.deepEqual(await rents('Tenant,SF,Monthly Rent\nAlpha,800,950,MTM\nBeta,900,975,MTM'), [[800, 950], [900, 975]]);
  assert.deepEqual((await rents('Tenant,SF,Monthly Rent,Lease End\nAlpha,800,950,6/30/2028\nVacant Suite 4,Available for Lease\nGamma,900,975\nDelta,700,875')).slice(-2), [[900, 975], [700, 875]]);
  const roll = 'Tenant,SF,Monthly Rent\nA Co,1000,2000\nB Co,900,1500\n\n', costs = async (text) => (await read(text)).expenses.map((e) => e.amount);
  assert.deepEqual(await costs(`${roll}Operating Expenses,Annual\nTaxes,$12,500\nInsurance,$3,500\nUtilities,$2,400`), [12500, 3500, 2400]);
  assert.deepEqual(await costs(`${roll}Operating Expenses\nTaxes,$12,500\nInsurance,$3,500\nUtilities,$2,400`), [12500, 3500, 2400]);
  assert.deepEqual(await costs('Tenant;SF;Annual Rent/SF\nAlpha;1.000,00;24,00\nBeta;900;24,00\n\nOperating Expenses\nTaxes;;12.000\nInsurance;;3.000'), [12000, 3000]);
  assert.deepEqual(await costs('Tenant;Rent/SF;SF;Monthly Rent\nAlpha;1,50;800;1.200,00\nBeta;1,25;900;1.125,00\nRunning costs\nTaxes;12.000\nInsurance;3.500'), [12000, 3500]);
  assert.deepEqual([await costs('Expense,T12,Budget\nTaxes,900,950\nInsurance,300,400'), await told('Expense,T12,Budget\nTaxes,900,950\nInsurance,300,400')], [[900, 300], false]);
  assert.deepEqual(await costs('Tenant,Monthly Rent\nA,950\nB,975\n\nExpense,FY2024,FY2025\nTaxes,900,950\nInsurance,300,400').then((x) => x.every((v) => v < 1000)), true);
  const years = 'Tenant,SF,Monthly Rent\nA,800,950\nB,900,975\nOperating Expenses\nTaxes,900,950\nInsurance,300,400';
  assert.deepEqual([await costs(years), await told(years)], [[900, 300], true]);
  assert.deepEqual((await read('Tenant;Monthly Rent;SF\nUnits 1,2;1.500;600\nSuite 1.100;1.800;700')).tenants.map((t) => [t.tenant.name, t.tenant.monthlyIncome]), [['Units 1,2', 1500], ['Suite 1.100', 1800]]);
  for (const text of ['Unit,Tenant,SF,Monthly Rent,Notes\n101,Smith, John,900,$2,000\n102,Beta,850,1800,', 'Tenant,SF,Monthly Rent,Notes\nAlpha, Inc.,900,$2,000', 'Tenant,SF,Monthly Rent,Status\nAlpha,LLC,900,2000\nBeta,850,1800,NNN']) assert.ok(await told(text), text);
  assert.deepEqual((await read('Tenant,SF,Rent\nAlpha,900,15000\nBeta,850,18000\nGamma,100,200')).notes.filter((n) => /under \$20/.test(n.text)).map((n) => n.as), ['yr']);
  assert.equal(await told('Tenant,SF,Monthly Rent,Lease End\nAlpha,850,900,6/30/2028\nBeta,700,875,6/30/2029'), false);
  assert.ok(await told('Tenant,CAM,Monthly Rent\nAlpha,1,200,\nBeta,100,950'));
  assert.deepEqual(await costs('Expense;Amount\nAdministration;1.200\nInsurance;900'), [1200, 900]);
  for (const text of ['Tenant,SF,Monthly Rent,Notes\nA,9000,$25,000 NNN\nB,800,$975,ok', 'Expense,Amount,Notes\nTaxes,$25,500 est\nInsurance,$3500,ok', 'Taxes,12,000,13,000\nInsurance,3,500,3,700']) assert.ok(await told(text), text);
  assert.deepEqual((await read('Tenant,SF,Rent,Annual Rent/SF\nAcme,1000,24000,\nBeta,100,,1.20')).notes.filter((n) => /under \$20/.test(n.text)).map((n) => n.as), ['mo', 'yr']);
  // A cost table headed by months, and a name with "Acres" in it.
  assert.deepEqual(await costs('Tenant,SF,Monthly Rent\nAlpha,800,950\nBeta,900,975\n\nOperating Costs,Jan,Feb,Mar,Apr\nTaxes,1000,250,300,310\nInsurance,100,200,300,400'), [5580, 3000]);
  assert.deepEqual(await costs('Expense,Amount\nTaxes,125,400\nInsurance,30,500'), [125400, 30500]);
  assert.deepEqual(await rents("Tenant,Suite,Monthly Rent\nMay's Salon,Suite 2,TBD,note\nAlpha,3,$25,500\nBeta,4,$30,500").then((r) => r.slice(-2).map((t) => t.at(-1))), [25500, 30500]);
  assert.deepEqual((await read('Asking Price;2500000;x\nLot Acres;1.250;survey')).info.filter((x) => x.key === 'lotSize').map((x) => x.value), ['1.250 acres']);
  assert.deepEqual(await rents('Tenant;SF;Monthly Rent\nGreen Acres Florist;1.000;2.000\nBeta;900;1.500'), [[1000, 2000], [900, 1500]]);
  const wide = Date.now();
  parseDelimited(`Tenant,SF,${'Rent,'.repeat(2000)}\nA,${'100,'.repeat(3000)}`);
  assert.ok(Date.now() - wide < 2000, 'a very wide row does not hold the page');
  assert.equal(await told('Tenant, SF, Monthly Rent\nAlpha, 900, 2000\nBeta, 850, Vacant'), false);
  assert.equal(parseDelimited(`Tenant,Rent\nA${',000'.repeat(20000)}`).length, 2);
  const words = `Name;Note\n${'abc;def\n'.repeat(20000)}`, start = Date.now();
  parseDelimited(words); parseDelimited(words.replace(/;/g, ','));
  assert.ok(Date.now() - start < 2000, 'a long list of words does not hold the page');
  assert.deepEqual(await costs('Taxes,12,000\nInsurance,3,500\nUtilities,950'), [12000, 3500, 950]);
  assert.ok(await told('Taxes,12,000\nInsurance,3,500\nUtilities,950'));
  assert.deepEqual((await read('Unit;Tenant;SF;Monthly Rent\n1;J.C. Penney No. 12;600;1.500\n2;Bldg 2.1 Cafe;700;1.800')).tenants.map((t) => [t.tenant.name, t.tenant.monthlyIncome]), [['J.C. Penney No. 12', 1500], ['Bldg 2.1 Cafe', 1800]]);
  // Headings with a year in them still say how many cells a row has, and a unit "001" is no part of the rent before it.
  assert.deepEqual(await rents('Tenant,2026 Monthly Rent,SF\nAlpha,$950,500\nBeta,$975,900'), [[500, 950], [900, 975]]);
  assert.deepEqual(await rents('Tenant,Monthly Rent,Unit,SF\nAlpha,$950,001,500\nBeta,$2,975,002,900'), [[500, 950], [900, 2975]]);
  assert.ok((await read('Tenant,Monthly Rent,Unit,SF\nAlpha,$950,001,1,500\nBeta,$975,002,900')).notes.some((n) => /two ways/.test(n.text)));
  assert.deepEqual(await rents('Tenant;SF;Monthly Rent Rate\nAlpha;1.000;2.000,00\nBeta;900;1.500,00'), [[1000, 2000], [900, 1500]]);
  // A percentage or a price per SF keeps its own decimals.
  const rises = async (text) => (await read(text)).tenants.map((t) => [t.tenant.monthlyIncome, t.tenant.increase]);
  assert.deepEqual(await rises('Tenant;SF;Monthly Rent;Annual Increase\nAlpha;1000;2000;2.500%\nBeta;900;1500;3.000%'), [[2000, 0.025], [1500, 0.03]]);
  assert.deepEqual(await rises('Tenant;SF;Monthly Rent;Annual Increase\nAlpha;1.000;2.000;2,5%\nBeta;900;1.500;3%'), [[2000, 0.025], [1500, 0.03]]);
  assert.deepEqual(await rents('Tenant;SF;Monthly Rent;2026 Rent/SF\nAlpha;1000;2000;2.000\nBeta;1200;1500;1.250'), [[1000, 2000], [1200, 1500]]);
  for (const head of ['Tenant;SF;Annual Rent/S.F.', 'Tenant;SF;Annual Rent\n;;Per SF', 'Rent Roll\nTenant;SF;Annual Rent\n;;Per SF']) assert.deepEqual((await rents(`${head}\nAlpha;1000;24.500\nBeta;900;25.500`)).map(([sf, r]) => [sf, Math.round(r)]), [[1000, 2042], [900, 1913]], head);
  for (const area of ['Area / SF', 'Shop SF', 'Rentable Area/SF']) assert.deepEqual(await rents(`Tenant;${area};Monthly Rent\nAlpha;1.500;2.000,00\nBeta;2.250;3.100,00`), [[1500, 2000], [2250, 3100]], area);
  const guessed = async (text) => (await read(text)).notes.some((n) => /1\.500/.test(n.text));
  assert.deepEqual([await guessed('Unit;SF;Monthly Rent\n1;600;1.500\n2;700;1.800'), await guessed('Unit;SF;Monthly Rent\n1;600;1.500,00\n2;700;1.800,00'), await guessed('Tenant;SF;Monthly Rent;Term (Yrs)\nAlpha;1.000;20.000;2.5\nBeta;900;25.500;5')], [true, false, true]);
  assert.deepEqual(await rents('Tenant;SF;Monthly Rent\nAlpha;1000;$1.500k\nBeta;900;$1.250k'), [[1000, 1500], [900, 1250]]);
  assert.deepEqual((await read('Tenant;SF;Annual Rent/SF\nAlpha;1.000,00;24,00\nBeta;900;24,00\n\nOperating Expenses;;Annual\nTaxes;;12.000\nInsurance;;3.000')).expenses.map((e) => e.amount), [12000, 3000]);
  assert.deepEqual(await rents('Tenant,SF,Monthly Rent\nA Co,1000,$2,000\nB Co,900,$1,500.50'), [[1000, 2000], [900, 1500.5]]);
  assert.deepEqual(await rents('Tenant,SF,Monthly Rent\nA Co,1,000,2,000\nB Co,900,950'), [[1000, 2000], [900, 950]]);
  assert.deepEqual(await rents('Tenant,Monthly Rent,SF\nA Co,$950,500\nB Co,$975,900'), [[500, 950], [900, 975]]);
  assert.deepEqual((await read('Operating Expenses,Annual\nTaxes,$12,000\nInsurance,$3,000\nTotal Expenses,$15,000')).expenses.map((e) => e.amount), [12000, 3000]);
  assert.ok((await read('Tenant,SF,Monthly Rent\nA Co,5,600,950\nB Co,900,1500')).notes.some((n) => /two ways/.test(n.text)));
  // A row that leaves its last cells empty keeps the cells it has, and one that can be read two ways says so.
  const ends = async (rows) => { const d = await read(`Tenant,Monthly Rent,SF,Lease End\n${rows}`); return [...d.tenants.map((t) => [t.tenant.sf, t.tenant.monthlyIncome]), d.notes.some((n) => /two ways/.test(n.text))]; };
  assert.deepEqual(await ends('A Co,$950,500,\nB Co,$1200,700,6/30/2028'), [[500, 950], [700, 1200], false]);
  assert.deepEqual(await ends('A Co,"$950",500\nB Co,"$1,200",700,6/30/2028'), [[500, 950], [700, 1200], false]);
  assert.deepEqual(await ends('A Co,$2,000,500,\nB Co,$1,200,700,6/30/2028'), [[500, 2000], [700, 1200], true]);
  assert.deepEqual(await ends('A Co,$2,500,500,\nB Co,$1,200,700,6/30/2028'), [[500, 2500], [700, 1200], true]);
  assert.deepEqual(await ends('A Co,$950,500\nB Co,$1200,700,6/30/2028'), [[500, 950], [700, 1200], true]);
  assert.deepEqual(await ends('Beta,Vacant,MTM\nA Co,$950,500,6/30/2028\nB Co,$1200,700,6/30/2028').then((x) => x.slice(-3)), [[500, 950], [700, 1200], false]);
  assert.deepEqual(await ends('A Co,$950,500,,\nB Co,$975,900,6/30/2028,'), [[500, 950], [900, 975], true]);
  assert.ok((await read('Tenant,SF,Monthly Rent\nA Co,1000,2\nB Co,900,1500')).notes.some((n) => /under \$20/.test(n.text)));
});

test('a row wider than any real sheet is read only up to its 201st column, so it cannot hold up the page', () => {
  const page = gridPage([Array.from({ length: 12000 }, (_, c) => (c % 2 ? '1,000' : 'Taxes'))], 'sheet 1');
  assert.equal(page.lines[0].cells.length, 201);
  assert.equal(page.lines[0].cells.at(-1).x0, 200 * 100);
});
