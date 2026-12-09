const { observedNumber, bookableNumber, readingsDisagreeFlag } = require('./fields');
const { classifyItem } = require('./forms');
const { monthTag, weekday, before, memoMonthConflict } = require('./dates');
const { redactText } = require('./redact');
const { OPENED } = require('./normalize');
const { iceReconcile } = require('./ice');

const KEYWORDS = [
  { bucket: 'COGS', cat: 'Durain', test: /ทุเรียน|durian|durain/i },
  { bucket: 'COGS', cat: 'Sticky Rice', test: /ข้าวเหนียว|sticky\s*rice/i },
  { bucket: 'COGS', cat: 'Orange', test: /ส้ม|orange/i },
  { bucket: 'COGS', cat: 'Watermelon', test: /แตงโม|watermelon/i },
  // "mangosteen" is not mango and "pineapple" is not apple (both were misread by plain substring matches).
  { bucket: 'COGS', cat: 'Mango', test: /มะม่วง|mango(?!steen)/i },
  { bucket: 'COGS', cat: 'Apple', test: /แอปเปิ้ล|แอปเปิล|(?<!pine)apple/i },
  { bucket: 'COGS', cat: 'Coconut', test: /มะพร้าว(?!อ่อน)|coconut/i },
  { bucket: 'COGS', cat: 'Guava', test: /ฝรั่ง|guava/i },
  { bucket: 'COGS', cat: 'Pineapple', test: /สับปะรด|pineapple/i },
  { bucket: 'COGS', cat: 'Young Coco', test: /young\s*coco|มะพร้าวอ่อน/i },
  { bucket: 'COGS', cat: 'Milk/Conden', test: /นมข้น|condensed/i },
  { bucket: 'COGS', cat: 'Packaging', test: /ฝา|แก้ว|หลอด|ถุง|packag/i },
  { bucket: 'COGS', cat: 'Ice', test: /น้ำแข็ง|\bice\b/i },
  { bucket: 'COGS', cat: 'Transportation', test: /ค่าส่ง|ขนส่ง|lalamove|freight/i },
  { bucket: 'OPEX', cat: 'Rental', test: /ค่าเช่า|rent/i },
  { bucket: 'OPEX', cat: 'Salary', test: /เงินเดือน|salary|ค่าแรง/i },
  { bucket: 'OPEX', cat: 'Utilities', test: /ค่าน้ำ|ค่าไฟ|utilities/i },
];

function menuCode(itemRaw) {
  return classifyItem(itemRaw).code;
}

function hold(held, entry) { held.push(entry); }

// Parn's books fill each Used column with the cups of that fruit.
const USED = { or: 'uo', wm: 'uw', mg: 'umg', co: 'uco_raw', ap: 'uap', guava: 'uguava', pineapple: 'upine', pomegranate: 'upome', pear: 'upear', yco: 'uyco' };
const UNREAD = ['illegible', 'ambiguous'];
const unread = field => Boolean(field && UNREAD.includes(field.state));

/** Cups on one row: Total Qty, else cash + scan tallies. Unknown when the row has marks that were not read. */
function rowCups(item) {
  const qty = observedNumber(item.qty);
  const cash = observedNumber(item.cash_qty);
  const scan = observedNumber(item.scan_qty);
  const cups = qty != null ? qty : (cash == null && scan == null ? null : (cash || 0) + (scan || 0));
  if (item.uncertain) return { state: 'unknown' };
  if (cups != null) return { state: 'known', cups };
  const marked = unread(item.qty) || unread(item.cash_qty) || unread(item.scan_qty) || unread(item.amount) || observedNumber(item.amount) != null;
  return { state: marked ? 'unknown' : 'blank' };
}

/**
 * Per-column cup counts for the books. Premium orange is also an Orange cup, so
 * or_100 <= or. A row that could not be read leaves its column (and Total Cups)
 * unknown; it is never written as 0. A blank printed row adds nothing.
 */
