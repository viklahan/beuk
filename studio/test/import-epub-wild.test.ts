// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { repairForImport } from '../../src/import/repair-for-import.mjs';
import { importFile, setupImport, xml, type Got, type Rec } from './import-given';

/* EPUBs from the wild (BEUK:epubwild). V, 2026-12-22, on a book of stories that came in as one 51,221-word Preface:
   "We need to make sure that whatever is thrown from the wild we handle it well", and "such blatant FAIL we fix it right
   away. We do not leave the writer with such a mess." So the import opens a book's sections by itself from whatever the
   file does say (its navigation list, its contents page, its styles, then its layout), reads packages other tools wrote
   badly, says what it did, and gives the way back to the file as it is. Every text here is made up. */

const T = ['The Red Kite', 'Seven Steps', 'A Wrong Turn', '27 Minutes', 'The Long Way Back', 'Still Me'];
const E = T.map((t, i) => [t, i] as const);
const W = 'the river ran past a quiet house and nobody in it had thought to ask why the lamp was lit before evening came down over the hill'.split(' ');
/** a paragraph of about fifty words, different for each (i, j) */
const para = (i: number, j: number) => 'Then ' + Array.from({ length: 45 }, (_, k) => W[(i * 31 + j * 17 + k * (j + 3) + k * k) % W.length]).join(' ') + ' in place ' + i + ' ' + j + '.';
const story = (i: number, n = 12) => Array.from({ length: n }, (_, j) => para(i, j));
const P = (s: string, c = '') => '<p' + (c ? ' class="' + c + '"' : '') + '>' + xml(s) + '</p>';
const S = (i: number, n = 12) => story(i, n).map((s) => P(s)).join('');
const page = (b: string, enc = 'utf-8') => '<?xml version="1.0" encoding="' + enc + '"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>' + b + '</body></html>';
const CONTAINER = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
type File = [string, string | Uint8Array];
type Opt = { nav?: [string, string][]; container?: string | null; opf?: (s: string) => string; spine?: boolean; rename?: (f: string) => string; extra?: File[] };
async function pack(files: File[], o: Opt = {}): Promise<Uint8Array> {
  const z = new ((globalThis as Rec).JSZip as new () => { file: (p: string, s: string | Uint8Array) => void; generateAsync: (x: Rec) => Promise<Uint8Array> })();
  z.file('mimetype', 'application/epub+zip');
  if (o.container !== null) z.file('META-INF/container.xml', o.container || CONTAINER);
  const items = files.map(([f], k) => '<item id="i' + k + '" href="' + f + '" media-type="application/xhtml+xml"/>').join('')
    + (o.extra || []).map(([f], k) => '<item id="e' + k + '" href="' + f + '" media-type="image/png"/>').join('') + (o.nav ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : '');
  const spine = o.spine === false ? '' : files.map((_, k) => '<itemref idref="i' + k + '"/>').join('');
  const opf = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>A Made-Up Book</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language></metadata><manifest>' + items + '</manifest><spine toc="ncx">' + spine + '</spine></package>';
  z.file('OEBPS/content.opf', o.opf ? o.opf(opf) : opf);
  for (const [f, b] of files) z.file('OEBPS/' + (o.rename ? o.rename(f) : f), b);
  for (const [f, b] of o.extra || []) z.file('OEBPS/' + f, b);
  if (o.nav) z.file('OEBPS/toc.ncx', '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>' + o.nav.map(([t, s], k) => '<navPoint id="n' + k + '" playOrder="' + (k + 1) + '"><navLabel><text>' + xml(t) + '</text></navLabel><content src="' + s + '"/></navPoint>').join('') + '</navMap></ncx>');
  return z.generateAsync({ type: 'uint8array' });
}
const one = (b: string, o: Opt = {}) => pack([['b.xhtml', page(b)]], o);
const read = (bytes: Uint8Array, opts?: Rec): Promise<Got> => importFile('wild.epub', bytes, '', {}, opts);
const chapters = (g: Got) => g.secs.filter((s) => s.kind === 'body' && s.type === 'chapter');
const item = (g: Got, kind: string) => g.rep.items.find((i) => i.kind === kind);
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
/** the six stories, each under its own title, each holding its own words and no other's; no character unaccounted for */
function whole(g: Got, titles: string[] = T, n = 12): void {
  expect(chapters(g).map((c) => c.title)).toEqual(titles);
  chapters(g).forEach((c, i) => expect(flat(c.content), titles[i]).toBe(story(i, n).join(' ')));
  expect(g.tally.unaccounted).toBe(0);
}
const HEADED: File[] = E.map(([t, i]) => ['c' + i + '.xhtml', page('<h1>' + t + '</h1>' + S(i))]);
const byFile = E.map(([t, i]) => [t, 'c' + i + '.xhtml'] as [string, string]);
const byAnchor = E.map(([t, i]) => [t, 'b.xhtml#c' + i] as [string, string]);

