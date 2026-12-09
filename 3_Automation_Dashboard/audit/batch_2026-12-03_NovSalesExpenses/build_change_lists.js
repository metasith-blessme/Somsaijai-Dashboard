#!/usr/bin/env node
/**
 * Build owner-approved Nov 2026 change lists for safe_import_sales.js and safe_import_expenses.js.
 * Zero production workbooks modified here.
 */
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const APPROVED_BY = 'Parn (owner)';
const APPROVED_AT = '2026-12-07T22:47:25+07:00';

const b1 = JSON.parse(fs.readFileSync(path.join(DIR, 'b1_sales_transcription.json'), 'utf8'));
const b2 = JSON.parse(fs.readFileSync(path.join(DIR, 'b2_sales_transcription.json'), 'utf8'));
const b3 = JSON.parse(fs.readFileSync(path.join(DIR, 'b3_sales_transcription.json'), 'utf8'));
const b4 = JSON.parse(fs.readFileSync(path.join(DIR, 'b4_sales_transcription.json'), 'utf8'));
const exp1 = JSON.parse(fs.readFileSync(path.join(DIR, 'expenses_batch1.json'), 'utf8'));
const exp2 = JSON.parse(fs.readFileSync(path.join(DIR, 'expenses_batch2.json'), 'utf8'));
const allExpenses = [...exp1, ...exp2].sort((a, b) => a.idx - b.idx);