function cupCounts(record) {
  const sums = {};
  const unknown = new Set();
  let tot = 0;
  let totKnown = true;
  let anyCups = false;
  const money = { mangosteen_rev: { sum: 0, any: false, known: true }, bottle_rev: { sum: 0, any: false, known: true } };
  const addMoney = (key, item) => {
    const amount = observedNumber(item.amount);
    money[key].any = true;
    if (amount == null) money[key].known = false; else money[key].sum += amount;
  };
  for (const item of record.sales_items || []) {
    if (!item || item.struck) continue;
    const { code, reason } = classifyItem(item.item_raw);
    const row = rowCups(item);
    if (row.state === 'blank') continue;
    if (reason === 'bottle') {
      const size = /big|large|ใหญ่/i.test(item.item_raw) ? 'bb' : /small|เล็ก/i.test(item.item_raw) ? 'bs' : null;
      if (row.state !== 'known' || !size) { unknown.add(size || 'bb'); unknown.add(size || 'bs'); } else sums[size] = (sums[size] || 0) + row.cups;
      addMoney('bottle_rev', item);
      continue;
    }
    const codes = code === 'or_100' ? ['or', 'or_100'] : code ? [code] : [];
    if (row.state !== 'known') { codes.forEach(c => unknown.add(c)); totKnown = false; continue; }
    anyCups = true;
    tot += row.cups;
    for (const c of codes) sums[c] = (sums[c] || 0) + row.cups;
    if (code === 'mangosteen') addMoney('mangosteen_rev', item);
  }
  const counts = {};
  for (const [c, n] of Object.entries(sums)) if (!unknown.has(c)) counts[c] = n;
  const written = observedNumber(record.financials && record.financials.total_cups);
  if (written != null) counts.tot = written;
  else if (totKnown && anyCups) counts.tot = tot;
  else if (anyCups) unknown.add('tot');
  for (const [c, used] of Object.entries(USED)) if (counts[c] != null) counts[used] = counts[c];
  for (const [key, m] of Object.entries(money)) if (m.any && m.known) counts[key] = Math.round(m.sum * 100) / 100;
  return { counts, unknown: [...unknown] };
}

function salesRow(record, review, held) {
  const branch = record.branch && record.branch.state === 'observed' ? record.branch.value : null;
  const date = record.date && record.date.state === 'observed' ? record.date.value : null;
  const fin = record.financials || {};
  const ice = iceReconcile(record);
  const revenue = ice.grossTotal;
  if (record.document_type === 'stock_report') return null;
  const why = [];
  if (!branch) why.push('branch was not read');
  if (!date) why.push('date was not read');
  if (revenue == null) why.push('revenue was not read');
  if (date && before(date, '2026-04-01')) why.push('January–March is closed; this bot will not add rows there');
  if (branch && date && OPENED[branch] && before(date, OPENED[branch])) why.push(`${branch} was not open yet on ${date}`);
  // Only what stops the bot knowing where a sheet goes holds it. Sum and channel
  // mismatches are on the card; Approve books the written Total and notes them.
  // Ambiguous totals with alternatives also book (written raw_text / first alt).
  for (const issue of record.issues || []) {
    if (issue.field === 'date' || issue.field === 'branch') why.push(issue.issue);
  }
  if (why.length) {
    hold(held, { source_id: record.record_id, branch, date, reasons: [...new Set(why)] });
    return null;
  }
  if (record.document_type !== 'sales_report' && record.document_type !== 'closing_cash') {
    hold(held, { source_id: record.record_id, branch, date, reasons: [`${record.document_type} is not a sales row`] });
    return null;
  }

  const cash = ice.grossCash;
  const scan = bookableNumber(fin.scan_sales);
  const flagged = (review.checks || [])
    .filter(c => c.record_id === record.record_id && c.status === 'fail')
    .map(c => c.rule);
  for (const field of [fin.total_sales, fin.cash_sales, fin.scan_sales]) {
    const disagree = readingsDisagreeFlag(field);
    if (disagree) flagged.push(disagree);
  }
  if (ice.code) flagged.push(`${ice.code} (booked gross ${ice.grossTotal}, written ${ice.total})`);
  if (ice.cashCode) flagged.push(`${ice.cashCode} (booked cash ${ice.grossCash}, written ${ice.cash})`);
  const row = {
    branch, date, day: weekday(date), revenue,
    // A later photo of the same branch and day replaces this row; see safe_import_sales.js.
    replace: true,
    note: `LINE ${review.batch_id} sha256:${(record.source_ids[0] && review.sources.find(s => s.source_id === record.source_ids[0])?.sha256 || '').slice(0, 12)}`
      + (flagged.length ? ` | approved with flags: ${[...new Set(flagged)].join(', ')}` : ''),
  };
  // Empty when unknown. Never substitute revenue - cash.
  if (cash != null) row.cash = cash;
  if (scan != null) row.scan = scan;
  if (ice.exp != null) row.exp = ice.exp;
  if (ice.net != null) row.net = ice.net;
  const { counts, unknown } = cupCounts(record);
  Object.assign(row, counts);
  if (unknown.length) row.note += ` | cup counts not read: ${unknown.join(', ')}`;
  return { month: monthTag(date), row };
}

