const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const XLSX = require('xlsx');
const { buildReview } = require('../lib/normalize');
const { applyChecks } = require('../lib/validate');
const { buildChangePlan } = require('../lib/adapter');
const { formatSummary } = require('../lib/summary');
const { b1 } = require('./fixtures/2026-11-02/readings');

const DASHBOARD = path.join(__dirname, '..', '..');
const seen = value => ({ raw: String(value), value, state: 'observed' });
const blank = () => ({ raw: null, value: null, state: 'missing' });

function row(item_raw, qty, amount, extra = {}) {
  return {
    item_raw, price_raw: null, cash_qty: blank(), scan_qty: blank(),
    qty_raw: qty == null ? null : String(qty), qty_value: qty, qty_state: qty == null ? 'missing' : 'observed',
    amount_raw: amount == null ? null : String(amount), amount_value: amount, uncertain: false, ...extra,
  };
}

function sheet({ cash, scan, total, ice, rows, date = '5.12.2026', template = 'daily_shop_report' }) {
  return {
    document_type: 'sales_report', form_template: template, orientation: 'upright',
    header: { date_raw: date, branch_raw: 'B-2', shift_raw: 'B-2', staff_raw: [] },
    sales: { cash_sales: seen(cash), scan_sales: seen(scan), total_sales: seen(total), total_expense: blank(), net_sales: blank(), total_cups: blank() },
    other: { ice: ice == null ? blank() : seen(ice), other: blank() },
    notes: [], menu_rows: rows, handwritten_additions: [], uncertainties: [],
  };
}

function reviewOf(extraction) {
  return applyChecks(buildReview({
    batchId: 'set_ice',
    now: new Date('2026-12-06T10:00:00+07:00'),
    images: [{
      sourceId: 'm1', sha256: 'abcdef123456', contentType: 'image/jpeg', extraction,
      second: { date_raw: extraction.header.date_raw, branch_raw: extraction.header.branch_raw, sales: extraction.sales, other: extraction.other },
    }],
  }));
}

const bookedRow = review => buildChangePlan(review).salesLists[0].rows[0];

test('the 2 Nov B1 sheet books exactly Parn\'s Nov26 row: gross cash, ice, Cash-Exp, cups per fruit, Used, Total Cups', () => {
  const row = bookedRow(reviewOf(b1.extraction));
  const book = {
    revenue: 4516, cash: 2866, scan: 1650, exp: 60, net: 2806,
    or: 17, or_100: 1, wm: 23, co: 9, ap: 4, guava: 8, pomegranate: 5, tot: 66,
    uo: 17, uw: 23, uco_raw: 9, uap: 4, uguava: 8, upome: 5,
  };
  for (const [key, value] of Object.entries(book)) assert.equal(row[key], value, key);
  // Blank printed rows (Mango, Pear, ...) stay unknown, never 0.
  for (const key of ['mg', 'pear', 'umg', 'upear', 'yco', 'pineapple']) assert.equal(key in row, false, key);
  assert.ok(row.or_100 <= row.or);
  assert.match(row.note, /^LINE set_ice /);
});

test('items minus the written Total equal the ice: ICE_DEDUCTED_IN_TOTAL, and Approve books gross in one tap', () => {
  const review = reviewOf(sheet({
    cash: 700, scan: 300, total: 1000, ice: 60,
    rows: [row('Orange Cup (Regular) [or]', 10, 600), row('Watermelon Cup [wm]', 8, 460)],
  }));
  const row0 = bookedRow(review);
  assert.equal(row0.revenue, 1060);
  assert.equal(row0.cash, 760);
  assert.equal(row0.scan, 300);
  assert.equal(row0.exp, 60);
  assert.equal(row0.net, 700);
  assert.match(row0.note, /^LINE .*ICE_DEDUCTED_IN_TOTAL/);
  const card = formatSummary(review, {});
  assert.match(card.text, /^B2 · 5 Dec 2026 · Total ฿1,000 · books ฿1,060 gross/);
  assert.match(card.text, /⚠ ICE_DEDUCTED_IN_TOTAL: items add to ฿1,060, the Total ฿1,000 has ice ฿60 taken off\. Approve books gross ฿1,060/);
  assert.match(card.text, /Total check before ice: Cash 760 \+ Scan 300 = 1,060 ✓/);
  assert.doesNotMatch(card.text, /should be|more than the Total/);
  assert.equal(card.messages[1].template.text, 'Check the ⚠ lines. Approve books gross before ice B2 5 Dec ฿1,060. Reject asks staff to resend.');
});

test('the written Total minus items equal the ice: ICE_DOUBLE_ADDED books the items as gross', () => {
  const review = reviewOf(sheet({
    cash: 760, scan: 300, total: 1060, ice: 60, template: 'daily_sales_record',
    rows: [row('Orange', 10, 600), row('Watermelon', 8, 400)],
  }));
  const row0 = bookedRow(review);
  assert.equal(row0.revenue, 1000);
  assert.equal(row0.cash, 700);
  assert.equal(row0.net, 640);
  assert.match(formatSummary(review, {}).text, /⚠ ICE_DOUBLE_ADDED: the Total ฿1,060 adds ice ฿60 on top of items ฿1,000\. Approve books gross ฿1,000/);
});

