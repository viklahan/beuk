import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { stripTocLinks, tocLinkBytes } from './toc-links-strip';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, loadSample, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { fixtures } from './fixtures';

/* Engine extraction, step 3 (docs/engine-extraction-plan.md): the Word export moves out of client/index.html into
   src/book/docx/, and no Word file may move by a byte.

   fixtures/docx-standard/main.json holds, recorded on main ac9ad4b1 BEFORE the move (BEUK_DOCX_RECORD=1), the sha256
   of every part of the Word package (every file buildDocxFiles writes into the .docx: [Content_Types].xml, the two
   relationship files, document.xml, numbering.xml, styles.xml, core.xml, app.xml) for every committed fixture book
   (tests/fixtures/books: the real gallery and the legacy shapes), 1.0's own sample, and a book made here to hold every
   kind of block, a Part, two poem chapters, a chapter's subtitle and epigraph, its own copyright text, a named
   contents page and a two-line half title, each under every variant below: the book as stored, every preset theme, a
   paragraph indent in each unit Word reckons (and the depths it reads as none), a block book, Fine-tune's steps, and
   title-page lines with characters XML must escape (and with none at all).

   And, for every book as stored, the Word export's other ways in, as main had them: buildDocxStylesXml with a look
   handed in (the ACX scripts' plain look and an indented one: the branch where the book's own title steps are left
   out), buildDocxDocumentXml called again on its own after a package (the self-checks' way: the links' collector
   closed, the numbering run on), buildDocxNumberingXml after that, the submission manuscript (msFiles, which shares
   the numbering), the ACX narrator scripts' Word files (acxZipEntries, which take buildDocxFiles' package with its
   document swapped), and the .docx itself, zipped (buildDocxBlob): its size in bytes and every entry's text, built at
   once and built a section at a time (a task's build, docxDocumentXmlMade).

   Each variant must change at least one part against the book as stored somewhere, so a variant that reaches nothing
   fails here instead of passing for nothing. */

type Rec = Record<string, unknown>;
type Book = Rec & { sections: Rec[]; theme?: Rec; meta?: Rec };
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const DIR = path.join(import.meta.dirname, 'fixtures', 'docx-standard');
const MAIN = path.join(DIR, 'main.json');
const RECORD = process.env.BEUK_DOCX_RECORD === '1';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js'); // its UMD sets the global JSZip (the closure's)
type Zip = { files: Record<string, { dir: boolean; async: (t: 'string') => Promise<string> }> };
const JSZip = (globalThis as unknown as { JSZip: { loadAsync: (b: ArrayBuffer) => Promise<Zip> } }).JSZip;

type Api = {
  buildDocxFiles: (look?: unknown, made?: unknown) => EpubFile[];
  buildDocxBlob: (job?: unknown) => Promise<Blob>;
  buildDocxDocumentXml: () => string;
  buildDocxNumberingXml: () => string;
  buildDocxStylesXml: (look?: unknown) => string;
  msFiles: (plan?: unknown) => EpubFile[];
  acxBuildPlan: () => Rec;
  acxZipEntries: (plan: Rec) => { path: string; text?: string; docx?: EpubFile[] }[];
  mkSection: (kind: string, type: string, title: string, extra?: Rec) => Rec;
  buildEmptyBook: () => Rec;
  PRESETS: { id: string; theme: Rec }[];
};
let c: Closure;
const api = () => c.api as unknown as Api;
beforeAll(async () => {
  c = await loadClosure();
  await loadSample();
  setClosureT(t);
  setClosureLang('en');
}, 180_000);

/** 1.0's state of `book` as the export builds it, set into the closure. */
function on(book: Rec): Rec {
  const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
  c.setState(st as never);
  return st;
}
const fixture = (name: string): Book => structuredClone(fixtures('all').find((f) => f.name === name)!.book) as Book;
/** 1.0's sample book (buildSampleBook, on an empty desk first, as 1.0's own checks make it). */
function sampleBook(): Book {
  c.setState(arriveForExport(c, api().buildEmptyBook()) as never);
  return structuredClone(c.sample!.buildSampleBook() as unknown as Book);
}

