import 'fake-indexeddb/auto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stripTocLinks, tocLinkBytes } from './toc-links-strip';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { fixtures } from './fixtures';

/* Word prints the writer's own copyright page (controller ruling 2026-11-28, on the ARC-copy design): a copyright
   section with its own text ("custom copyright text") is that text in the EPUB, the print interior, Markdown and
   standalone HTML (1.0's sectionHtml and sectionToMarkdown), but 1.0's buildDocxDocumentXml wrote the generated page
   in its place, so Word alone replaced the writer's words. Now Word prints the section's own text whenever it has
   any, under the same "Copyright" Heading 1 the page always had; a book with no text of its own on that page gets the
   generated page exactly as before.

   "Exactly as before" is held byte for byte: fixtures/docx-copyright/generated-page.main.xml is word/document.xml of
   real/lantern-coast-book-one (its copyright page has no text of its own) as main ae007fa wrote it, recorded before the
   change with BEUK_DOCX_RECORD=1. Since the Word export follows the book's paragraph style (docx-paragraph-style.test.ts:
   Lantern Coast is an indented book, so its lines that are not running prose carry their own paragraph properties), the
   hold is on everything but each paragraph's properties (<w:pPr>…</w:pPr>): the words, the runs and the paragraphs.

   2026-12-01: the book's title became "The Lantern Coast" (V's ruling; it was "The Lantern Coast — Book One"). The
   baseline's two Title paragraphs (the title page and the half title) had their text replaced to match; nothing else in
   it changed. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const BASELINE = path.join(import.meta.dirname, 'fixtures', 'docx-copyright', 'generated-page.main.xml');
/** 1.0's generated copyright page for real/lantern-coast-book-one (copyrightPageParas: its author, year and publisher, no ISBN). */
const GENERATED = [
  'Copyright © 2026 April Carooke. All rights reserved.',
  'No part of this book may be reproduced in any form or by any electronic or mechanical means, including information storage and retrieval systems, without written permission from the author, except for the use of brief quotations in a book review.',
  "This is a work of fiction. Names, characters, places, and incidents either are the product of the author's imagination or are used fictitiously. Any resemblance to actual persons, living or dead, events, or locales is entirely coincidental.",
  'Published by Quiet Shelf Studio',
  'Typeset with Beuk.',
];
let c: Closure;

beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 120_000);

type Api = Record<string, (...a: unknown[]) => unknown>;
const api = () => c.api as unknown as Api;
function lantern(copyright: string): Rec {
  const b = structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec & { sections: Rec[] };
  const cp = b.sections.find((s) => s.type === 'copyright')!;
  cp.content = copyright;
  return b;
}
function documentXml(book: Rec): string {
  c.setState(arriveForExport(c, book));
  const files = api().buildDocxFiles!() as EpubFile[];
  return String(files.find((f) => f.path === 'word/document.xml')?.content ?? '');
}
/** The Word paragraphs from the copyright page's heading to the next page break. */
function copyrightPage(doc: string): string {
  const at = doc.indexOf('<w:t xml:space="preserve">Copyright</w:t>');
  expect(at, 'the Copyright heading is in the document').toBeGreaterThan(-1);
  const end = doc.indexOf('<w:br w:type="page"/>', at);
  return doc.slice(doc.lastIndexOf('<w:p>', at), end === -1 ? undefined : end);
}
const stripPPr = (xml: string) => xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '');
const texts = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]);

describe('Word prints the copyright page the writer wrote', () => {
  it('a book with no text of its own on its copyright page gets the generated page, byte for byte as main wrote it but for its paragraph properties', () => {
    const doc = documentXml(lantern(''));
    if (process.env.BEUK_DOCX_RECORD === '1') {
      mkdirSync(path.dirname(BASELINE), { recursive: true });
      writeFileSync(BASELINE, doc);
    }
    expect(existsSync(BASELINE), 'the baseline recorded on main').toBe(true);
    expect(stripPPr(stripTocLinks(doc))).toBe(stripPPr(readFileSync(BASELINE, 'utf8'))); // BEUK:toclinks: the Contents links taken out
    // and what that page is: 1.0's generated paragraphs, under the Heading 1 "Copyright"
    expect(texts(copyrightPage(doc))).toEqual(['Copyright', ...GENERATED]);
    // white space alone is no text of the writer's: the same page
    expect(documentXml(lantern('  \n\n '))).toBe(doc);
  });

  it("a book (no ARC copy) with its own copyright text gets that text in Word, under the page's own Heading 1, and no generated line", () => {
    const own = '© 2026 The Lantern Trust. Some rights reserved.\n\nFirst printed in Gullwick, *2026*.';
    const doc = documentXml(lantern(own));
    const page = copyrightPage(doc);
    expect(texts(page)).toEqual(['Copyright', '© 2026 The Lantern Trust. Some rights reserved.', 'First printed in Gullwick, ', '2026', '.']);
    // the heading is the one the page always had; the writer's paragraphs are Word's Normal paragraphs, the italic theirs
    expect(page).toMatch(/^<w:p><w:pPr><w:pStyle w:val="Heading1"\/>/);
    expect(page).toContain('<w:i/>');
    for (const line of GENERATED) expect(doc, 'no generated line: ' + line).not.toContain(line);
    // the same words the other exports already print
    expect(String(api().buildMarkdown!())).toContain('© 2026 The Lantern Trust. Some rights reserved.');
    expect(String(api().buildStandaloneHtml!())).toContain('© 2026 The Lantern Trust. Some rights reserved.');
  });
});
