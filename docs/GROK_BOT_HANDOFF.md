# SomSaiJai — Grok LINE Bot × Gemini Month-End Handoff & Collaboration Guide

**Last synced:** 2026-12-09 (commit `d0b75a3` on `main` / `origin/main`)  
**Live site:** https://somsaijailive.vercel.app (Dashboard + Stock tab + `/api/webhook`, `/api/review`, `/api/stock-digest`)

This document is the shared contract between **Grok LINE Bot** (daily operations) and **Gemini / Antigravity** (month-end financial close & audit) so both agents work on `metasith-blessme/Somsaijai-Dashboard` cleanly without conflicts or overwritten data.

---

## 1. Current Repository & Accounting Baseline (Dec 2026)

- **Closed & Audited Months (`Jan26`–`Nov26`):** All 4 branch workbooks (`SomSaiJai_Dashboard_B1..B4_2026.xlsx`) are **closed, audited, and locked through November 2026**.
  - **Nov26 closed totals (120 branch-days, 30 days × 4 branches):** Gross Revenue **฿539,598**, COGS **฿161,118** (70.14% GM), Rentals **฿126,464.22**, OPEX **฿141,909**, Daily Stall Exp **฿9,827**, Raw Net **+฿100,279.78**.
  - **Jun26 / Jul26 duplicate cleanup completed:** 7 duplicate COGS rows (`฿12,945`) voided cleanly via `void_expense_rows.js` (zero deleted rows, audit trail preserved).
  - **All 4 workbooks (`B1–B4`)** now carry the upgraded 32+ column headers including `Pomegranate`, `Pear`, `Used Pomegranate`, `Used Pear`, and `Bottle Revenue (฿)`.
- **Active Open Month:** **`Dec26`** — ready for daily LINE Bot sales & stock imports.
- **Stock Ledger (`3_Automation_Dashboard/stock_ledger.json`):** Preserved intact through `stock-2026-12-06` (all 6 LINE stock commits).
- **Test Suite Status:** `cd 3_Automation_Dashboard && npm test` passes **100%** (all financial tests + **155/155** `line_bot/test/*.test.js`).

---

## 2. Division of Responsibilities (แบ่งหน้าที่ให้ชัด)

| Area | **Grok LINE Bot (Daily — Day 1 to End of Month)** | **Gemini / Antigravity (Month-End Close & Audit)** |
|---|---|---|
| **Daily Sales (`Dec26` onward)** | Receives staff LINE photos daily, runs OCR + sanity checks, gets Parn's 1-tap Approve, writes daily rows into Excel via `safe_import_sales.js`, regenerates JSON, pushes to `origin/main`. | Pulls `origin/main` first; audits only missing/flagged days (e.g. ice deductions, rotated/cropped sheets, missing SKUs) instead of re-reading all 120 photos from scratch. |
| **Daily Stock (`stock_ledger.json`)** | **100% owned by Grok LINE Bot** (staff stock texts/photos, daily digest cron `/api/stock-digest`, Stock tab). | Read-only. Never overwrites `stock_ledger.json`. |
| **Monthly Expenses, Payroll, CAPEX, Exclusions** | Do **not** auto-book ambiguous bank slips (multi-branch payroll, CAPEX, internal/personal transfers, cross-period bills) into production P&L. | Full month-end slip audit (55+ slips), owner confirmation on payroll splits / CAPEX / exclusions, duplicate ref check, `safe_import_expenses.js`, P&L & 70/30 partner settlement. |
| **Core Logic & Deploy** | Must stay compatible with `business_rules.js`, `safe_import_sales.js`, and root `vercel.json`. | Keeps `CLAUDE.md`, `business_rules.js`, and all tests passing across both financial & LINE Bot suites. |

---

## 3. Evaluation of Grok LINE Bot's Nov26 Live Trial (6 Days Audited)

We compared all **6 Nov26 sales days** that Grok LINE Bot committed to `origin/main` (`B2` 01–04 Nov, `B3` 06 Nov, `B4` 03 Nov) against independent double-checked manual OCR:

| Branch & Date | `rev / cash / scan` (Bot vs Verified) | `exp` (Daily Ice) | `tot` (Total Cups / SKUs) |
|---|---|---|---|
| `B2` 01/11/2026 | `1,480 / 1,060 / 420` — **Exact ฿0 diff** ✅ | Bot `0` (Actual `60`) | Bot `0` (Actual `24`) |
| `B2` 02/11/2026 | `3,040 / 1,445 / 1,595` — **Exact ฿0 diff** ✅ | Bot `0` (Actual `60`) | Bot `0` (Actual `43`) |
| `B2` 03/11/2026 | `3,480 / 2,890 / 590` — **Exact ฿0 diff** ✅ | Bot `0` (Actual `60`) | Bot `0` (Actual `55`) |
| `B2` 04/11/2026 | `2,020 / 1,115 / 905` — **Exact ฿0 diff** ✅ | Bot `0` (Actual `60`) | Bot `0` (Actual `32`) |
| `B3` 06/11/2026 | `9,936 / 7,938 / 1,998` — **Exact ฿0 diff** ✅ | Bot `0` (Actual `110`) | Bot `0` (Actual `120`) |
| `B4` 03/11/2026 | `770 / 320 / 450` — **Exact ฿0 diff** ✅ | Bot `0` (Actual `60`) | Bot `0` (Actual `10`) |

