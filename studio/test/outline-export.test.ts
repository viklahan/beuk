import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook } from '@book/editor/index.js';
import markup from '../src/generated/export-markup.json';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureT, type Closure } from '../src/closure/index';
import { backupFilename, backupJson, parseBackup } from '../src/book/backup';
import { EXPORT_GROUPS, groupExport, type ExportGroups } from '../src/export/groups';
import { buildOutlineDocxBlob, buildOutlineMarkdown } from '../src/export/outlineExport';
import { buildProjectArchiveBlob, buildProjectArchiveEntries, projectArchiveFilename } from '../src/export/projectArchive';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { fixtures } from './fixtures';

/* Job B (docs gemini-prompt-p2-p5.md, section 5): the outline export (Markdown and Word) and the project archive (.zip).
   The expected texts below are written by hand from the prompt's list (parts as headings, status, point of view, tags,
   word count, synopsis, custom fields, thread notes, excluded sections marked, then one block per plot thread), never
   copied from a run. */

createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js'); // its UMD sets the global JSZip (the closure's)
type Zip = { files: Record<string, { dir: boolean; async: (t: 'string' | 'uint8array') => Promise<string & Uint8Array> }> };
const JSZip = (globalThis as unknown as { JSZip: { loadAsync: (b: ArrayBuffer) => Promise<Zip> } }).JSZip;

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
});

const NOW = new Date(2026, 11, 9, 10, 30, 0); // local time: 2026-12-09

function section(over: Rec): Rec {
  return {
    kind: 'body',
    type: 'chapter',
    subtitle: '',
    content: '',
    dropCap: true,
    smallCaps: true,
    included: true,
    plateId: null,
    plateAlt: '',
    backdropId: null,
    backdropStrength: 'whisper',
    htLine1: null,
    htLine2: '',
    tocHeading: null,
    scenes: [],
    ...over,
  };
}

/** A book with: one part, three chapters (the second excluded), tags, two custom fields, two threads. */
function planBook(): Rec {
  const base = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  base.meta = { ...(base.meta as Rec), title: 'The Salt Road', subtitle: 'A Voyage', author: 'Ana Reyes' };
  base.sections = [
    section({ id: 'p1', type: 'part', title: 'The Road', number: 'I', synopsis: 'The journey out.' }),
    section({
      id: 'c1',
      title: 'Departure',
      number: '1',
      content: 'One two three four.',
      synopsis: 'Ana & the cart leave at dawn.',
      status: 'draft',
      pov: 'Ana',
      tags: ['Night', 'Rain'],
      custom: { f1: 'Drizzle', f2: 'grim' },
      threads: { t1: 'It is sealed.' },
    }),
    section({
      id: 'c2',
      title: 'Detour',
      number: '2',
      content: 'Five six.',
      included: false,
      synopsis: 'A wrong turn.',
      threads: { t1: 'Seen again.', t2: 'Rumour of a flood.' },
    }),
    section({ id: 'c3', title: 'Arrival', number: '3', content: '' }),
  ];
  base.outline = {
    tags: [
      { name: 'Night', colour: 0 },
      { name: 'Rain', colour: 1 },
    ],
    filters: [],
    threads: [
      { id: 't1', name: 'The letter', colour: 0 },
      { id: 't2', name: 'The flood', colour: 1 },
    ],
    fields: [
      { id: 'f1', name: 'Weather', type: 'text' },
      { id: 'f2', name: 'Mood', type: 'list', options: ['calm', 'grim'] },
    ],
  };
  delete base.bible;
  delete base.notebook;
  delete base.research;
  return base;
}

/** Through Beuk's own import and export (the Y.Doc), so the book is in the form the studio itself hands the archive. */
function viaStudio(book: Rec): Rec {
  const y = new Y.Doc();
  importBook(book, y);
  return exportBook(y) as unknown as Rec;
}