const dayName = dStr => {
  const [d, m, y] = dStr.split('/').map(Number);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

function extractB3SpecialCounts(rec) {
  let pome = 0, pear = 0, v_or = 0, v_wm = 0, v_mg = 0, v_ap = 0, v_gv = 0;
  for (const m of (rec.menu_rows || [])) {
    const label = (m.item_printed || '').toLowerCase();
    const q = m.total_qty_written ?? m.calculated_qty ?? 0;
    if (!q) continue;
    if (label.includes('pomegranate')) pome += q;
    else if (label.includes('pear')) pear += q;
    else if (label.includes('volcano orange')) v_or += q;
    else if (label.includes('volcano watermelon')) v_wm += q;
    else if (label.includes('volcano mango')) v_mg += q;
    else if (label.includes('volcano apple')) v_ap += q;
    else if (label.includes('volcano guava')) v_gv += q;
  }
  return { pome, pear, v_or, v_wm, v_mg, v_ap, v_gv };
}

// Owner-approved Option B adjustments for B3 (4 ice/delivery double-add or omission days)
const B3_OPT_B = {
  '03/11/2026': { revenue: 4109, cash: 3344, scan: 765, exp: 199, net: 3145, adjNote: 'Option B: removed double-added Ice 55+Deli 144 (-199)' },
  '04/11/2026': { revenue: 6379, cash: 5385, scan: 994, exp: 55, net: 5330, adjNote: 'Option B: removed double-added Ice 55 (-55)' },
  '19/11/2026': { revenue: 7756, cash: 6384, scan: 1372, exp: 110, net: 6274, adjNote: 'Option B: removed double-added Ice 110 (-110)' },
  '26/11/2026': { revenue: 6105, cash: 4517, scan: 1588, exp: 110, net: 4407, adjNote: 'Option B: added back omitted Ice 110 (+110)' }
};

function buildBranchSalesRows(branch, records) {
  const rows = [];
  for (const r of records) {
    if (r.in_scope_nov26 === false) continue; // excludes B2 NOV26-031 (01/12/2026)
    const ns = r.normalized_summary;
    const date = ns.date;
    let revenue = ns.rev_gross_if_ice_added_back ?? ns.rev_gross ?? ns.rev ?? ns.rev_as_written;
    let cash = ns.cash;
    let scan = ns.scan;
    let exp = ns.exp || 0;
    let net = ns.net ?? (cash - exp);
    let extraNote = '';

    if (branch === 'B3' && B3_OPT_B[date]) {
      const ov = B3_OPT_B[date];
      revenue = ov.revenue;
      cash = ov.cash;
      scan = ov.scan;
      exp = ov.exp;
      net = ov.net;
      extraNote = `; ${ov.adjNote}`;
    }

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
    const bb = ns.bb || 0;
    const bs = ns.bs || 0;
    const bottle_rev = ns.bottle_rev || 0;

    rows.push({
      branch,
      date,
      day: dayName(date),
      revenue,
      cash,
      exp,
      net,
      scan,
      or,
      or_100,
      wm,
      mg,
      co,
      ap,
      yco,
      guava,
      pineapple,
      pomegranate: pome,
      pear,
      tot,
      bb,
      bs,
      uo: or,
      uw: wm,
      umg: mg,
      uco_meat: 0,
      uco_water: 0,
      uco_conden: 0,
      uco_raw: co,
      uap: ap,
      uguava: guava,
      upine: pineapple,
      upome: pome,
      upear: pear,
      uyco: yco,
      bottle_rev,
      note: `${r.source_id} (${r.filename})${extraNote}`
    });
  }
  return rows.sort((a, b) => {
    const [da, ma, ya] = a.date.split('/').map(Number);
    const [db, mb, yb] = b.date.split('/').map(Number);
    return (ya * 10000 + ma * 100 + da) - (yb * 10000 + mb * 100 + db);
  });
}

const salesRows = [
  ...buildBranchSalesRows('B1', b1.records),
  ...buildBranchSalesRows('B2', b2.records),
  ...buildBranchSalesRows('B3', b3.records_by_image_idx),
  ...buildBranchSalesRows('B4', b4.records)
];

const revByBranch = {};
for (const b of ['B1', 'B2', 'B3', 'B4']) {
  revByBranch[b] = salesRows.filter(r => r.branch === b).reduce((s, r) => s + r.revenue, 0);
}
const totalRev = Object.values(revByBranch).reduce((s, v) => s + v, 0);
console.log('Sales rows built:', salesRows.length, 'Rev by branch:', revByBranch, 'Total:', totalRev);

if (salesRows.length !== 120) throw new Error(`Expected 120 sales rows, got ${salesRows.length}`);
if (revByBranch.B1 !== 149050 || revByBranch.B2 !== 108305 || revByBranch.B3 !== 209838 || revByBranch.B4 !== 72405) {
  throw new Error('Branch revenue mismatch: ' + JSON.stringify(revByBranch));
}

const salesChangeList = {
  batch_id: 'batch_2026-12-03_NovSalesExpenses',
  month: 'Nov26',
  upgrade_headers_32: true,
  approved_by: APPROVED_BY,
  approved_at: APPROVED_AT,
  rows: salesRows
};
fs.writeFileSync(path.join(DIR, 'sales_change_list.json'), JSON.stringify(salesChangeList, null, 2));

// Build owner-approved expenses_change_list.json (strictly zero supplier/personal names or account numbers!)
// Small shared OPEX (Slips 2 & 3 = 749 + 26 = 775) split by exact Nov26 rev share
const smallTotal = 775;
const smallSplits = {};
let remSmall = smallTotal;
['B1', 'B2', 'B3', 'B4'].forEach((b, i) => {
  const pct = (revByBranch[b] / totalRev * 100).toFixed(2);
  const amt = i < 3 ? Math.round((smallTotal * revByBranch[b] / totalRev) * 100) / 100 : Math.round(remSmall * 100) / 100;
  remSmall -= amt;
  smallSplits[b] = { amt, pct };
});

const expenseRows = [
  // Shared COGS Pool (booked on B1; allocated across B1-B4 by usage or rev share in business_rules.js)
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Watermelon', desc: 'แตงโม พ.ย. 500 ลูก (Slips 4, 32, 41, 49; pool by usage)', amt: 40300 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Orange', desc: 'ส้ม พ.ย. (Slips 10, 15, 31, 40, 47 ไม่รวมค่าส่ง; pool by usage)', amt: 22000 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Pomegranate', desc: 'ทับทิม พ.ย. (Slips 5, 13, 24, 33, 36, 42, 43, 48, 53; pool by usage)', amt: 17640 },
  { branch: 'B1', date: '23/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Packaging', desc: 'แก้ว ฝา ทิชชู่ หลอด พ.ย. (Slip 46; pool by rev share)', amt: 16873 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Mango', desc: 'มะม่วง พ.ย. 235 โล (Slips 16, 26, 37, 39; pool by usage)', amt: 14100 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Milk/Conden', desc: 'นมข้นหวาน + นมข้นจืด พ.ย. (Slips 18, 19, 20, 21; pool by coconut usage)', amt: 13015 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Guava', desc: 'ฝรั่ง พ.ย. 580 โล (Slips 12, 17, 25, 34, 38, 44, 50, 51, 54; pool by usage)', amt: 11640 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Pear', desc: 'สาลี่ พ.ย. (Slips 5, 13, 24, 33, 36, 42, 52, 53; pool by usage)', amt: 9700 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Apple', desc: 'แอปเปิ้ล พ.ย. (Slips 5, 24, 33, 36, 42, 43, 48, 53; pool by usage)', amt: 9100 },
  { branch: 'B1', date: '22/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Coconut Meat', desc: 'เนื้อมะพร้าว พ.ย. 40 โล (Slip 45; pool by usage)', amt: 4000 },
  { branch: 'B1', date: '22/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Coconut Water', desc: 'น้ำมะพร้าว พ.ย. 40 ลิตร (Slip 45; pool by usage)', amt: 1800 },
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'COGS', cat: 'Transportation', desc: 'ค่าขนส่งผลไม้ พ.ย. (ส้ม 5x120 + มะพร้าว 350; Slips 10, 15, 31, 40, 45, 47; pool by rev share)', amt: 950 },

  // Rentals (Direct branch + 1/4 shared storage rent)
  { branch: 'B1', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B1 เดือนพฤศจิกายน (Slip 22)', amt: 35000 },
  { branch: 'B2', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B2 เดือนพฤศจิกายน (Slip 29)', amt: 30000 },
  { branch: 'B3', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B3 เดือนพฤศจิกายน (Slip 28)', amt: 18780.22 },
  { branch: 'B4', date: '30/10/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าที่ B4 เดือนพฤศจิกายน (Slip 1 ชำระ 30/10)', amt: 30684 },
  { branch: 'B1', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าคลังสต็อก เดือนพฤศจิกายน (1/4 split B1; Slip 23)', amt: 3000 },
  { branch: 'B2', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าคลังสต็อก เดือนพฤศจิกายน (1/4 split B2; Slip 23)', amt: 3000 },
  { branch: 'B3', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าคลังสต็อก เดือนพฤศจิกายน (1/4 split B3; Slip 23)', amt: 3000 },
  { branch: 'B4', date: '09/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Rental', desc: 'ค่าเช่าคลังสต็อก เดือนพฤศจิกายน (1/4 split B4; Slip 23)', amt: 3000 },

  // Salaries (Staff payroll: Slip 55 ฿91,500 + Pre-salary ฿20,500 = ฿112,000; Manager wage: Slip 11 ฿20,000 / 4)
  { branch: 'B1', date: '30/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'เงินเดือนพนักงาน B1 พ.ย. (พนักงานประจำ 2 คน; โอนสลิป 55 ฿19,500 + Pre-salary ฿7,000)', amt: 26500 },
  { branch: 'B1', date: '04/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'ค่าจ้างผู้จัดการร้าน พ.ย. (1/4 ของ ฿20,000; Slip 11)', amt: 5000 },
  { branch: 'B2', date: '30/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'เงินเดือนพนักงาน B2 พ.ย. (พนักงานประจำ 1 คน; โอนสลิป 55 ฿10,500 + Pre-salary ฿3,000)', amt: 13500 },
  { branch: 'B2', date: '04/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'ค่าจ้างผู้จัดการร้าน พ.ย. (1/4 ของ ฿20,000; Slip 11)', amt: 5000 },
  { branch: 'B3', date: '30/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'เงินเดือนพนักงาน B3 พ.ย. (พนักงานประจำ 3 คน; โอนสลิป 55 ฿35,000 + Pre-salary ฿10,000)', amt: 45000 },
  { branch: 'B3', date: '04/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'ค่าจ้างผู้จัดการร้าน พ.ย. (1/4 ของ ฿20,000; Slip 11)', amt: 5000 },
  { branch: 'B4', date: '30/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'เงินเดือนพนักงาน B4 พ.ย. (พนักงานประจำ 2 คน; โอนสลิป 55 ฿26,500 + Pre-salary ฿500)', amt: 27000 },
  { branch: 'B4', date: '04/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Salary', desc: 'ค่าจ้างผู้จัดการร้าน พ.ย. (1/4 ของ ฿20,000; Slip 11)', amt: 5000 },

  // Direct Branch Equipment & Signage (owner-approved OPEX per branch)
  { branch: 'B4', date: '07/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: 'ป้ายร้าน B4 พ.ย. (Slip 14)', amt: 5800 },
  { branch: 'B1', date: '03/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: 'เครื่องสกัดเย็น 1 เครื่อง B1 (Slip 6)', amt: 1087 },
  { branch: 'B2', date: '03/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: 'เครื่องสกัดเย็น 1 เครื่อง B2 (Slip 9)', amt: 1087 },
  { branch: 'B3', date: '03/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: 'เครื่องสกัดเย็น 1 เครื่อง B3 (Slip 8)', amt: 1160 },

  // Shared Small OPEX (Slips 2 & 3 = ฿775 split by Nov26 rev share)
  { branch: 'B1', date: '01/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: `ป้ายไฟ 2 อัน + ที่บดน้ำแข็ง พ.ย. (Slips 2, 3; B1 portion ${smallSplits.B1.pct}%)`, amt: smallSplits.B1.amt },
  { branch: 'B2', date: '01/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: `ป้ายไฟ 2 อัน + ที่บดน้ำแข็ง พ.ย. (Slips 2, 3; B2 portion ${smallSplits.B2.pct}%)`, amt: smallSplits.B2.amt },
  { branch: 'B3', date: '01/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: `ป้ายไฟ 2 อัน + ที่บดน้ำแข็ง พ.ย. (Slips 2, 3; B3 portion ${smallSplits.B3.pct}%)`, amt: smallSplits.B3.amt },
  { branch: 'B4', date: '01/11/2026', month: 'Nov26', bucket: 'OPEX', cat: 'Other OPEX', desc: `ป้ายไฟ 2 อัน + ที่บดน้ำแข็ง พ.ย. (Slips 2, 3; B4 portion ${smallSplits.B4.pct}%)`, amt: smallSplits.B4.amt },

  // CAPEX / Investment (owner decision #2: Slip 7 ฿16,000 booked to Investment, excluded from monthly P&L)
  { branch: 'B1', date: '04/11/2026', month: 'Nov26', bucket: 'CAPEX', cat: 'Investment', desc: 'งบลงทุน พ.ย. (Slip 7; owner-classified CAPEX)', amt: 16000 }
];

// Conservation check in integer satang
const rawSlipsSatang = allExpenses.reduce((s, e) => s + Math.round(e.amount * 100), 0);
const excludedSatang = Math.round((1806.91 + 5755 + 10000) * 100);
const preSalarySatang = Math.round(20500 * 100);
const bookedSatang = expenseRows.reduce((s, r) => s + Math.round(r.amt * 100), 0);
const expectedBookedSatang = rawSlipsSatang - excludedSatang + preSalarySatang;

console.log('Conservation check (THB):', {
  raw_55_slips: (rawSlipsSatang / 100).toFixed(2),
  excluded_3_slips: (excludedSatang / 100).toFixed(2),
  pre_salary_added: (preSalarySatang / 100).toFixed(2),
  expected_booked: (expectedBookedSatang / 100).toFixed(2),
  actual_booked: (bookedSatang / 100).toFixed(2),
  diff: ((bookedSatang - expectedBookedSatang) / 100).toFixed(2)
});
if (bookedSatang !== expectedBookedSatang) {
  throw new Error(`Conservation check failed! Diff = ${(bookedSatang - expectedBookedSatang) / 100}`);
}

// Verify zero forbidden personal data tokens in descriptions
const FORBIDDEN = /นาย |นาง |น\.ส\.|MR\. AUNG|เมธาสิทธิ์|ฐิติภูมิ|ฐนกร|ประนอม|กสิณา|สุพิชญา|ศิริพร|เพ็ญวิไล|เยาวเรศ|รวันดา|ชัยวัฒน์|วิชาญ|สาวิตตรี|BBL X|KBANK|SCB /;
for (const r of expenseRows) {
  if (FORBIDDEN.test(r.desc)) throw new Error(`Forbidden personal data in desc: ${r.desc}`);
}

const expensesChangeList = {
  batch_id: 'batch_2026-12-03_NovSalesExpenses',
  month: 'Nov26',
  approved_by: APPROVED_BY,
  approved_at: APPROVED_AT,
  excluded_slips: [
    { source_id: 'NOV26-151', idx: 30, amt: 1806.91, reason: 'Duplicate already booked in B3 Oct26 (IMG_4431.JPG)' },
    { source_id: 'NOV26-148', idx: 27, amt: 5755.00, reason: 'Owner internal self-transfer (ttb -> BBL)' },
    { source_id: 'NOV26-156', idx: 35, amt: 10000.00, reason: 'Owner decision #3: transfer to mother account, excluded from shop P&L' }
  ],
  rows: expenseRows
};
fs.writeFileSync(path.join(DIR, 'expenses_change_list.json'), JSON.stringify(expensesChangeList, null, 2));
console.log('Wrote sales_change_list.json (' + salesRows.length + ' rows) and expenses_change_list.json (' + expenseRows.length + ' rows) cleanly!');
