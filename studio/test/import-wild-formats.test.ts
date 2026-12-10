// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, docx, epub, figures, importFile, odt, oh, op, page, rtfDoc, rtfH, rtfP, rw, setupImport, wp, xml, type Got, type Sec } from './import-given';

/* Files from the wild (the import-repair prompt's §D and §E, measured 2026-12-09 on Valhalla's seed-42 set, the
   same manuscript in seven formats): bugs of the normal import, with no repair asked for. Each test makes a small
   invented book in every format the bug was seen in and reads it with 1.0's own readImportFile. V's rulings of
   2026-12-08 apply: Beuk keeps what the writer gives it (soft hyphens kept, a .md file follows the file's look,
   superscript, subscript and strikethrough carried as marks). Every text here is made up for the test. */

const TITLE = 'THE LANTERN QUAY';
const BY = 'by I. M. Invented';
const BODY = 'The tide came in over the stones, and the quay lamps were lit one by one along the harbour wall.';

/** A book's front pages and two chapters, in each format, with the front lines given. */
async function book(fmt: string, front: string[], first: string[] = [BODY]): Promise<Got> {
  const ch: [string, string[]][] = [['Chapter 1: The First Lamp', first], ['Chapter 2: The Second Lamp', [BODY]]];
  if (fmt === 'docx') return importFile('b.docx', await docx([TITLE, BY, ...front].map((s) => wp(s)).join('') + ch.map(([h, b]) => wp(h, true) + b.map((x) => wp(x)).join('')).join('')), '');
  if (fmt === 'odt') return importFile('b.odt', await odt([TITLE, BY, ...front].map(op).join('') + ch.map(([h, b]) => oh(h) + b.map(op).join('')).join('')), '');
  if (fmt === 'rtf') return importFile('b.rtf', null, rtfDoc([TITLE, BY, ...front].map(rtfP).join('') + ch.map(([h, b]) => rtfH(h) + b.map(rtfP).join('')).join('')));
  const p = (s: string) => '<p>' + xml(s) + '</p>';
  if (fmt === 'html') return importFile('b.html', null, page([TITLE, BY, ...front].map(p).join('') + ch.map(([h, b]) => '<h1>' + xml(h) + '</h1>' + b.map(p).join('')).join('')));
  if (fmt === 'epub') return importFile('b.epub', await epub([{ title: 'Title', body: [TITLE, BY, ...front].map(p).join('') }, ...ch.map(([h, b]) => ({ title: h, body: '<h1>' + xml(h) + '</h1>' + b.map(p).join('') }))]), '');
  const md = fmt === 'md';
  const text = [TITLE, BY, ...front].join('\n\n') + '\n\n' + ch.map(([h, b]) => (md ? '# ' : '') + h + '\n\n' + b.join('\n\n')).join('\n\n') + '\n';
  return importFile('b.' + fmt, null, text);
}
const ofType = (g: Got, type: string): Sec[] => g.secs.filter((s) => s.type === type);
/** the book's sections in one line, for a red's message */
const shape = (g: Got) => JSON.stringify(g.secs.map((s) => [s.type, s.title, String(s.content || '').slice(0, 50)]));
const FORMATS = ['docx', 'odt', 'rtf', 'html', 'epub', 'md', 'txt'];

beforeAll(async () => {
  await setupImport('wild-formats');
}, 180_000);

describe('D1: a copyright line written with (c) is the copyright page, never the Dedication', () => {
  for (const fmt of FORMATS)
    it(fmt, async () => {
      const g = await book(fmt, ['Copyright (c) 2026 by I. M. Invented', 'All rights reserved.', 'First Edition']);
      // (an empty Dedication is the new book's own page, there before the import)
      expect(ofType(g, 'dedication').map((s) => String(s.content || '').trim()).filter(Boolean), shape(g)).toEqual([]);
      const cp = ofType(g, 'copyright').map((s) => String(s.content)).join('\n');
      expect(cp).toContain('Copyright (c) 2026 by I. M. Invented');
      expect(cp).toContain('All rights reserved.');
    }, 60_000);
});

