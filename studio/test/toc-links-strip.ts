/* BEUK:toclinks (V, 2026-12-08) — the Contents page's entries link to their sections in Word and the HTML export.
   The outputs recorded on main before that (docx-standard, fine-tune-standard, across-onepage, the copyright baseline)
   are compared after taking out exactly what the links add, and nothing else:
   - Word: the <w:hyperlink w:anchor="_BeukSecN"> around an entry's runs, and the bookmark point
     <w:bookmarkStart w:id="N" w:name="_BeukSecN"/><w:bookmarkEnd w:id="N"/> at the start of a section's first paragraph;
   - HTML: the id="sec-…" on a <section class="book-section">, and the <a class="toc-link" href="#sec-…"> around an
     entry's label.
   The EPUB's own Contents links (#101) point at files ("Text/…"), not "#sec-", and are left as they are. What the links
   themselves are is studio/test/toc-links.test.ts's. */
export function stripTocLinks(s: string): string {
  return s
    .replace(/<w:hyperlink w:anchor="_BeukSec\d+">([\s\S]*?)<\/w:hyperlink>/g, '$1')
    .replace(/<w:bookmarkStart w:id="(\d+)" w:name="_BeukSec\1"\/><w:bookmarkEnd w:id="\1"\/>/g, '')
    .replace(/(<section class="book-section") id="sec-[A-Za-z0-9_-]+"/g, '$1')
    .replace(/<a class="toc-link" href="#sec-[A-Za-z0-9_-]+">(<span class="toc-label">[^<]*<\/span>)<\/a>/g, '$1');
}
/** The bytes the links add to `s` (UTF-8). */
export const tocLinkBytes = (s: string): number => Buffer.byteLength(s) - Buffer.byteLength(stripTocLinks(s));