function expenseRows(doc, review, held) {
  const branch = doc.branch && doc.branch.state === 'observed' ? doc.branch.value : null;
  const date = doc.payment_date && doc.payment_date.state === 'observed' ? doc.payment_date.value : null;
  const amount = observedNumber(doc.payment_amount);
  const memo = (doc.memo_lines || []).join('\n');
  const reasons = [];
  if (!branch) reasons.push('paying branch was not read');
  if (!date) reasons.push('payment date was not read');
  if (amount == null) reasons.push('payment amount was not read');
  const status = doc.payment_status_raw || '';
  if (/ยกเลิก|ไม่สำเร็จ|cancel|fail/i.test(status)) reasons.push('transfer is not a completed payment');
  else if (!/สำเร็จ|success/i.test(status)) reasons.push('transfer status was not read as successful');
  if (memoMonthConflict(memo, date)) reasons.push('the memo names a different month than the payment date');
  if (/แบ่งกำไร|profit share|dividend/i.test(memo)) reasons.push('profit distribution is not an operating expense');
  const hits = KEYWORDS.filter(k => k.test.test(memo));
  const uniqueCats = [...new Set(hits.map(h => h.cat))];
  if (!reasons.length && uniqueCats.length === 0) reasons.push('the memo does not say what was bought');
  if (!reasons.length && uniqueCats.length > 1) {
    const items = (doc.items || []).filter(item => item && typeof item.line_amount === 'number' && item.item_raw);
    const check = (review.checks || []).find(c => c.record_id === doc.source_id && c.rule === 'slip_allocation');
    if (!items.length || !check || check.status !== 'pass') {
      reasons.push('mixed purchase has no line amounts that add up to the payment');
    } else {
      const split = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const itemHits = KEYWORDS.filter(k => k.test.test(String(item.item_raw)));
        if (itemHits.length !== 1) {
          hold(held, { source_id: doc.source_id, branch, date, reasons: [`could not classify a line on this mixed slip`] });
          return [];
        }
        split.push({
          idx: `${doc.sha256.slice(0, 8)}-${i + 1}`,
          branch, date,
          bucket: itemHits[0].bucket,
          cat: itemHits[0].cat,
          desc: redactText(`${review.batch_id} ${item.item_raw}`).slice(0, 180),
          amt: item.line_amount,
        });
      }
      return split;
    }
  }
  if (reasons.length) {
    hold(held, { source_id: doc.source_id, branch, date, reasons: [...new Set(reasons)] });
    return [];
  }
  const hit = hits[0];
  return [{
    idx: doc.sha256.slice(0, 12),
    branch, date,
    bucket: hit.bucket,
    cat: hit.cat,
    desc: redactText(`${review.batch_id} ${(doc.memo_lines || []).join(' / ')}`).slice(0, 180),
    amt: amount,
  }];
}

/**
 * Turn a review artifact into safe-importer change lists.
 * Rows that are still uncertain are returned in `held` and are not imported.
 */
function buildChangePlan(review) {
  const held = [];
  const grouped = new Map();
  for (const record of review.records || []) {
    const built = salesRow(record, review, held);
    if (!built) continue;
    const key = built.row.branch + '|' + built.row.date;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push({ record, built });
  }
  // The same day twice in one set: the last photo is the one staff meant.
  const sales = [...grouped.values()].map(items => items[items.length - 1].built);
  const expenseRowsFlat = [];
  for (const doc of review.expense_documents || []) {
    expenseRowsFlat.push(...expenseRows(doc, review, held));
  }
  const byMonth = new Map();
  for (const item of sales) {
    if (!byMonth.has(item.month)) byMonth.set(item.month, []);
    byMonth.get(item.month).push(item.row);
  }
  const salesLists = [...byMonth.entries()].map(([month, rows]) => ({
    batch_id: review.batch_id,
    month,
    rows,
  }));
  const expenseList = expenseRowsFlat.length ? { batch_id: review.batch_id, rows: expenseRowsFlat } : null;
  return { salesLists, expenseList, held };
}

module.exports = { buildChangePlan, menuCode, cupCounts, KEYWORDS };
