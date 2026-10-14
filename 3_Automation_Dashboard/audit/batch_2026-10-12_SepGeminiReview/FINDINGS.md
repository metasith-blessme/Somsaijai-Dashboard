# Sep26 review of Gemini's bookkeeping (commit 68cd0d6)

Reviewed 12 Oct 2026. Read-only: no workbook, JSON or deployment was changed.
Scope: every sale form (B1 30, B2 26 + 3 new IMG_3106-3108, B3 30, B-5 11) against the
Sep26 sheets, the 88 expense slip transcriptions plus IMG_3013/IMG_3033, the code diff,
the generated reports, and the live site.

## Verdict
Transcription is good: every daily figure that was booked matches its form, and B3 is
clean. The errors are structural: a form booked to two branches, missing days, a change
that rewrote closed August, one salary slip read the wrong way, and a process that skipped
the safety gates.

## A. Must fix

| # | Finding | Effect |
|---|---|---|
| A1 | `business_rules.js` now sends every Sticky Rice / Durian row to `e.branch`. August's sticky rice rows sit in the shared B1 pool, so all of them now land on B1. **Closed August was rewritten and is live.** | Aug net: B1 55,167 → 48,578, B2 19,434 → 21,795 (closing loss 10,547 → 8,185), B3 71,900 → 76,127 |
| A2 | B2 10/09 (1,989 / 964 / 1,025, 28 cups) is the B1 form "Ming/Kyaw, Bang That Thong (stock)". It was posted in both LINE albums (B1 #21, B2 #18) and booked to both branches. Staff and shift (15:30–00:00) are B1's. B2's own 10/09 form is missing (album #17 absent) | B2 overstated by 1,989 |
| A3 | B1 has two rows dated 23/09 (#8: 4,748; #9: 4,327) and no 22/09. Both forms say 23.9; album order suggests one is 22/09 | Total is right, one date is wrong |
| A4 | IMG_3033 ฿72,044 memo reads **"เงินโอนเดือนพนักงานเดือน 8 เงินสด 51256"** (staff salary for *month 8*, cash 51,256). Gemini booked it as **September** payroll and used cash **31,256** → 103,300. August payroll is already booked (B1 24,300 / B2 23,200 / B3 39,000 from slips 25/26/27) | Owner must say: Sep pay with a memo typo, or late August pay. Cash portion is 51,256 or 31,256? (difference 20,000) |
| A5 | B2 20, 21, 22/09 are missing from the workbook. Forms are now in the folder (IMG_3106/3107/3108): 20/09 = 3,270 (2,480 + 790); 21/09 = All 815 (cash 710 − ice 60 + scan 165); 22/09 = All 2,305 (1,745 − 60 + 620). 26/09 has no form | B2 understated by about 6,390 |
| A6 | **The live site does not match git.** Live B2 Sep = 55,370 with 20/21/22 booked *gross* (875, 2,365), and a different Other OPEX split (37.10/15.19/44.30/3.41%). The repo has 48,860 and 37.78/13.65/45.10/3.47%. Someone deployed from a workbook state that was never committed | Source of truth and dashboard disagree |

## B. Owner decisions

| # | Question |
|---|---|
| B1 | The forms say **B-5 / B5**; Gemini named the branch **B4** (workbook, code, dashboard). Which name? |
| B2 | Ming's ฿20,000 Sep wage (slip 47, paid **11/09**, booked as 04/09) was split ¼ × 4 incl. the new branch. CLAUDE.md says split equally across B1/B2/B3 (6,666.67). Does it now include B-5? |
| B3 | "ค่าตำรวจ b4 2 คน" ฿6,000 (slip 21) is booked as CAPEX/Investment, so it never reaches P&L. Is it OPEX? |
| B4 | Motorcycle ฿25,000 (slip 73) is CAPEX and excluded from P&L, but only from Sep26 onward. Earlier CAPEX rows still count. Is that the policy? |
| B5 | Sticky rice (13,174) and durian (9,670) go 100% to B3, but B2 forms also sell mango sticky rice (22/09, 27/09, 30/09). OK to treat as B3-only? |
| B6 | Storage rent 12,000 (3,000 × 4): there is no slip in the Sep batch. Was it paid in September? |
| B7 | Slip 75 pineapple: memo says 25 × 35 = 875, but ฿2,135 was paid (= 61 × 35). Booked at 2,135 |
| B8 | B-5 forms #3 (2,821) and #8 (888) carry no date; Gemini assigned 28/09 and 22/09 from album order. B1 form #27 (8,834) has no date either and was assigned 04/09 |
| B9 | B1 12/09 form (5,156) says "B-2" in the Shift field, but the staff are B1's (Aye/Kyaw) and B2 has its own 12/09 form. Booked to B1. Agree? |

## C. Smaller issues

- "Other COGS" row ฿6,860 is described as "Slip 19 ฿5k". Slip 19 is ฿5,000 (to Ming, "ค่าผลไม้"); **฿1,860 has no slip**.
- B2 `Cash-Exp` column holds Revenue − exp instead of Cash − exp (display only; P&L is not affected).
- B2's ice convention is mixed. Some days book net-of-ice cash (28/09, 30/09), others book gross (29/09). Revenue follows the form's Grand Total.
- Published `data.json` now carries staff first names with individual salaries ("Aye 13,500 + Kyaw 12,000", …). The redaction regex does not catch these.
- `index.html` PARAMS.fixed still uses B3 rent 19,000 (pre-existing; the lease figure is 18,780.22).

## D. Process

- Writes went through `commit_sep26.js` with hard-coded rows, not the safe-write tools. There is no backup, receipt or readback in `audit/backups/` for 2 Oct.
- `REVIEW_PACKAGE.md` states "no financial writes … awaiting final owner approval", yet the same commit wrote all four workbooks and the result is deployed.
- `test_safe_import.js` 4/17 failures are **not Gemini's**: the test reuses the real August change list, which is already imported. The failure reproduces on the pre-Gemini workbooks. My bug; the test should use a frozen fixture.

## Checked and correct
- All B1 (30), B2 (25 genuine), B3 (30) and B-5 (10) booked rows match their forms on revenue, cash and scan. B-5 #6 is a duplicate photo of #5, correctly skipped.
- Fruit pools carry full slip totals (the "% B1 usage" text is commentary only). Mango slip 54 (09/09) and IMG_3013 (29/09), both ฿2,750, are separate payments (different payees and refs).
- Rents: B1 35,000, B2 25,000, B3 18,780.22 (lease figure), B-5 22,966.67 all match slips. Internal transfers 2, 41, 70 are correctly excluded.
- `npm test` passes.