**Result:** Core revenue/cash/scan OCR accuracy is **6/6 (100%, ฿0.00 diff)** — awesome work!

---

## 4. Top 3 Upgrades Recommended for Grok LINE Bot

Implementing these 3 small upgrades will cut month-end close work by ~80% and make daily dashboard P&L accurate from Day 1:

### Upgrade 1 — Write `exp` (`Expenses (฿)`) & `net` (`Cash-Exp (฿)`) + Detect Ice Deduction
- **Gap:** All 6 trial days wrote `exp: 0` (missing ~฿60–฿180/day stall ice = ~฿9,800/month across 4 branches).
- **What to do:**
  1. Extract the Shift Expenses / Ice figure (`exp`) and pass `exp` + `net` (`cash - exp`) to `safe_import_sales.js` (both fields are already supported in `OPTIONAL_FIELDS`).
  2. **Ice-deduction check:** Staff frequently subtract ice from `Net cash` before writing `Total` (especially B1/B2/B4), or double-add ice/delivery into `Total` (B3). When `menu_tallies_sum - written_total === exp` (or `written_total - menu_tallies_sum === exp`), flag `ICE_DEDUCTED_IN_TOTAL` / `ICE_DOUBLE_ADDED` on Parn's review card so Parn can approve the true **Gross Revenue** (`Gross Cash + Scan`, before ice) in one tap.

### Upgrade 2 — Write SKU Cup Counts & `Used *` Columns (for Hybrid COGS Allocation)
- **Gap:** All 6 trial days wrote `tot: 0` and left SKU / `Used *` columns empty. Without `Used *` counts, `business_rules.js` cannot allocate central fruit COGS by actual branch usage.
- **What to do:** Pass observed cup counts AND matching `Used *` columns to `safe_import_sales.js`. All of these keys are **now supported in `safe_import_sales.js` `OPTIONAL_FIELDS`** and present on `Dec26` sheets across `B1–B4`:
  - **Cups:** `or` *(total Orange = regular + `or_100`; enforce `or_100 <= or`)*, `or_100`, `wm`, `mg`, `co`, `ap`, `yco`, `guava`, `pineapple`, `pomegranate`, `pear`, `mangosteen`, `mangosteen_rev`, `mangosteen_lychee`, `rambutan`, `tot`, `bb`, `bs`, `bottle_rev`.
  - **Fruit usage (for Hybrid COGS):** `uo`, `uw`, `umg`, `uco_raw`, `uap`, `uguava`, `upine`, `upome`, `upear`, `uyco`.
  - **Note on Volcano cups:** Include fruit-specific Volcano cups in their base fruit usage (e.g. `Volcano Watermelon` → `wm`/`uw`, `Volcano Mango` → `mg`/`umg`, `Volcano Guava` → `guava`/`uguava`, `Volcano Orange` → `or`/`uo`) so fruit COGS follows actual consumption.
  - **Unknown ≠ Zero (`OCR_RULES.md` §3):** Leave unreadable/missing fields `null`/omitted — never fabricate `0`.

### Upgrade 3 — Keep Clear `Source Note` Tagging
- Keep every LINE-bot row's `Source Note` prefixed with `LINE ` (e.g. `LINE <batch_id> (<filename/msg_id>)`).
- This preserves `safe_import_sales.js`'s built-in protection (re-sending a sheet can update a `LINE ` row, but **never** overwrites a manually audited/closed row) and lets Gemini immediately spot which days came from the bot at month-end.

---

## 5. Non-Negotiable Guardrails for Both Agents

1. **Never edit closed months (`Jan26`–`Nov26`)** without explicit owner authorization. Grok Bot should only target the active open month (`Dec26` onward).
2. **Excel workbooks are the ONLY Source of Truth:** Never edit `data.json`, `reports_data.json`, or `SomSaiJai_Dashboard.html` by hand. Always import into `SomSaiJai_Dashboard_B1..B4_2026.xlsx` via `safe_import_sales.js` / `safe_import_expenses.js`, then regenerate with `node Sales_System_Automation/ocr-sales-dashboard/scripts/update_dashboard.js --no-deploy`.
3. **Branch normalization:** Staff on B4 sometimes write `B-5` or `B-04` — always normalize to **`B4`**.
4. **No PII in published files:** Never write supplier full names, PromptPay phone numbers, or bank account digits into `Daily_Expenses` descriptions or public JSON. Run `node redact_personal_data.js` before publishing expense changes.
5. **Expense buckets:** `safe_import_expenses.js` now accepts `COGS`, `OPEX`, and `CAPEX` (from `Sep26` onward, `CAPEX` is tracked in Excel/Investment and excluded from monthly operating P&L by `business_rules.js`). Partner profit distributions (`ส่วนแบ่ง` / `ปันผล`) remain `EXCLUDED` (`amt: 0` in P&L).
6. **Deploy from repo root ONLY:** Root `vercel.json` serves both the dashboard (`/`) and the LINE Bot serverless functions (`/api/webhook`, `/api/review`, `/api/stock-digest`) plus `middleware.js`. Never deploy from inside `3_Automation_Dashboard/`.
7. **Always run the full test suite before pushing to `origin/main`:**
   ```bash
   cd 3_Automation_Dashboard && npm test
   ```
   *(Runs `test_expense_rules.js`, `test_parse_note.js`, `test_financial_integrity.js`, `test_render_finance.js`, and all `155` tests in `line_bot/test/*.test.js`.)*