/** The made book's first chapter: every kind of block the Word export sets, links (the relationships), every kind of
 *  list mark (the numbering's further definitions), two columns (the continuous section breaks), notes, a redaction,
 *  a picture with its caption. */
const MADE = [
  'The first paragraph opens the chapter, with a note.[^1]',
  'A second paragraph with [a link](https://example.com/a?b=1&c=2) and [**a bold link**](https://example.org/x "t"), *italic*, **bold**, ***both***, and ||a secret||.',
  '# A heading',
  'After an h2 heading.',
  '## A smaller heading',
  '### A third-depth heading',
  '#### A fourth-depth heading',
  '##### A fifth-depth heading',
  '> A quotation\n> over two lines.\n> — Someone',
  '***',
  '❦',
  '1. one\n2. two\n4. four',
  '1) bracket one\n2) bracket two',
  'a. alpha\nb. beta\nc. gamma',
  '(i) roman one\n(ii) roman two\n(iii) roman three',
  'A) Upper\nB) Upper two',
  '+ plus one\n+ plus two',
  '◆ diamond\n◆ diamond two',
  '- dash\n- dash two\n* star',
  '(03) odd\n(04) odd two',
  '![The harbour](img:madepic "The harbour at dusk")',
  '::: verse\nA line\n  An indented line\n\nA second stanza\n:::',
  '::: center\nCentred words.\n:::',
  '::: right\nWords to the right.\n:::',
  '::: table header\n| Name | Age |\n| Ann | 30 |\n:::',
  '::: margin Reader\nA note in the margin.\n:::',
  '::: letter\nDear you,\n\nThe body of it.\n\nYours,\nMe\n:::',
  '::: hanging\nAbbot, A. A book. 1901.\n\nBaker, B. Another. 1902.\n:::',
  '::: columns\nOne column of words.\n\nAnother paragraph in the run.\n:::',
  'After the columns.[^2]',
  '::: transcript\nANNA: Where were you?\n(a pause)\nBEN: Out.\n:::',
  '::: texts\nAnna: On my way\nMe: ok\n:::',
  '::: log\n09:00 boot\n09:01 ||redacted|| line\n:::',
  '::: insert The Notice\nA notice, boxed.\n:::',
  '::: sideways\nTurned words.\n:::',
  '::: upside-down\nWords upside down.\n:::',
  'The last paragraph.',
  '[^1]: The first note, with [a link](https://example.net/n).',
  '[^2]: The second note.',
].join('\n\n');
function madeBook(): Book {
  const b = fixture('real/lantern-coast-book-one');
  const mk = api().mkSection;
  const ch = b.sections.find((s) => s.kind === 'body' && s.type === 'chapter')!;
  ch.content = MADE;
  ch.subtitle = 'In which everything happens';
  ch.epigraph = { text: 'Salt keeps.', attributedTo: 'the ledger' };
  const cp = b.sections.find((s) => s.type === 'copyright');
  if (cp) cp.content = 'Copyright 2026 the writer & friends.\n\nThe words are the writer\'s own.';
  const toc = b.sections.find((s) => s.type === 'toc');
  if (toc) toc.tocHeading = 'What is inside';
  const ht = b.sections.find((s) => s.type === 'halftitle');
  if (ht) Object.assign(ht, { htLine1: 'The Lantern Coast', htLine2: 'Book One & Two' });
  b.sections.splice(b.sections.indexOf(ch), 0, mk('body', 'part', 'Ebb', { id: 'made-part', number: 'One' }));
  b.sections.push(mk('body', 'chapter', 'A poem, centred', { id: 'made-poem-c', number: '9', mode: 'verse', content: 'The tide goes out\nand the tide comes in\n\nA second stanza\nof two lines' }));
  b.sections.push(mk('body', 'chapter', 'A poem, left', { id: 'made-poem-l', number: '10', mode: 'verse', verseAlign: 'left', content: 'One line\\\ncarried on\n\nAnd *one* more' }));
  b.images = [...((b.images as Rec[]) || []), { id: 'madepic', name: 'harbour.png', mediaType: 'image/png', ext: 'png', data: '' }];
  return b;
}

/** Every book: the committed fixtures (one without sections arrives as the empty book's, as the export has it), 1.0's
 *  sample, and the made book. */