describe('D3 and D4: a line of three spaced marks (* * *, # # #, ~ ~ ~) between paragraphs is a scene break, in every format', () => {
  const BREAKS = ['One line.', '* * *', 'Two line.', '# # #', 'Three line.', '~ ~ ~', 'Four line.'];
  const STORED = ['One line.', '***', 'Two line.', '***', 'Three line.', '***', 'Four line.'].join(String.fromCharCode(10).repeat(2));
  for (const fmt of FORMATS)
    it(fmt, async () => {
      const g = await book(fmt, [], BREAKS);
      const ch = g.secs.find((s) => s.type === 'chapter' && /First Lamp/.test(s.title));
      expect(String(ch?.content), shape(g)).toBe(STORED);
      expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
    }, 60_000);
});

describe('D5: a web page whose <title> is "Title — Subtitle" and whose page sets both as lines of their own', () => {
  const html = (title: string, lines: string[]) => '<!doctype html><html><head><meta charset="utf-8"><title>' + xml(title) + '</title></head><body>' +
    lines.map((s) => '<p>' + xml(s) + '</p>').join('') + '<h1>Chapter 1: The First Lamp</h1><p>' + xml(BODY) + '</p><h1>Chapter 2: The Second Lamp</h1><p>' + xml(BODY) + '</p></body></html>';
  const metaOf = (g: Got) => (g.api.snapshotBookDoc() as { meta: { title?: string; subtitle?: string } }).meta;
  it('the title is the first part and the subtitle the second', async () => {
    const m = metaOf(await importFile('b.html', null, html(TITLE + ' — A Harbour Story', [TITLE, 'A Harbour Story', BY])));
    expect([m.title, m.subtitle]).toEqual([TITLE, 'A Harbour Story']);
  }, 60_000);
  it('a <title> whose second part is not on the page is taken whole, as before', async () => {
    const m = metaOf(await importFile('b.html', null, html(TITLE + ' — Quay Books', [TITLE, BY])));
    expect(m.title).toBe(TITLE + ' — Quay Books');
  }, 60_000);
});

describe('D6: a soft hyphen inside a word is kept, in every format (V, 2026-12-08: soft hyphens kept)', () => {
  /* (a no-break space between words, E3, is lost in docx, odt, html, epub and rtf and kept in md and txt: held for
     V's ruling, as the prompt asks for anything that touches "keep what the writer gives us") */
  const SHY = String.fromCharCode(0xad);
  const LINE = 'The tide' + SHY + 'water reached the quay at nine.';
  for (const fmt of FORMATS)
    it(fmt, async () => {
      /* an RTF writer sets it as the control symbol \- (optional hyphen) */
      const g = fmt === 'rtf'
        ? await importFile('b.rtf', null, rtfDoc(rtfP(TITLE) + rtfH('Chapter 1: The First Lamp') + rw('pard') + rw('s0') + ' The tide' + rw('-') + 'water reached the quay at nine.' + rw('par') + '\n' + rtfH('Chapter 2: The Second Lamp') + rtfP(BODY)))
        : await book(fmt, [], [LINE]);
      const ch = g.secs.find((s) => s.type === 'chapter' && /First Lamp/.test(s.title));
      expect(JSON.stringify(String(ch?.content)), shape(g)).toBe(JSON.stringify(LINE));
    }, 60_000);
});

