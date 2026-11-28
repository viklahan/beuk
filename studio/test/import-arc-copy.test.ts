// @vitest-environment node
import 'fake-indexeddb/auto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blocksOf, english, epub as synthEpub, figures, importFile, setupImport, standInCanvas, type Api, type Got, type Rec, type Sec } from './import-given';

/* An imported advance review copy stays an advance review copy (design 2026-11-28, V's option "B"; controller rulings
   of the same day). Beuk stamps each ARC reader's copy (src/arc/stamp.ts): a line "Advance Review Copy prepared for
   <name> (<email>)" first on the copyright page (or on a page of its own when the book has none) and the reader's id
   in the package (<meta property="beuk:arc-recipient">). Beuk's EPUB import used to leave the copyright page of its
   own EPUBs out and rebuild it from the book's settings, and to read no id: a stamped copy came back with no sign it
   was one, and Beuk was the tool that took the stamp off.

   Now an ARC copy (the id in the package, a stamp paragraph, or a copyright paragraph that is the stamp's sentence)
   keeps its copyright page as the book's own copyright text, stamp line first; the id is the book's
   meta.arcRecipient, which every EPUB export writes back; the report says what the file is. Every other EPUB imports
   exactly as before: fixtures/arc-copy/<book>.main.json is what the import made of each unstamped build before this
   change (recorded with BEUK_ARC_RECORD=1 on 0769ca4: main ae007fa plus the Word copyright fix, which touches no
   import code). A legitimate later change to the import re-records them the same way, and says why.

   Also OBSERVED here, not changed: the report names the frontispiece "import.type.frontispiece" (that key is missing),
   in the unstamped import too.

   The EPUBs are the real thing: the server's own EPUB build of two committed real books and the real stamp on it
   (arc-copy-epubs.ts, run in a child process with the server's loader). The reader is made up. */

const REPO = path.join(import.meta.dirname, '..', '..');
const BASELINES = path.join(import.meta.dirname, 'fixtures', 'arc-copy');
/** ARC_READER in arc-copy-epubs.ts */
const READER = { name: 'Ada Reader', email: 'ada@example.com', publicId: 'pub_ABCDEFGH12' };
const LINE = 'Advance Review Copy prepared for Ada Reader (ada@example.com)';
const WITH_PAGE = 'lantern-coast-book-one'; // a copyright page with no text of its own: the EPUB carries the generated page
const NO_PAGE = 'four-kitchens-book-one'; // no copyright page: the stamp adds a page of its own after the title page
/** The generated copyright page of real/lantern-coast-book-one as its EPUB carries it (copyrightPageParas). */
const LANTERN_PAGE = [
  'Copyright © 2026 April Carooke. All rights reserved.',
  'No part of this book may be reproduced in any form or by any electronic or mechanical means, including information storage and retrieval systems, without written permission from the author, except for the use of brief quotations in a book review.',
  "This is a work of fiction. Names, characters, places, and incidents either are the product of the author's imagination or are used fictitiously. Any resemblance to actual persons, living or dead, events, or locales is entirely coincidental.",
  'Published by Quiet Shelf Studio',
  'Typeset with Beuk.',
];