const BOOKS = (): [string, () => Book][] => [
  ...fixtures('all').map((f): [string, () => Book] => [f.name, () => fixture(f.name)]),
  ['sample', sampleBook],
  ['made', madeBook],
];

type Variant = (b: Book) => Book;
const withTheme = (theme: Rec): Variant => (b) => Object.assign(b, { theme: Object.assign({}, b.theme || {}, theme) });
const withMeta = (m: Rec): Variant => (b) => Object.assign(b, { meta: Object.assign({}, b.meta || {}, m) });
const VARIANTS = (): Record<string, Variant> => ({
  stored: (b) => b,
  ...Object.fromEntries(api().PRESETS.map((p): [string, Variant] => ['preset ' + p.id, (b) => Object.assign(b, { theme: Object.assign({}, p.theme), activePreset: p.id })])),
  'indent 2em': withTheme({ paraMode: 'indent', indentDepth: '2em' }),
  'indent 1.25rem': withTheme({ paraMode: 'indent', indentDepth: '1.25rem' }),
  'indent 18pt': withTheme({ paraMode: 'indent', indentDepth: '18pt' }),
  'indent 24px': withTheme({ paraMode: 'indent', indentDepth: '24px' }),
  'indent 5%': withTheme({ paraMode: 'indent', indentDepth: '5%' }),
  'indent unitless': withTheme({ paraMode: 'indent', indentDepth: '3' }),
  'indent no length': withTheme({ paraMode: 'indent', indentDepth: 'wide' }),
  'indent default': withTheme({ paraMode: 'indent', indentDepth: '' }),
  block: withTheme({ paraMode: 'block' }),
  'fine larger wide': withTheme({ titleScale: 'larger', titleTracking: 'wide' }),
  'fine smaller open': withTheme({ titleScale: 'smaller', titleTracking: 'open' }),
  'faces': withTheme({ headFont: 'Abril Fatface', bodyFont: 'Patrick Hand' }),
  'meta escaped': withMeta({ title: 'Salt & <Iron> "Quoted" \'single\'', subtitle: 'A & B < C', author: 'O\'Neil & <Co>', publisher: 'Pub "House" & Sons' }),
  'meta none': withMeta({ title: '', subtitle: '', author: '', publisher: '' }),
});

/** BEUK:firstlines (Poem Mode v1.1, 2026-12-22): the Contents page names a poem by its title alone. Main wrote the made
 *  book's two poems there as "Chapter 9 · A poem, centred" and "Chapter 10 · A poem, left": those two prefixes are put
 *  back, and nothing else, so every other byte is still held to main's. (A poem's own heading reads "Chapter 9: …".) */
const POEM_PREFIX: [string, string][] = [['A poem, centred', 'Chapter 9 \u00b7 '], ['A poem, left', 'Chapter 10 \u00b7 ']];
const poemsAsMain = (s: string): string => POEM_PREFIX.reduce((x, [title, pre]) => x.replace('>' + title + '</w:t>', '>' + pre + title + '</w:t>'), s);

/** Keys are "book | variant | part" (a variant's package) or "book | stored | way in | part". */
const parts = (files: EpubFile[], prefix: string, out: Record<string, string>) => {
  for (const f of files) out[prefix + ' | ' + f.path] = sha(poemsAsMain(stripTocLinks(String(f.content)))); // BEUK:toclinks: main's bytes, the links taken out
};
async function zipped(blob: Blob, prefix: string, out: Record<string, string>, sizes: Record<string, number>): Promise<void> {
  const z = await JSZip.loadAsync(await blob.arrayBuffer());
  let links = 0; // BEUK:toclinks: the parts are stored, not deflated, so the package is main's size plus the links' bytes exactly
  for (const n of Object.keys(z.files).sort()) if (!z.files[n]!.dir) {
    const text = await z.files[n]!.async('string');
    links += tocLinkBytes(text) - (Buffer.byteLength(poemsAsMain(text)) - Buffer.byteLength(text));
    out[prefix + ' | ' + n] = sha(poemsAsMain(stripTocLinks(text)));
  }
  sizes[prefix] = blob.size - links;
}

