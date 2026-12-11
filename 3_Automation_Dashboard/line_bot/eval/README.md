# Photo reader eval

`october_eval.js` reads the 1-17 October 2026 sheets in `B1/`, `B2/`, `B3/`, `B4/` with the real
reader (Gemini) and scores what Approve would book (branch, date, Total, cash, scan) against
Parn's closed figures in `data.json`. Nothing is written anywhere.

```
GEMINI_API_KEY=... node eval/october_eval.js --lib <line_bot/lib> --out result.json --concurrency 1 --pause 4000
node eval/october_eval.js --retry result.json --out result.json   # re-read only photos that errored
```

The Gemini key is on the free tier (15 requests a minute on flash-lite, plus a daily cap shared
with the live bot). Keep concurrency at 1 with a pause, and do not run it in the evening when staff send photos.

Photos and days do not match 1:1. B3 has no photo for 10 and 17 Oct and two photos for 12 Oct (12A, 12B).
B4 has one undated photo. Those three photos are skipped, so 65 photos are scored.

On B2 (1-6, 8, 10 Oct) and B4 (16 Oct) staff wrote cash and Total after ice, and Parn booked them
before ice. Score against "as written" for reader accuracy: data.json minus that ice.

## 27 Nov 2026, gemini-3.5-flash, 63 photos (B1 1 Oct and B3 1 Oct left out)

| Prompt | vs data.json | vs as written | Confident wrong (as written) | Sheets all right (as written) |
|---|---:|---:|---:|---:|
| line-bot-ocr-5 (live) | 91.4% | 97.1% | 4 | 54/63 |
| candidate: form guide + 2 approved examples | 90.5% | 96.2% | 8 | 52/63 |

The candidate was not shipped. It added three date misreads (B4 11 Oct read as 1 Oct, the
examples' date), so worked examples with a single date leak into new readings.
One run each, so a 1-point gap is within run-to-run noise.

## 9 Dec 2026, books_eval.js, ice and cups (line-bot-ocr-6)

`books_eval.js` scores what Approve books (money, ice, Cash-Exp, cups per fruit, Total Cups)
against the Nov26 sheet in each workbook. `--rescore` reruns saved readings through other code.

Only 9 photos were read (B1 2, 5, 8, 11, 20, 23, 29 Nov; B2 5 and 8 Nov) before the free tier's
daily cap of 20 requests on the primary model ran out. Same readings, old code vs this code:

| Field | old code | this code |
|---|---:|---:|
| Revenue | 7/9 | 7/9 |
| Cash | 6/9 | 7/9 |
| Scan | 9/9 | 9/9 |
| Expenses (ice) | 0/9 | 9/9 |
| Cash-Exp | 0/9 | 7/9 |
| Total Cups | 0/9 | 7/9 |
| Cup cells (11 fruits × 9) | 32/99 (blank = 0 only) | 97/99 |

The two Revenue misses are sheets where staff took the ice off the Total, but one menu
amount was misread (Pear 120 for 60; Guava 6 for 7 cups), so the items did not equal
Total + ice and no ice flag fired. Revenue and Cash then book as written, as before.
The daily cap is 20 requests per model: read at most 8 photos a day, and never in the evening.

## MiniMax as the backup reader (11 Dec 2026)

`books_eval.js --provider minimax --model MiniMax-M3.1-Flash --effort low` reads the same Nov26 photos through the same
extractor, prompts and checks, using MiniMax instead of Gemini (`MINIMAX_API_KEY`). Same 9 photos as above
(B1 2, 5, 8, 11, 20, 23, 29 Nov; B2 5 and 8 Nov).

| Field | Gemini 3.5 flash | MiniMax-M3.1-Flash (low) |
|---|---:|---:|
| Revenue | 7/9 | 8/9 |
| Cash | 7/9 | 7/9 |
| Scan | 9/9 | 9/9 |
| Expenses (ice) | 9/9 | 9/9 |
| Cash-Exp | 7/9 | 7/9 |
| Total Cups | 7/9 | 3/9 |
| Cup cells | 97/99 | 80/99 (1 wrong, 18 not read) |

About 84 s per photo (one or two calls of 27 to 92 s each); two photos ran out of the 200 s read budget during the
second reading. MiniMax-M4 at low effort needed 88 s for a single call, over the 90 s call limit, so both M4 photos tried
timed out and it was not scored. A photo MiniMax cannot finish is not guessed: the field stays empty and Approve holds it.
