#!/usr/bin/env node
/**
 * SomSaiJai 2026 (รายจ่ายปี69) All-Branches Financial Statement Generator (v4 — 4-Way Split for Coconut Water / Whole Coconut / Condensed Milk / Evaporated Milk)
 *
 * Implements all owner instructions (22 Oct 2026):
 *  1. `apple melon มะม่วง` (฿851 in Jan26) is included in COGS (`ค่าแอปเปิ้ล`) and NOT duplicated in `งบลงทุน`;
 *     the misleading `apple melon มะม่วง` label in `งบลงทุน` is removed completely.
 *  2. All COGS items are separated into individual rows — nothing is lumped into `ค่าทับทิม`, `ค่าน้ำมะพร้าว`, or `ค่าแก้ว`.
 *  3. Specifically separates Coconut & Milk into 5 distinct rows:
 *     - Row 4: `ค่าเนื้อมะพร้าว` (Coconut Meat)
 *     - Row 5: `ค่าน้ำมะพร้าว` (Coconut Water)
 *     - Row 6: `ค่ามะพร้าวลูก` (Whole / Peeled Coconuts)
 *     - Row 7: `ค่านมข้นหวาน` (Sweetened Condensed Milk)
 *     - Row 8: `ค่านมข้นจืด` (Evaporated Milk)
 *  4. Misclassified fruit/milk/packaging slips are moved to their true COGS rows.
 *  5. Jul26 (฿9,656) & Sep26 (฿12,400) OPEX transport stays in `SG&A` on its own clear row (`ค่าขนส่ง / โลจิสติกส์ (OPEX)`),
 *     alongside separate `SG&A` rows for `ค่าเทศกิจ / ตำรวจ`, `ค่าทำความสะอาด / ซักล้าง`, `ค่ารักษาพยาบาลพนักงาน`, etc.
 *  6. Motorcycle purchase (`ค่าซื้อมอเตอร์ไซค์ Yamaha Finn 2022` ฿25,000 in Sep26), Songkran water guns (`฿24,016` in Apr26),
 *     July experimental menu R&D (`฿440.75 + ฿810 = ฿1,250.75` in Jul26), and B4 store setup (`฿3,008` in Sep26) are placed in `งบลงทุน + ค่าเสื่อม`
 *     with transparent, explicit line labels.
 *  7. All 8 confirmed double-bookings (totaling ฿60,843.47 across Mar26–Jul26) are deducted in the statement, with a
 *     100% mathematical reconciliation bridge back to raw `data.json` / `reports_data.json`.
 */

const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const DASHBOARD_DIR = __dirname;
const DATA_PATH = path.join(DASHBOARD_DIR, 'data.json');
const REPORTS_PATH = path.join(DASHBOARD_DIR, 'reports_data.json');
const OUT_XLSX = path.join(DASHBOARD_DIR, 'SomSaiJai_Financial_Statement_2026.xlsx');
const OUT_CSV = path.join(DASHBOARD_DIR, 'SomSaiJai_Financial_Statement_2026.csv');
const OUT_HTML = path.join(DASHBOARD_DIR, 'SomSaiJai_Financial_Statement_2026.html');

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const reports = JSON.parse(fs.readFileSync(REPORTS_PATH, 'utf8'));

const MONTHS = ['Jan26', 'Feb26', 'Mar26', 'Apr26', 'May26', 'Jun26', 'Jul26', 'Aug26', 'Sep26', 'Oct26', 'Nov26', 'Dec26'];