type Standard = { parts: Record<string, string>; sizes: Record<string, number> };
/** Every book × every variant's package, and every book's other ways in. */
async function standard(): Promise<Standard> {
  const out: Record<string, string> = {};
  const sizes: Record<string, number> = {};
  const a = api();
  for (const [name, make] of BOOKS()) {
    for (const [vname, v] of Object.entries(VARIANTS())) {
      on(v(make()));
      parts(a.buildDocxFiles(), name + ' | ' + vname, out);
    }
    const st = on(make());
    const at = name + ' | stored | ';
    // the package first, as 1.0's self-checks meet the builders after one: its links' collector closed, its numbering left
    a.buildDocxFiles();
    out[at + 'styles(plain look)'] = sha(String(a.buildDocxStylesXml({ indent: false, firstLine: 0, after: 160 })));
    out[at + 'styles(indent look)'] = sha(String(a.buildDocxStylesXml({ indent: true, firstLine: 480, after: 0 })));
    out[at + 'document alone'] = sha(poemsAsMain(stripTocLinks(String(a.buildDocxDocumentXml()))));
    out[at + 'numbering after'] = sha(String(a.buildDocxNumberingXml()));
    parts(a.msFiles(), at + 'manuscript', out);
    st.audio = Object.assign({}, st.audio as Rec, { format: 'docx' });
    for (const e of a.acxZipEntries(a.acxBuildPlan())) if (e.docx) parts(e.docx, at + 'acx ' + e.path, out);
    on(make());
    await zipped(await a.buildDocxBlob(), at + 'blob', out, sizes);
    on(make());
    await zipped(await a.buildDocxBlob({}), at + 'blob by sections', out, sizes);
  }
  return { parts: out, sizes };
}

describe('the Word export is byte for byte what main made before the move to src/book/docx', () => {
  it.runIf(RECORD)('records main\'s Word files (BEUK_DOCX_RECORD=1, on main before the move only)', async () => {
    mkdirSync(DIR, { recursive: true });
    const now = await standard();
    writeFileSync(MAIN, JSON.stringify(now, null, 1) + '\n');
    console.log('[docx-standard] recorded ' + Object.keys(now.parts).length + ' parts, ' + Object.keys(now.sizes).length + ' .docx sizes; the sample: ' +
      now.sizes['sample | stored | blob'] + ' B at once, ' + now.sizes['sample | stored | blob by sections'] + ' B by sections');
    expect(Object.keys(now.parts).length).toBeGreaterThan(1000);
  }, 1_800_000);

  it.skipIf(RECORD)('every book × variant, every part, and every other way in, as main made them', async () => {
    expect(existsSync(MAIN), 'the baseline recorded on main').toBe(true);
    const main = JSON.parse(readFileSync(MAIN, 'utf8')) as Standard;
    const now = await standard();
    expect(Object.keys(now.parts).sort()).toEqual(Object.keys(main.parts).sort());
    const off = Object.keys(main.parts).filter((k) => now.parts[k] !== main.parts[k]);
    expect(off, 'parts that moved').toEqual([]);
    expect(now.sizes).toEqual(main.sizes);
    // 1.0's sample, zipped here, built at once and a section at a time: 215,894 bytes, as main ac9ad4b1 made it (measured by
    // the recording, and reproduced by a second run of the unchanged code). The plan's step 3 line names 215,912 B; that
    // is not what this build of the sample measures (docs/engine-extraction-plan.md, "Step 3 as built").
    // BEUK:wordtitle (2026-12-03): the title page is a page of its own, so the document has one more page break,
    // <w:p><w:r><w:br w:type="page"/></w:r></w:p> (43 B) and its newline: 215,894 + 44 = 215,938 (the parts are stored, not deflated).
    expect(now.sizes['sample | stored | blob']).toBe(215938);
    expect(now.sizes['sample | stored | blob by sections']).toBe(215938);
    // every variant reaches the Word package somewhere (else it proves nothing)
    const names = Object.keys(VARIANTS()).filter((n) => n !== 'stored');
    for (const vname of names) {
      const moved = Object.keys(now.parts).filter((k) => {
        const [book, v, part] = k.split(' | ');
        return v === vname && now.parts[k] !== now.parts[[book, 'stored', part].join(' | ')];
      });
      expect(moved.length, vname + ' changes no part').toBeGreaterThan(0);
    }
  }, 1_800_000);
});
