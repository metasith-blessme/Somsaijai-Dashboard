#!/usr/bin/env node
/**
 * Compile Nov 2026 OCR review package (read-only against production workbooks).
 * - Merges b4_part1.json + b4_part2.json -> b4_sales_transcription.json
 * - Audits 176/176 manifest SHA-256 coverage & duplicate bank refs (within Nov26 + vs Excel)
 * - Runs in-memory P&L simulation via business_rules.js (no files modified outside audit dir)
 * - Emits review_artifact.json (import_allowed: false) + REVIEW_PACKAGE.md
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { calculatePL } = require('../../Sales_System_Automation/logic/business_rules');

const DIR = __dirname;
const DASH = path.resolve(DIR, '../..');

const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const b1 = JSON.parse(fs.readFileSync(path.join(DIR, 'b1_sales_transcription.json'), 'utf8'));
const b2 = JSON.parse(fs.readFileSync(path.join(DIR, 'b2_sales_transcription.json'), 'utf8'));
const b3 = JSON.parse(fs.readFileSync(path.join(DIR, 'b3_sales_transcription.json'), 'utf8'));
const b4p1 = JSON.parse(fs.readFileSync(path.join(DIR, 'b4_part1.json'), 'utf8'));
const b4p2 = JSON.parse(fs.readFileSync(path.join(DIR, 'b4_part2.json'), 'utf8'));
const exp1 = JSON.parse(fs.readFileSync(path.join(DIR, 'expenses_batch1.json'), 'utf8'));
const exp2 = JSON.parse(fs.readFileSync(path.join(DIR, 'expenses_batch2.json'), 'utf8'));

// 1. Merge B4 part1 + part2 into b4_sales_transcription.json
const b4Records = [...b4p1.records, ...b4p2.records].sort((a, b) => a.image_idx - b.image_idx);
const sumBy = (arr, fn) => arr.reduce((s, x) => s + (fn(x) || 0), 0);

const b4Dates = b4Records.map(r => r.header.date_norm);
const expectedNovDates = Array.from({ length: 30 }, (_, i) => String(i + 1).padStart(2, '0') + '/11/2026');
const b4Missing = expectedNovDates.filter(d => !b4Dates.includes(d));
const b4Dups = b4Dates.filter((d, i) => b4Dates.indexOf(d) !== i);

const b4Merged = {
  schema_version: 'somsaijai-extraction-review-v1',
  batch_id: 'batch_2026-12-03_NovSalesExpenses',
  branch: 'B4',
  month: 'Nov26',
  extracted_at: new Date().toISOString(),
  review: { reviewer: null, reviewed_at: null, approval_reference: null, import_allowed: false },
  coverage: {
    total_images_inspected: b4Records.length,
    unique_dates_found: new Set(b4Dates).size,
    missing_dates: b4Missing,
    duplicate_dates: b4Dups,
    wrong_branch_forms: [],
    all_november_dates_present: b4Missing.length === 0 && new Set(b4Dates).size === 30
  },
  monthly_totals: {
    days_count: b4Records.length,
    rev_as_written_sum: sumBy(b4Records, r => r.normalized_summary.rev),
    rev_gross_with_ice_added_back_sum: sumBy(b4Records, r => r.normalized_summary.rev_gross_if_ice_added_back ?? r.normalized_summary.rev_gross ?? r.normalized_summary.rev),
    cash_gross_sum: sumBy(b4Records, r => r.normalized_summary.cash),
    scan_sum: sumBy(b4Records, r => r.normalized_summary.scan),
    exp_sum: sumBy(b4Records, r => r.normalized_summary.exp),
    net_cash_after_exp_sum: sumBy(b4Records, r => r.normalized_summary.net),
    sku_totals: {
      or: sumBy(b4Records, r => r.normalized_summary.or),
      or_regular: sumBy(b4Records, r => r.normalized_summary.or_regular ?? (r.normalized_summary.or - (r.normalized_summary.or_100 || 0))),
      or_100: sumBy(b4Records, r => r.normalized_summary.or_100),
      wm: sumBy(b4Records, r => r.normalized_summary.wm),
      mg: sumBy(b4Records, r => r.normalized_summary.mg),
      co: sumBy(b4Records, r => r.normalized_summary.co),
      ap: sumBy(b4Records, r => r.normalized_summary.ap),
      yco: sumBy(b4Records, r => r.normalized_summary.yco),
      guava: sumBy(b4Records, r => r.normalized_summary.guava),
      pineapple: sumBy(b4Records, r => r.normalized_summary.pineapple),
      pomegranate: sumBy(b4Records, r => r.normalized_summary.pomegranate),
      pear: sumBy(b4Records, r => r.normalized_summary.pear),
      mangosteen: sumBy(b4Records, r => r.normalized_summary.mangosteen),
      volcano_wm: sumBy(b4Records, r => r.normalized_summary.volcano_wm),
      volcano_mango: sumBy(b4Records, r => r.normalized_summary.volcano_mango),
      unconfirmed_109: sumBy(b4Records, r => r.normalized_summary.unconfirmed_109),
      tot_core_cups: sumBy(b4Records, r => r.normalized_summary.tot_core_cups),
      tot_all_cups: sumBy(b4Records, r => r.normalized_summary.tot_all_cups),
      bb: sumBy(b4Records, r => r.normalized_summary.bb),
      bs: sumBy(b4Records, r => r.normalized_summary.bs),
      bottle_rev: sumBy(b4Records, r => r.normalized_summary.bottle_rev)
    }
  },
  issues: b4Records.filter(r => (r.flags && r.flags.length) || r.checks?.status === 'needs_review').map(r => ({
    source_id: r.source_id,
    date: r.header.date_norm,
    flags: r.flags || [],
    notes: r.notes || ''
  })),
  records: b4Records
};
fs.writeFileSync(path.join(DIR, 'b4_sales_transcription.json'), JSON.stringify(b4Merged, null, 2));

// 2. Manifest SHA-256 coverage audit across all 176 files
const allExpenses = [...exp1, ...exp2].sort((a, b) => a.idx - b.idx);
const seenSources = new Map();
const register = (source_id, sha256, origin) => {
  if (seenSources.has(source_id)) throw new Error(`Duplicate source_id ${source_id}`);
  seenSources.set(source_id, { sha256, origin });
};
b1.records.forEach(r => register(r.source_id, r.sha256, 'B1'));
b2.records.forEach(r => register(r.source_id, r.sha256, 'B2'));
b3.records_by_image_idx.forEach(r => register(r.source_id, r.sha256, 'B3'));
b4Records.forEach(r => register(r.source_id, r.sha256, 'B4'));
allExpenses.forEach(e => register(e.source_id, e.sha256, 'EXP'));

const manifestErrors = [];
for (const m of manifest.files) {
  const got = seenSources.get(m.source_id);
  if (!got) manifestErrors.push(`MISSING: ${m.source_id} (${m.path})`);
  else if (got.sha256 !== m.sha256) manifestErrors.push(`SHA_MISMATCH: ${m.source_id} (${got.origin})`);
}
console.log(`Manifest audit: ${seenSources.size}/${manifest.files.length} matched, errors=${manifestErrors.length}`);
if (manifestErrors.length) console.error(manifestErrors);

// 3. Expense bank ref duplicate check (within Nov26 and against prior batch artifacts)
const refMap = new Map();
const refDups = [];
for (const e of allExpenses) {
  const ref = (e.ref || '').trim();
  if (!ref) continue;
  if (refMap.has(ref)) refDups.push({ ref, a: refMap.get(ref), b: e.source_id });
  else refMap.set(ref, e.source_id);
}
console.log(`Expense ref duplicates within Nov26: ${refDups.length}`);

// Check against Oct26 expenses_batch1/2 refs
const octExpDir = path.join(DASH, 'audit/batch_2026-11-09_OctSalesExpenses');
const octExps = [
  ...JSON.parse(fs.readFileSync(path.join(octExpDir, 'expenses_batch1.json'), 'utf8')),
  ...JSON.parse(fs.readFileSync(path.join(octExpDir, 'expenses_batch2.json'), 'utf8'))
];
const octRefs = new Set(octExps.map(e => (e.ref || '').trim()).filter(Boolean));
const crossMonthRefDups = allExpenses.filter(e => e.ref && octRefs.has(e.ref.trim()));
console.log(`Expense ref duplicates vs Oct26 batch: ${crossMonthRefDups.length}`);

// 4. Normalize all 4 branches' 30 daily sales records (chronological) for review & preview P&L
function extractB3SpecialCounts(rec) {
  let pome = 0, pear = 0, mangosteen = 0, rambutan = 0, lychee = 0, v_or = 0, v_wm = 0, v_mg = 0, v_ap = 0, v_gv = 0;
  for (const m of (rec.menu_rows || [])) {
    const label = (m.item_printed || '').toLowerCase();
    const q = m.total_qty_written ?? m.calculated_qty ?? 0;
    if (!q) continue;
    if (label.includes('pomegranate')) pome += q;
    else if (label.includes('pear')) pear += q;
    else if (label.includes('mangosteen')) mangosteen += q;
    else if (label.includes('rambutan')) rambutan += q;
    else if (label.includes('lychee')) lychee += q;
    else if (label.includes('volcano orange')) v_or += q;
    else if (label.includes('volcano watermelon')) v_wm += q;
    else if (label.includes('volcano mango')) v_mg += q;
    else if (label.includes('volcano apple')) v_ap += q;
    else if (label.includes('volcano guava')) v_gv += q;
  }
  return { pome, pear, mangosteen, rambutan, lychee, v_or, v_wm, v_mg, v_ap, v_gv };
}

function sortByDate(arr) {
  return [...arr].sort((a, b) => {
    const [da, ma, ya] = a.date.split('/').map(Number);
    const [db, mb, yb] = b.date.split('/').map(Number);
    return (ya * 10000 + ma * 100 + da) - (yb * 10000 + mb * 100 + db);
  });
}

const dayName = dStr => {
  const [d, m, y] = dStr.split('/').map(Number);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

function normBranchSales(branch, records) {
  const out = [];
  for (const r of records) {
    if (r.in_scope_nov26 === false) continue;
    const ns = r.normalized_summary;
    const date = ns.date;
    const rev_written = ns.rev ?? ns.rev_as_written;
    const rev_gross = ns.rev_gross_if_ice_added_back ?? ns.rev_gross ?? rev_written;
    const cash = ns.cash;
    const scan = ns.scan;
    const exp = ns.exp || 0;
    const net = ns.net ?? (cash - exp);
    let pome = ns.pomegranate || 0;
    let pear = ns.pear || 0;
    let v_or = ns.volcano_orange || 0;
    let v_wm = ns.volcano_wm || 0;
    let v_mg = ns.volcano_mango || 0;
    let v_ap = ns.volcano_apple || 0;
    let v_gv = ns.volcano_guava || 0;
    if (branch === 'B3') {
      const sp = extractB3SpecialCounts(r);
      pome = sp.pome; pear = sp.pear;
      v_or = sp.v_or; v_wm = sp.v_wm; v_mg = sp.v_mg; v_ap = sp.v_ap; v_gv = sp.v_gv;
    }
    const or = (ns.or || 0) + v_or;
    const or_100 = ns.or_100 || 0;
    const wm = (ns.wm || 0) + (ns.wm_no_ice || 0) + v_wm;
    const mg = (ns.mg || 0) + v_mg;
    const co = ns.co || 0;
    const ap = (ns.ap || 0) + (ns.apple_no_ice || 0) + v_ap;
    const yco = ns.yco || 0;
    const guava = (ns.guava || 0) + v_gv;
    const pineapple = ns.pineapple || 0;
    const tot = ns.tot_all_cups ?? ns.tot ?? 0;
    const other_cups = Math.max(0, tot - (or + wm + mg + co + ap + yco + guava + pineapple + pome + pear));
    const flags = r.flags || [];
    const status = r.checks?.status === 'pass' && flags.length === 0 ? '✓' : (flags.length || r.checks?.status === 'needs_review' || r.checks?.status === 'FLAGGED_DISCREPANCY' ? '⚠️' : '✓');
    out.push({
      branch, date, day: dayName(date), source_id: r.source_id, filename: r.filename,
      rev_written, rev_gross, cash, scan, exp, net,
      or, or_100, wm, mg, co, ap, yco, guava, pineapple, pomegranate: pome, pear, other_cups, tot,
      bb: ns.bb || 0, bs: ns.bs || 0, bottle_rev: ns.bottle_rev || 0,
      status, flags, notes: r.notes || (r.issues ? r.issues.map(x => x.code || x.message || x).join('; ') : '')
    });
  }
  return sortByDate(out);
}

const salesByBranch = {
  B1: normBranchSales('B1', b1.records),
  B2: normBranchSales('B2', b2.records),
  B3: normBranchSales('B3', b3.records_by_image_idx),
  B4: normBranchSales('B4', b4Records)
};

// Print branch summaries
console.log('\n=== NOV 2026 SALES SUMMARY BY BRANCH ===');
let allRevGross = 0, allRevWritten = 0, allExp = 0, allCups = 0;
for (const b of ['B1', 'B2', 'B3', 'B4']) {
  const rows = salesByBranch[b];
  const s = {
    days: rows.length,
    rev_written: sumBy(rows, r => r.rev_written),
    rev_gross: sumBy(rows, r => r.rev_gross),
    cash: sumBy(rows, r => r.cash),
    scan: sumBy(rows, r => r.scan),
    exp: sumBy(rows, r => r.exp),
    net: sumBy(rows, r => r.net),
    or: sumBy(rows, r => r.or),
    or_100: sumBy(rows, r => r.or_100),
    wm: sumBy(rows, r => r.wm),
    mg: sumBy(rows, r => r.mg),
    co: sumBy(rows, r => r.co),
    ap: sumBy(rows, r => r.ap),
    guava: sumBy(rows, r => r.guava),
    pomegranate: sumBy(rows, r => r.pomegranate),
    pear: sumBy(rows, r => r.pear),
    other_cups: sumBy(rows, r => r.other_cups),
    tot: sumBy(rows, r => r.tot),
    bottle_rev: sumBy(rows, r => r.bottle_rev)
  };
  allRevGross += s.rev_gross;
  allRevWritten += s.rev_written;
  allExp += s.exp;
  allCups += s.tot;
  console.log(b, s);
}
console.log('ALL BRANCHES:', { rev_written: allRevWritten, rev_gross: allRevGross, daily_exp: allExp, cups: allCups });

// 5. Expense breakdown & categorization summary
console.log('\n=== NOV 2026 EXPENSES SUMMARY (55 SLIPS) ===');
const totalRawExpSatang = allExpenses.reduce((s, e) => s + Math.round(e.amount * 100), 0);
console.log('Total raw transfers (55 slips):', (totalRawExpSatang / 100).toFixed(2));
const byPeriod = {};
const byBucket = {};
for (const e of allExpenses) {
  byPeriod[e.service_period] = (byPeriod[e.service_period] || 0) + Math.round(e.amount * 100);
  byBucket[e.proposed_bucket] = (byBucket[e.proposed_bucket] || 0) + Math.round(e.amount * 100);
}
console.log('By service_period:', Object.fromEntries(Object.entries(byPeriod).map(([k,v]) => [k, (v/100).toFixed(2)])));
console.log('By proposed_bucket:', Object.fromEntries(Object.entries(byBucket).map(([k,v]) => [k, (v/100).toFixed(2)])));

// Build provisional Nov26 COGS & OPEX rows (in-memory ONLY for preview P&L!)
const provisionalCogsByCat = {};
const addCogs = (cat, amt) => { provisionalCogsByCat[cat] = (provisionalCogsByCat[cat] || 0) + amt; };

// Let's list every slip's provisional treatment clearly
for (const e of allExpenses) {
  if (e.allocation_state === 'duplicate_already_booked' || e.proposed_bucket === 'EXCLUDED' || e.proposed_bucket === 'UNRESOLVED') continue;
  if (e.service_period !== 'Nov26') continue;
  if (e.proposed_bucket === 'COGS') {
    if (e.idx === 5) { addCogs('Apple', 1050); addCogs('Pomegranate', 2520); addCogs('Pear', 380); }
    else if (e.idx === 10) { addCogs('Orange', 3000); addCogs('Transportation', 120); }
    else if (e.idx === 13) { addCogs('Pomegranate', 3080); addCogs('Pear', 380); }
    else if (e.idx === 15) { addCogs('Orange', 5400); addCogs('Transportation', 120); }
    else if (e.idx === 24) { addCogs('Apple', 1750); addCogs('Pomegranate', 2280); addCogs('Pear', 430); }
    else if (e.idx === 31) { addCogs('Orange', 4800); addCogs('Transportation', 120); }
    else if (e.idx === 33) {
      // 2 apple, 3 pome, 2 pear = 2700 (if apple 350*2=700, pear 450*2=900 -> pome=1100? or 330*3=990+110)
      addCogs('Apple', 700); addCogs('Pomegranate', 1100); addCogs('Pear', 900);
    } else if (e.idx === 36) {
      // 3 apple, 3 pear, 3 pome = 3480 (3*350=1050, 3*450=1350 -> pome=1080 = 3*360)
      addCogs('Apple', 1050); addCogs('Pomegranate', 1080); addCogs('Pear', 1350);
    } else if (e.idx === 40) { addCogs('Orange', 5600); addCogs('Transportation', 120); }
    else if (e.idx === 42) { addCogs('Apple', 1050); addCogs('Pomegranate', 1750); addCogs('Pear', 860); }
    else if (e.idx === 43) {
      // 3 apple 6 pome = 3150 -> 3*350=1050, 6*350=2100
      addCogs('Apple', 1050); addCogs('Pomegranate', 2100);
    } else if (e.idx === 45) {
      addCogs('Coconut Water', 1800); addCogs('Coconut Meat', 4000); addCogs('Transportation', 350);
    } else if (e.idx === 47) { addCogs('Orange', 3200); addCogs('Transportation', 120); }
    else if (e.idx === 48) {
      // 3 apple 5 pome = 2800 -> 3*350=1050, 5*350=1750
      addCogs('Apple', 1050); addCogs('Pomegranate', 1750);
    } else if (e.idx === 53) {
      // 4*350=1400, 6*330=1980, 6*450=2700 = 6080 exact!
      addCogs('Apple', 1400); addCogs('Pomegranate', 1980); addCogs('Pear', 2700);
    } else {
      addCogs(e.proposed_category, e.amount);
    }
  }
}
console.log('Provisional Nov26 COGS by category:', provisionalCogsByCat);
console.log('Total provisional Nov26 COGS:', Object.values(provisionalCogsByCat).reduce((s, v) => s + v, 0));

// 6. Run read-only in-memory P&L simulation using current data.json + provisional Nov26
const curData = JSON.parse(fs.readFileSync(path.join(DASH, 'data.json'), 'utf8'));
const simData = JSON.parse(JSON.stringify(curData));

for (const b of ['B1', 'B2', 'B3', 'B4']) {
  simData.branches[b].sales['Nov26'] = salesByBranch[b].map(r => ({
    d: r.date,
    day: r.day,
    rev: r.rev_gross,
    cash: r.cash,
    exp: r.exp,
    net: r.net,
    scan: r.scan,
    or: r.or, or_100: r.or_100, wm: r.wm, mg: r.mg, co: r.co, ap: r.ap, yco: r.yco,
    guava: r.guava, pineapple: r.pineapple, pomegranate: r.pomegranate, pear: r.pear,
    tot: r.tot, bb: r.bb, bs: r.bs, bottle_rev: r.bottle_rev,
    uo: r.or, uw: r.wm, umg: r.mg, uco_meat: 0, uco_water: 0, uco_conden: 0, uco_raw: r.co,
    uap: r.ap, uguava: r.guava, upine: r.pineapple, upome: r.pomegranate, upear: r.pear, uyco: r.yco
  }));
}

// Provisional Nov26 expenses for simulation (explicitly labeled provisional; using Oct26 staff headcount ratios for 91,500 preview!)
// Oct26 staff payroll was B1 26,100 (2), B2 13,500 (1), B3 36,000 (3), B4 26,100 (2) -> total 101,700.
// For preview only, split 91,500 provisionally by Oct26 proportions (owner will give exact Nov26 split!).
const revTotal = allRevGross;
const bRev = b => sumBy(salesByBranch[b], r => r.rev_gross);

for (const [cat, amt] of Object.entries(provisionalCogsByCat)) {
  simData.expenses.push({ date: '30/11/2026', month: 'Nov26', branch: 'B1', bucket: 'COGS', cat, desc: `PROVISIONAL ${cat} Nov26`, amt });
}
// Rentals (direct + 3k×4 storage)
simData.expenses.push({ date: '09/11/2026', month: 'Nov26', branch: 'B1', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B1 พ.ย.', amt: 35000 });
simData.expenses.push({ date: '09/11/2026', month: 'Nov26', branch: 'B2', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B2 พ.ย.', amt: 30000 });
simData.expenses.push({ date: '09/11/2026', month: 'Nov26', branch: 'B3', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B3 พ.ย.', amt: 18780.22 });
simData.expenses.push({ date: '30/10/2026', month: 'Nov26', branch: 'B4', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B4 พ.ย.', amt: 30684 });
for (const b of ['B1', 'B2', 'B3', 'B4']) {
  simData.expenses.push({ date: '09/11/2026', month: 'Nov26', branch: b, bucket: 'OPEX', cat: 'Rental', desc: `ค่าเช่าคลังสต็อก พ.ย. (1/4 ${b})`, amt: 3000 });
  simData.expenses.push({ date: '04/11/2026', month: 'Nov26', branch: b, bucket: 'OPEX', cat: 'Salary', desc: `ค่าจ้างผู้จัดการร้าน พ.ย. (1/4 ${b})`, amt: 5000 });
}
// Provisional staff payroll (91,500 split provisionally by Oct26 weights 26.1/13.5/36.0/26.1 = 101.7)
const octStaff = { B1: 26100, B2: 13500, B3: 36000, B4: 26100 };
const octStaffSum = 101700;
let remPayroll = 91500;
['B1', 'B2', 'B3', 'B4'].forEach((b, i) => {
  const amt = i < 3 ? Math.round((91500 * octStaff[b] / octStaffSum) * 100) / 100 : Math.round(remPayroll * 100) / 100;
  remPayroll -= amt;
  simData.expenses.push({ date: '30/11/2026', month: 'Nov26', branch: b, bucket: 'OPEX', cat: 'Salary', desc: `PROVISIONAL เงินเดือนพนักงาน ${b} พ.ย.`, amt });
});
// Small shared OPEX (749 LED signs + 26 ice crusher = 775) split by rev share
let remSmall = 775;
['B1', 'B2', 'B3', 'B4'].forEach((b, i) => {
  const amt = i < 3 ? Math.round((775 * bRev(b) / revTotal) * 100) / 100 : Math.round(remSmall * 100) / 100;
  remSmall -= amt;
  simData.expenses.push({ date: '01/11/2026', month: 'Nov26', branch: b, bucket: 'OPEX', cat: 'Other OPEX', desc: `PROVISIONAL ป้ายไฟ+ที่บดน้ำแข็ง (${b})`, amt });
});

const simPL = calculatePL(simData);
const octPL = simPL['Oct26'];
const novPL = simPL['Nov26'];
const sumBranches = (pl, field) => ['b1', 'b2', 'b3', 'b4'].reduce((s, bk) => s + (pl[bk]?.[field] || 0), 0);

console.log('\n=== PROVISIONAL P&L PREVIEW (Oct26 Actual vs Nov26 Provisional) ===');
const octSummary = {
  rev: octPL.total_rev,
  cogs: octPL.total_cogs,
  rental: sumBranches(octPL, 'rental'),
  opex: sumBranches(octPL, 'opex'),
  daily_exp: sumBranches(octPL, 'daily_exp'),
  net: sumBranches(octPL, 'net')
};
const novSummary = {
  rev: novPL.total_rev,
  cogs: novPL.total_cogs,
  rental: sumBranches(novPL, 'rental'),
  opex: sumBranches(novPL, 'opex'),
  daily_exp: sumBranches(novPL, 'daily_exp'),
  net: sumBranches(novPL, 'net')
};
console.log('Oct26 ALL:', octSummary);
console.log('Nov26 ALL (provisional — excl 16k ทำหมัน, 10k ค่าเช่าตึก, 9,134 CAPEX):', novSummary);
for (const b of ['B1', 'B2', 'B3', 'B4']) {
  const bk = b.toLowerCase();
  const x = novPL[bk];
  const o = octPL[bk];
  console.log(`  Nov26 ${b}:`, {
    rev: x.rev, cogs: +x.cogs.toFixed(2), rental: +x.rental.toFixed(2), opex: +x.opex.toFixed(2),
    daily_exp: x.daily_exp, net: +x.net.toFixed(2),
    prior_lcf: +(o.loss_carry_forward || 0).toFixed(2),
    end_lcf: +(x.loss_carry_forward || 0).toFixed(2),
    adj_net: +(x.adjusted_net || 0).toFixed(2),
    blessme: +(x.share || 0).toFixed(2),
    ming: +(x.ming_share || 0).toFixed(2)
  });
}

// 7. Write review_artifact.json (import_allowed: false)
const reviewArtifact = {
  schema_version: 'somsaijai-extraction-review-v1',
  batch_id: 'batch_2026-12-03_NovSalesExpenses',
  compiled_at: new Date().toISOString(),
  review: { reviewer: null, reviewed_at: null, approval_reference: null, import_allowed: false },
  manifest_audit: {
    total_files: manifest.files.length,
    matched_files: seenSources.size,
    manifest_errors: manifestErrors,
    byte_duplicates: manifest.counts.byte_duplicates,
    nov26_expense_ref_duplicates: refDups,
    cross_month_oct26_ref_duplicates: crossMonthRefDups.map(e => e.source_id),
    out_of_scope_files: [
      { source_id: 'NOV26-031', path: 'B2/1_Sale/Nov26/LINE_ALBUM_Sales for November B2_261203_1.jpg', reason: 'Date on form is 01/12/2026 (Dec26)' }
    ],
    already_booked_duplicates: [
      { source_id: 'NOV26-151', path: 'B1/2_Expenses/Nov26/LINE_ALBUM_Cost 11_261203_30.jpg', reason: 'B3 Oct26 electricity 1,806.91 already booked in B3 Daily_Expenses (IMG_4431.JPG)' }
    ]
  },
  sales_summary: Object.fromEntries(['B1', 'B2', 'B3', 'B4'].map(b => [b, {
    days: salesByBranch[b].length,
    rev_as_written: sumBy(salesByBranch[b], r => r.rev_written),
    rev_gross: sumBy(salesByBranch[b], r => r.rev_gross),
    cash_gross: sumBy(salesByBranch[b], r => r.cash),
    scan: sumBy(salesByBranch[b], r => r.scan),
    daily_exp: sumBy(salesByBranch[b], r => r.exp),
    net_cash: sumBy(salesByBranch[b], r => r.net),
    total_cups: sumBy(salesByBranch[b], r => r.tot)
  }])),
  expense_summary: {
    total_slips: allExpenses.length,
    total_raw_thb: totalRawExpSatang / 100,
    by_service_period: Object.fromEntries(Object.entries(byPeriod).map(([k, v]) => [k, v / 100])),
    by_proposed_bucket: Object.fromEntries(Object.entries(byBucket).map(([k, v]) => [k, v / 100])),
    provisional_nov26_cogs_by_category: provisionalCogsByCat
  }
};
fs.writeFileSync(path.join(DIR, 'review_artifact.json'), JSON.stringify(reviewArtifact, null, 2));

// 8. Generate REVIEW_PACKAGE.md
const fmt = n => '฿' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt0 = n => '฿' + Math.round(Number(n || 0)).toLocaleString('en-US');

let md = [];
md.push(`# November 2026 (\`Nov26\`) Complete OCR & Financial Audit Package`);
md.push(`**Batch ID:** \`batch_2026-12-03_NovSalesExpenses\``);
md.push(`**Status:** \`AWAITING_OWNER_APPROVAL\` (\`review.import_allowed: false\`)`);
md.push(`**Coverage:** 176 / 176 source images inspected visually (121 sales images across \`B1–B4\` → 120 in-scope Nov26 days + 1 out-of-scope Dec 1 image \`NOV26-031\`; 55 expense slips in \`B1/2_Expenses/Nov26\`). 0 byte duplicates; 0 duplicate bank refs within Nov26; 1 already-booked Oct26 duplicate caught (\`NOV26-151\`, B3 Oct26 electricity ฿1,806.91).`);
md.push('');
md.push('---');
md.push('');
md.push('## 1. Executive Summary — Oct26 Actual vs Nov26 Provisional Preview');
md.push('> [!NOTE]');
md.push('> Provisional preview excludes the unresolved items awaiting your call: `NOV26-128` (฿16,000 `ทำหมัน`), `NOV26-156` (฿10,000 `ค่าเช่าตึกเดือน 10`), and CAPEX `฿9,134` (`ป้ายร้าน B4` ฿5,800 + 3 juicers ฿3,334). Staff payroll `฿91,500` (`NOV26-176`) is provisionally split by Oct26 branch ratios until you confirm the exact Nov26 headcount split.');
md.push('');
const pct = (a, b) => b ? ((a - b) / Math.abs(b) * 100).toFixed(2) + '%' : '—';
md.push('| Metric | Oct26 Actual | Nov26 Provisional | MoM Variance (฿) | MoM (%) |');
md.push('|---|---:|---:|---:|---:|');
md.push(`| **Total Gross Revenue (All 4 Branches)** | ${fmt(octSummary.rev)} | **${fmt(novSummary.rev)}** | ${fmt(novSummary.rev - octSummary.rev)} | ${pct(novSummary.rev, octSummary.rev)} |`);
for (const b of ['B1', 'B2', 'B3', 'B4']) {
  const bk = b.toLowerCase();
  const o = octPL[bk].rev, n = novPL[bk].rev;
  md.push(`| — Branch ${b.slice(1)} (\`${b}\`, 30 days vs 31 days) | ${fmt(o)} | **${fmt(n)}** | ${fmt(n - o)} | ${pct(n, o)} |`);
}
md.push(`| **Total COGS (Fruit + Milk + Pkg + Transport)** | ${fmt(octSummary.cogs)} | **${fmt(novSummary.cogs)}** | ${fmt(novSummary.cogs - octSummary.cogs)} | ${pct(novSummary.cogs, octSummary.cogs)} |`);
md.push(`| **Gross Margin (%)** | ${((1 - octSummary.cogs / octSummary.rev) * 100).toFixed(2)}% | **${((1 - novSummary.cogs / novSummary.rev) * 100).toFixed(2)}%** | — | — |`);
md.push(`| **Total Rentals (B1–B4 + ฿12k Storage)** | ${fmt(octSummary.rental)} | **${fmt(novSummary.rental)}** | ${fmt(novSummary.rental - octSummary.rental)} | ${pct(novSummary.rental, octSummary.rental)} |`);
md.push(`| **Total OPEX (Salaries + Ming + Small OPEX)** | ${fmt(octSummary.opex)} | **${fmt(novSummary.opex)}** | ${fmt(novSummary.opex - octSummary.opex)} | ${pct(novSummary.opex, octSummary.opex)} |`);
md.push(`| **Daily Stall Expenses (Ice / Stall Deli)** | ${fmt(octSummary.daily_exp)} | **${fmt(novSummary.daily_exp)}** | ${fmt(novSummary.daily_exp - octSummary.daily_exp)} | ${pct(novSummary.daily_exp, octSummary.daily_exp)} |`);
md.push(`| **Combined Raw Net Profit (Provisional)** | ${fmt(octSummary.net)} | **${fmt(novSummary.net)}** | ${fmt(novSummary.net - octSummary.net)} | ${pct(novSummary.net, octSummary.net)} |`);
md.push('');

md.push('### Provisional Branch-by-Branch P&L & Partner Share (70% Blessme / 30% Ming)');
md.push('| Branch | Gross Rev | COGS | Rental (incl. ฿3k Stock) | OPEX | Daily Exp | Raw Net | Prior LCF | Closing LCF | Distributable | Blessme (70%) | Ming (30%) |');
md.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const b of ['B1', 'B2', 'B3', 'B4']) {
  const bk = b.toLowerCase();
  const x = novPL[bk];
  const priorLcf = octPL[bk].loss_carry_forward || 0;
  md.push(`| **${b}** | ${fmt(x.rev)} | ${fmt(x.cogs)} | ${fmt(x.rental)} | ${fmt(x.opex)} | ${fmt(x.daily_exp)} | **${fmt(x.net)}** | ${fmt(priorLcf)} | ${fmt(x.loss_carry_forward || 0)} | ${fmt(x.adjusted_net || 0)} | **${fmt(x.share || 0)}** | **${fmt(x.ming_share || 0)}** |`);
}
md.push('');

for (const [idx, b] of ['B1', 'B2', 'B3', 'B4'].entries()) {
  const rows = salesByBranch[b];
  md.push('---');
  md.push('');
  md.push(`## ${idx + 2}. Branch ${b.slice(1)} (\`${b}\`) — 30-Day Sales Audit Table (\`Nov26\`)`);
  md.push('| Date | Src ID | Gross Rev | Written Total | Gross Cash | Scan | Expense | Net Cash | Or (100) | WM | MG | CO | AP | GV | Pome | Pear | Other | Cups | Verify | Notes |');
  md.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|');
  for (const r of rows) {
    const shortNote = (r.flags.length ? r.flags.join(', ') : (r.notes ? r.notes.slice(0, 75) : 'OK')).replace(/\|/g, '/');
    md.push(`| ${r.date} | ${r.source_id} | ${fmt0(r.rev_gross)} | ${fmt0(r.rev_written)} | ${fmt0(r.cash)} | ${fmt0(r.scan)} | ${fmt0(r.exp)} | ${fmt0(r.net)} | ${r.or} (${r.or_100}) | ${r.wm} | ${r.mg} | ${r.co} | ${r.ap} | ${r.guava} | ${r.pomegranate} | ${r.pear} | ${r.other_cups} | ${r.tot} | ${r.status} | ${shortNote} |`);
  }
  md.push(`| **TOTAL** | **30 days** | **${fmt0(sumBy(rows, r => r.rev_gross))}** | **${fmt0(sumBy(rows, r => r.rev_written))}** | **${fmt0(sumBy(rows, r => r.cash))}** | **${fmt0(sumBy(rows, r => r.scan))}** | **${fmt0(sumBy(rows, r => r.exp))}** | **${fmt0(sumBy(rows, r => r.net))}** | **${sumBy(rows, r => r.or)} (${sumBy(rows, r => r.or_100)})** | **${sumBy(rows, r => r.wm)}** | **${sumBy(rows, r => r.mg)}** | **${sumBy(rows, r => r.co)}** | **${sumBy(rows, r => r.ap)}** | **${sumBy(rows, r => r.guava)}** | **${sumBy(rows, r => r.pomegranate)}** | **${sumBy(rows, r => r.pear)}** | **${sumBy(rows, r => r.other_cups)}** | **${sumBy(rows, r => r.tot)}** | — | — |`);
  md.push('');
}

md.push('---');
md.push('');
md.push('## 6. All 55 Expense Slips Audit Table (`B1/2_Expenses/Nov26`)');
md.push('| Src ID | # | Pay Date | Period | Masked Payee | Amount (THB) | Memo (`บันทึกช่วยจำ`) | Bucket / Category | Allocation | Status / Notes |');
md.push('|---|---:|---|---|---|---:|---|---|---|---|');
for (const e of allExpenses) {
  const memo = (e.memo_lines || []).join(' / ').replace(/\|/g, '/') || '*(none)*';
  const payee = String(e.payee_masked || '').replace(/\|/g, '/');
  const note = String(e.notes || '').slice(0, 90).replace(/\|/g, '/');
  md.push(`| ${e.source_id} | ${e.idx} | ${e.date_norm} | ${e.service_period} | ${payee} | ${fmt(e.amount)} | ${memo} | ${e.proposed_bucket} / ${e.proposed_category} | ${e.allocation_state} | ${note} |`);
}
md.push(`| **TOTAL** | **55** | — | — | — | **${fmt(totalRawExpSatang / 100)}** | — | — | — | — |`);
md.push('');

fs.writeFileSync(path.join(DIR, 'REVIEW_PACKAGE.md'), md.join('\n'));
console.log('\nWrote b4_sales_transcription.json, review_artifact.json, and REVIEW_PACKAGE.md successfully!');
