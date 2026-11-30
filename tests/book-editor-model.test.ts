import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { fixturePath } from './book-fixtures.js';
import { readBook } from '../src/book/read.js';
import { toDoc } from '../src/book/editor/convert.js';
import { BookImportError, LAYOUT, META, MODEL, ORDER, SECS, SECTIONS, applyBookState, encodeBookState, exportBook, fragmentText, importBook } from '../src/book/editor/model.js';
import { bodyFragment } from '../src/book/editor/bodies.js';
import { sectionAt, sectionKeys, sectionsCount } from '../src/book/editor/sections.js';
import { fromStored } from '../src/book/editor/values.js';

/* BEUK:editor-model — a book goes into a spine Y.Doc and its chapter body
   docs (model v3) and comes back as the same book:
   readBook(exportAny(importBook(doc))).book deep-equals readBook(doc).book
   for every fixture, legacy ones included. Editing one chapter changes only
   that chapter's content; the book's state (encodeBookState: the spine's and
   each body's Yjs update) is the persistence shape; concurrent edits to
   different chapters merge. */

type Rec = Record<string, any>;
const exportAny = (d: Y.Doc): Rec => exportBook(d);
/** A copy of the book through its stored state: a fresh spine with fresh body docs. */
const throughState = (d: Y.Doc): Y.Doc => {
  const fresh = new Y.Doc();
  applyBookState(fresh, encodeBookState(d));
  return fresh;
};

function fixtureEnvelopes(): { name: string; env: Rec }[] {
  const out: { name: string; env: Rec }[] = [];
  for (const dir of ['real', 'legacy'])
    for (const f of readdirSync(fixturePath(dir)).filter((x) => x.endsWith('.json')).sort())
      out.push({ name: `${dir}/${f}`, env: JSON.parse(readFileSync(fixturePath(dir, f), 'utf8')) as Rec });
  return out;
}

/** readBook mints a fresh bookId for a book without one (the bookid-missing step), so two reads of such a book differ there and only there. */
function sameMintedId(expected: Rec, actual: Rec, upgrades: string[]): Rec {
  if (!upgrades.includes('bookid-missing')) return expected;
  assert.match(String(actual.meta.bookId), /^urn:uuid:/);
  const e = structuredClone(expected);
  e.meta.bookId = actual.meta.bookId;
  return e;
}

const contentIndexes = (book: Rec): number[] =>
  (book.sections as Rec[]).map((s, i) => (typeof s?.content === 'string' && s.content.length > 0 ? i : -1)).filter((i) => i >= 0);

/** Replace a section's text the way an editor does: y-prosemirror diffs the new document into the existing fragment. */
function editSection(ydoc: Y.Doc, i: number, text: string): void {
  prosemirrorToYXmlFragment(toDoc(text), bodyFragment(ydoc, sectionKeys(ydoc)[i]!)!);
}

test('model: every fixture book round-trips through the Y.Doc (readBook(exportBook(importBook(doc))).book equals readBook(doc).book)', (t) => {
  let books = 0;
  for (const { name, env } of fixtureEnvelopes()) {
    const a = readBook(env.book);
    assert.equal(a.status, 'ok', name);
    const imp = importBook(env.book);
    assert.equal(imp.status, 'ok', name);
    const exported = exportAny(imp.ydoc);
    // exportBook gives back exactly the book readBook read, keys in the same order
    const expected = sameMintedId(a.book as unknown as Rec, exported, a.upgrades);
    assert.deepStrictEqual(exported, expected, name);
    assert.equal(JSON.stringify(exported), JSON.stringify(expected), `${name}: key order`);
    // and reading the export again changes nothing
    const b = readBook(exported);
    assert.equal(b.status, 'ok', name);
    assert.deepStrictEqual(b.book, expected, name);
    // the persistence shape: the book's state (spine and bodies) applied to fresh docs exports the same book
    const fresh = throughState(imp.ydoc);
    assert.deepStrictEqual(exportAny(fresh), exported, `${name}: through a Yjs update`);
    assert.equal(JSON.stringify(exportAny(fresh)), JSON.stringify(exported), `${name}: key order through a Yjs update`);
    books++;
  }
  t.diagnostic(`books ${books}`);
});