type File = { path: string; content: string; binary?: boolean };
let dir = '';
const epub = (name: string) => new Uint8Array(readFileSync(path.join(dir, name + '.epub')));
const metaOf = (g: Got) => (g.api.snapshotBookDoc() as { meta: Rec }).meta;
const copyright = (g: Got) => g.secs.filter((s) => s.type === 'copyright');
/** the body's sections; a picture's id is made fresh by each import, so it is not compared */
const body = (g: Got) => g.secs.filter((s) => s.kind === 'body').map((s) => ({ type: s.type, title: s.title, number: s.number, content: String(s.content).replace(/\(img:[A-Za-z0-9_-]+/g, '(img:*') }));
const arcItems = (g: Got) => g.rep.items.filter((it) => it.kind === 'arcCopy');
const label = (g: Got, it: unknown) => String(g.api.irItemLabel!(it));
const fileText = (files: File[], p: string) => String(files.find((f) => f.path === p)?.content ?? '');
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const paras = (xhtml: string) => [...xhtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim());
const wordTexts = (xml: string) => [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map((p) => [...p[1]!.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
async function zipOf(files: File[]): Promise<Uint8Array> {
  const z = new ((globalThis as Rec).JSZip as new () => { file: (p: string, s: unknown, o?: Rec) => void; generateAsync: (o: Rec) => Promise<Uint8Array> })();
  for (const f of files) z.file(f.path, f.content, f.path === 'mimetype' ? { compression: 'STORE' } : f.binary ? { base64: true } : undefined);
  return z.generateAsync({ type: 'uint8array' });
}
/** The book a test holds, exported as an EPUB by 1.0's own builder (epubFiles), then zipped. */
const reexport = (api: Api) => api.epubFiles!('generic') as File[];

/** The import, with what differs on every run named in order of first appearance: the ids the import makes (the
 *  book's, the sections', the pictures', the report's, the desk's before it) and the times. Nothing else is touched. */
function stable(g: Got): unknown {
  const all = { doc: g.api.snapshotBookDoc(), rep: g.rep };
  const ids: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v as Rec)) {
        if (typeof x === 'string' && x.length >= 8 && /^(id|secId|activeId|imgId|imageId|plateId|backdropId|bookId|snapId)$/.test(k) && !ids.includes(x)) ids.push(x);
        walk(x);
      }
  };
  walk(all);
  let s = JSON.stringify(all);
  ids.forEach((id, k) => { s = s.split(id).join('<id' + k + '>'); });
  return JSON.parse(s.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, '<time>'));
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'beuk-arc-copy-'));
  execFileSync(process.execPath, ['--import', 'tsx', path.join('studio', 'test', 'arc-copy-epubs.ts'), dir, WITH_PAGE, NO_PAGE, WITH_PAGE + '+netgalley'], { cwd: REPO, stdio: 'pipe' });
  await setupImport('import-arc-copy', ['contentBlocksToHtml', 'irItemLabel', 'epubFiles', 'buildPrintHtml', 'buildDocxFiles', 'buildMarkdown', 'buildStandaloneHtml']);
  standInCanvas();
}, 300_000);
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true }); // the temporary folder of EPUBs this file made, nothing else
});

describe('the EPUBs are what this file says they are', () => {
  it('the stamped copies carry the stamp; the builds do not', async () => {
    const JSZip = (globalThis as Rec).JSZip as { loadAsync: (b: Uint8Array) => Promise<{ file: (p: string) => { async: (t: string) => Promise<string> } | null }> };
    const read = async (name: string, p: string) => (await (await JSZip.loadAsync(epub(name))).file(p)?.async('string')) ?? '';
    for (const name of [WITH_PAGE, NO_PAGE]) {
      expect(await read(name, 'OEBPS/package.opf')).not.toContain('beuk:arc-recipient');
      expect(await read(name + '-arc', 'OEBPS/package.opf')).toContain('<meta property="beuk:arc-recipient">pub_ABCDEFGH12</meta>');
    }
    const page = await read(WITH_PAGE + '-arc', 'OEBPS/Text/copyright.xhtml');
    expect(page).toMatch(/<body epub:type="copyright-page">\n<p class="beuk-arc-stamp"/);
    expect(paras(page)).toEqual([LINE, ...LANTERN_PAGE]);
    expect(paras(await read(WITH_PAGE, 'OEBPS/Text/copyright.xhtml'))).toEqual(LANTERN_PAGE);
    expect(await read(NO_PAGE, 'OEBPS/Text/copyright.xhtml')).toBe('');
    expect(paras(await read(NO_PAGE + '-arc', 'OEBPS/Text/arc-copy.xhtml'))).toEqual([LINE]);
  });
});

describe('every other EPUB imports exactly as before', () => {
  it.each([WITH_PAGE, NO_PAGE])('%s: the unstamped build of the same book gives what main gave, deep-equal', async (name) => {
    const got = stable(await importFile(name + '.epub', epub(name), ''));
    const file = path.join(BASELINES, name + '.main.json');
    if (process.env.BEUK_ARC_RECORD === '1') {
      mkdirSync(BASELINES, { recursive: true });
      writeFileSync(file, JSON.stringify(got, null, 1) + '\n');
    }
    expect(existsSync(file), 'the baseline recorded on main').toBe(true);
    expect(got).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  }, 120_000);
});

