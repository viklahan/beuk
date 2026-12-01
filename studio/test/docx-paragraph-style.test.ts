import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { fixtures } from './fixtures';

/* The Word export follows the book's paragraph style (V, 2026-11-30). The EPUB and print set the text by the theme's
   paraMode and indentDepth (1.0's buildBookCss): "indent" is no space between paragraphs and a first-line indent of
   indentDepth, the opening paragraph of a chapter and the one after a block quote, a scene break, an h2 or h3 heading
   or a fenced block set flush; "block" is no indent and 0.85em between paragraphs. Word wrote one look for every book
   (Normal: 8 pt after, no indent). Now Normal carries the book's look, the flush openings are Word's "First Paragraph"
   style, and every other style keeps the look it had.

   The words are the writer's and do not move: for every fixture book, and for a book made to hold every kind of block,
   word/document.xml with each paragraph's properties (<w:pPr>…</w:pPr>) taken out is byte for byte what main wrote.
   fixtures/docx-paragraphs/main.json holds, per book, the sha256 of that stripped document and its paragraph count,
   recorded on main 519b2c3e (before the change) with BEUK_DOCX_PARAS_RECORD=1; containers.main.xml is the made book's
   whole word/document.xml from that same run, kept readable for the review. */

type Rec = Record<string, unknown>;
type Book = Rec & { sections: Rec[]; theme?: Rec };
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const DIR = path.join(import.meta.dirname, 'fixtures', 'docx-paragraphs');
const MAIN = path.join(DIR, 'main.json');
const CONTAINERS_MAIN = path.join(DIR, 'containers.main.xml');
const RECORD = process.env.BEUK_DOCX_PARAS_RECORD === '1';
let c: Closure;

beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
}, 120_000);

type Api = Record<string, (...a: unknown[]) => unknown>;
const api = () => c.api as unknown as Api;
function word(book: Rec): { doc: string; styles: string } {
  c.setState(arriveForExport(c, book));
  const files = api().buildDocxFiles!() as EpubFile[];
  const part = (p: string) => String(files.find((f) => f.path === p)?.content ?? '');
  return { doc: part('word/document.xml'), styles: part('word/styles.xml') };
}
const fixture = (name: string): Book => structuredClone(fixtures('all').find((f) => f.name === name)!.book) as Book;
const withTheme = (b: Book, theme: Rec): Book => Object.assign(b, { theme: Object.assign({}, b.theme || {}, theme) });
const stripPPr = (xml: string) => xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const paras = (xml: string) => xml.match(/<w:p>[\s\S]*?<\/w:p>/g) || [];
const texts = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]);
const normalStyle = (styles: string) => /<w:style w:type="paragraph" w:default="1" w:styleId="Normal">[\s\S]*?<\/w:style>/.exec(styles)?.[0] ?? '';
const styleOf = (styles: string, id: string) => new RegExp(`<w:style w:type="paragraph" w:styleId="${id}">[\\s\\S]*?</w:style>`).exec(styles)?.[0] ?? '';
/** The paragraph whose text starts with `start`. */
const para = (doc: string, start: string) => paras(doc).find((p) => (texts(p).join('')).startsWith(start)) ?? '';
const pStyle = (p: string) => /<w:pStyle w:val="([^"]+)"\/>/.exec(p)?.[1] ?? '';

/** Lantern Coast with its first chapter rewritten to hold every kind of block the export sets, and a dedication of two
 *  paragraphs: the paragraph after each says, in its own words, whether the book sets it flush. */