test('model: the Y.Doc layout is meta (stored values), sections (model 3: secs + order, Y.Maps; the text a body doc\'s fragment), scenes as attributes', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'reads-you.json'), 'utf8')) as Rec;
  const { ydoc } = importBook(env.book);
  const meta = ydoc.getMap(META);
  assert.ok(!meta.has('sections'));
  assert.deepStrictEqual(fromStored(meta.get('meta')), readBook(env.book).book.meta);
  assert.ok(Array.isArray(ydoc.getMap(LAYOUT).get('keys')));
  assert.equal(ydoc.getMap(LAYOUT).get('model'), MODEL);
  assert.equal(ydoc.getArray(SECTIONS).length, 0);
  assert.equal(ydoc.getMap(SECS).size, env.book.sections.length);
  assert.equal(ydoc.getMap(ORDER).size, env.book.sections.length);
  assert.equal(sectionsCount(ydoc), env.book.sections.length);
  const s0 = sectionAt(ydoc, 0) as Y.Map<unknown>;
  assert.ok(s0 instanceof Y.Map);
  const f0 = bodyFragment(ydoc, sectionKeys(ydoc)[0]!);
  assert.ok(f0 instanceof Y.XmlFragment);
  assert.equal(s0.has('content'), false);
  assert.ok(Array.isArray(s0.get('scenes')));
  assert.equal(fragmentText(f0), env.book.sections[0].content);
});

test('model: a backup file imports as its book; a book readBook will not read as ok is refused', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'reads-you.json'), 'utf8')) as Rec;
  assert.deepStrictEqual(exportAny(importBook(env).ydoc), exportAny(importBook(env.book).ydoc));
  const newer = { ...structuredClone(env.book), formatVersion: 2 };
  assert.throws(() => importBook(newer), (e: unknown) => e instanceof BookImportError && e.read.status === 'newer');
});

test('model: editing one chapter changes only that section\'s content; every other field, unknown keys included, is untouched', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'dartagnan-01-three-musketeers.json'), 'utf8')) as Rec;
  const book = structuredClone(env.book) as Rec;
  // keys readBook carries loosely: an unknown top-level key, unknown section keys, and keys the model must escape
  book.zzUnknownTop = { nested: [1, { deep: 'x' }], nul: null };
  book.sections[3].zzUnknownSection = ['kept'];
  book.sections[3].body = 'a section key named body';
  book.sections[3]['~tilde'] = { t: 1 };
  book.sections[4].content = 7; // not a string: kept as a JSON value
  const before = readBook(book);
  assert.ok(before.warnings.some((w) => w.code === 'unknown-key' && w.path === 'zzUnknownTop'));
  const { ydoc } = importBook(book);
  const original = exportAny(ydoc);
  assert.deepStrictEqual(original, before.book);

  const idx = contentIndexes(original).find((i) => i > 5)!;
  const edited = original.sections[idx].content + '\n\nA new paragraph, *typed* in 2.0.';
  editSection(ydoc, idx, edited);
  const after = exportAny(ydoc);

  assert.equal(after.sections[idx].content, edited);
  const expect = structuredClone(original);
  expect.sections[idx].content = edited;
  assert.deepStrictEqual(after, expect);
  assert.equal(JSON.stringify(after), JSON.stringify(expect));
  assert.deepStrictEqual(after.zzUnknownTop, { nested: [1, { deep: 'x' }], nul: null });
  assert.equal(after.sections[3].body, 'a section key named body');
  assert.deepStrictEqual(after.sections[3]['~tilde'], { t: 1 });
  assert.deepStrictEqual(after.sections[3].zzUnknownSection, ['kept']);
  assert.equal(after.sections[4].content, 7);
});

/* BEUK:poemmode — a poem chapter's two fields (mode "verse", verseAlign "left") are section attributes like any
   other: they go into the Y.Doc, come back in the exported book, and survive the backup file (JSON) and a second
   open. Setting and removing them never touches the chapter's text. */
