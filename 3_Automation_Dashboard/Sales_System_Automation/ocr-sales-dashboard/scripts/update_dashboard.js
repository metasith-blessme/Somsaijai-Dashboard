const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { auditRecord, normalizeExpense } = require('../../logic/business_rules');

const ROOT_DIR = path.join(__dirname, '..', '..', '..', '..');
const DASHBOARD_DIR = process.env.SOMSAIJAI_DASHBOARD_DIR || path.join(ROOT_DIR, '3_Automation_Dashboard');
const DATA_JSON = path.join(DASHBOARD_DIR, 'data.json');
const PARAMS_JSON = path.join(DASHBOARD_DIR, 'Sales_System_Automation', 'config', 'audit_params.json');

const BRANCHES = ['B1', 'B2', 'B3', 'B4'];
const MONTHS = ['Jan26', 'Feb26', 'Mar26', 'Apr26', 'May26', 'Jun26', 'Jul26', 'Aug26', 'Sep26', 'Oct26', 'Nov26', 'Dec26'];

function extractSheetData(filePath, sheetName) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const workbook = XLSX.readFile(filePath);
    const ws = workbook.Sheets[sheetName];
    if (!ws) return null;
    const json = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
    const rows = [];
    
    // Find Header Row (usually index 1 or 2)
    const headerRowIdx = json.findIndex(row => row && row.includes('Date'));
    if (headerRowIdx === -1) return null;
    
    const headers = json[headerRowIdx];
    const col = {};
    headers.forEach((h, i) => { if(h) col[h] = i; });

    for (let i = headerRowIdx + 1; i < json.length; i++) {
      const r = json[i];
      if (!r || !r[0] || ['TOTAL', 'AVG/DAY', 'AVG'].includes(String(r[0]))) continue;
      
      const rev = Number(r[col['Revenue (฿)']] || r[2]) || 0;
      const cash = Number(r[col['Cash (฿)']] || r[3]) || 0;
      const exp = Number(r[col['Expenses (฿)']] || r[4]) || 0;
      // Scan may be derived as revenue - cash ONLY when cash was actually recorded.
      // If both cells are empty the channel split is unknown, and deriving it would set
      // scan = full revenue, i.e. fabricate an observation (OCR_RULES 4.1). Leave it 0.
      const cashCell = r[col['Cash (฿)']] != null ? r[col['Cash (฿)']] : r[3];
      const cashRecorded = cashCell !== null && cashCell !== undefined && cashCell !== '';
      const scan = Number(r[col['Scan/Transfer (฿)']] || r[6]) || (cashRecorded ? rev - cash : 0);
      const net = Number(r[col['Cash-Exp (฿)']] || r[5]) || (cash - exp);
      
      const or = Number(r[col['Orange']] || r[7]) || 0;
      const or_100 = Number(r[col['Orange (100)']] || 0);
      const wm = Number(r[col['Watermelon']] || (col['Orange (100)'] ? r[9] : r[8])) || 0;
      const mg = Number(r[col['Mango']] || (col['Orange (100)'] ? r[10] : r[9])) || 0;
      const co = Number(r[col['Coconut']] || (col['Orange (100)'] ? r[11] : r[10])) || 0;
      const ap = Number(r[col['Apple']] || (col['Orange (100)'] ? r[12] : r[11])) || 0;
      const yco = Number(r[col['Young Coco']] || (col['Orange (100)'] ? r[13] : r[12])) || 0;
      const guava = Number(r[col['Guava']] || 0);
      const pineapple = Number(r[col['Pineapple']] || 0);
      const pomegranate = Number(r[col['Pomegranate']] || 0);
      const pear = Number(r[col['Pear']] || 0);
      // Absent on older sheets. A missing header is 0 and does not change the cups already stored.
      const mangosteen = Number(r[col['Mangosteen']] || 0);
      const mangosteen_lychee = Number(r[col['Mangosteen & Lychee']] || 0);
      const rambutan = Number(r[col['Rambutan']] || 0);
      const tot = Number(r[col['Total Cups']] || (col['Orange (100)'] ? r[14] : r[13])) || (or + wm + mg + co + ap + yco + guava + pineapple + pomegranate + pear + mangosteen + mangosteen_lychee + rambutan);

      rows.push({
        d: String(r[0]), day: String(r[1] || ''),
        rev, cash, exp, net, scan,
        or, or_100, wm, mg, co, ap, yco, guava, pineapple, pomegranate, pear, mangosteen, mangosteen_lychee, rambutan, tot,
        bb: Number(r[col['Bot Big']]) || 0,
        bs: Number(r[col['Bot Small']]) || 0,
        bottle_rev: Number(r[col['Bottle Revenue (฿)']]) || 0,
        uo: Number(r[col['Used Orange (basket)']]) || 0,
        uw: Number(r[col['Used Watermelon (pcs)']]) || 0,
        umg: Number(r[col['Used Mango']]) || 0,
        uco_meat: Number(r[col['Used Coco (Meat)']]) || 0,
        uco_water: Number(r[col['Used Coco (Water)']]) || 0,
        uco_conden: Number(r[col['Used Coco (Conden)']]) || 0,
        uco_raw: Number(r[col['Used Coco (Raw)']]) || 0,
        uap: Number(r[col['Used Apple']]) || 0,
        uguava: Number(r[col['Used Guava']]) || 0,
        upine: Number(r[col['Used Pineapple']]) || 0,
        upome: Number(r[col['Used Pomegranate']]) || 0,
        upear: Number(r[col['Used Pear']]) || 0,
        uyco: Number(r[col['Used Young Coco']]) || 0,
        // Only sheets with a "Mangosteen (฿)" column (B4 from Sep26) carry this; other rows are unchanged.
        ...(col['Mangosteen (฿)'] !== undefined ? { mangosteen_rev: Number(r[col['Mangosteen (฿)']]) || 0 } : {})
      });
    }
    return rows;
  } catch (e) { console.error(e); return null; }
}