beforeAll(async () => { await setupImport('import-epub-wild', ['irRenderReport', 'irItemLabel'], { repairForImport }); }, 180_000);

describe('an EPUB whose titles are not headings opens its sections by itself', () => {
  const cases: [string, string, () => Promise<Uint8Array>][] = [
    ['its navigation list points at plain paragraphs', 'nav', () => one(E.map(([t, i]) => '<p id="c' + i + '" class="calibre5"><b>' + t + '</b></p>' + S(i)).join(''), { nav: byAnchor })],
    ['its navigation list points at bare anchors before plain titles', 'nav', () => one(E.map(([t, i]) => '<a id="c' + i + '"></a>' + P(t, 'calibre5') + S(i)).join(''), { nav: byAnchor })],
    ['one file a story, each opening with a plain title the list names', 'nav', () => pack(E.map(([t, i]) => ['c' + i + '.xhtml', page(P(t) + S(i))]), { nav: byFile })],
    ['one file a story and no title in any: the list has them', 'nav', () => pack(E.map(([, i]) => ['c' + i + '.xhtml', page(S(i))]), { nav: byFile })],
    ['a title class on plain paragraphs, no list', 'style', () => one(E.map(([t, i]) => P(t, 'Chapter-Title') + S(i)).join(''))],
    ['a typed contents page with page numbers', 'contents', () => one(P('Contents') + E.map(([t, i]) => P(t + '\t' + (1 + i * 9))).join('') + E.map(([t, i]) => P(t) + S(i)).join(''))],
    ['a typed contents page with no page numbers', 'contents', () => one(P('Contents') + T.map((t) => P(t)).join('') + E.map(([t, i]) => P(t) + S(i)).join(''))],
    ['a contents page that is a list', 'contents', () => one('<h1>Contents</h1><ul>' + T.map((t) => '<li>' + t + '</li>').join('') + '</ul>' + E.map(([t, i]) => P(t) + S(i)).join(''))],
    ['a contents page typed as one paragraph of broken lines', 'contents', () => one(P('Table of Contents') + '<p>' + E.map(([t, i]) => t + ' .... ' + (i * 9 + 1)).join('<br/>') + '</p>' + E.map(([t, i]) => P(t) + S(i)).join(''))],
  ];
  for (const [what, by, make] of cases) it(what, async () => {
    const g = await read(await make());
    whole(g);
    expect(item(g, 'madeTitles')!.data).toMatchObject({ by });
  }, 60_000);

  it('a long book with nothing but short lines standing alone: read by its shape, and the card says it is a reading', async () => {
    const g = await read(await one(E.map(([t, i]) => P(t) + S(i, 40)).join('')));
    whole(g, T, 40);
    expect(item(g, 'madeTitles')!.data).toMatchObject({ by: 'shape', n: 6 });
    g.api.irRenderReport!();
    expect(document.querySelector('#irBody .ir-made')!.textContent).toContain('Beuk read its layout');
  }, 60_000);

  it('the way back: imported as the file has it, no section is opened that the file does not mark', async () => {
    const bytes = await one(P('Contents') + T.map((t) => P(t)).join('') + E.map(([t, i]) => P(t) + S(i)).join(''));
    (await read(bytes)).api.irRenderReport!();
    expect(document.querySelector('#irBody .ir-made [data-irrepair="asis"]')).not.toBeNull();
    const g = await read(bytes, { asIs: true });
    expect(chapters(g).filter((c) => T.includes(c.title))).toEqual([]);
    expect(item(g, 'madeTitles')).toBeUndefined();
    expect(g.tally.unaccounted).toBe(0);
  }, 60_000);
});