test('a sheet that already balances before ice books as written with ice in Expenses and no ice flag', () => {
  const review = reviewOf(sheet({
    cash: 700, scan: 360, total: 1060, ice: 55,
    rows: [row('Orange Cup (Regular) [or]', 10, 600), row('Watermelon Cup [wm]', 8, 460)],
  }));
  const row0 = bookedRow(review);
  assert.deepEqual([row0.revenue, row0.cash, row0.scan, row0.exp, row0.net], [1060, 700, 360, 55, 645]);
  assert.doesNotMatch(row0.note, /ICE_|CASH_/);
  const card = formatSummary(review, {});
  assert.doesNotMatch(card.text, /ICE_|⚠/);
  assert.equal(card.messages[1].template.text, 'Approve books B2 5 Dec ฿1,060. Reject asks staff to resend.');
});

test('no ice read means no Expenses, no Cash-Exp, and no ice flag', () => {
  const review = reviewOf(sheet({ cash: 940, scan: 60, total: 1000, ice: null, rows: [row('Orange', 10, 600), row('Apple', 8, 460)] }));
  const row0 = bookedRow(review);
  assert.equal(row0.revenue, 1000);
  assert.equal('exp' in row0, false);
  assert.equal('net' in row0, false);
});

test('Volcano cups fold into their base fruit, premium orange is inside Orange, and an unread row is unknown, not 0', () => {
  const review = reviewOf(sheet({
    cash: 1000, scan: 0, total: 1000, ice: null,
    rows: [
      row('Orange Cup (Regular) [or]', 5, null),
      row('Orange Premium Cup 100% [pc_100]', 2, null),
      row('Volcano Orange [volcano_orange]', 1, null),
      row('Volcano Watermelon [volcano_watermelon]', 2, null),
      row('Watermelon Cup [wm]', 3, null),
      row('Mangosteen Blended [se] [mangosteen]', 4, null),
      row('Grape Cup [grape]', 1, null),
      row('Mango Cup [ma]', null, null, { qty_raw: '1?', qty_state: 'illegible' }),
      row('Pear Cup [pear]', null, null, { cash_qty: seen(1), scan_qty: seen(2) }),
      row('Apple Cup [ap]', null, null),
    ],
  }));
  const row0 = bookedRow(review);
  assert.equal(row0.or, 8);
  assert.equal(row0.or_100, 2);
  assert.equal(row0.wm, 5);
  assert.equal(row0.mangosteen, 4);
  assert.equal(row0.pear, 3);
  assert.equal(row0.uo, 8);
  assert.equal(row0.uw, 5);
  assert.equal(row0.upear, 3);
  // Mango was written but not read: Mango, Used Mango and Total Cups stay off the row.
  for (const key of ['mg', 'umg', 'tot', 'ap', 'uap']) assert.equal(key in row0, false, key);
  assert.match(row0.note, /cup counts not read: mg, tot/);
});

test('an approved December row reaches the real Dec26 sheet with ice, Cash-Exp and cups, and Nov26 is untouched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssj-ice-'));
  const book = 'SomSaiJai_Dashboard_B1_2026.xlsx';
  fs.copyFileSync(path.join(DASHBOARD, book), path.join(dir, book));
  const before = XLSX.utils.sheet_to_json(XLSX.readFile(path.join(dir, book)).Sheets.Nov26, { header: 1, defval: null });
  const extraction = { ...b1.extraction, header: { ...b1.extraction.header, date_raw: '2.12.2026' } };
  const list = buildChangePlan(reviewOf(extraction)).salesLists[0];
  assert.equal(list.month, 'Dec26');
  const file = path.join(dir, 'changes.json');
  fs.writeFileSync(file, JSON.stringify(list));
  const run = spawnSync(process.execPath, [path.join(DASHBOARD, 'safe_import_sales.js'), file, '--commit'], {
    env: { ...process.env, SOMSAIJAI_DASHBOARD_DIR: dir }, encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const wb = XLSX.readFile(path.join(dir, book));
  const grid = XLSX.utils.sheet_to_json(wb.Sheets.Dec26, { header: 1, defval: null });
  const header = grid.find(r => r && r.includes('Date'));
  const day = grid.find(r => r && r[0] === '02/12/2026');
  const cell = name => day[header.indexOf(name)];
  assert.equal(cell('Revenue (฿)'), 4516);
  assert.equal(cell('Cash (฿)'), 2866);
  assert.equal(cell('Expenses (฿)'), 60);
  assert.equal(cell('Cash-Exp (฿)'), 2806);
  assert.equal(cell('Orange'), 17);
  assert.equal(cell('Orange (100)'), 1);
  assert.equal(cell('Watermelon'), 23);
  assert.equal(cell('Pomegranate'), 5);
  assert.equal(cell('Total Cups'), 66);
  assert.equal(cell('Used Pomegranate'), 5);
  assert.ok(cell('Mango') == null || cell('Mango') === '', 'a blank row is not written as 0');
  assert.match(String(cell('Source Note')), /^LINE /);
  assert.deepEqual(XLSX.utils.sheet_to_json(wb.Sheets.Nov26, { header: 1, defval: null }), before);
});