// Define the complete unbundled row layout (Rows 1..75)
const ROW_DEFS = [
  { row: 1, key: 'header', label68: 'รายจ่ายปี68', val68Dec: 12, label69: 'รายจ่ายปี69', type: 'header' },

  // === SECTION 1: COGS (Rows 2..34, Total at Row 35) ===
  { row: 2, key: 'orange', label68: 'ค่าส้ม (ถึง 31)', val68Dec: 57201, label69: 'ค่าส้ม', section: 'COGS' },
  { row: 3, key: 'watermelon', label68: 'ค่าแตงโม (ถึง 31)', val68Dec: 25433, label69: 'ค่าแตงโม', section: 'COGS' },
  { row: 4, key: 'coconut_meat', label68: '', val68Dec: null, label69: 'ค่าเนื้อมะพร้าว', section: 'COGS' },
  { row: 5, key: 'coconut_water', label68: '', val68Dec: null, label69: 'ค่าน้ำมะพร้าว', section: 'COGS' },
  { row: 6, key: 'coconut_whole', label68: '', val68Dec: null, label69: 'ค่ามะพร้าวลูก (มะพร้าวถอดเสื้อ / มะพร้าวลูก)', section: 'COGS' },
  { row: 7, key: 'milk_sweet', label68: '', val68Dec: null, label69: 'ค่านมข้นหวาน', section: 'COGS' },
  { row: 8, key: 'milk_evap', label68: '', val68Dec: null, label69: 'ค่านมข้นจืด', section: 'COGS' },
  { row: 9, key: 'apple', label68: '', val68Dec: null, label69: 'ค่าแอปเปิ้ล (รวมแอปเปิ้ล เมล่อน ม.ค. 851)', section: 'COGS' },
  { row: 10, key: 'mango', label68: '', val68Dec: null, label69: 'ค่ามะม่วง', section: 'COGS' },
  { row: 11, key: 'guava', label68: '', val68Dec: null, label69: 'ค่าฝรั่ง', section: 'COGS' },
  { row: 12, key: 'pineapple', label68: '', val68Dec: null, label69: 'ค่าสับปะรด', section: 'COGS' },
  { row: 13, key: 'pomegranate', label68: 'ค่าทับทิม', val68Dec: 2110, label69: 'ค่าทับทิม', section: 'COGS' },
  { row: 14, key: 'sticky_rice', label68: '', val68Dec: null, label69: 'ค่าข้าวเหนียวมูน', section: 'COGS' },
  { row: 15, key: 'durian', label68: '', val68Dec: null, label69: 'ค่าทุเรียน', section: 'COGS' },
  { row: 16, key: 'grains_beans', label68: '', val68Dec: null, label69: 'ค่าบาร์เลย์ / ถั่วแดง / ถั่วเหลือง', section: 'COGS' },
  { row: 17, key: 'fruit_cash_pool', label68: '', val68Dec: null, label69: 'ค่าผลไม้เงินสด (โอนผู้จัดการซื้อผลไม้ ก.ย. Slip 19)', section: 'COGS' },
  { row: 18, key: 'manager_cogs_other', label68: '', val68Dec: null, label69: 'ค่าซื้อของหน้างานโดยผู้จัดการ (ส.ค. ไม่มีบิลย่อย)', section: 'COGS' },
  { row: 19, key: 'unknown_cogs_other', label68: '', val68Dec: null, label69: 'วัตถุดิบอื่นไม่ระบุชื่อในสลิป (Unknown COGS)', section: 'COGS' },
  { row: 20, key: 'cups', label68: 'ค่าแก้ว', val68Dec: 8517, label69: 'ค่าแก้ว (และบรรจุภัณฑ์รวม ก.ย.)', section: 'COGS' },
  { row: 21, key: 'shopee_unitemized', label68: '', val68Dec: null, label69: 'ค่าสั่งซื้อบรรจุภัณฑ์/วัสดุ Shopee [bank] (รอแยกบิลย่อย)', section: 'COGS' },
  { row: 22, key: 'fruit_boxes', label68: '', val68Dec: null, label69: 'ค่ากล่องใส่ทุเรียนและผลไม้', section: 'COGS' },
  { row: 23, key: 'lids', label68: 'ค่าฝา', val68Dec: 1459, label69: 'ค่าฝา', section: 'COGS' },
  { row: 24, key: 'straws', label68: 'ค่าหลอด', val68Dec: 135, label69: 'ค่าหลอด', section: 'COGS' },
  { row: 25, key: 'bag_small', label68: 'ค่าถุงพลาสติกเล็ก', val68Dec: 417, label69: 'ค่าถุงพลาสติกเล็ก', section: 'COGS' },
  { row: 26, key: 'bag_large', label68: 'ค่าถุงพลาสติกใหญ่', val68Dec: 0, label69: 'ค่าถุงพลาสติกใหญ่', section: 'COGS' },
  { row: 27, key: 'ice', label68: 'ค่าน้ำแข็ง (ถึง31)', val68Dec: 2670, label69: 'ค่าน้ำแข็ง (บิลน้ำแข็ง + น้ำแข็งรายวันหน้าแผง)', section: 'COGS' },
  { row: 28, key: 'transport_cogs', label68: 'ค่าขนส่ง (ถึง 31)', val68Dec: 6049, label69: 'ค่าขนส่ง (COGS)', section: 'COGS' },
  { row: 29, key: 'bottle_200', label68: 'ขวด ฝาเล็ก (200 ml)', val68Dec: 0, label69: 'ขวด ฝาเล็ก (200 ml)', section: 'COGS' },
  { row: 30, key: 'bottle_1000', label68: 'ขวด ฝาใหญ่ (1000 ml)', val68Dec: 314, label69: 'ขวด ฝาใหญ่ (1000 ml)', section: 'COGS' },
  { row: 31, key: 'trash_bags', label68: 'ถุงขยะ', val68Dec: 0, label69: 'ถุงขยะ', section: 'COGS' },
  { row: 32, key: 'gloves', label68: 'ถุงมือ', val68Dec: 0, label69: 'ถุงมือ', section: 'COGS' },
  { row: 33, key: 'dishwashing', label68: 'อุปกรณ์ล้างจาน', val68Dec: 0, label69: 'อุปกรณ์ล้างจาน', section: 'COGS' },
  { row: 34, key: 'tissue', label68: 'ทิชชู่', val68Dec: 165, label69: 'ทิชชู่', section: 'COGS' },
  { row: 35, key: 'total_gp_cost', label68: 'รวม (GP)', val68Dec: 104470, label69: 'รวม (GP)', type: 'subtotal_cogs' },

  // === SECTION 2: SG&A (Rows 36..47) ===
  { row: 36, key: 'sga_header', label68: 'SG&A', val68Dec: null, label69: 'SG&A', type: 'section' },
  { row: 37, key: 'shop_rent', label68: 'ค่าเช่า', val68Dec: 30000, label69: 'ค่าเช่าหน้าร้าน (B1–B4)', section: 'SGA' },
  { row: 38, key: 'utilities', label68: '', val68Dec: null, label69: 'ค่าน้ำ + ค่าไฟ', section: 'SGA' },
  { row: 39, key: 'labour', label68: 'ค่าแรงคนงาน', val68Dec: 19000, label69: 'ค่าแรงคนงาน', section: 'SGA' },
  { row: 40, key: 'warehouse_rent', label68: 'ค่าเช่าคลัง', val68Dec: 12000, label69: 'ค่าเช่าคลัง (Stock)', section: 'SGA' },
  { row: 41, key: 'transport_opex', label68: '', val68Dec: null, label69: 'ค่าขนส่ง / โลจิสติกส์ (OPEX ก.ค., ก.ย.)', section: 'SGA' },
  { row: 42, key: 'police_fee', label68: '', val68Dec: null, label69: 'ค่าเทศกิจ / ตำรวจ', section: 'SGA' },
  { row: 43, key: 'cleaning_fee', label68: '', val68Dec: null, label69: 'ค่าทำความสะอาด / ซักล้าง', section: 'SGA' },
  { row: 44, key: 'medical_fee', label68: '', val68Dec: null, label69: 'ค่ารักษาพยาบาลพนักงาน (หมอเอ)', section: 'SGA' },
  { row: 45, key: 'misc_opex', label68: '', val68Dec: null, label69: 'ค่ายกของ / ปริ้นเอกสาร / เบ็ดเตล็ดร้าน', section: 'SGA' },
  { row: 46, key: 'unknown_opex', label68: '', val68Dec: null, label69: 'สลิป OPEX ไม่ระบุรายละเอียด (Unknown OPEX)', section: 'SGA' },
  { row: 47, key: 'total_sga_cost', label68: 'รวม (SG&A)', val68Dec: 61000, label69: 'รวม (SG&A)', type: 'subtotal_sga' },

  // === SECTION 3: งบลงทุน + ค่าเสื่อม (Rows 48..59) ===
  { row: 48, key: 'capex_header', label68: 'งบลงทุน + ค่าเสื่อม', val68Dec: null, label69: 'งบลงทุน + ค่าเสื่อม', type: 'section' },
  { row: 49, key: 'motorcycle', label68: 'เจ๊มาย ', val68Dec: 20000, label69: 'ค่าซื้อมอเตอร์ไซค์ (Yamaha Finn 2022 - B1 Slip 73)', section: 'CAPEX' },
  { row: 50, key: 'b4_setup', label68: '', val68Dec: null, label69: 'งบลงทุนจัดตั้งสาขาใหม่ B4 (เตา/ไฟ/หมวก/ยกรถ Slips 37,38,40,66)', section: 'CAPEX' },
  { row: 51, key: 'songkran_watergun', label68: '', val68Dec: null, label69: 'ค่าปืนฉีดน้ำ กิจกรรมสงกรานต์', section: 'CAPEX' },
  { row: 52, key: 'signage_tent_umb', label68: 'ป้าย', val68Dec: 785, label69: 'ค่าป้ายเมนู ร่ม เต็นท์ และตกแต่งร้าน', section: 'CAPEX' },
  { row: 53, key: 'kiosk_tables', label68: 'คีออส', val68Dec: 0, label69: 'ค่าโต๊ะพับ โต๊ะสแตนเลส ลิ้นชักเก็บเงิน พรม ผ้าปิดร้าน (เดิมแถวคีออส)', section: 'CAPEX' },
  { row: 54, key: 'juicers', label68: 'ค่าเครื่องทำน้ำผลไม้ทั้งหลาย', val68Dec: 0, label69: 'ค่าเครื่องทำน้ำผลไม้ทั้งหลาย (เครื่องสกัดเย็น)', section: 'CAPEX' },
  { row: 55, key: 'cctv_lights', label68: 'ค่าปลั๊กและอุปกรณ์ไฟแต่งร้าน', val68Dec: 0, label69: 'ค่ากล้องวงจรปิด ปลั๊ก และอุปกรณ์ไฟแต่งร้าน', section: 'CAPEX' },
  { row: 56, key: 'kitchen_tools', label68: 'ค่าอุปกรณ์เครื่องครัวภายในร้าน', val68Dec: 0, label69: 'ค่าอุปกรณ์เครื่องครัวภายในร้าน รถเข็น มีด ตะกร้า', section: 'CAPEX' },
  { row: 57, key: 'rd_avocado', label68: '', val68Dec: null, label69: 'วัตถุดิบทดลองเมนูใหม่: Avocado milk (ก.ค. Slip 74)', section: 'CAPEX' },
  { row: 58, key: 'rd_other', label68: '', val68Dec: null, label69: 'งบลงทุน - ทดลองเมนูอื่นๆ (ก.ค. Slip 8)', section: 'CAPEX' },
  { row: 59, key: 'total_capex_cost', label68: 'รวม (งบลงทุน + ค่าเสื่อม)', val68Dec: 20785, label69: 'รวม (งบลงทุน + ค่าเสื่อม)', type: 'subtotal_capex' },

  // === SUMMARY & KPI SECTION (Rows 60..75) ===
  { row: 60, key: 'blank_1', label68: '', val68Dec: null, label69: '', type: 'blank' },
  { row: 61, key: 'total_expense', label68: 'รวมค่าใช้จ่าย', val68Dec: 186255, label69: 'รวมค่าใช้จ่าย', type: 'total_expense' },
  { row: 62, key: 'blank_2', label68: '', val68Dec: null, label69: '', type: 'blank' },
  { row: 63, key: 'revenue', label68: 'ยอดขาย', val68Dec: 266190, label69: 'ยอดขาย', type: 'revenue' },
  { row: 64, key: 'gp_baht', label68: 'GP(หักต้นทุนวัตถุดิบ)', val68Dec: 161720, label69: 'GP(หักต้นทุนวัตถุดิบ)', type: 'gp_baht' },
  { row: 65, key: 'ebitda_baht', label68: 'EBITDA', val68Dec: 100720, label69: 'EBITDA', type: 'ebitda_baht' },
  { row: 66, key: 'net_baht', label68: 'Net Margin', val68Dec: 79935, label69: 'Net Margin', type: 'net_baht' },
  { row: 67, key: 'blank_3', label68: '', val68Dec: null, label69: '', type: 'blank' },
  { row: 68, key: 'blank_4', label68: '', val68Dec: null, label69: '', type: 'blank' },
  { row: 69, key: 'revenue_ref', label68: 'ยอดขาย', val68Dec: 266190, label69: 'ยอดขาย', type: 'revenue_ref' },
  { row: 70, key: 'gp_pct', label68: 'GP(หักต้นทุนวัตถุดิบ)', val68Dec: 161720 / 266190, label69: 'GP(หักต้นทุนวัตถุดิบ)', type: 'pct' },
  { row: 71, key: 'ebitda_pct', label68: 'EBITDA', val68Dec: 100720 / 266190, label69: 'EBITDA', type: 'pct' },
  { row: 72, key: 'net_pct', label68: 'Net Margin', val68Dec: 79935 / 266190, label69: 'Net Margin', type: 'pct' },
  { row: 73, key: 'blank_5', label68: '', val68Dec: null, label69: '', type: 'blank' },
  { row: 74, key: 'partner_blessme', label68: '', val68Dec: 47961, label69: 'Blessme (60% ม.ค.–มิ.ย. / 70% ก.ค.–ธ.ค.)', type: 'partner' },
  { row: 75, key: 'partner_ming', label68: '', val68Dec: 31974, label69: 'Main / Ming (40% ม.ค.–มิ.ย. / 30% ก.ค.–ธ.ค.)', type: 'partner' },
];

