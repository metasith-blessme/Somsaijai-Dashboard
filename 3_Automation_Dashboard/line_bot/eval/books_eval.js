#!/usr/bin/env node
/**
 * What Approve would book from real sheet photos, against the month sheet in the
 * branch workbook (Excel is the source of truth). Money, ice, Cash-Exp, cups per fruit
 * and Total Cups. Nothing is written to the books, LINE, or the store.
 *
 *   GEMINI_API_KEY=... node eval/books_eval.js --month Nov26 --days 2,5,8 --out nov.json --pause 4500
 *   node eval/books_eval.js --rescore nov.json --lib <other line_bot/lib>   # same readings, other code
 *   --resume nov.json keeps photos already read; --concurrency 3 reads three at a time (each read is
 *   one or two slow calls, so three at a time stays far under the free tier's 15 requests a minute).
 *
 * Nov26 photos are matched to days by the file name in each row's Source Note.
 * Oct26 photos are named by date (B2_Daily_Sales_DD-10-2026.jpg).
 * A cup column the sheet left blank and the book has as 0 counts as right: blank is not written.
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]]);
  return acc;
}, []));
const LIB = path.resolve(args.lib || path.join(__dirname, '..', 'lib'));
const ROOT = path.resolve(__dirname, '..', '..', '..');
const DASH = path.join(ROOT, '3_Automation_Dashboard');
const MONTH = args.month || 'Nov26';
const BRANCHES = String(args.branches || 'B1,B2,B3,B4').split(',');
const DAYS = args.days ? new Set(String(args.days).split(',').map(Number)) : null;
const PAUSE_MS = Number(args.pause || 4500);
const CONCURRENCY = Number(args.concurrency || 1);
const MODEL = args.model || 'gemini-3.5-flash';
const FALLBACK = args.fallback || 'gemini-3.8-flash';

const { buildReview } = require(path.join(LIB, 'normalize'));
const { applyChecks } = require(path.join(LIB, 'validate'));
const { buildChangePlan } = require(path.join(LIB, 'adapter'));

const FOLDERS = {
  Nov26: { B1: 'B1/1_Sale/Nov26', B2: 'B2/1_Sale/Nov26', B3: 'B3/1_Sale/Nov26', B4: 'B4/sale/Nov 26' },
  Oct26: { B1: 'B1/1_Sale/Oct26', B2: 'B2/1_Sale/Oct26', B3: 'B3/1_Sale/Oct26', B4: 'B4/sale/Oct26' },
};
const COLUMNS = {
  revenue: 'Revenue (฿)', cash: 'Cash (฿)', scan: 'Scan/Transfer (฿)', exp: 'Expenses (฿)', net: 'Cash-Exp (฿)',
  or: 'Orange', or_100: 'Orange (100)', wm: 'Watermelon', mg: 'Mango', co: 'Coconut', ap: 'Apple', yco: 'Young Coco',
  guava: 'Guava', pineapple: 'Pineapple', pomegranate: 'Pomegranate', pear: 'Pear', tot: 'Total Cups',
};
const MONEY = ['revenue', 'cash', 'scan', 'exp', 'net'];
const CUPS = ['or', 'or_100', 'wm', 'mg', 'co', 'ap', 'yco', 'guava', 'pineapple', 'pomegranate', 'pear'];

function sheetRows(branch) {
  const wb = XLSX.readFile(path.join(DASH, `SomSaiJai_Dashboard_${branch}_2026.xlsx`));
  const grid = XLSX.utils.sheet_to_json(wb.Sheets[MONTH], { header: 1, defval: null });
  const h = grid.findIndex(r => r && r.includes('Date'));
  return grid.slice(h + 1).filter(r => r && r[0]).map(r => Object.fromEntries(grid[h].map((k, i) => [k, r[i]])));
}

function dataset() {
  const cases = [];
  for (const branch of BRANCHES) {
    const dir = path.join(ROOT, FOLDERS[MONTH][branch]);
    const files = fs.readdirSync(dir);
    for (const r of sheetRows(branch)) {
      const dayNo = Number(String(r.Date).slice(0, 2));
      if (DAYS && !DAYS.has(dayNo)) continue;
      const named = (/\(([^)]+\.jpe?g)\)/i.exec(String(r['Source Note'] || '')) || [])[1];
      const file = named && files.includes(named) ? named : files.find(f => f.includes(`_${String(r.Date).slice(0, 2)}-${String(r.Date).slice(3, 5)}-2026.`));
      if (!file) continue;
      const truth = Object.fromEntries(Object.entries(COLUMNS).map(([k, col]) => [k, r[col]]));
      cases.push({ id: `${branch}/${file}`, branch, date: r.Date, file: path.join(dir, file), truth });
    }
  }
  return cases;
}

function booked(c, reading) {
  const review = applyChecks(buildReview({
    batchId: 'eval',
    images: [{ sourceId: c.id, sha256: 'eval', contentType: 'image/jpeg', extraction: reading.extraction, second: reading.second, secondError: reading.secondError, secondSkipped: reading.secondSkipped === true, branch_hint: c.branch }],
    now: new Date(MONTH === 'Nov26' ? '2026-12-01T05:00:00Z' : '2026-11-01T05:00:00Z'),
  }));
  const plan = buildChangePlan(review);
  const row = plan.salesLists.flatMap(l => l.rows)[0] || null;
  return { row, held: plan.held.map(h => h.reasons.join('; ')) };
}

function score(results) {
  const per = {};
  for (const f of [...MONEY, ...CUPS, 'tot']) per[f] = { right: 0, wrong: 0, missed: 0, wrongs: [] };
  const flags = {};
  for (const r of results) {
    if (!r.reading) continue;
    const { row } = r.booked;
    for (const m of String(row && row.note || '').matchAll(/\b(ICE_[A-Z_]+|CASH_[A-Z_]+)/g)) flags[m[1]] = (flags[m[1]] || 0) + 1;
    for (const f of Object.keys(per)) {
      const want = r.truth[f] == null ? 0 : r.truth[f];
      const got = row ? row[f] : undefined;
      if (got == null) { if (want === 0 && CUPS.includes(f)) per[f].right += 1; else per[f].missed += 1; }
      else if (got === want) per[f].right += 1;
      else { per[f].wrong += 1; per[f].wrongs.push(`${r.id.replace(/LINE_ALBUM_|\.jpg/g, '')} ${got}≠${want}`); }
    }
  }
  const sum = keys => keys.reduce((a, k) => ({ right: a.right + per[k].right, wrong: a.wrong + per[k].wrong, missed: a.missed + per[k].missed }), { right: 0, wrong: 0, missed: 0 });
  const pct = s => +(s.right / (s.right + s.wrong + s.missed)).toFixed(4);
  const cups = sum(CUPS);
  return {
    photos: results.length, read_errors: results.filter(r => !r.reading).length,
    money: Object.fromEntries(MONEY.map(f => [f, { ...per[f], accuracy: pct(per[f]) }])),
    tot: { ...per.tot, accuracy: pct(per.tot) },
    sku_cells: { ...cups, accuracy: pct(cups) },
    sku: Object.fromEntries(CUPS.map(f => [f, { right: per[f].right, wrong: per[f].wrong, missed: per[f].missed }])),
    sku_wrongs: CUPS.flatMap(f => per[f].wrongs.map(w => `${f} ${w}`)),
    ice_flags: flags,
  };
}

(async () => {
  let results;
  if (args.rescore) {
    results = JSON.parse(fs.readFileSync(args.rescore, 'utf8')).results.map(r => (r.reading ? { ...r, booked: booked(r, r.reading) } : r));
  } else {
    if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set');
    const { extractImage } = require(path.join(LIB, 'extractor'));
    const earlier = args.resume ? JSON.parse(fs.readFileSync(args.resume, 'utf8')).results.filter(r => r.reading) : [];
    const cases = dataset();
    const todo = cases.filter(c => !earlier.some(r => r.id === c.id));
    const fresh = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, async () => {
      while (next < todo.length) {
        const c = todo[next++];
        let reading = null; let error = null;
        try {
          const r = await extractImage({ buf: fs.readFileSync(c.file), mimeType: 'image/jpeg', apiKey: process.env.GEMINI_API_KEY, model: MODEL, fallbackModel: FALLBACK });
          reading = { extraction: r.extraction, second: r.second, secondError: r.secondError, secondSkipped: r.secondSkipped };
        } catch (err) { error = err.message || String(err); }
        const out = { id: c.id, branch: c.branch, date: c.date, truth: c.truth, reading, error };
        if (reading) out.booked = booked(c, reading);
        fresh.push(out);
        process.stderr.write(`${c.id} ${error ? 'ERROR ' + error.slice(0, 80) : 'ok'}\n`);
        if (args.out) fs.writeFileSync(args.out, JSON.stringify({ results: [...earlier, ...fresh] }, null, 2));
        await new Promise(r => setTimeout(r, PAUSE_MS));
      }
    }));
    const all = [...earlier.map(r => ({ ...r, booked: booked(r, r.reading) })), ...fresh];
    results = cases.map(c => all.find(r => r.id === c.id)).filter(Boolean);
  }
  const summary = { lib: LIB, month: MONTH, ...score(results) };
  if (args.out && !args.rescore) fs.writeFileSync(args.out, JSON.stringify({ summary, results }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
})().catch(err => { console.error(err); process.exit(1); });