test('model: Poem Mode fields survive save and open, and setting or removing them leaves every text byte for byte', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'reads-you.json'), 'utf8')) as Rec;
  const { ydoc } = importBook(structuredClone(env.book));
  const original = exportAny(ydoc);
  assert.ok((original.sections as Rec[]).every((s) => !('mode' in s) && !('verseAlign' in s)), 'the fixture predates the fields: prose');
  const [a, b] = contentIndexes(original);
  assert.ok(a !== undefined && b !== undefined);
  ydoc.transact(() => {
    (sectionAt(ydoc, a!) as Y.Map<unknown>).set('mode', 'verse');
    const mb = sectionAt(ydoc, b!) as Y.Map<unknown>;
    mb.set('mode', 'verse');
    mb.set('verseAlign', 'left');
  });
  const saved = exportAny(ydoc);
  const expect = structuredClone(original);
  expect.sections[a!].mode = 'verse';
  expect.sections[b!].mode = 'verse';
  expect.sections[b!].verseAlign = 'left';
  assert.deepStrictEqual(saved, expect, 'only the fields were added');
  assert.deepStrictEqual((saved.sections as Rec[]).map((s) => s.content), (original.sections as Rec[]).map((s) => s.content));

  // the backup file and a second open
  const reopened = exportAny(importBook(JSON.parse(JSON.stringify(saved))).ydoc);
  assert.deepStrictEqual(reopened, saved);
  const read = readBook(JSON.parse(JSON.stringify(saved)));
  assert.equal(read.status, 'ok');
  assert.ok(!read.warnings.some((w) => /\.(mode|verseAlign)$/.test(w.path)), 'the fields read without a warning');

  // Poem Mode off again: the mode goes, the alignment is remembered, the text is what it was
  ydoc.transact(() => {
    (sectionAt(ydoc, a!) as Y.Map<unknown>).delete('mode');
    (sectionAt(ydoc, b!) as Y.Map<unknown>).delete('mode');
  });
  const off = exportAny(ydoc);
  const expectOff = structuredClone(original);
  expectOff.sections[b!].verseAlign = 'left';
  assert.deepStrictEqual(off, expectOff);
  assert.equal(JSON.stringify(off.sections[a!]), JSON.stringify(original.sections[a!]), 'a double toggle leaves the section exactly as it was');
});

test('model: two concurrent edits to different chapters merge', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'valois-02-chicot.json'), 'utf8')) as Rec;
  const docA = importBook(env.book).ydoc;
  const docB = throughState(docA);
  const base = exportAny(docA);
  const [i, j] = contentIndexes(base).slice(10, 12) as [number, number];
  const textA = '*Edited* on one device.\n\n' + base.sections[i].content;
  const textB = base.sections[j].content + '\n\n***\n\nEdited on **another**.';
  editSection(docA, i, textA);
  editSection(docB, j, textB);
  applyBookState(docB, encodeBookState(docA));
  applyBookState(docA, encodeBookState(docB));
  const a = exportAny(docA), b = exportAny(docB);
  assert.deepStrictEqual(a, b);
  const expect = structuredClone(base);
  expect.sections[i].content = textA;
  expect.sections[j].content = textB;
  assert.deepStrictEqual(a, expect);
});

test('model: the Dumas book imports and exports in time', (t) => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'dartagnan-01-three-musketeers.json'), 'utf8')) as Rec;
  const t0 = performance.now();
  const { ydoc } = importBook(env.book);
  const t1 = performance.now();
  const update = encodeBookState(ydoc);
  const t2 = performance.now();
  const fresh = new Y.Doc();
  applyBookState(fresh, update);
  const t3 = performance.now();
  const out = exportAny(fresh);
  const t4 = performance.now();
  assert.deepStrictEqual(out.sections.map((s: Rec) => s.content), env.book.sections.map((s: Rec) => s.content));
  const bytes = update.spine.length + Object.values(update.bodies).reduce((n, u) => n + u.length, 0);
  t.diagnostic(`Dumas: importBook ${(t1 - t0).toFixed(0)} ms, encode ${(t2 - t1).toFixed(0)} ms (${bytes} bytes, ${Object.keys(update.bodies).length} bodies), apply ${(t3 - t2).toFixed(0)} ms, exportBook ${(t4 - t3).toFixed(0)} ms`);
  assert.ok(t4 - t0 < 15000, `Dumas import/export took ${(t4 - t0).toFixed(0)} ms (budget 15000 ms)`);
});