function extractExpensesData(branch) {
  const filePath = path.join(DASHBOARD_DIR, `SomSaiJai_Dashboard_${branch}_2026.xlsx`);
  if (!fs.existsSync(filePath)) return [];
  try {
    const workbook = XLSX.readFile(filePath);
    const ws = workbook.Sheets['Daily_Expenses'];
    if (!ws) return [];
    const json = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
    const rows = [];
    for (let i = 3; i < json.length; i++) {
      const r = json[i];
      if (!r || !r[0]) continue;
      // Skip header rows repeated inside the sheet body (e.g. "Date | Month | Bucket").
      if (String(r[0]) === 'Date' && String(r[1]) === 'Month') continue;

      rows.push(normalizeExpense({
        date: String(r[0]),
        month: String(r[1]),
        bucket: String(r[2] || 'OPEX'),
        cat: String(r[3]),
        desc: String(r[4]),
        amt: Number(r[5]) || 0,
        branch
      }));
    }
    return rows;
  } catch (e) {
    console.error(`❌ Failed to read Daily_Expenses for ${branch}: ${e.message}`);
    return [];
  }
}

// Partner payouts must never sit in COGS/OPEX. normalizeExpense() zeroes them; this
// reports what it caught so the Excel source can be corrected at the entry point too.
function reportProfitShareReclass(expenses) {
  const reclassed = expenses.filter(e => e.bucket === 'EXCLUDED' && e.original_amt);
  if (reclassed.length === 0) return;
  const total = reclassed.reduce((s, e) => s + e.original_amt, 0);
  console.log(`\n💰 PROFIT-SHARE RECLASSED TO EXCLUDED (${reclassed.length} row(s), ฿${total.toLocaleString()}):`);
  reclassed.forEach(e => {
    console.log(`  ${e.branch} ${e.date} ${e.month} — was ${e.original_cat} ฿${e.original_amt.toLocaleString()} — "${e.desc}"`);
  });
  console.log('  Fix these rows in the source Excel (bucket=EXCLUDED, cat=Profit Distribution, amt=0).\n');
}