const CONTAINERS = [
  'The first paragraph opens the chapter.',
  'A second paragraph is indented.',
  '# A heading',
  'After an h2 heading: flush.',
  'Indented again.',
  '## A smaller heading',
  'After an h3 heading: flush.',
  '### A third-depth heading',
  'After an h4 heading: indented, as the book sets it.',
  '> A quotation.\n> — Someone',
  'After the quote: flush.',
  '***',
  'After the scene break: flush.',
  '- one\n- two',
  'After a list: indented.',
  '::: verse\nA line\nAnother line\n:::',
  'After verse: flush.',
  '::: center\nCentred words.\n:::',
  'After a centred block: flush.',
  '::: right\nWords to the right.\n:::',
  'After a right-set block: flush.',
  '::: table header\n| Name | Age |\n| Ann | 30 |\n:::',
  'After a table: flush.',
  '::: margin Reader\nA note in the margin.\n:::',
  'After a margin note: indented.',
  '::: letter\nDear you,\n\nThe body of it.\n\nYours,\nMe\n:::',
  'After a letter: flush.',
  '::: hanging\nAbbot, A. A book. 1901.\n:::',
  'After a hanging block: flush.',
  'The last paragraph: indented.',
].join('\n\n');
function containersBook(theme?: Rec): Book {
  const b = fixture('real/lantern-coast-book-one');
  const ch = b.sections.find((s) => s.kind === 'body' && s.type === 'chapter')!;
  ch.content = CONTAINERS;
  const ded = b.sections.find((s) => s.type === 'dedication')!;
  ded.content = 'For the keepers of the lights.\n\nAnd for the ones who wait.';
  return theme ? withTheme(b, theme) : b;
}
/** Every committed fixture book, and the made book, as main wrote them. */
const BOOKS: [string, () => Book][] = [
  ...fixtures('all').map((f): [string, () => Book] => [f.name, () => fixture(f.name)]),
  ['containers', () => containersBook()],
];

