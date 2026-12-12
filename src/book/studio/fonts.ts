/** The font stylesheets the studio links (client/index.html <link rel="stylesheet" href="assets/fonts/…">),
 *  in its order; tests/book-wrap-parity.test.ts holds this list to the studio's links. A leaf module
 *  (no imports), so a page that only links the files (the beta reader's look page, src/shares/reader.ts)
 *  does not load the wrap's native canvas and PDF code; src/book/wrap/closure.ts re-exports it. */
export const STUDIO_FONT_CSS: readonly string[] = ['fonts.css', 'fonts-scripts.css', 'fonts-display.css'];