const ROW_BY_KEY = {};
for (const def of ROW_DEFS) {
  ROW_BY_KEY[def.key] = def.row;
}

const grid = {};
for (const def of ROW_DEFS) {
  grid[def.row] = {};
  for (const m of MONTHS) grid[def.row][m] = 0;
}

function add(key, m, amount) {
  const r = ROW_BY_KEY[key];
  if (!r) throw new Error(`Unknown row key: ${key}`);
  grid[r][m] += amount;
}

const doubleBookingsRemoved = [];
const doubleBookingByMonth = {};
for (const m of MONTHS) doubleBookingByMonth[m] = 0;

function recordDoubleBooking(e, removedAmt, reason) {
  doubleBookingsRemoved.push({
    month: e.month,
    date: e.date,
    branch: e.branch,
    bucket: e.bucket,
    cat: e.cat,
    desc: e.desc,
    removedAmt,
    reason,
  });
  doubleBookingByMonth[e.month] += removedAmt;
}

/**
 * Helper: split Condensed & Evaporated Milk slips into `milk_sweet` (ค่านมข้นหวาน) and `milk_evap` (ค่านมข้นจืด)
 */
function routeMilkSlip(e) {
  const m = e.month;
  const amt = Number(e.amt) || 0;
  const d = (e.desc || '').trim();

  // Combined Sweetened Condensed + Evaporated Milk slips:
  // 1) Apr26 29/04/2026 (amt=2160): "นมข้นหวาน1ลัง 836" (+ นมข้นจืด 2 ลัง 1,324)
  if (d.includes('นมข้นหวาน1ลัง 836') && amt === 2160) {
    add('milk_sweet', m, 836);
    add('milk_evap', m, amt - 836); // 1,324
  }
  // 2) Apr26 29/04/2026 (amt=2240): "นมข้นหวาน 2 ลัง 1,602 + นมข้นจืด 1 ลัง 638"
  else if (d.includes('นมข้นหวาน 2 ลัง 1,602') && amt === 2240) {
    add('milk_sweet', m, 1602);
    add('milk_evap', m, 638);
  }
  // 3) May26 09/05/2026 (amt=4047): "นมข้น 3 ลัง 2,568 + นมข้นจืด 2 ลัง 1,479"
  else if (d.includes('นมข้น 3 ลัง 2,568') && amt === 4047) {
    add('milk_sweet', m, 2568);
    add('milk_evap', m, 1479);
  }
  // 4) Jun26 24/06/2026 (amt=5020): "นมข้นจืด 2,221" (+ นมข้นหวาน 2,799)
  else if (d.includes('นมข้นจืด 2,221') && amt === 5020) {
    add('milk_evap', m, 2221);
    add('milk_sweet', m, amt - 2221); // 2,799
  }
  // 5) Jul26 24/07/2026 (amt=2127): "นมข้นหวาน 1 ลัง 785 + นมข้นจืด 2 ลัง 1,342"
  else if (d.includes('นมข้นหวาน 1 ลัง 785') && amt === 2127) {
    add('milk_sweet', m, 785);
    add('milk_evap', m, 1342);
  }
  // 6) Aug26 10/08/2026 (amt=2049): "นมข้นหวาน 717x2 = 1,434 + นมข้นจืด 615"
  else if (d.includes('นมข้นหวาน 717x2 = 1,434') && amt === 2049) {
    add('milk_sweet', m, 1434);
    add('milk_evap', m, 615);
  }
  // Pure Sweetened Condensed Milk slips
  else if (d.includes('นมข้นหวาน')) {
    add('milk_sweet', m, amt);
  }
  // Pure Evaporated Milk slips (นมข้นจืด / ค่านม)
  else {
    add('milk_evap', m, amt);
  }
}

/**
 * Helper: split Coconut slips into `coconut_meat`, `coconut_water`, `coconut_whole`, or milk
 */