describe('D7: md and txt with one paragraph per line and no empty line between follow the file (V, 2026-12-08)', () => {
  const NL = String.fromCharCode(10);
  const P = [
    'The tide came in over the stones before the lamps were lit, and the harbourmaster stood at the end of the quay counting the boats that had not yet come home from the banks.',
    'Nobody on the quay spoke of the missing boat, though every one of them had watched its sail go out at first light, and every one of them had counted it among the others since.',
    'By the time the last lamp was lit the wind had turned, and the boats that were still out would have to beat back against it, slowly, one long tack after another along the shore.',
  ];
  const fileOf = (md: boolean, body: string) => [TITLE, BY].join(NL + NL) + NL + NL + (md ? '# ' : '') + 'Chapter 1: The First Lamp' + NL + NL + body + NL + NL + (md ? '# ' : '') + 'Chapter 2: The Second Lamp' + NL + NL + BODY + NL;
  const first = (g: Got) => String(g.secs.find((s) => s.type === 'chapter' && /First Lamp/.test(s.title))?.content);
  for (const fmt of ['md', 'txt'])
    it(fmt + ': each long line is a paragraph of its own', async () => {
      const g = await importFile('b.' + fmt, null, fileOf(fmt === 'md', P.join(NL)));
      expect(first(g), shape(g)).toBe(P.join(NL + NL));
    }, 60_000);
  for (const fmt of ['md', 'txt'])
    it(fmt + ': a paragraph hard-wrapped in short lines is still one paragraph', async () => {
      const wrapped = P[0]!.replace(/(.{1,68})(?: |$)/g, '$1' + NL).trim();
      expect(wrapped.split(NL).length).toBeGreaterThan(2);
      const g = await importFile('b.' + fmt, null, fileOf(fmt === 'md', wrapped));
      expect(first(g).replace(/\s+/g, ' '), shape(g)).toBe(P[0]);
      expect(first(g)).not.toContain(NL + NL);
    }, 60_000);
});

describe('E3: a no-break space between words is kept, in every format (V, 2026-12-09: "keep the no-break spaces in every format")', () => {
  const NBSP = String.fromCharCode(0xa0);
  const LINE = 'The boat reached Mr.' + NBSP + 'Quay at 9' + NBSP + 'p.m. on the dot.';
  for (const fmt of FORMATS)
    it(fmt, async () => {
      /* an RTF writer sets it as the control symbol \~ */
      const g = fmt === 'rtf'
        ? await importFile('b.rtf', null, rtfDoc(rtfP(TITLE) + rtfH('Chapter 1: The First Lamp') + rw('pard') + rw('s0') + ' The boat reached Mr.' + rw('~') + 'Quay at 9' + rw('~') + 'p.m. on the dot.' + rw('par') + '\n' + rtfH('Chapter 2: The Second Lamp') + rtfP(BODY)))
        : await book(fmt, [], [LINE]);
      const ch = g.secs.find((s) => s.type === 'chapter' && /First Lamp/.test(s.title));
      expect(JSON.stringify(String(ch?.content)), shape(g)).toBe(JSON.stringify(LINE));
      expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
    }, 60_000);
});

describe('a paragraph indent typed as no-break spaces is dropped, in every format (V, 2026-12-09: md and txt "YES", as the others)', () => {
  const NBSP = String.fromCharCode(0xa0);
  const LINE = 'The boat reached Mr.' + NBSP + 'Quay on the dot.';
  for (const fmt of FORMATS)
    it(fmt, async () => {
      const g = fmt === 'rtf'
        ? await importFile('b.rtf', null, rtfDoc(rtfP(TITLE) + rtfH('Chapter 1: The First Lamp') + rw('pard') + rw('s0') + ' ' + rw('~') + rw('~') + rw('~') + rw('~') + 'The boat reached Mr.' + rw('~') + 'Quay on the dot.' + rw('par') + '\n' + rtfH('Chapter 2: The Second Lamp') + rtfP(BODY)))
        : await book(fmt, [], [NBSP.repeat(4) + LINE, NBSP.repeat(4) + BODY]);
      const ch = g.secs.find((s) => s.type === 'chapter' && /First Lamp/.test(s.title));
      const want = fmt === 'rtf' ? LINE : LINE + '\n\n' + BODY;
      expect(JSON.stringify(String(ch?.content)), shape(g)).toBe(JSON.stringify(want));
      expect(figures(g), 'the tally accounts for every character of the file').toEqual(CLEAR);
    }, 60_000);
});

