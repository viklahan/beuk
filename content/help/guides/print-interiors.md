---
slug: print-interiors
title: Print interiors & trim sizes
blurb: Paperback pages from the same manuscript — twenty-four trim sizes, gutters, preflight, and honest notes about PDF/X.
group: ship
audience: [shipping]
updated: 2026-12-25
readMinutes: 5
related: [exports-and-archive]
sourced-from: client/index.html TRIM_SIZES and TRIM_GROUPS (the twenty-four trims, their groups and notes, KDP's page range per trim), BEUK:customtrim (your own size: trimCustomCheck's 2–24 in bounds and its units; the Print Interior View's page rulers), printMarginsAuto (the gutter steps), the print export strings (exp.printH, exp.rectoTitle, exp.downloadPrintHtml, exp.largePrintTitle, exp.preflightBtn), preflight.intro, covermk.wrap.pdfNote and store.running; README "Jobs (M5)" for the server PDF/X job
---

What you're doing: turning the same manuscript into a paginated paperback interior — real pages, with margins that respect the binding.

## Steps

1. Open the **Export** dialog, then **Print**, and find **Print Interior — Print Preview and Print-Ready PDF**.
2. Choose a trim size. There are twenty-four, grouped the way the printers group them: **Pocket & mass-market** (4.25 × 7 to 5.06 × 7.81 in), **Trade paperback** (5.25 × 8 to 6.69 × 9.61 in, including 6 × 9 and A5), **Large & illustrated** (7 × 10 to US Letter and A4) and **Square & landscape** (8 × 8 to 11 × 8.5 in). Each says what it usually suits, and the ones only IngramSpark prints say so. If none fits, type **Your own size** under the grid — a width and a height in inches, millimetres or centimetres — and choose **Use this size**. Any size from 2 to 24 in on a side is taken (a standard size you type becomes that trim); then the **Store-ready?** check says, store by store, whether it prints there: a standard size, inside the store's custom-trim range for your paper, or not at all.
3. Decide on chapter openings: **Chapters open on a recto page** starts every chapter on a right-hand page, the trade hardback convention. Off, chapters simply start on the next page.
4. If pictures run to the page edge, turn on **Bleed**: the print-ready PDF's pages grow 0.125 in on the top, bottom and outer edge, as KDP and IngramSpark ask, and full-page plates and spread backdrops run out into it. It is off until you turn it on; the print settings and the store check suggest it when the book has plates or backdrops.
5. Open the **Print View** and check a few pages. Then **Print → Save as PDF** if you want to print it yourself. This is a preview: the file to send to a store is the print-ready PDF the server makes (**Download print-ready PDF**). (If printing is unavailable where you are, **Download Print HTML** gives you the identical paginated document as a file that prints from any browser.)
6. Before you upload, **Run Print Preflight**: margins and gutter against the printer minimums for this page count and trim, every picture's resolution at the size it will print, the page count against KDP's limits for the trim, and the fonts in use.

## Explanation

### What Beuk handles for you

- Exact page dimensions for the chosen trim, set in the paged-media stylesheet. The same trim list drives the Print Interior View and the cover maker's wrap, so a trim can never mean one size inside and another on the cover.
- **Mirrored gutter margins** that grow with page count, following KDP and IngramSpark guidance — 0.625 in up to 150 pages, stepping up to 1.125 in past 700 pages — so text never disappears into the binding. Switch Margins to **Custom** to set your own — or set them on the page: in the **Print Interior View**, the rulers above and beside the page carry a handle for each margin (top, foot, inside and outside). Drag one, or focus it and use the arrow keys; the margins switch to Custom and the numbers follow. Inside is always the gutter, on whichever edge the page is bound — in a right-to-left book the view draws the spreads as they print, so the gutter is on the other side and ← turns to the next spread. The rulers are on screen only, never in the printed file.
- A running head and page numbers, kept off every opening page and off display pages such as the title page, copyright page and dedication, as books do; their content and placement are yours to choose. A back-matter piece carries its own title in the head, a chapter can have a short running head of its own, and a head too long for its line is cut at a word.
- Notes at the foot of the page, or at the end of each chapter if you prefer (**Notes in print**). A note too long for its page continues on the next.
- Chapters always begin on a fresh page.
- A **Large Print edition** setting re-typesets the interior to large-print conventions (18pt type minimum, generous leading, ragged-right text); picture-book type sets it at 24pt instead.

### How well is it set?

The [typesetting grader](/grade) reads any book PDF in your browser, Beuk's or another program's, and measures its word spacing, stranded lines and page ends. It uploads nothing and needs no account.

## Troubleshooting

### What can go wrong — and one honest limit

**The honest limit:** what the browser saves is a *print preview PDF* that you print yourself, not PDF/X. The print-ready PDF is the file Beuk's server makes (**Download print-ready PDF**). True **PDF/X-1a** conversion — the flavour some printers, IngramSpark among them, prefer — runs on Beuk's server: sign in, and the **Store-ready?** check (or a PDF/X job on a print export in your archive) converts the interior and reads the result back. Beuk never labels a file PDF/X unless the converted file itself declares it.

**Blank pages appeared.** With recto chapter starts on, a chapter that would open on a left page gets a deliberate blank before it. That's correct book behaviour — printers expect it.

**The PDF has browser headers/footers.** In the print dialog, turn off "Headers and footers" — those are your browser's, not Beuk's. Beuk's own running head is the one inside the page.