function routeCoconutSlip(e) {
  const m = e.month;
  const amt = Number(e.amt) || 0;
  const d = (e.desc || '').trim();

  // Condensed/Evaporated Milk booked under Coconut (in Jul26/Aug26)
  if (d.includes('นมข้น')) {
    routeMilkSlip(e);
    return;
  }

  // Pure Coconut Meat slips
  if (e.cat === 'Coconut Meat') {
    add('coconut_meat', m, amt);
    return;
  }

  // Whole / Peeled Coconuts (ค่ามะพร้าวลูก):
  // 1) Apr26 04/04/2026 (amt=1980): "ค่ามะพร้าว 26 60ลูก 1560"
  if (d.includes('60ลูก') && amt === 1980) {
    add('coconut_whole', m, amt);
    return;
  }
  // 2) May26 16/05/2026 (amt=2400): "มะพร้าว 20 โล"
  if (d === 'มะพร้าว 20 โล' && amt === 2400) {
    add('coconut_whole', m, amt);
    return;
  }
  // 3) May26 28/05/2026 (amt=955): "มะพร้าวถอดเสื้อ 23 ลูก *35 ราคา 805 ค่าส่ง 150"
  if (d.includes('มะพร้าวถอดเสื้อ') && amt === 955) {
    add('coconut_whole', m, amt);
    return;
  }

  // Combined Coconut Meat + Water slips (matches exact memos in Apr26, Jun26, Jul26, Aug26)
  if (
    d.includes('เนื้อ 1200 น้ำ 500') ||
    d.includes('เนื้อมะพร้าว 10 - 1200') ||
    d.includes('น้ำ 500 เนื้อ 1200') ||
    d.includes('เนื้อมะพร้าว 1200 น้ำมะพร้าว 500')
  ) {
    add('coconut_meat', m, 1200);
    add('coconut_water', m, amt - 1200);
  } else if (d.includes('16/4/26 เนื้อ 10 น้ำ 10 21/4/26 เนื้อ 10') && amt === 2900) {
    add('coconut_meat', m, 2400);
    add('coconut_water', m, 500);
  } else if (d.includes('เนื้อมะพร้าว 20 * 120 2400') && amt === 3400) {
    add('coconut_meat', m, 2400);
    add('coconut_water', m, 1000);
  } else if (d.includes('50kg') && amt >= 5000) {
    add('coconut_meat', m, 5000);
    add('coconut_water', m, amt - 5000);
  } else if (d.includes('เนื้อมะพร้าว 15 โล 1800 / น้ำ 15 โล 750') && amt === 2550) {
    add('coconut_meat', m, 1800);
    add('coconut_water', m, 750);
  } else {
    add('coconut_water', m, amt);
  }
}

/**
 * Helper: route Packaging slips into exact unbundled rows
 */
