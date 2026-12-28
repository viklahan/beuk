/* BEUK:tocnumbers (V, 2026-12-26) — a printed Contents page says the page each entry starts on. The print outputs recorded before
   that (across-print, across-preview, fine-tune-standard) are compared after taking out exactly what the numbers add, and
   nothing else: the slot after an entry's dots, empty in the print file and filled in the Interior View, and the print file's
   five rules for it, which may stand there once. What the numbers themselves are is toc-numbers.test.ts's. */
const RULES = /\n\.toc-no \{ display: none; \}(?:\n\.toc-list li:has\(> \.toc-no:not\(:empty\)\)[^\n]*){4}(?=\n)/;
export function stripTocNumbers(s: string): string {
  return s.replace(RULES, '').replace(/<span class="toc-no" data-for="ps-\d+">[^<]*<\/span>/g, '');
}