/* ---- the full corpus, when there is one ---- */

const corpusDir = process.env.BEUK_BOOK_CORPUS;
function* backupFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* backupFiles(full);
    else if (e.name.endsWith('.beuk-backup.json')) yield full;
  }
}

test('model: full corpus round-trips through the Y.Doc (BEUK_BOOK_CORPUS)', { skip: corpusDir ? false : 'set BEUK_BOOK_CORPUS to a folder of *.beuk-backup.json' }, (t) => {
  let books = 0;
  for (const file of backupFiles(corpusDir!)) {
    const name = path.relative(corpusDir!, file).split(path.sep).join('/');
    const env = JSON.parse(readFileSync(file, 'utf8')) as Rec;
    const a = readBook(env.book);
    const { ydoc } = importBook(env);
    const fresh = throughState(ydoc);
    const exported = exportAny(fresh);
    const expected = sameMintedId(a.book as unknown as Rec, exported, a.upgrades);
    assert.deepStrictEqual(exported, expected, name);
    assert.deepStrictEqual(readBook(exported).book, expected, name);
    books++;
  }
  assert.ok(books > 0, 'no *.beuk-backup.json found under BEUK_BOOK_CORPUS');
  t.diagnostic(`books ${books}`);
});

/* ---- fix round 1 ---- */

test('model: an unclosed ::: center / ::: right exports exactly, directly and through a Yjs update', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'reads-you.json'), 'utf8')) as Rec;
  const book = structuredClone(env.book) as Rec;
  const idx = contentIndexes(book).slice(0, 4);
  const texts = ['::: center\nHello', '::: right\nA\n\nB *em*', 'Intro.\n\n::: center\nTo the end\n\n', '::: center\nA\n::: right\nB'];
  idx.forEach((i, k) => { book.sections[i].content = texts[k]; });
  const { ydoc } = importBook(book);
  const fresh = throughState(ydoc);
  for (const d of [ydoc, fresh]) {
    const out = exportAny(d);
    idx.forEach((i, k) => { assert.equal(out.sections[i].content, texts[k]); });
  }
});

test('model: lone surrogates are the one normalisation: replaced with U+FFFD at import and reported', () => {
  const env = JSON.parse(readFileSync(fixturePath('real', 'reads-you.json'), 'utf8')) as Rec;
  const book = structuredClone(env.book) as Rec;
  const hi = String.fromCharCode(0xd800), lo = String.fromCharCode(0xdc00), fffd = String.fromCharCode(0xfffd);
  const pair = String.fromCodePoint(0x1f600); // a whole pair is fine
  const i = contentIndexes(book)[0]!;
  book.sections[i].content = 'cut ' + hi + ' here and ' + lo + ' there, ' + pair + ' kept';
  book.meta.title = 'Title ' + hi;
  book.sections[i].zz = { ['k' + lo]: 'v' };
  const { ydoc, textWarnings } = importBook(book);
  const id = String(book.sections[i].id);
  assert.deepEqual(textWarnings.map((w) => [w.code, w.path, w.sectionId, w.field, w.count]), [
    ['lone-surrogate', 'meta.title', null, 'title', 1],
    ['lone-surrogate', `sections[${i}].content`, id, 'content', 2],
    ['lone-surrogate', `sections[${i}].zz.k${lo}`, id, 'k' + lo, 1],
  ]);
  const fresh = throughState(ydoc);
  for (const d of [ydoc, fresh]) {
    const out = exportAny(d);
    assert.equal(out.sections[i].content, 'cut ' + fffd + ' here and ' + fffd + ' there, ' + pair + ' kept');
    assert.equal(out.meta.title, 'Title ' + fffd);
    assert.deepEqual(out.sections[i].zz, { ['k' + fffd]: 'v' });
  }
  // a well-formed book reports nothing
  assert.deepEqual(importBook(env.book).textWarnings, []);
});
