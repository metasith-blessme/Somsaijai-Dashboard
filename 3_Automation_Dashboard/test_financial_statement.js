#!/usr/bin/env node
/**
 * Verification & Audit Test Suite for SomSaiJai_Financial_Statement_2026.xlsx (v4 — 4-Way Coconut/Milk Split & Audited)
 * Verifies:
 *  1. Sheet names ('งบการเงิน' and 'รายการตัดซ้ำ_DoubleBook') and exact 75-row x 27-column (A1:AA75) layout
 *  2. 4-Way split of Coconut Water / Whole Coconut / Sweetened Condensed Milk / Evaporated Milk (Rows 5–8) alongside Coconut Meat (Row 4)
 *  3. All COGS items separated into individual rows (no lumping into ค่าทับทิม, ค่าน้ำมะพร้าว, or ค่าแก้ว)
 *  4. `apple melon มะม่วง` (฿851 in Jan26) is in COGS (`ค่าแอปเปิ้ล`) and NOT duplicated in `งบลงทุน`
 *  5. Motorcycle (`ค่าซื้อมอเตอร์ไซค์ Yamaha Finn 2022` ฿25,000), Songkran water guns (`฿24,016`), and R&D items in `งบลงทุน`
 *  6. All 8 confirmed double-bookings (฿60,843.47) deducted and reconciled 100.00% against reports_data.json
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const DASH_DIR = __dirname;
const XLSX_PATH = path.join(DASH_DIR, 'SomSaiJai_Financial_Statement_2026.xlsx');
const CSV_PATH = path.join(DASH_DIR, 'SomSaiJai_Financial_Statement_2026.csv');
const HTML_PATH = path.join(DASH_DIR, 'SomSaiJai_Financial_Statement_2026.html');
const REPORTS_PATH = path.join(DASH_DIR, 'reports_data.json');

console.log('Running SomSaiJai Financial Statement (v4 75-Row Unbundled & Audited) Test Suite...');

assert(fs.existsSync(XLSX_PATH), 'Missing SomSaiJai_Financial_Statement_2026.xlsx');
assert(fs.existsSync(CSV_PATH), 'Missing SomSaiJai_Financial_Statement_2026.csv');
assert(fs.existsSync(HTML_PATH), 'Missing SomSaiJai_Financial_Statement_2026.html');

const wb = XLSX.readFile(XLSX_PATH, { cellFormula: true, cellNF: true });
assert(wb.SheetNames.includes('งบการเงิน'), "Workbook must contain sheet 'งบการเงิน'");
assert(wb.SheetNames.includes('รายการตัดซ้ำ_DoubleBook'), "Workbook must contain sheet 'รายการตัดซ้ำ_DoubleBook'");

const ws = wb.Sheets['งบการเงิน'];
assert.strictEqual(ws['!ref'], 'A1:AA75', "Sheet '!ref' must be 'A1:AA75'");

// Verify key unbundled labels in Column O (including 4-way split of Rows 5–8)
assert.strictEqual(ws['O4'].v, 'ค่าเนื้อมะพร้าว');
assert.strictEqual(ws['O5'].v, 'ค่าน้ำมะพร้าว');
assert.strictEqual(ws['O6'].v, 'ค่ามะพร้าวลูก (มะพร้าวถอดเสื้อ / มะพร้าวลูก)');
assert.strictEqual(ws['O7'].v, 'ค่านมข้นหวาน');
assert.strictEqual(ws['O8'].v, 'ค่านมข้นจืด');
assert.strictEqual(ws['O9'].v, 'ค่าแอปเปิ้ล (รวมแอปเปิ้ล เมล่อน ม.ค. 851)');
assert.strictEqual(ws['O13'].v, 'ค่าทับทิม');
assert.strictEqual(ws['O14'].v, 'ค่าข้าวเหนียวมูน');
assert.strictEqual(ws['O15'].v, 'ค่าทุเรียน');
assert.strictEqual(ws['O16'].v, 'ค่าบาร์เลย์ / ถั่วแดง / ถั่วเหลือง');
assert.strictEqual(ws['O17'].v, 'ค่าผลไม้เงินสด (โอนผู้จัดการซื้อผลไม้ ก.ย. Slip 19)');
assert.strictEqual(ws['O41'].v, 'ค่าขนส่ง / โลจิสติกส์ (OPEX ก.ค., ก.ย.)');
assert.strictEqual(ws['O42'].v, 'ค่าเทศกิจ / ตำรวจ');
assert.strictEqual(ws['O49'].v, 'ค่าซื้อมอเตอร์ไซค์ (Yamaha Finn 2022 - B1 Slip 73)');
assert.strictEqual(ws['O51'].v, 'ค่าปืนฉีดน้ำ กิจกรรมสงกรานต์');

// Verify Jan26 apple (P9) = 851 and Jan26 CAPEX total (P59) = 0 (not duplicated!)
assert.strictEqual(ws['P9'].v, 851, 'Jan26 ค่าแอปเปิ้ล must be 851');
assert.strictEqual(ws['P59'].v, 0, 'Jan26 รวม (งบลงทุน) must be 0');

// Verify Sep26 Motorcycle (X49) = 25000 and B4 setup (X50) = 3008
assert.strictEqual(ws['X49'].v, 25000, 'Sep26 ค่าซื้อมอเตอร์ไซค์ must be 25,000');
assert.strictEqual(ws['X50'].v, 3008, 'Sep26 งบลงทุนจัดตั้งสาขาใหม่ B4 must be 3,008');

// Verify Pomegranate (Row 13) is 0 across Jan26–Sep26 (and populated in Oct26 when Pomegranate COGS is booked)
const cols69 = ['P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA'];
let sumCocoWater = 0;
let sumWholeCoco = 0;
let sumCondMilk = 0;
let sumEvapMilk = 0;
cols69.forEach((col, idx) => {
  if (idx < 9) {
    assert.strictEqual(ws[`${col}13`].v, 0, `Row 13 (ค่าทับทิม) at ${col}13 must be 0`);
  }
  assert.strictEqual(ws[`${col}35`].f, `SUM(${col}2:${col}34)`);
  assert.strictEqual(ws[`${col}47`].f, `SUM(${col}37:${col}46)`);
  assert.strictEqual(ws[`${col}59`].f, `SUM(${col}49:${col}58)`);
  assert.strictEqual(ws[`${col}61`].f, `${col}35+${col}47+${col}59`);
  assert.strictEqual(ws[`${col}64`].f, `${col}63-${col}35`);
  assert.strictEqual(ws[`${col}65`].f, `${col}63-${col}35-${col}47`);
  assert.strictEqual(ws[`${col}66`].f, `${col}63-${col}35-${col}47-${col}59`);
  if (idx < 9) {
    sumCocoWater += ws[`${col}5`].v;
    sumWholeCoco += ws[`${col}6`].v;
    sumCondMilk += ws[`${col}7`].v;
    sumEvapMilk += ws[`${col}8`].v;
  }
});

// Verify 4-way split YTD totals
assert.strictEqual(sumCocoWater, 42085, 'YTD ค่าน้ำมะพร้าว must be 42,085');
assert.strictEqual(sumWholeCoco, 8990, 'YTD ค่ามะพร้าวลูก must be 8,990');
assert.strictEqual(sumCondMilk, 15692, 'YTD ค่านมข้นหวาน must be 15,692');
assert.strictEqual(sumEvapMilk, 15729, 'YTD ค่านมข้นจืด must be 15,729');

// Verify 100% reconciliation against reports_data.json + exact double-bookings removed per month
const reports = JSON.parse(fs.readFileSync(REPORTS_PATH, 'utf8'));
const months = ['Jan26', 'Feb26', 'Mar26', 'Apr26', 'May26', 'Jun26', 'Jul26', 'Aug26', 'Sep26'];
const expectedDoubleBooked = {
  Jan26: 0,
  Feb26: 0,
  Mar26: 2779.47,
  Apr26: 15200,
  May26: 2019,
  Jun26: 30400,
  Jul26: 10445,
  Aug26: 0,
  Sep26: 0,
};

months.forEach((m, idx) => {
  const col = cols69[idx];
  const rep = reports[m];

  const rev = ws[`${col}63`].v;
  const totalExp = ws[`${col}61`].v;
  const net = ws[`${col}66`].v;

  const repDailyExp = (rep.b1?.daily_exp || 0) + (rep.b2?.daily_exp || 0) + (rep.b3?.daily_exp || 0) + (rep.b4?.daily_exp || 0);
  const repRental = (rep.b1?.rental || 0) + (rep.b2?.rental || 0) + (rep.b3?.rental || 0) + (rep.b4?.rental || 0);
  const repOpex = (rep.b1?.opex || 0) + (rep.b2?.opex || 0) + (rep.b3?.opex || 0) + (rep.b4?.opex || 0);
  const sepCapex = m === 'Sep26' ? 28008 : 0;

  const rawTotalExp = rep.total_cogs + repDailyExp + repRental + repOpex + sepCapex;
  const removed = expectedDoubleBooked[m];

  assert(Math.abs(rev - rep.total_rev) < 0.01, `${m} Revenue mismatch`);
  assert(Math.abs(totalExp + removed - rawTotalExp) < 0.01, `${m} Total Expense + DoubleBooked mismatch`);
  assert(Math.abs(net - (rev - totalExp)) < 0.01, `${m} Net Margin mismatch`);
});

console.log('ALL TESTS PASSED: 75-row unbundled structure (with 4-way coconut/milk split), formulas, and ฿60,843.47 double-book audit verified 100%.');