describe('what is made well is left alone', () => {
  it('real headings, a file a story and a list: nothing opened, nothing said', async () => {
    const g = await read(await pack(HEADED, { nav: byFile }));
    whole(g);
    for (const k of ['madeTitles', 'oneSection', 'epubMissing']) expect(item(g, k), k).toBeUndefined();
  }, 60_000);

  it('one long story with a few short lines of speech is not cut up', async () => {
    const g = await read(await one('<h1>The Red Kite</h1>' + S(0, 200) + P('“No.”') + S(1, 60)));
    expect(chapters(g).map((c) => c.title)).toEqual(['The Red Kite']);
    expect(item(g, 'madeTitles')).toBeUndefined();
  }, 60_000);
});

describe('a package another tool wrote badly is still read', () => {
  const cases: [string, () => Promise<Uint8Array>][] = [
    ['single quotes in container.xml', () => pack(HEADED, { container: CONTAINER.replace(/"/g, "'") })],
    ['no container.xml', () => pack(HEADED, { container: null })],
    ['file names whose capitals differ from the list', () => pack(HEADED, { rename: (f) => f.toUpperCase() })],
    ['an empty reading order', () => pack(HEADED, { spine: false })],
    ['a bare "&" in the package', () => pack(HEADED, { opf: (s) => s.replace('A Made-Up Book', 'Salt & Iron') })],
    ['an HTML entity in the package', () => pack(HEADED, { opf: (s) => s.replace('A Made-Up Book', 'Salt&nbsp;Iron') })],
    ['pages declared as text/html', () => pack(HEADED, { opf: (s) => s.replaceAll('application/xhtml+xml', 'text/html') })],
    ['pages declared as nothing known', () => pack(HEADED, { opf: (s) => s.replaceAll('application/xhtml+xml', 'application/octet-stream') })],
  ];
  for (const [what, make] of cases) it(what, async () => whole(await read(await make())), 60_000);

  it('pages in windows-1252 and in utf-16 keep their letters', async () => {
    const line = 'Café — “she said”.';
    const src = (enc: string) => page('<h1>The Red Kite</h1>' + P(line) + S(0), enc);
    const cp: Record<string, number> = { '—': 0x97, '“': 0x93, '”': 0x94 };
    const c1252 = Uint8Array.from(Array.from(src('windows-1252')), (c) => cp[c] ?? c.charCodeAt(0));
    const s16 = '\ufeff' + src('utf-16'), u16 = new Uint8Array(s16.length * 2);
    for (let i = 0; i < s16.length; i++) { u16[i * 2] = s16.charCodeAt(i) & 255; u16[i * 2 + 1] = s16.charCodeAt(i) >> 8; }
    for (const b of [c1252, u16]) {
      const g = await read(await pack([['c0.xhtml', b]]));
      expect(chapters(g)[0]!.content).toContain(line);
      expect(g.tally.unaccounted).toBe(0);
    }
  }, 60_000);

  it('a heading that is a picture takes the picture\'s words, or the list\'s', async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const g = await read(await pack(E.map(([t, i]) => ['c' + i + '.xhtml', page('<h1><img src="t.png" alt="' + (i % 2 ? t : '') + '"/></h1>' + S(i))]), { nav: byFile, extra: [['t.png', png]] }));
    expect(chapters(g).map((c) => c.title)).toEqual(T);
    expect(g.tally.unaccounted).toBe(0);
  }, 60_000);
});

describe('what cannot be mended is said, never silent', () => {
  it('a page the package lists and the file does not hold', async () => {
    const g = await read(await pack(HEADED, { opf: (s) => s.replace('href="c2.xhtml"', 'href="gone.xhtml"') }));
    expect(chapters(g).map((c) => c.title)).toEqual(T.filter((_, i) => i !== 2));
    expect(item(g, 'epubMissing')!.data).toMatchObject({ n: 1 });
    expect(String(g.api.irItemLabel!(item(g, 'epubMissing')))).toContain('1 page this EPUB lists is not in the file');
    g.api.irRenderReport!();
    expect(document.querySelector('#irBody .ir-missing')!.textContent).toContain('1 page this EPUB lists is not in the file');
  }, 60_000);

  it('a long book with no clue in it anywhere: one section, and the card says so', async () => {
    const g = await read(await one(S(0, 260)));
    expect((item(g, 'oneSection')!.data as { n: number }).n).toBeGreaterThan(10000);
    g.api.irRenderReport!();
    expect(document.querySelector('#irBody .ir-one')!.textContent).toContain('Nearly the whole book is in one section');
    expect(g.tally.unaccounted).toBe(0);
  }, 60_000);
});