function routePackagingSlip(e) {
  const m = e.month;
  const amt = Number(e.amt) || 0;
  const d = (e.desc || '').trim();

  // 1) Misclassified Barley & Red Beans in Apr26 Packaging (24/04/2026: บาร์เลย 4 ถั่วแดง 3 ถุงละ 60 = 420)
  if (d.includes('บาร์เลย') || d.includes('ถั่วแดง')) {
    add('grains_beans', m, amt);
    return;
  }

  // 2) Misclassified Coconut slip in May26 Packaging (08/05/2026: 6 พ.ค. น้ำ 30 ขวด 1500 บาท เนื้อ 11 โล 1320 บาท = 2820)
  if (d.includes('น้ำ 30 ขวด 1500 บาท เนื้อ 11 โล 1320 บาท') && amt === 2820) {
    add('coconut_water', m, 1500);
    add('coconut_meat', m, 1320);
    return;
  }

  // 3) Unitemized Shopee [bank] rows
  if (/Shopee.*\[bank/i.test(d)) {
    add('shopee_unitemized', m, amt);
    return;
  }

  // 4) Durian / Fruit boxes in Aug26
  if (d.includes('กล่องใส่ทุเรียน') || d.includes('กล่องใส่ผลไม้')) {
    add('fruit_boxes', m, amt);
    return;
  }

  // 5) Multi-item packaging slips:
  if (d.includes('ฝา 690 1000 ชิ้น แก้ว 1196 1000 ชิ้น หลอด 421') && amt === 2023) {
    add('cups', m, 1196);
    add('lids', m, 406);
    add('straws', m, 421);
    return;
  }
  if (d.includes('แก้ว 2400 ฝา 1670') && amt === 4070) {
    add('cups', m, 2400);
    add('lids', m, 1670);
    return;
  }
  if (d.includes('แก้วร้านน้ำส้ม 2 ลัง x1,560 = 3,120 + ฝา 4 ลัง 2,547') && amt === 5667) {
    add('cups', m, 3120);
    add('lids', m, 2547);
    return;
  }
  if (d.includes('ถุงมือ 20 กล่อง 2246 ฝา1ลัง 969') && amt === 4496) {
    add('gloves', m, 2246);
    add('lids', m, 969);
    add('cups', m, amt - 2246 - 969);
    return;
  }
  if (d.includes('ขวดใหญ่ 1000ml 98 ใบ 364 ถุงเล็ก 20') && amt === 764) {
    add('bottle_1000', m, 364);
    add('bag_small', m, 400);
    return;
  }
  if (d.includes('ทิชชู4(636) หลอด20 (671) ถุงเล็ก3(605) ถุงใหญ่2(943)') && amt === 2855) {
    add('tissue', m, 636);
    add('straws', m, 671);
    add('bag_small', m, 605);
    add('bag_large', m, 943);
    return;
  }
  if (d.includes('แก้ว98 4ลัง 7656-635 7,021 ฝา635') && amt === 7656) {
    add('cups', m, 7021);
    add('lids', m, 635);
    return;
  }
  if (d.includes('ฝา 439 + ทิชชู 456') && amt === 895) {
    add('lids', m, 439);
    add('tissue', m, 456);
    return;
  }
  if (d.includes('แก้ว3ลัง 1784*3 5,352 / ฝา460') && amt === 5812) {
    add('cups', m, 5352);
    add('lids', m, 460);
    return;
  }
  if (d.includes('แก้ว1784 / ฝา423') && amt === 2207) {
    add('cups', m, 1784);
    add('lids', m, 423);
    return;
  }
  if (d.includes('แก้ว3ไม่สกีน 1102*3 3,306 / ฝา 449') && amt === 3755) {
    add('cups', m, 3306);
    add('lids', m, 449);
    return;
  }

  // 6) Single-item packaging slips:
  if (d.includes('ขวดใหญ่') || d.includes('1000ml') || d.includes('ขวด1 ลิตร')) {
    add('bottle_1000', m, amt);
  } else if (d.includes('200ml') || d.includes('ขวดเล็ก')) {
    add('bottle_200', m, amt);
  } else if (d.includes('ถุงขยะ')) {
    add('trash_bags', m, amt);
  } else if (d.includes('ถุงมือ')) {
    add('gloves', m, amt);
  } else if (d.includes('น้ำยาล้างจาน') || d.includes('สก๊อตไบรท์')) {
    add('dishwashing', m, amt);
  } else if (d.includes('ทิชชู')) {
    add('tissue', m, amt);
  } else if (d.includes('ถุงใส่มะม่วงแช่แข็ง') || d.includes('ถุงใหญ่')) {
    add('bag_large', m, amt);
  } else if (d.includes('ถุงเล็ก')) {
    add('bag_small', m, amt);
  } else if (!d.includes('แก้ว') && d.includes('ฝา')) {
    add('lids', m, amt);
  } else if (!d.includes('แก้ว') && d.includes('หลอด')) {
    add('straws', m, amt);
  } else {
    add('cups', m, amt);
  }
}

// Process all 674 expense entries from data.json
for (const e of data.expenses) {
  const m = e.month;
  if (!MONTHS.includes(m)) continue;
  const amt = Number(e.amt) || 0;
  if (amt === 0) continue;
  if (e.bucket === 'EXCLUDED') continue;

  const d = (e.desc || '').trim();

  // =========================================================================
  // STEP 1: CHECK FOR THE 8 CONFIRMED DOUBLE-BOOKINGS (TOTAL ฿60,843.47)
  // =========================================================================

  if (
    m === 'Jul26' &&
    e.date === '24/07/2026' &&
    /LINE_ALBUM_Cost July_260802_[123]\.jpg/.test(d)
  ) {
    recordDoubleBooking(e, amt, 'Duplicate import of 24/07/2026 Shopee slips (_1.jpg, _2.jpg, _3.jpg) via july_additions.json');
    continue;
  }

  if (m === 'Apr26' && e.bucket === 'COGS' && e.cat === 'Stock') {
    recordDoubleBooking(e, amt, 'Apr26 Stock Rent (฿12,000) booked in both COGS/Stock and OPEX/Rental');
    continue;
  }

  if (m === 'Jun26' && e.bucket === 'COGS' && e.cat === 'Stock') {
    recordDoubleBooking(e, amt, 'Jun26 B1 Stock Rent (฿6,000) booked in both COGS/Stock and OPEX/Rental');
    continue;
  }

  if (m === 'Jun26' && e.branch === 'B2' && e.bucket === 'OPEX' && e.cat === 'Salary') {
    recordDoubleBooking(e, amt, 'Jun26 B2 payroll split (฿24,400) duplicated on top of B1 unsplit ฿48,400 payroll slip IMG_0332.JPG');
    continue;
  }

  if (m === 'Apr26' && e.date === '04/04/2026' && e.cat === 'Watermelon' && amt === 3200) {
    recordDoubleBooking(e, amt, 'Apr26 04/04 Watermelon 40 melons (฿3,200) counted again in 07/04 combined settlement slip (฿6,400)');
    continue;
  }

  if (m === 'Mar26' && e.date === '17/03/2026' && e.cat === 'Utilities' && Math.abs(amt - 2779.47) < 0.01) {
    recordDoubleBooking(e, amt, 'Mar26 electricity slip (฿2,779.47) duplicated inside 31/03 owner total utilities (฿3,229.00)');
    continue;
  }

  if (m === 'Jul26' && e.branch === 'B3' && e.cat === 'Salary' && amt === 3500 && d.includes('Salary B3 7 days')) {
    recordDoubleBooking(e, amt, 'Jul26 B3 7-day salary slip (฿3,500) added without reducing hardcoded ฿39,000 remaining salary plug');
    continue;
  }

  if (m === 'May26' && e.bucket === 'COGS' && e.cat === 'Stock') {
    continue;
  }

  // =========================================================================
  // STEP 2: ROUTE EACH RECORD TO ITS EXACT UNBUNDLED ROW
  // =========================================================================

  if (e.bucket === 'COGS') {
    if (e.cat === 'Orange') {
      add('orange', m, amt);
    } else if (e.cat === 'Watermelon') {
      add('watermelon', m, amt);
    } else if (e.cat === 'Apple') {
      add('apple', m, amt);
    } else if (e.cat === 'Mango') {
      add('mango', m, amt);
    } else if (e.cat === 'Guava') {
      add('guava', m, amt);
    } else if (e.cat === 'Pineapple') {
      add('pineapple', m, amt);
    } else if (e.cat === 'Pomegranate') {
      add('pomegranate', m, amt);
    } else if (e.cat === 'Pear') {
      add('unknown_cogs_other', m, amt);
    } else if (e.cat === 'Coconut Meat' || e.cat === 'Coconut Water' || e.cat === 'Coconut') {
      routeCoconutSlip(e);
    } else if (e.cat === 'Water') {
      add('coconut_water', m, amt);
    } else if (e.cat === 'Milk/Conden') {
      routeMilkSlip(e);
    } else if (e.cat === 'Sticky Rice') {
      add('sticky_rice', m, amt);
    } else if (e.cat === 'Durian' || e.cat === 'Durain') {
      add('durian', m, amt);
    } else if (e.cat === 'Other') {
      if (d.includes('ทุเรียน')) {
        add('durian', m, amt);
      } else if (d.includes('ข้าวเหนียวมูน')) {
        add('sticky_rice', m, amt);
      } else if (d.includes('ถั่วเหลือง')) {
        add('grains_beans', m, amt);
      } else if (d.includes('ค่าผลไม้') && d.includes('Slip 19')) {
        add('fruit_cash_pool', m, amt);
      } else if (d.includes('ผู้จัดการซื้อ')) {
        add('manager_cogs_other', m, amt);
      } else {
        add('unknown_cogs_other', m, amt);
      }
    } else if (e.cat === 'Ice') {
      add('ice', m, amt);
    } else if (e.cat === 'Transportation') {
      // 1) Feb26 Printed Cups (19/02/2026: แก้วสกรีน2ลัง = 6,655)
      if (m === 'Feb26' && d.includes('แก้วสกรีน2ลัง') && amt === 6655) {
        add('cups', m, amt);
      }
      // 2) Apr26 Coconut slip (29/04/2026: เนื้อ 10 x 50 500 = 2,395)
      else if (m === 'Apr26' && d.includes('เนื้อ 10 x 50 500') && amt === 2395) {
        add('coconut_meat', m, 500);
        add('coconut_water', m, amt - 500);
      }
      // 3) May26 Coconut slip (08/05/2026: น้ำ 20 ขวด 900 ถอดเสื้อ 30 ลูก750 กล่องโฟม 3 = 4,555)
      else if (m === 'May26' && d.includes('น้ำ 20 ขวด 900 ถอดเสื้อ 30 ลูก750') && amt === 4555) {
        add('coconut_water', m, 900);
        add('coconut_whole', m, amt - 900); // 3,655 (ถอดเสื้อ 30 ลูก + กล่องโฟม/ค่าส่ง)
      } else {
        add('transport_cogs', m, amt);
      }
    } else if (e.cat === 'Packaging' || e.cat === 'Stock') {
      routePackagingSlip(e);
    } else {
      throw new Error(`Unhandled COGS category: ${e.cat} (${d})`);
    }
  } else if (e.bucket === 'OPEX') {
    if (e.cat === 'Rental') {
      if (/คลัง|stock|สต็อค|storage|แช่ผลไม้/i.test(d)) {
        add('warehouse_rent', m, amt);
      } else {
        add('shop_rent', m, amt);
      }
    } else if (e.cat === 'Salary') {
      add('labour', m, amt);
    } else if (e.cat === 'Utilities' || /ค่าน้ำ\s*\+\s*ค่าไฟ/.test(d)) {
      add('utilities', m, amt);
    } else if (e.cat === 'Milk/Conden') {
      // Mar26 18/03/2026: นม + นมข้นหวาน (฿230) -> routeMilkSlip
      routeMilkSlip(e);
    } else if (e.cat === 'Marketing') {
      add('songkran_watergun', m, amt);
    } else if (e.cat === 'Investment') {
      add('kitchen_tools', m, amt);
    } else {
      if (m === 'May26' && e.date === '30/05/2026' && amt === 1050) {
        add('apple', m, amt);
      } else if (m === 'Jun26' && d.includes('Apple 2 box') && amt === 700) {
        add('apple', m, amt);
      } else if (m === 'May26' && d.includes('ทิชชู่3แพค') && amt === 451) {
        add('tissue', m, amt);
      } else if (m === 'Jul26' && d.includes('ถุงขยะ 5*5แพค') && amt === 1101) {
        add('trash_bags', m, amt);
      } else if (m === 'Jul26' && d.includes('Avocado milk')) {
        add('rd_avocado', m, amt);
      } else if (d.includes('Police fee 2,000 + other equipment 1,721') && amt === 3721) {
        add('police_fee', m, 2000);
        add('kitchen_tools', m, 1721);
      } else if (d.includes('เครื่องสกัดเย็น 1,142') && d.includes('เต็นท์ 1,923')) {
        const juicerShare = amt * (1142 / 3065);
        add('juicers', m, juicerShare);
        add('signage_tent_umb', m, amt - juicerShare);
      } else if (d.includes('สกัดเย็น')) {
        add('juicers', m, amt);
      } else if (d.includes('เต้น') || d.includes('เต็นท์') || d.includes('ป้าย') || d.includes('ตกแต่งร้าน')) {
        add('signage_tent_umb', m, amt);
      } else if (d.includes('ผ้าปิดร้าน') || d.includes('พรหมเช็ดเท้า') || d.includes('ลิ้นชักเก็บเงิน') || d.includes('โต๊ะ')) {
        add('kiosk_tables', m, amt);
      } else if (d.includes('กล้องวงจรปิด') || d.includes('ไฟ 2อัน')) {
        add('cctv_lights', m, amt);
      } else if (
        d.includes('สกรู') ||
        d.includes('ที่ปั๊ม') ||
        d.includes('ที่หนีบ') ||
        d.includes('knife') ||
        d.includes('equipment') ||
        d.includes('ตะกร้าแต่งร้าน')
      ) {
        add('kitchen_tools', m, amt);
      } else if (d.includes('ค่าส่ง') || d.includes('ค่าขนส่ง') || /lalamove/i.test(d)) {
        add('transport_opex', m, amt);
      } else if (/police|ตำรวจ/i.test(d)) {
        add('police_fee', m, amt);
      } else if (d.includes('ทำความสะอาด') || d.includes('washing fee')) {
        add('cleaning_fee', m, amt);
      } else if (d.includes('หมอเอ')) {
        add('medical_fee', m, amt);
      } else if (d.includes('ค่ายกของ') || d.includes('ค่าปริ้นเอกสาร') || d.includes('Opex other')) {
        add('misc_opex', m, amt);
      } else if (m === 'May26' && e.date === '01/05/2026' && d.includes('ยอดคงเหลือใบเสร็จ 01/05') && amt === 4543) {
        recordDoubleBooking(e, 2019, 'May26 01/05 bundled receipt residual (฿4,543) failed to subtract ฿2,019 umbrellas already booked in CAPEX');
        add('unknown_opex', m, amt - 2019);
      } else {
        add('unknown_opex', m, amt);
      }
    }
  } else if (e.bucket === 'CAPEX') {
    if (d.includes('มอไซต์')) {
      add('motorcycle', m, amt);
    } else if (d.includes('จัดตั้งร้าน B4')) {
      add('b4_setup', m, amt);
    } else if (d.includes('เครื่องสกัดเย็น')) {
      add('juicers', m, amt);
    } else if (d.includes('ร่ม 2 คัน')) {
      add('signage_tent_umb', m, amt);
    } else if (m === 'Mar26' && e.date === '10/03/2026' && amt === 6500) {
      add('signage_tent_umb', m, amt);
    } else if (d.includes('รถเข็น')) {
      add('kitchen_tools', m, amt);
    } else if (d.includes('ทดลองอื่นๆ')) {
      add('rd_other', m, amt);
    } else {
      add('kitchen_tools', m, amt);
    }
  }
}

// Add daily stall ice (daily_exp) to `ice` (Row 27) and compute all subtotals & KPIs
for (let i = 0; i < MONTHS.length; i++) {
  const m = MONTHS[i];
  const r = reports[m];
  if (r) {
    const dailyExp = (r.b1?.daily_exp || 0) + (r.b2?.daily_exp || 0) + (r.b3?.daily_exp || 0) + (r.b4?.daily_exp || 0);
    add('ice', m, dailyExp);
    grid[ROW_BY_KEY.revenue][m] = r.total_rev || 0;
    grid[ROW_BY_KEY.revenue_ref][m] = r.total_rev || 0;
  }

  let cogsSum = 0;
  for (let row = 2; row <= 34; row++) cogsSum += grid[row][m];
  grid[ROW_BY_KEY.total_gp_cost][m] = cogsSum;

  let sgaSum = 0;
  for (let row = 37; row <= 46; row++) sgaSum += grid[row][m];
  grid[ROW_BY_KEY.total_sga_cost][m] = sgaSum;

  let capexSum = 0;
  for (let row = 49; row <= 58; row++) capexSum += grid[row][m];
  grid[ROW_BY_KEY.total_capex_cost][m] = capexSum;

  const totalExp = cogsSum + sgaSum + capexSum;
  const rev = grid[ROW_BY_KEY.revenue][m];
  const gp = rev - cogsSum;
  const ebitda = rev - cogsSum - sgaSum;
  const net = rev - totalExp;

  grid[ROW_BY_KEY.total_expense][m] = totalExp;
  grid[ROW_BY_KEY.gp_baht][m] = gp;
  grid[ROW_BY_KEY.ebitda_baht][m] = ebitda;
  grid[ROW_BY_KEY.net_baht][m] = net;

  grid[ROW_BY_KEY.gp_pct][m] = rev > 0 ? gp / rev : 0;
  grid[ROW_BY_KEY.ebitda_pct][m] = rev > 0 ? ebitda / rev : 0;
  grid[ROW_BY_KEY.net_pct][m] = rev > 0 ? net / rev : 0;

  const blessmeRate = i >= 6 ? 0.70 : 0.60;
  const distributable = Math.max(0, net);
  grid[ROW_BY_KEY.partner_blessme][m] = distributable * blessmeRate;
  grid[ROW_BY_KEY.partner_ming][m] = distributable - grid[ROW_BY_KEY.partner_blessme][m];
}

// =========================================================================
// STEP 3: VERIFY 100% MATHEMATICAL RECONCILIATION AGAINST reports_data.json
// =========================================================================
console.log('=== Reconciliation & Double-Booking Audit Check (Jan26 - Sep26) ===');
let totalDoubleBookedYTD = 0;
for (const m of MONTHS.slice(0, 9)) {
  const rep = reports[m];
  const repDailyExp = (rep.b1?.daily_exp || 0) + (rep.b2?.daily_exp || 0) + (rep.b3?.daily_exp || 0) + (rep.b4?.daily_exp || 0);
  const repRental = (rep.b1?.rental || 0) + (rep.b2?.rental || 0) + (rep.b3?.rental || 0) + (rep.b4?.rental || 0);
  const repOpex = (rep.b1?.opex || 0) + (rep.b2?.opex || 0) + (rep.b3?.opex || 0) + (rep.b4?.opex || 0);
  const sepCapex = m === 'Sep26' ? 28008 : 0;

  const rawBookTotalExp = rep.total_cogs + repDailyExp + repRental + repOpex + sepCapex;
  const auditedTotalExp = grid[ROW_BY_KEY.total_expense][m];
  const removed = doubleBookingByMonth[m];
  totalDoubleBookedYTD += removed;

  if (Math.abs(auditedTotalExp + removed - rawBookTotalExp) > 1e-4) {
    throw new Error(
      `${m} Total Expense reconciliation failure: audited=${auditedTotalExp} + removed=${removed} != raw=${rawBookTotalExp}`
    );
  }
  console.log(
    `  [PASS] ${m}: ยอดขาย=${grid[ROW_BY_KEY.revenue][m].toFixed(2)} | รวม(GP)=${grid[ROW_BY_KEY.total_gp_cost][m].toFixed(2)} | SG&A=${grid[ROW_BY_KEY.total_sga_cost][m].toFixed(2)} | งบลงทุน=${grid[ROW_BY_KEY.total_capex_cost][m].toFixed(2)} | ตัดซ้ำ=-${removed.toFixed(2)} | Net=${grid[ROW_BY_KEY.net_baht][m].toFixed(2)}`
  );
}
console.log(`  [PASS] Total Confirmed Double-Bookings Removed YTD: ฿${totalDoubleBookedYTD.toFixed(2)}`);

// =========================================================================
// STEP 4: GENERATE EXCEL (.xlsx), CSV (.csv), AND INTERACTIVE HTML (.html)
// =========================================================================
const cols69 = ['P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA'];
const aoa = [];

for (const def of ROW_DEFS) {
  const r = def.row;
  const rowArr = new Array(27).fill('');

  rowArr[0] = def.label68 || '';
  if (def.type === 'header') {
    for (let mIdx = 0; mIdx < 12; mIdx++) rowArr[1 + mIdx] = mIdx + 1;
  } else if (def.val68Dec !== null && def.val68Dec !== undefined) {
    rowArr[12] = def.val68Dec;
  }

  rowArr[14] = def.label69 || '';
  if (def.type === 'header') {
    for (let mIdx = 0; mIdx < 12; mIdx++) rowArr[15 + mIdx] = mIdx + 1;
  } else if (def.type === 'section' || def.type === 'blank') {
    // leave month cells blank
  } else {
    for (let mIdx = 0; mIdx < 12; mIdx++) {
      const m = MONTHS[mIdx];
      rowArr[15 + mIdx] = grid[r][m];
    }
  }
  aoa.push(rowArr);
}

const wb = XLSX.utils.book_new();
const ws = XLSX.utils.aoa_to_sheet(aoa);

ws['M35'] = { t: 'n', f: 'SUM(M2:M34)', v: 104470, z: '#,##0.00' };
ws['M47'] = { t: 'n', f: 'SUM(M37:M46)', v: 61000, z: '#,##0.00' };
ws['M59'] = { t: 'n', f: 'SUM(M49:M58)', v: 20785, z: '#,##0.00' };
ws['M61'] = { t: 'n', f: 'M35+M47+M59', v: 186255, z: '#,##0.00' };
ws['M64'] = { t: 'n', f: 'M63-M35', v: 161720, z: '#,##0.00' };
ws['M65'] = { t: 'n', f: 'M63-M35-M47', v: 100720, z: '#,##0.00' };
ws['M66'] = { t: 'n', f: 'M63-M35-M47-M59', v: 79935, z: '#,##0.00' };
ws['M69'] = { t: 'n', f: 'M63', v: 266190, z: '#,##0.00' };
ws['M70'] = { t: 'n', f: 'IF(M69>0,M64/M69,0)', v: 161720 / 266190, z: '0.00%' };
ws['M71'] = { t: 'n', f: 'IF(M69>0,M65/M69,0)', v: 100720 / 266190, z: '0.00%' };
ws['M72'] = { t: 'n', f: 'IF(M69>0,M66/M69,0)', v: 79935 / 266190, z: '0.00%' };

cols69.forEach((col, mIdx) => {
  const m = MONTHS[mIdx];
  for (const def of ROW_DEFS) {
    if (def.type === 'header' || def.type === 'section' || def.type === 'blank') continue;
    const cellRef = `${col}${def.row}`;
    const val = grid[def.row][m];
    const z = def.type === 'pct' ? '0.00%' : '#,##0.00';
    ws[cellRef] = { t: 'n', v: val, z };
  }

  ws[`${col}35`].f = `SUM(${col}2:${col}34)`;
  ws[`${col}47`].f = `SUM(${col}37:${col}46)`;
  ws[`${col}59`].f = `SUM(${col}49:${col}58)`;
  ws[`${col}61`].f = `${col}35+${col}47+${col}59`;
  ws[`${col}64`].f = `${col}63-${col}35`;
  ws[`${col}65`].f = `${col}63-${col}35-${col}47`;
  ws[`${col}66`].f = `${col}63-${col}35-${col}47-${col}59`;
  ws[`${col}69`].f = `${col}63`;
  ws[`${col}70`].f = `IF(${col}69>0,${col}64/${col}69,0)`;
  ws[`${col}71`].f = `IF(${col}69>0,${col}65/${col}69,0)`;
  ws[`${col}72`].f = `IF(${col}69>0,${col}66/${col}69,0)`;

  const blessmeRate = mIdx >= 6 ? 0.7 : 0.6;
  const mingRate = mIdx >= 6 ? 0.3 : 0.4;
  ws[`${col}74`].f = `MAX(0,${col}66)*${blessmeRate}`;
  ws[`${col}75`].f = `MAX(0,${col}66)*${mingRate}`;
});

ws['!cols'] = [
  { wch: 28 },
  ...Array(12).fill({ wch: 11 }),
  { wch: 4 },
  { wch: 52 },
  ...Array(12).fill({ wch: 14 }),
];

XLSX.utils.book_append_sheet(wb, ws, 'งบการเงิน');

const auditAoa = [
  ['ลำดับ', 'เดือน', 'วันที่', 'สาขา', 'หมวดเดิม (Bucket)', 'ประเภท (Category)', 'รายละเอียดในระบบ', 'ยอดที่ตัดซ้ำออก (บาท)', 'สาเหตุที่เกิด Double-Book'],
  ...doubleBookingsRemoved.map((d, idx) => [
    idx + 1,
    d.month,
    d.date,
    d.branch,
    d.bucket,
    d.cat,
    d.desc,
    d.removedAmt,
    d.reason,
  ]),
  ['', '', '', '', '', '', 'รวมยอดที่ตัดซ้ำออกทั้งหมด (YTD ม.ค.–ก.ย. 69)', totalDoubleBookedYTD, ''],
];
const wsAudit = XLSX.utils.aoa_to_sheet(auditAoa);
wsAudit['!cols'] = [
  { wch: 8 },
  { wch: 10 },
  { wch: 12 },
  { wch: 8 },
  { wch: 16 },
  { wch: 18 },
  { wch: 52 },
  { wch: 20 },
  { wch: 68 },
];
XLSX.utils.book_append_sheet(wb, wsAudit, 'รายการตัดซ้ำ_DoubleBook');

XLSX.writeFile(wb, OUT_XLSX);
fs.writeFileSync(OUT_CSV, XLSX.utils.sheet_to_csv(ws));

function fmtNum(v, isPct = false) {
  if (v === null || v === undefined || v === '') return '';
  if (isPct) return `${(v * 100).toFixed(2)}%`;
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const ytdCogs = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.total_gp_cost][m], 0);
const ytdSga = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.total_sga_cost][m], 0);
const ytdCapex = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.total_capex_cost][m], 0);
const ytdRevTotal = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.revenue][m], 0);
const ytdNetTotal = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.net_baht][m], 0);