/* Words: Beuk's own count, which includes the section's title (Departure + 4 words = 5; Detour + 2 = 3). */
const EXPECTED_MD = [
  '# The Salt Road',
  '*A Voyage*',
  'Ana Reyes',
  '',
  '## Part I — The Road',
  '',
  'The journey out.',
  '',
  '### Chapter 1 — Departure',
  '**Status:** Draft | **POV:** Ana | **Tags:** Night, Rain | **Words:** 5',
  '',
  'Ana & the cart leave at dawn.',
  '',
  '- **Weather:** Drizzle',
  '- **Mood:** grim',
  '',
  '**Plot threads:**',
  '- **The letter:** It is sealed.',
  '',
  '### Chapter 2 — Detour [Excluded from export]',
  '**Words:** 3',
  '',
  'A wrong turn.',
  '',
  '**Plot threads:**',
  '- **The letter:** Seen again.',
  '- **The flood:** Rumour of a flood.',
  '',
  '### Chapter 3 — Arrival',
  '**Words:** 0',
  '',
  '---',
  '',
  '## Plot threads overview',
  '',
  '### The letter',
  '',
  '- **Chapter 1 — Departure:** It is sealed.',
  '- **Chapter 2 — Detour:** Seen again.',
  '',
  '### The flood',
  '',
  '- **Chapter 2 — Detour:** Rumour of a flood.',
  '',
].join('\n');

describe('B1 — the outline as Markdown', () => {
  it('a book with a part, an excluded section, tags, custom fields and two threads gives exactly the expected Markdown', () => {
    expect(buildOutlineMarkdown(c, planBook(), t)).toBe(EXPECTED_MD);
  });

  it('lists the excluded section and marks it, rather than hiding it', () => {
    const md = buildOutlineMarkdown(c, planBook(), t);
    expect(md.split('\n').filter((l) => l.includes('[Excluded from export]'))).toEqual(['### Chapter 2 — Detour [Excluded from export]']);
  });

  it('the thread blocks come after every section, each thread with its sections’ notes in book order', () => {
    const md = buildOutlineMarkdown(c, planBook(), t);
    const lines = md.split('\n');
    expect(lines.indexOf('## Plot threads overview')).toBeGreaterThan(lines.indexOf('### Chapter 3 — Arrival'));
    expect(lines.indexOf('- **Chapter 1 — Departure:** It is sealed.')).toBeLessThan(lines.indexOf('- **Chapter 2 — Detour:** Seen again.'));
  });

  it('a thread with a summary and Covenant entries lists both under its heading', () => {
    const book = planBook();
    book.bible = {
      entries: [{ id: 'e1', type: 'character', name: 'Ana', aliases: [], description: '', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] }],
    };
    (book.outline as { threads: Rec[] }).threads[0]!.summary = 'Who holds the letter.';
    (book.outline as { threads: Rec[] }).threads[0]!.entries = ['e1'];
    const md = buildOutlineMarkdown(c, book, t);
    expect(md).toContain('### The letter\n\nWho holds the letter.\n\n**Covenant entries:** Ana\n\n- **Chapter 1 — Departure:** It is sealed.');
  });

  it('a book with no plan at all gives its sections with a word count only, and no thread overview', () => {
    const book = planBook();
    book.sections = [section({ id: 'x1', title: 'Only', number: '1', content: 'a b c' })];
    book.outline = { tags: [], filters: [], threads: [], fields: [] };
    expect(buildOutlineMarkdown(c, book, t)).toBe('# The Salt Road\n*A Voyage*\nAna Reyes\n\n### Chapter 1 — Only\n**Words:** 4\n');
  });

  it('building the outline never writes the book and leaves the closure state as it found it', () => {
    const book = planBook();
    const before = JSON.stringify(book);
    const stateBefore = c.getState();
    buildOutlineMarkdown(c, book, t);
    expect(JSON.stringify(book)).toBe(before);
    expect(c.getState()).toBe(stateBefore);
  });
});

