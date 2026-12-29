# /aris card art — the drop zone

The page (src/routes/aris-page.ts) uses card 1, behind its first screen. The
other five are kept and served, and no page shows them yet.

Six cards, six images. Drop them here as `card-1` … `card-6` with any of
`.webp` / `.jpg` / `.jpeg` / `.png` (first of those found wins the slot)
and the page serves them at `/aris/cards/<n>`. No file yet = a built-in
laurel placeholder, never a broken image.

| # | Card |
|---|------|
| 1 | The noblest reader |
| 2 | The five nevers |
| 3 | The calling |
| 4 | The key |
| 5 | The journey |
| 6 | The ledger |

3:2 landscape, ~1200×800 is plenty. They sit on both themes (Paper bone
and Candlelight dark) — self-contained backgrounds or transparency.