const htmlRows = ROW_DEFS.map((def) => {
  const r = def.row;
  if (def.type === 'header') {
    return `<tr class="hdr">
      <th class="sticky-col">Row</th>
      <th class="sticky-label">รายจ่ายปี69 (แยกทุกรายการ ไม่ยุบรวม — All Branches B1–B4)</th>
      ${MONTHS.map((m, i) => `<th>เดือน ${i + 1}<br><small>${m}</small></th>`).join('')}
      <th class="ytd-col">รวม YTD<br><small>(ม.ค.–ก.ย.)</small></th>
    </tr>`;
  }
  if (def.type === 'blank') {
    return `<tr class="blank-row"><td colspan="15">&nbsp;</td></tr>`;
  }
  if (def.type === 'section') {
    return `<tr class="sec-hdr">
      <td class="row-num">${r}</td>
      <td colspan="14">${def.label69}</td>
    </tr>`;
  }

  const isSubtotal = def.type && (def.type.startsWith('subtotal') || def.type === 'total_expense');
  const isKpi = ['revenue', 'gp_baht', 'ebitda_baht', 'net_baht', 'revenue_ref', 'pct', 'partner'].includes(def.type);
  const isPct = def.type === 'pct';

  let ytd = 0;
  for (let i = 0; i < 9; i++) {
    ytd += grid[r][MONTHS[i]] || 0;
  }
  if (isPct) {
    if (def.key === 'gp_pct') {
      const ytdGp = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.gp_baht][m], 0);
      ytd = ytdRevTotal > 0 ? ytdGp / ytdRevTotal : 0;
    } else if (def.key === 'ebitda_pct') {
      const ytdEb = MONTHS.slice(0, 9).reduce((s, m) => s + grid[ROW_BY_KEY.ebitda_baht][m], 0);
      ytd = ytdRevTotal > 0 ? ytdEb / ytdRevTotal : 0;
    } else if (def.key === 'net_pct') {
      ytd = ytdRevTotal > 0 ? ytdNetTotal / ytdRevTotal : 0;
    }
  }

  const trClass = isSubtotal ? 'subtotal-row' : isKpi ? 'kpi-row' : '';
  return `<tr class="${trClass}">
    <td class="row-num">${r}</td>
    <td class="label-cell">${def.label69}</td>
    ${MONTHS.map((m, i) => {
      const v = grid[r][m];
      const cls = v < 0 ? 'neg' : v === 0 && i >= 9 ? 'future' : '';
      return `<td class="num ${cls}">${fmtNum(v, isPct)}</td>`;
    }).join('')}
    <td class="num ytd-col ${ytd < 0 ? 'neg' : ''}">${fmtNum(ytd, isPct)}</td>
  </tr>`;
}).join('\n');