describe('B1 — the outline as Word (.docx)', () => {
  async function docxParagraphs(book: Rec): Promise<string[]> {
    const blob = await buildOutlineDocxBlob(c, book, t, (globalThis as unknown as { JSZip: never }).JSZip);
    const z = await JSZip.loadAsync(await blob.arrayBuffer());
    const xml = await z.files['word/document.xml']!.async('string');
    return xml
      .split('</w:p>')
      .map((p) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]!).join(''))
      .map((s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'))
      .filter((s) => s !== '');
  }

  it('opens as a Word package and holds the same text as the Markdown, in the same order', async () => {
    expect(await docxParagraphs(planBook())).toEqual([
      'The Salt Road',
      'A Voyage',
      'Ana Reyes',
      'Part I — The Road',
      'The journey out.',
      'Chapter 1 — Departure',
      'Status: Draft  ·  POV: Ana  ·  Tags: Night, Rain  ·  Words: 5',
      'Ana & the cart leave at dawn.',
      'Weather: Drizzle',
      'Mood: grim',
      'Plot threads',
      'The letter: It is sealed.',
      'Chapter 2 — Detour [Excluded from export]',
      'Words: 3',
      'A wrong turn.',
      'Plot threads',
      'The letter: Seen again.',
      'The flood: Rumour of a flood.',
      'Chapter 3 — Arrival',
      'Words: 0',
      'Plot threads overview',
      'The letter',
      'Chapter 1 — Departure: It is sealed.',
      'Chapter 2 — Detour: Seen again.',
      'The flood',
      'Chapter 2 — Detour: Rumour of a flood.',
    ]);
  });

  it('the package carries the parts Word needs, with document.xml well-formed', async () => {
    const blob = await buildOutlineDocxBlob(c, planBook(), t, (globalThis as unknown as { JSZip: never }).JSZip);
    const z = await JSZip.loadAsync(await blob.arrayBuffer());
    const names = Object.keys(z.files).filter((n) => !z.files[n]!.dir);
    expect(names).toContain('[Content_Types].xml');
    expect(names).toContain('word/document.xml');
    expect(names).toContain('word/styles.xml');
    const xml = await z.files['word/document.xml']!.async('string');
    expect(new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror').length).toBe(0);
  });

  it('puts the threads overview on a page of its own, and the part as a first-level heading', async () => {
    const blob = await buildOutlineDocxBlob(c, planBook(), t, (globalThis as unknown as { JSZip: never }).JSZip);
    const xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).files['word/document.xml']!.async('string');
    expect(xml.split('<w:br w:type="page"/>').length - 1).toBe(1);
    expect(xml.indexOf('<w:br w:type="page"/>')).toBeGreaterThan(xml.indexOf('Chapter 3'));
    expect(xml.indexOf('<w:br w:type="page"/>')).toBeLessThan(xml.indexOf('Plot threads overview'));
    expect(xml).toMatch(/Heading1[\s\S]{0,200}Part I — The Road/);
  });
});