describe('a file with no title of its own takes its name for the title, without the extension, in every format that can lack one', () => {
  const NAME = 'The Lantern Quay';
  const metaOf = (g: Got) => (g.api.snapshotBookDoc() as { meta: { title?: string } }).meta;
  const CH: [string, string][] = [['Chapter 1: The First Lamp', BODY], ['Chapter 2: The Second Lamp', BODY]];
  async function named(fmt: string): Promise<Got> {
    const name = NAME + '.' + fmt;
    const p = (s: string) => '<p>' + xml(s) + '</p>';
    if (fmt === 'docx') return importFile(name, await docx(CH.map(([h, b]) => wp(h, true) + wp(b)).join('')), '');
    if (fmt === 'odt') return importFile(name, await odt(CH.map(([h, b]) => oh(h) + op(b)).join('')), '');
    if (fmt === 'rtf') return importFile(name, null, rtfDoc(CH.map(([h, b]) => rtfH(h) + rtfP(b)).join('')));
    if (fmt === 'html') return importFile(name, null, page(CH.map(([h, b]) => '<h1>' + xml(h) + '</h1>' + p(b)).join('')).replace('<title>As Given</title>', ''));
    return importFile(name, null, CH.map(([h, b]) => (fmt === 'md' ? '# ' : '') + h + '\n\n' + b).join('\n\n') + '\n');
  }
  for (const fmt of ['docx', 'odt', 'rtf', 'html', 'md', 'txt'])
    it(fmt, async () => {
      expect(metaOf(await named(fmt)).title).toBe(NAME);
    }, 60_000);
});

describe('E4: the line under the title is the subtitle even when it reads "Book I of …" (V, 2026-12-09: the compact Meridian\'s line is its subtitle)', () => {
  const T = 'The Lantern Quay';
  const SUB = 'Book I of The Lantern Cycle — The Salt Ledger';
  const FRONT = ['THE LANTERN CYCLE TRILOGY · BOOK I OF III', T, SUB, 'I. M. Invented · Harbour Press, Leith'];
  const CH: [string, string][] = [['Chapter 1: The First Lamp', BODY], ['Chapter 2: The Second Lamp', BODY]];
  const metaOf = (g: Got) => (g.api.snapshotBookDoc() as { meta: { title?: string; subtitle?: string } }).meta;
  const opf = '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:0</dc:identifier><dc:title>' + T + '</dc:title><dc:creator>I. M. Invented</dc:creator><dc:language>en</dc:language></metadata>'
    + '<manifest>' + [0, 1, 2].map((i) => '<item id="c' + i + '" href="c' + i + '.xhtml" media-type="application/xhtml+xml"/>').join('') + '</manifest><spine>' + [0, 1, 2].map((i) => '<itemref idref="c' + i + '"/>').join('') + '</spine></package>';
  async function lantern(fmt: string): Promise<Got> {
    const name = T + '.' + fmt;
    const p = (s: string) => '<p>' + xml(s) + '</p>';
    if (fmt === 'docx') return importFile(name, await docx(FRONT.map((s) => wp(s)).join('') + CH.map(([h, b]) => wp(h, true) + wp(b)).join('')), '');
    if (fmt === 'odt') return importFile(name, await odt(FRONT.map(op).join('') + CH.map(([h, b]) => oh(h) + op(b)).join('')), '');
    if (fmt === 'rtf') return importFile(name, null, rtfDoc(FRONT.map(rtfP).join('') + CH.map(([h, b]) => rtfH(h) + rtfP(b)).join('')));
    if (fmt === 'html') return importFile(name, null, page(FRONT.map(p).join('') + CH.map(([h, b]) => '<h1>' + xml(h) + '</h1>' + p(b)).join('')).replace('<title>As Given</title>', '<title>' + T + '</title>'));
    /* an EPUB's title page as the compact Meridian's sets it: typed titlepage, the title a heading */
    if (fmt === 'epub') return importFile(name, await epub([{ title: T, body: '<section epub:type="titlepage">' + p(FRONT[0]) + '<h1>' + xml(T) + '</h1>' + FRONT.slice(2).map(p).join('') + '</section>' }, ...CH.map(([h, b]) => ({ title: h, body: '<h1>' + xml(h) + '</h1>' + p(b) }))], { 'OEBPS/content.opf': opf }), '');
    const md = fmt === 'md';
    return importFile(name, null, FRONT.join('\n\n') + '\n\n' + CH.map(([h, b]) => (md ? '# ' : '') + h + '\n\n' + b).join('\n\n') + '\n');
  }
  for (const fmt of FORMATS)
    it(fmt, async () => {
      const g = await lantern(fmt);
      const m = metaOf(g);
      expect([m.title, m.subtitle], shape(g)).toEqual([T, SUB]);
    }, 60_000);
});