describe('a stamped copy with a copyright page', () => {
  let g: Got;
  let plain: Got;
  beforeAll(async () => {
    plain = await importFile(WITH_PAGE + '.epub', epub(WITH_PAGE), '');
    g = await importFile(WITH_PAGE + '-arc.epub', epub(WITH_PAGE + '-arc'), '');
  }, 240_000);

  it('its copyright page is the book\'s own copyright text: the stamp line first, then the page\'s other words as the file has them', () => {
    expect(copyright(g)).toHaveLength(1);
    expect(blocksOf(copyright(g)[0]!.content)).toEqual([LINE, ...LANTERN_PAGE]);
    // the unstamped build's page is still left out and rebuilt from the book's settings, as before
    expect(copyright(plain).map((s) => s.content)).toEqual(['']);
  });
  it("the reader's id is the book's meta.arcRecipient; an unstamped import has none", () => {
    expect(metaOf(g).arcRecipient).toBe(READER.publicId);
    expect('arcRecipient' in metaOf(plain)).toBe(false);
  });
  it('the report says what the file is, in the reader\'s words: one line, naming the reader', () => {
    const items = arcItems(g);
    expect(items).toHaveLength(1);
    expect(label(g, items[0])).toBe('This is an advance review copy, prepared for Ada Reader. Its copyright page keeps that line.');
    expect(label(g, items[0])).toBe(english('ir.k.arcCopy', { name: 'Ada Reader' }));
    expect(items[0]!.group).toBe('book');
    expect(arcItems(plain)).toEqual([]);
  });
  it('nothing else of the book moved: its body is the unstamped import\'s body', () => {
    expect(body(g)).toEqual(body(plain));
  });
  it("the tally accounts for the stamp line and the page's words; what it does not is the section's own name, as for any typed page with no heading", () => {
    /* OBSERVED 2026-11-28: the unstamped import's tally already counts characters in the book that the file does not
       have (the names Beuk gives typed pages that carry no heading). The copyright page is now one of those pages: its
       name, "Copyright", is the only thing more. The stamp line and the page's five paragraphs are all accounted for. */
    const a = figures(g), b = figures(plain);
    expect(a.fileOnly).toEqual(b.fileOnly);
    const more: Record<string, number> = {};
    for (const [ch, n] of a.bookOnly as [string, number][]) more[ch] = n - ((b.bookOnly as [string, number][]).find((x) => x[0] === ch)?.[1] ?? 0);
    expect(Object.entries(more).filter(([, n]) => n).sort()).toEqual([...'Copyright'].map((ch) => [ch, 1]).sort());
    expect(a.unaccounted).toBe(b.unaccounted - 'Copyright'.length);
  });

  describe('exported again', () => {
    it("EPUB: the package names the reader under the declared beuk: prefix, and the copyright page's first line is the stamp", () => {
      const files = reexport(g.api);
      const opf = fileText(files, 'OEBPS/package.opf');
      expect(opf).toMatch(/<package [^>]*\bprefix="beuk: https:\/\/beuk\.studio\/ns\/arc#"/);
      expect(count(opf, 'prefix=')).toBe(1);
      expect(count(opf, '<meta property="beuk:arc-recipient">pub_ABCDEFGH12</meta>')).toBe(1);
      expect(opf.indexOf('beuk:arc-recipient')).toBeLessThan(opf.indexOf('</metadata>'));
      expect(paras(fileText(files, 'OEBPS/Text/copyright.xhtml'))).toEqual([LINE, ...LANTERN_PAGE]);
    });
    it('an EPUB of a book without an id has neither (the unstamped import)', () => {
      const opf = fileText(reexport(plain.api), 'OEBPS/package.opf');
      expect(opf).not.toContain('beuk:');
      expect(opf).not.toContain('prefix=');
    });
    it('print HTML, Word, Markdown and standalone HTML all carry the stamp line', () => {
      const print = String(g.api.buildPrintHtml!());
      expect(paras(print.slice(print.indexOf('<div class="copyright">')))[0]).toBe(LINE);
      const doc = fileText(g.api.buildDocxFiles!() as File[], 'word/document.xml');
      const w = wordTexts(doc);
      expect(w.slice(w.indexOf('Copyright'), w.indexOf('Copyright') + 2)).toEqual(['Copyright', LINE]);
      const md = String(g.api.buildMarkdown!());
      expect(md).toContain('## Copyright\n\n' + LINE + '\n\n' + LANTERN_PAGE[0]);
      const html = String(g.api.buildStandaloneHtml!());
      expect(paras(html.slice(html.indexOf('<div class="copyright">')))[0]).toBe(LINE);
    });
  });

  describe('imported again (Beuk\'s own export of an ARC copy)', () => {
    it('by the id and the line: the same copyright text, the same id, the notice with the name', async () => {
      const again = await importFile('again.epub', await zipOf(reexport(g.api)), '');
      expect(blocksOf(copyright(again)[0]!.content)).toEqual([LINE, ...LANTERN_PAGE]);
      expect(metaOf(again).arcRecipient).toBe(READER.publicId);
      expect(arcItems(again).map((it) => label(again, it))).toEqual([english('ir.k.arcCopy', { name: 'Ada Reader' })]);
    }, 120_000);
    it('by the line alone (a package that names no reader): still an ARC copy, its name from the line; no id is made up', async () => {
      const files = reexport(g.api).map((f) => (f.path === 'OEBPS/package.opf' ? { ...f, content: f.content.replace(/\s*<meta property="beuk:arc-recipient">[^<]*<\/meta>/, '').replace(/ prefix="[^"]*"/, '') } : f));
      expect(fileText(files, 'OEBPS/package.opf')).not.toContain('beuk:');
      const again = await importFile('line-only.epub', await zipOf(files), '');
      expect(blocksOf(copyright(again)[0]!.content)).toEqual([LINE, ...LANTERN_PAGE]);
      expect('arcRecipient' in metaOf(again)).toBe(false);
      expect(arcItems(again).map((it) => label(again, it))).toEqual([english('ir.k.arcCopy', { name: 'Ada Reader' })]);
    }, 120_000);
    it('by the id alone (the line deleted by hand): an ARC copy whose notice names no one, its page as the file has it', async () => {
      // the writer deletes the stamp line in the editor (the book is theirs to edit, design non-goal); then the book is put back
      const kept = g.api.snapshotBookDoc() as { sections: Sec[] };
      const edited = structuredClone(kept);
      edited.sections.find((s) => s.type === 'copyright')!.content = LANTERN_PAGE.join('\n\n');
      g.api.applyBookDoc!(edited);
      const files = reexport(g.api);
      g.api.applyBookDoc!(kept);
      expect(fileText(files, 'OEBPS/package.opf')).toContain('<meta property="beuk:arc-recipient">pub_ABCDEFGH12</meta>');
      const again = await importFile('id-only.epub', await zipOf(files), '');
      expect(blocksOf(copyright(again)[0]!.content)).toEqual(LANTERN_PAGE);
      expect(metaOf(again).arcRecipient).toBe(READER.publicId);
      expect(arcItems(again).map((it) => label(again, it))).toEqual([english('ir.k.arcCopyNameless')]);
      expect(english('ir.k.arcCopyNameless')).not.toContain('{');
    }, 120_000);
  });
});

describe('a stamped copy of a book with no copyright page (the stamp on a page of its own)', () => {
  let g: Got;
  let plain: Got;
  beforeAll(async () => {
    plain = await importFile(NO_PAGE + '.epub', epub(NO_PAGE), '');
    g = await importFile(NO_PAGE + '-arc.epub', epub(NO_PAGE + '-arc'), '');
  }, 240_000);

  it("the stamp line is the copyright section's text, and no chapter holds it", () => {
    expect(copyright(g).map((s) => s.content)).toEqual([LINE]);
    for (const s of g.secs.filter((x) => x.type !== 'copyright')) expect(String(s.content), s.type + ' ' + s.title).not.toContain('Advance Review Copy');
    expect(body(g)).toEqual(body(plain));
  });
  it('the id, the notice, and an EPUB export that keeps both', () => {
    expect(metaOf(g).arcRecipient).toBe(READER.publicId);
    expect(arcItems(g).map((it) => label(g, it))).toEqual([english('ir.k.arcCopy', { name: 'Ada Reader' })]);
    const files = reexport(g.api);
    expect(fileText(files, 'OEBPS/package.opf')).toContain('<meta property="beuk:arc-recipient">pub_ABCDEFGH12</meta>');
    expect(paras(fileText(files, 'OEBPS/Text/copyright.xhtml'))).toEqual([LINE]);
  });
});

/* Whole-branch review 2026-11-28 (controller rulings): one rule everywhere, and nothing that is not Beuk's stamp is read
   as one. Important 2: the sentence's bracket must hold one email address, so a writer's own ARC wording is no stamp.
   Minor 1: the stamp's class makes a page the copyright page only when the page is a copyright page or holds the
   stamp alone. Minor 2: a package id counts only in the stamp's own shape (src/arc/stamp.ts ARC_PUBLIC_ID_RE). Each
   such file imports exactly as the same file without it. */
type Zip = { file: (p: string, s?: unknown, o?: Rec) => { async: (t: string) => Promise<string> } | null; generateAsync: (o: Rec) => Promise<Uint8Array> };
const JSZipOf = () => (globalThis as Rec).JSZip as { loadAsync: (b: Uint8Array) => Promise<Zip> };
/** The EPUB with its package document changed by `edit`. */
async function withOpf(bytes: Uint8Array, edit: (opf: string) => string): Promise<Uint8Array> {
  const z = await JSZipOf().loadAsync(bytes);
  const opf = (await z.file('OEBPS/package.opf')!.async('string'));
  z.file('OEBPS/package.opf', edit(opf));
  return z.generateAsync({ type: 'uint8array' });
}
/** the book the import made, the ids made fresh by each run named in order (stable), the report left out */
const bookOf = (g: Got) => (stable(g) as { doc: unknown }).doc;
const reportKinds = (g: Got) => g.rep.items.map((it) => it.kind + ' ' + label(g, it));

describe('only the stamp is read as the stamp', () => {
  let plain: Got;
  beforeAll(async () => { plain = await importFile(WITH_PAGE + '.epub', epub(WITH_PAGE), ''); }, 120_000);

  it("a Beuk EPUB whose copyright page has a writer's own ARC wording (no email in its bracket) imports as before: the page set aside, no id, no notice", async () => {
    const g = await importFile(WITH_PAGE + '.epub', epub(WITH_PAGE + '+netgalley'), '');
    expect(copyright(g).map((s) => s.content)).toEqual(['']);
    expect('arcRecipient' in metaOf(g)).toBe(false);
    expect(arcItems(g)).toEqual([]);
    // the only difference between the two files is the copyright page, which both set aside
    expect(bookOf(g)).toEqual(bookOf(plain));
    expect(reportKinds(g)).toEqual(reportKinds(plain));
  }, 120_000);

  it('a package id of another shape is not an id: an unstamped build with one imports as the build without it', async () => {
    for (const id of ['not an id!', 'short', 'x'.repeat(65)]) {
      const odd = await withOpf(epub(WITH_PAGE), (opf) => opf.replace('</metadata>', '<meta property="beuk:arc-recipient">' + id + '</meta></metadata>'));
      const g = await importFile(WITH_PAGE + '.epub', odd, '');
      expect(bookOf(g), id).toEqual(bookOf(plain));
      expect(arcItems(g), id).toEqual([]);
    }
  }, 240_000);

  it("a stamped copy whose package id is of another shape is still an ARC copy by its line, and keeps no id", async () => {
    const odd = await withOpf(epub(WITH_PAGE + '-arc'), (opf) => opf.replace(/(<meta property="beuk:arc-recipient">)[^<]*(<\/meta>)/, '$1not an id!$2'));
    const g = await importFile(WITH_PAGE + '-arc.epub', odd, '');
    expect(blocksOf(copyright(g)[0]!.content)).toEqual([LINE, ...LANTERN_PAGE]);
    expect('arcRecipient' in metaOf(g)).toBe(false);
    expect(arcItems(g).map((it) => label(g, it))).toEqual([english('ir.k.arcCopy', { name: 'Ada Reader' })]);
  }, 120_000);

  it("the stamp's class on a chapter of other words does not make it the copyright page (or the file an ARC copy)", async () => {
    const chapter = (cls: string) => synthEpub([
      { title: 'Chapter 1: Dawn', body: '<h1>Chapter 1: Dawn</h1><p' + cls + '>' + LINE + '</p><p>The caravan left at dawn.</p>' },
      { title: 'Chapter 2: Noon', body: '<h1>Chapter 2: Noon</h1><p>The salt pans shone.</p>' },
    ]);
    const withClass = await importFile('dawn.epub', await chapter(' class="beuk-arc-stamp"'), '');
    const without = await importFile('dawn.epub', await chapter(''), '');
    expect(stable(withClass)).toEqual(stable(without));
    expect(withClass.secs.filter((s) => s.kind === 'body').map((s) => s.title)).toEqual(['Dawn', 'Noon']);
    expect(arcItems(withClass)).toEqual([]);
  }, 120_000);

  it("the stamp's own page (the stamp alone) and a copyright page still are: the page the stamp added stays the copyright page", async () => {
    const g = await importFile(NO_PAGE + '-arc.epub', epub(NO_PAGE + '-arc'), '');
    expect(copyright(g).map((s) => s.content)).toEqual([LINE]);
  }, 120_000);
});