describe('B2 — the project archive', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x01, 0x80, 0x00, 0x7f]);
  const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

  function fullBook(): Rec {
    const book = planBook();
    book.bible = {
      entries: [{ id: 'e1', type: 'character', name: 'Ana', aliases: [], description: 'The carter.', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] }],
    };
    book.notebook = {
      notes: [
        { id: 'n1', title: 'Map ideas', body: 'Salt pans to the east.\nA ford.', folder: 'Places', files: ['r1'] },
        { id: 'n2', title: 'Map ideas', body: 'Second note, same title.' },
        { id: 'n3', title: '', body: 'No title here.' },
      ],
    };
    book.research = { files: [{ id: 'r1', name: 'Map: Salt Pans.png', mediaType: 'image/png', data: b64(PNG), bytes: PNG.length }] };
    return book;
  }

  async function unzip(blob: Blob): Promise<Zip> {
    return JSZip.loadAsync(await blob.arrayBuffer());
  }
  const fileNames = (z: Zip) => Object.keys(z.files).filter((n) => !z.files[n]!.dir).sort();

  it('the zip’s file list is the book file, the outline, the Story Bible, one Markdown per note, the research file and a README', async () => {
    const z = await unzip(await buildProjectArchiveBlob(c, viaStudio(fullBook()), t, { now: NOW }));
    expect(fileNames(z)).toEqual(
      [
        'README.txt',
        'notes/Map-ideas-2.md',
        'notes/Map-ideas.md',
        'notes/n3.md',
        'outline.md',
        'research/Map-Salt-Pans.png',
        'story-bible.json',
        'the-salt-road-2026-12-09.beuk-backup.json',
      ].sort(),
    );
  });

  it('the entries come in the order book, outline, bible, notes, research, README', () => {
    expect(buildProjectArchiveEntries(c, viaStudio(fullBook()), t, NOW).map((e) => e.path)).toEqual([
      'the-salt-road-2026-12-09.beuk-backup.json',
      'outline.md',
      'story-bible.json',
      'notes/Map-ideas.md',
      'notes/Map-ideas-2.md',
      'notes/n3.md',
      'research/Map-Salt-Pans.png',
      'README.txt',
    ]);
  });

  it('the book file inside round-trips: Beuk’s own import and export give back an identical book', async () => {
    const book = viaStudio(fullBook());
    const z = await unzip(await buildProjectArchiveBlob(c, book, t, { now: NOW }));
    const text = await z.files['the-salt-road-2026-12-09.beuk-backup.json']!.async('string');
    const read = parseBackup(text);
    expect(read).not.toBeNull();
    expect(read).toEqual(book);
    expect(JSON.stringify(viaStudio(read!))).toBe(JSON.stringify(book));
  });

  it('given the open Y.Doc, the book file inside is that doc’s exported book', async () => {
    const y = new Y.Doc();
    importBook(fullBook(), y);
    const z = await unzip(await buildProjectArchiveBlob(c, y, t, { now: NOW }));
    const read = parseBackup(await z.files['the-salt-road-2026-12-09.beuk-backup.json']!.async('string'));
    expect(JSON.stringify(read)).toBe(JSON.stringify(exportBook(y)));
  });

  it('the book file is the studio’s own backup text, byte for byte (same function as the Export window’s backup)', () => {
    const book = viaStudio(fullBook());
    const entry = buildProjectArchiveEntries(c, book, t, NOW)[0]!;
    expect(entry.path).toBe(backupFilename('The Salt Road', NOW));
    expect(entry.content).toBe(backupJson(book, NOW));
    expect(entry.content).toBe(JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: NOW.toISOString(), book }));
  });

  it('the book file has the same shape as the file Beuk’s own save writes (format, version, exportedAt, book and the authorship block)', async () => {
    const book = viaStudio(fullBook());
    const own = JSON.parse((await c.api.backupPayload(book, null)).text) as Rec;
    const z = await unzip(await buildProjectArchiveBlob(c, book, t, { now: NOW }));
    const archived = JSON.parse(await z.files[backupFilename('The Salt Road', NOW)]!.async('string')) as Rec;
    expect(Object.keys(archived)).toEqual(Object.keys(own));
    expect(archived.book).toEqual(own.book);
    expect(Object.keys(archived.authorship as Rec).sort()).toEqual(Object.keys(own.authorship as Rec).sort());
  });

  it('the entries take the book file’s text as given (the zip hands them the real save’s text)', () => {
    const book = viaStudio(fullBook());
    expect(buildProjectArchiveEntries(c, book, t, NOW, 'GIVEN TEXT')[0]!.content).toBe('GIVEN TEXT');
  });

  it('a note’s Markdown file holds its title, folder, and body exactly', () => {
    const e = buildProjectArchiveEntries(c, viaStudio(fullBook()), t, NOW);
    const get = (p: string) => e.find((x) => x.path === p)!.content;
    expect(get('notes/Map-ideas.md')).toBe('# Map ideas\n\nFolder: Places\n\nSalt pans to the east.\nA ford.\n');
    expect(get('notes/Map-ideas-2.md')).toBe('# Map ideas\n\nSecond note, same title.\n');
    expect(get('notes/n3.md')).toBe('# n3\n\nNo title here.\n');
  });

  it('a note’s body is inside its Markdown file byte for byte, as written', async () => {
    const book = viaStudio(fullBook());
    const body = ((book.notebook as { notes: { body: string }[] }).notes[0]!).body;
    const z = await unzip(await buildProjectArchiveBlob(c, book, t, { now: NOW }));
    const text = await z.files['notes/Map-ideas.md']!.async('string');
    expect(text.endsWith(body + '\n')).toBe(true);
    expect(Buffer.from(text, 'utf8').includes(Buffer.from(body, 'utf8'))).toBe(true);
  });

  it('a research file comes back byte for byte as uploaded', async () => {
    const z = await unzip(await buildProjectArchiveBlob(c, viaStudio(fullBook()), t, { now: NOW }));
    const got = await z.files['research/Map-Salt-Pans.png']!.async('uint8array');
    expect(Array.from(got)).toEqual(Array.from(PNG));
  });

  it('a research file still on the shelf (not yet filled in) is left out rather than written as junk', () => {
    const book = viaStudio(fullBook());
    (book.research as { files: Rec[] }).files = [
      { id: 'r1', name: 'Map.png', mediaType: 'image/png', data: 'beuk-pic:' + 'a'.repeat(64), bytes: 15 },
    ];
    const paths = buildProjectArchiveEntries(c, book, t, NOW).map((e) => e.path);
    expect(paths.filter((p) => p.startsWith('research/'))).toEqual([]);
  });

  it('the Story Bible file is the existing Covenant export (format beuk-story-bible) with the book’s entries', () => {
    const e = buildProjectArchiveEntries(c, viaStudio(fullBook()), t, NOW).find((x) => x.path === 'story-bible.json')!;
    const doc = JSON.parse(e.content as string) as { format: string; version: number; book: string; entries: { name: string; type: string }[] };
    expect(doc.format).toBe('beuk-story-bible');
    expect(doc.book).toBe('The Salt Road');
    expect(doc.entries.map((x) => [x.name, x.type])).toEqual([['Ana', 'character']]);
  });

  it('the outline inside is the Markdown outline, byte for byte', () => {
    const book = viaStudio(planBook());
    const e = buildProjectArchiveEntries(c, book, t, NOW).find((x) => x.path === 'outline.md')!;
    expect(e.content).toBe(buildOutlineMarkdown(c, book, t));
  });

  it('the README names the book, the date and every file inside, with the restore hint', () => {
    const entries = buildProjectArchiveEntries(c, viaStudio(fullBook()), t, NOW);
    const readme = entries.find((x) => x.path === 'README.txt')!.content as string;
    expect(readme).toBe(
      [
        'Beuk Project Archive',
        '====================',
        '',
        'Book: The Salt Road',
        `Exported: ${NOW.toISOString()}`,
        '',
        'To reopen the whole book in Beuk, use Open a backup and choose the .beuk-backup.json file.',
        '',
        'Included files:',
        '- the-salt-road-2026-12-09.beuk-backup.json',
        '- outline.md',
        '- story-bible.json',
        '- notes/Map-ideas.md',
        '- notes/Map-ideas-2.md',
        '- notes/n3.md',
        '- research/Map-Salt-Pans.png',
        '- README.txt',
        '',
      ].join('\n'),
    );
  });

  it('a book with no bible, no notes and no research still makes a valid archive, with no empty folders', async () => {
    const book = viaStudio(planBook());
    const z = await unzip(await buildProjectArchiveBlob(c, book, t, { now: NOW }));
    expect(Object.keys(z.files).sort()).toEqual(['README.txt', 'outline.md', 'the-salt-road-2026-12-09.beuk-backup.json']);
    expect(Object.values(z.files).some((f) => f.dir)).toBe(false);
    expect(parseBackup(await z.files['the-salt-road-2026-12-09.beuk-backup.json']!.async('string'))).toEqual(book);
    const readme = await z.files['README.txt']!.async('string');
    expect(readme).toContain('- outline.md');
    expect(readme).not.toContain('notes/');
    expect(readme).not.toContain('research/');
    expect(readme).not.toContain('story-bible.json');
  });

  it('in a full archive every folder holds at least one file', async () => {
    const z = await unzip(await buildProjectArchiveBlob(c, viaStudio(fullBook()), t, { now: NOW }));
    const dirs = Object.keys(z.files).filter((n) => z.files[n]!.dir);
    expect(dirs.sort()).toEqual(['notes/', 'research/']);
    for (const d of dirs) expect(fileNames(z).some((f) => f.startsWith(d))).toBe(true);
  });

  it('building the archive never writes the book and leaves the closure state as it found it', () => {
    const book = viaStudio(fullBook());
    const before = JSON.stringify(book);
    const stateBefore = c.getState();
    buildProjectArchiveEntries(c, book, t, NOW);
    expect(JSON.stringify(book)).toBe(before);
    expect(c.getState()).toBe(stateBefore);
  });

  it('the file name is slug-of-title, "archive", the local date, .zip; an empty title gives "book"', () => {
    expect(projectArchiveFilename('The Salt Road', NOW)).toBe('the-salt-road-archive-2026-12-09.zip');
    expect(projectArchiveFilename('', NOW)).toBe('book-archive-2026-12-09.zip');
  });

  it('it refuses to build without JSZip, saying so', async () => {
    const g = globalThis as unknown as { JSZip?: unknown };
    const keep = g.JSZip;
    delete g.JSZip;
    try {
      await expect(buildProjectArchiveBlob(c, planBook(), t, { now: NOW })).rejects.toThrow('JSZip is not loaded');
    } finally {
      g.JSZip = keep;
    }
  });
});