describe('Word follows the book\'s paragraph style', () => {
  it.runIf(RECORD)('records main\'s documents (BEUK_DOCX_PARAS_RECORD=1, on main only)', () => {
    const out: Rec = {};
    mkdirSync(DIR, { recursive: true });
    for (const [name, make] of BOOKS) {
      const { doc } = word(make());
      out[name] = { stripped: sha(stripPPr(doc)), paragraphs: paras(doc).length, texts: sha(JSON.stringify(texts(doc))), runs: texts(doc).length };
      if (name === 'containers') writeFileSync(CONTAINERS_MAIN, doc);
    }
    writeFileSync(MAIN, JSON.stringify(out, null, 2) + '\n');
    expect(Object.keys(out).length).toBe(BOOKS.length);
  }, 300_000);

  it.skipIf(RECORD)('the words do not move: every book\'s document is main\'s, byte for byte, but for its paragraph properties', () => {
    expect(existsSync(MAIN), 'the baseline recorded on main').toBe(true);
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as Record<string, { stripped: string; paragraphs: number; texts: string; runs: number }>;
    expect(Object.keys(main).sort()).toEqual(BOOKS.map(([n]) => n).sort());
    let changed = 0;
    for (const [name, make] of BOOKS) {
      const { doc } = word(make());
      expect(texts(doc).length, name + ': the number of text runs').toBe(main[name]!.runs);
      expect(sha(JSON.stringify(texts(doc))), name + ': the text runs').toBe(main[name]!.texts);
      expect(paras(doc).length, name + ': the paragraphs').toBe(main[name]!.paragraphs);
      expect(sha(stripPPr(doc)), name + ': everything but the paragraph properties').toBe(main[name]!.stripped);
      if (name === 'containers') {
        const before = readFileSync(CONTAINERS_MAIN, 'utf8');
        expect(stripPPr(doc)).toBe(stripPPr(before));
        expect(texts(doc)).toEqual(texts(before));
      }
      if (sha(doc) !== sha(stripPPr(doc))) changed++;
    }
    expect(changed, 'the check is not vacuous: books whose paragraphs carry properties').toBeGreaterThan(0);
  }, 300_000);

  it.skipIf(RECORD)('indent at 1.5em: Normal indents its first line 360 twips (1.5 × the 12 pt body) and sets no space after', () => {
    const { styles } = word(withTheme(fixture('real/salt-road-book-one'), { paraMode: 'indent', indentDepth: '1.5em' }));
    const n = normalStyle(styles);
    expect(n).toContain('<w:ind w:firstLine="360"/>');
    expect(n).toContain('<w:spacing w:after="0" w:line="360" w:lineRule="auto"/>');
    expect(n).toContain('<w:sz w:val="24"/>'); // the 12 pt body the em is reckoned from
    // the flush opening: Word's First Paragraph, Normal with no first-line indent
    expect(styleOf(styles, 'FirstParagraph')).toContain('<w:name w:val="First Paragraph"/><w:basedOn w:val="Normal"/>');
    expect(styleOf(styles, 'FirstParagraph')).toContain('<w:ind w:firstLine="0"/>');
  });

  it.skipIf(RECORD)('a free value: 1.75em is 420 twips; rem, pt, px and % convert from their own units', () => {
    const at = (indentDepth: string) => normalStyle(word(withTheme(fixture('real/salt-road-book-one'), { paraMode: 'indent', indentDepth })).styles);
    expect(at('1.75em')).toContain('<w:ind w:firstLine="420"/>');
    expect(at('2rem')).toContain('<w:ind w:firstLine="480"/>'); // the root is the same 12 pt body
    expect(at('18pt')).toContain('<w:ind w:firstLine="360"/>'); // 20 twips a point
    expect(at('24px')).toContain('<w:ind w:firstLine="360"/>'); // a CSS px is 0.75 pt
    expect(at('5%')).toContain('<w:ind w:firstLine="468"/>'); // of the 6.5 in measure (9360 twips)
    expect(at('2')).toContain('<w:ind w:firstLine="0"/>'); // CSS drops a length with no unit: no indent
  });

  it.skipIf(RECORD)('block: no first-line indent, 0.85em (204 twips) after each paragraph; the document is main\'s', () => {
    const { doc, styles } = word(withTheme(fixture('real/four-kitchens-book-one'), { paraMode: 'block' }));
    const n = normalStyle(styles);
    expect(n).toContain('<w:spacing w:after="204" w:line="360" w:lineRule="auto"/>');
    expect(n).not.toContain('w:firstLine');
    expect(styles).not.toContain('FirstParagraph');
    expect(doc).not.toContain('FirstParagraph');
  });

  it.skipIf(RECORD)('the exceptions are flush: a chapter\'s opening, and the paragraph after a heading, a quote, a scene break or a fenced block', () => {
    const { doc, styles } = word(containersBook({ paraMode: 'indent', indentDepth: '1.5em' }));
    const flush = ['The first paragraph opens', 'After an h2', 'After an h3', 'After the quote', 'After the scene break', 'After verse', 'After a centred block',
      'After a right-set block', 'After a table', 'After a letter', 'After a hanging block'];
    const indented = ['A second paragraph', 'Indented again.', 'After an h4', 'After a list', 'After a margin note', 'The last paragraph'];
    for (const s of flush) expect(pStyle(para(doc, s)), s).toBe('FirstParagraph');
    for (const s of indented) expect(pStyle(para(doc, s)), s).toBe('Normal');
    // set apart, flush and with the space they always had: the dedication, centred lines, the scene break, a table's rows
    for (const s of ['For the keepers', 'And for the ones', 'Name | Age', 'Ann | 30']) expect(para(doc, s), s).toContain('<w:spacing w:after="160"/><w:ind w:firstLine="0"/>');
    expect(para(doc, '* * *')).toContain('<w:spacing w:before="160" w:after="160"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>');
    expect(para(doc, 'Centred words.')).toContain('<w:ind w:firstLine="0"/><w:jc w:val="center"/>');
    expect(para(doc, 'Words to the right.')).toContain('<w:ind w:firstLine="0"/><w:jc w:val="right"/>');
    // every other paragraph style keeps the look it had: none takes Normal's indent
    for (const id of ['Title', 'Subtitle', 'Heading1', 'Heading2', 'Heading3', 'Quote', 'Verse', 'Letter', 'Caption', 'Columns', 'MarginNote', 'Sideways', 'UpsideDown'])
      expect(styleOf(styles, id), id).toMatch(/<w:ind [^>]*w:firstLine="0"/);
    for (const id of ['Hanging', 'Transcript', 'Log', 'ListParagraph']) expect(styleOf(styles, id), id).toMatch(/<w:ind [^>]*w:hanging="/);
    // Word reads the style back as a paragraph (no "unrecognised style" note on re-import)
    const page = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    const map = /const IR_MAMMOTH_OPTS = \{ styleMap: \[([\s\S]*?)\] \};/.exec(page)?.[1] ?? '';
    expect(map).toContain(`"p[style-name='First Paragraph'] => p:fresh"`);
  });
});