const auditRowsHtml = doubleBookingsRemoved
  .map(
    (d, i) => `<tr>
      <td style="text-align:center">${i + 1}</td>
      <td>${d.month}</td>
      <td>${d.date}</td>
      <td style="text-align:center">${d.branch}</td>
      <td>${d.bucket} / ${d.cat}</td>
      <td>${d.desc}</td>
      <td class="num neg">-${fmtNum(d.removedAmt)}</td>
      <td>${d.reason}</td>
    </tr>`
  )
  .join('\n');

const htmlContent = `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <title>SomSaiJai 2026 Financial Statement (งบการเงินปี 69 — แยกทุกรายการ & ตัด Double-Book)</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 20px; background: #f8fafc; color: #0f172a; }
    h1 { font-size: 20px; margin-bottom: 6px; }
    .subtitle { font-size: 13px; color: #475569; margin-bottom: 16px; }
    .badge-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
    .badge { background: #e2e8f0; padding: 6px 12px; border-radius: 6px; font-size: 12px; font-weight: 600; }
    .badge.green { background: #dcfce7; color: #166534; }
    .badge.amber { background: #fef3c7; color: #92400e; }
    .table-wrap { overflow-x: auto; background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 28px; }
    table { border-collapse: collapse; width: 100%; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; white-space: nowrap; }
    tr.hdr th { background: #1e293b; color: #fff; text-align: center; position: sticky; top: 0; z-index: 2; }
    td.row-num { text-align: center; color: #64748b; background: #f1f5f9; font-weight: 600; width: 36px; }
    td.label-cell { font-weight: 500; background: #fff; position: sticky; left: 0; z-index: 1; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; }
    td.neg { color: #dc2626; font-weight: 600; }
    td.future { color: #94a3b8; }
    .ytd-col { background: #f8fafc; font-weight: 700; }
    tr.sec-hdr td { background: #e0f2fe; color: #0369a1; font-weight: 700; font-size: 13px; }
    tr.subtotal-row td { background: #fef9c3; font-weight: 700; border-top: 2px solid #94a3b8; border-bottom: 2px solid #94a3b8; }
    tr.kpi-row td { background: #f0fdf4; font-weight: 700; }
    tr.blank-row td { background: #f1f5f9; height: 10px; padding: 0; }
  </style>
</head>
<body>
  <h1>งบการเงิน ส้มใส่ใจ ปี 2569 (รายจ่ายปี69 — รวมทุกสาขา B1, B2, B3, B4)</h1>
  <div class="subtitle">
    แยกบรรทัด COGS, SG&A และงบลงทุนอย่างละเอียดตรงไปตรงมา (แยก ค่าน้ำมะพร้าว / ค่ามะพร้าวลูก / ค่านมข้นหวาน / ค่านมข้นจืด ออกเป็น 4 รายการ) • ตัดรายการ Double-Book ทั้ง 8 จุด (รวม ฿60,843.47)
  </div>
  <div class="badge-bar">
    <div class="badge green">ยอดขายรวม YTD (ม.ค.–ก.ย.): ฿${fmtNum(ytdRevTotal)}</div>
    <div class="badge green">รวมต้นทุน COGS (GP): ฿${fmtNum(ytdCogs)}</div>
    <div class="badge green">รวม SG&A: ฿${fmtNum(ytdSga)}</div>
    <div class="badge green">รวมงบลงทุน (CAPEX): ฿${fmtNum(ytdCapex)}</div>
    <div class="badge amber">ตัดยอดซ้ำ (Double-Book 8 จุด): -฿${fmtNum(totalDoubleBookedYTD)}</div>
    <div class="badge green">กำไรสุทธิ (Net Margin YTD หลังตัดยอดซ้ำ): ฿${fmtNum(ytdNetTotal)}</div>
  </div>
  <div class="table-wrap">
    <table>
      ${htmlRows}
    </table>
  </div>

  <h2>ตารางรายการบันทึกซ้ำ (Confirmed Double-Bookings) ที่ตัดออกจากงบการเงิน (รวม ฿${fmtNum(totalDoubleBookedYTD)})</h2>
  <div class="table-wrap">
    <table>
      <tr class="hdr">
        <th>#</th>
        <th>เดือน</th>
        <th>วันที่</th>
        <th>สาขา</th>
        <th>หมวดเดิม</th>
        <th>รายละเอียดในระบบ</th>
        <th>ยอดที่ตัดซ้ำออก (฿)</th>
        <th>สาเหตุที่เกิด Double-Book</th>
      </tr>
      ${auditRowsHtml}
      <tr class="subtotal-row">
        <td colspan="6" style="text-align:right">รวมยอดที่ถูกบันทึกซ้ำทั้งหมด (YTD ม.ค.–ก.ย. 69)</td>
        <td class="num neg">-${fmtNum(totalDoubleBookedYTD)}</td>
        <td>กระทบยอดตรงกับ data.json / reports_data.json 100.00%</td>
      </tr>
    </table>
  </div>
</body>
</html>`;

fs.writeFileSync(OUT_HTML, htmlContent, 'utf8');
console.log('Generated XLSX:', OUT_XLSX);
console.log('Generated CSV :', OUT_CSV);
console.log('Generated HTML:', OUT_HTML);
