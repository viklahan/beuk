/* BEUK:wholetitles (2026-12-26) — the one rule the book's stylesheet gained on purpose since the standards were recorded
   (book-css-standard, fine-tune-standard): titles and heads are not hyphenated. It must stand exactly once, word for word;
   with it taken out, every other byte must still be what main made. The rule itself is held by title-lines.test.ts. */
export const WHOLE_HEADS = ['.chapter-title', '.chapter-subtitle', '.part-title', '.part-subtitle', '.vol-title', '.tp-title', '.tp-subtitle', '.ht-title', '.toc-title', '.inhead'];

/** `text` (a stylesheet, or a file that holds one) without the rule, as `scope` writes it; throws unless it is there once. */
export function stripWholeTitles(text: string, scope = ''): string {
  const rule = '\n' + WHOLE_HEADS.map((h) => (scope ? scope + ' ' : '') + h).join(', ') + ' { hyphens: manual; -webkit-hyphens: manual; overflow-wrap: break-word; }';
  const parts = text.split(rule);
  if (parts.length !== 2) throw new Error(`the rule that keeps titles whole stands ${parts.length - 1} times, not once`);
  return parts.join('');
}