describe('B — the book itself does not change', () => {
  it('a book without the new work still serialises byte for byte as before: exporting the outline and the archive writes nothing into it', () => {
    const y = new Y.Doc();
    importBook(planBook(), y);
    const before = JSON.stringify(exportBook(y));
    const book = exportBook(y) as unknown as Rec;
    buildOutlineMarkdown(c, book, t);
    buildProjectArchiveEntries(c, book, t, NOW);
    expect(JSON.stringify(book)).toBe(before);
    expect(JSON.stringify(exportBook(y))).toBe(before);
    expect(backupJson(book, NOW)).toBe(backupJson(JSON.parse(before), NOW));
  });
});

/* 2026-12-11: the Outline, its fields, the Notebook and the scene cards said their notes were "never exported", which
   stopped being true when the Outline export and the Project archive came in (#229). What each one carries is run
   here; the words in the four places that make the claim must say the same. */
describe('B — what the notes say about where they go matches what the exports carry', () => {
  const LANGS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'mr', 'ja', 'zh-Hans'];
  const KEYS = ['ol.sub', 'ol.fieldsNone', 'nb.sub', 'sc.dialogSub'];
  const packs = Object.fromEntries(
    LANGS.map((l) => [l, createRequire(import.meta.url)(`../src/generated/packs/${l}.json`) as Record<string, string>]),
  );

  it('the Outline export carries synopses, fields and scene cards but no Notebook note; the Project archive carries the note', () => {
    const book = planBook();
    (book.sections as Rec[])[1]!.sceneCards = [{ at: 0, title: 'QQCARDQQ', synopsis: 'QQCARDSYNQQ' }];
    book.notebook = { notes: [{ id: 'n1', title: 'Note', body: 'QQNOTEBOOKQQ' }] };
    const stored = viaStudio(book);
    const md = buildOutlineMarkdown(c, stored, t);
    expect(md).toContain('Ana & the cart leave at dawn.');
    expect(md).toContain('**Weather:** Drizzle');
    expect(md).toContain('QQCARDSYNQQ');
    expect(md).not.toContain('QQNOTEBOOKQQ');
    const archive = buildProjectArchiveEntries(c, stored, t, NOW).map((e) => (typeof e.content === 'string' ? e.content : '')).join('\n');
    expect(archive).toContain('QQNOTEBOOKQQ');
    expect(archive).toContain('QQCARDSYNQQ');
  });

  it('in English, each of the four says the notes never go into the book and names what does carry them', () => {
    const en = packs.en!;
    for (const k of KEYS) {
      expect(en[k], k).not.toMatch(/never exported|or exported/i);
      expect(en[k], k).toContain('never in the book');
      expect(en[k], k).toContain('(its EPUB, print or Word files)');
      expect(en[k], k).toContain('the Project archive and backups');
    }
    for (const k of ['ol.sub', 'ol.fieldsNone', 'sc.dialogSub']) expect(en[k], k).toContain('the Outline export');
    expect(en['nb.sub'], 'the Outline export does not carry Notebook notes').not.toContain('Outline export');
  });

  it('every language names the book’s EPUB and Word files in all four (the old wording named neither)', () => {
    for (const l of LANGS) {
      for (const k of KEYS) {
        expect(packs[l]![k], `${l} ${k}`).toContain('EPUB');
        expect(packs[l]![k], `${l} ${k}`).toContain('Word');
      }
    }
  });
});

describe('B — where the two sections live in the Export window', () => {
  let groups: ExportGroups | null = null;
  afterEach(() => {
    groups?.destroy();
    groups = null;
    document.body.innerHTML = '';
  });

  it('the outline section is in the "Manuscript and other files" group and the archive section in "Archive and sharing"', () => {
    document.body.innerHTML = markup.modal;
    const back = document.getElementById('modalExport')!;
    back.querySelector('.modal-actions')!.insertAdjacentHTML(
      'beforebegin',
      '<div id="outlineExportSec" class="fmt-sec"></div><div id="projectArchiveSec" class="fmt-sec"></div>',
    );
    groups = groupExport(back);
    const home = (id: string) => document.getElementById(id)!.closest('[data-exg]')?.getAttribute('data-exg');
    expect(home('outlineExportSec')).toBe('files');
    expect(home('projectArchiveSec')).toBe('archive');
    expect(EXPORT_GROUPS.find((g) => g.id === 'files')!.claims).toContain('#outlineExportSec');
    expect(EXPORT_GROUPS.find((g) => g.id === 'archive')!.claims).toContain('#projectArchiveSec');
  });
});