// ponytail: catches the "same receipt entered twice" class of bug found in past audits.
// Flags, never blocks — some same-amount same-day charges are genuinely separate (see 05/03 orange case).
function checkDuplicateExpenses(expenses) {
  const groups = {};
  expenses.forEach(e => {
    if (e.bucket === 'PENDING_REFUND' || e.bucket === 'EXCLUDED') return;
    const key = [e.branch, e.date, e.cat, e.amt].join('|');
    (groups[key] = groups[key] || []).push(e);
  });
  const dupes = Object.values(groups).filter(g => g.length > 1);
  if (dupes.length === 0) return;
  console.log(`\n⚠️  POSSIBLE DUPLICATE EXPENSES (${dupes.length} group(s)) — verify before trusting totals:`);
  dupes.forEach(g => {
    console.log(`  ${g[0].branch} ${g[0].date} ${g[0].cat} ฿${g[0].amt} — appears ${g.length}x:`);
    g.forEach(e => console.log(`    "${e.desc}"`));
  });
  console.log('  If these are real separate charges (different receipts/refs), ignore. Otherwise remove the extra row.\n');
}

function calculateAudit(result) {
  Object.keys(result.branches).forEach(branch => {
    Object.keys(result.branches[branch].sales).forEach(month => {
        result.branches[branch].sales[month].forEach(r => {
          r.audit = auditRecord(r, branch);
        });
    });
  });
}

function update() {
  console.log('--- Starting Daily Update (Dynamic Mapping) ---');
  try {
    const params = JSON.parse(fs.readFileSync(PARAMS_JSON, 'utf8'));
    const result = {
        branches: {},
        expenses: []
    };

    BRANCHES.forEach(b => {
      result.branches[b] = { sales: {} };
      const excelPath = path.join(DASHBOARD_DIR, `SomSaiJai_Dashboard_${b}_2026.xlsx`);
      MONTHS.forEach(m => {
        const data = extractSheetData(excelPath, m);
        if (data && data.length > 0) result.branches[b].sales[m] = data;
      });
      result.expenses = result.expenses.concat(extractExpensesData(b));
    });

    calculateAudit(result);
    reportProfitShareReclass(result.expenses);
    checkDuplicateExpenses(result.expenses);
    fs.writeFileSync(DATA_JSON, JSON.stringify(result, null, 2));
    console.log(`✅ Updated ${DATA_JSON}`);

    // Generate full report data. The scripts live next to the repo copy of the dashboard;
    // SOMSAIJAI_DASHBOARD_DIR tells them which workbook/JSON directory to read and write.
    console.log('--- Generating reports_data.json ---');
    const scriptDir = path.join(__dirname, '..', '..', '..');
    const childEnv = { ...process.env, SOMSAIJAI_DASHBOARD_DIR: DASHBOARD_DIR };
    execSync(`"${process.execPath}" "${path.join(scriptDir, 'gen_report.js')}"`, { stdio: 'inherit', env: childEnv });
    // Embed the newly calculated reports, not the previous run's P&L.
    execSync(`"${process.execPath}" "${path.join(scriptDir, 'sync_dashboard_html.js')}"`, { stdio: 'inherit', env: childEnv });

    if (process.argv.includes('--no-deploy')) {
      console.log('--- Skipping deploy (--no-deploy). Run `npm run deploy` when the numbers look right. ---');
      return;
    }
    execSync(`cd "${DASHBOARD_DIR}" && npx vercel --prod`, { stdio: 'inherit' });
  } catch (err) {
    console.error('❌ Update failed: ' + err.message);
    process.exitCode = 1;
  }
}
// SSJ_BUNDLE_CHECK loads this file (and xlsx) without reading or writing the books.
// Approve's real run leaves the variable unset and always calls update().
if (process.env.SSJ_BUNDLE_CHECK === '1') {
  process.stdout.write(JSON.stringify({
    ok: true,
    xlsx: require.resolve('xlsx'),
    rules: require.resolve('../../logic/business_rules'),
  }));
} else {
  update();
}
