import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { studioEpub } from '../src/book/epub/build.js';
import { epubState } from '../src/book/epub/state.js';
import { studioLook } from '../src/book/look/closure.js';
import { readBook } from '../src/book/read.js';
import { readZip } from '../src/housekeeping/packages.js';
import { renderSnapshot } from '../src/shares/render.js';

/* The Editorial Revision Studio (studio/src/revision) keeps the writer's comments and suggestions on each section as
   two arrays, `comments` and `revisions` (docs/book-format.md). They are the writer's private notes: what the server
   builds for anyone else from a stored book must be the same, to the byte, with or without them — the beta reader's
   reading copy (renderSnapshot: shares and ARC claim pages), the share's book look (the look job's studioLook), and
   the server EPUB (POST /api/epub and every ARC reader's copy: buildEpub → studioEpub). The writer's own copy of the
   book (readBook: the shelf, a restored backup) keeps them, as the lossless rule keeps every unknown key. */

type Rec = Record<string, unknown>;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const MARK = 'PRIVATE-REVISION-NOTE';

const plainBook = (): Rec =>
  (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'books', 'real', 'salt-road-standalone.json'), 'utf8')) as { book: Rec }).book;

/** The same book with an open comment (with a reply, and a resolved one) and three open suggestions on every body
 *  chapter, as studio/src/revision/model.ts writes them. */
function withNotes(): Rec {
  const b = plainBook();
  for (const s of b.sections as Rec[]) {
    if (s.kind !== 'body') continue;
    const text = String(s.content || '');
    const quote = text.slice(0, 12);
    const anchor = { start: 0, end: quote.length, quote, prefix: '', suffix: text.slice(12, 36) };
    s.comments = [
      { id: 'cmt_a', category: 'continuity', anchor, body: `${MARK} comment`, replies: [{ id: 'rep_a', body: `${MARK} reply`, createdAt: '2026-12-10T00:00:00.000Z' }], resolved: false, createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' },
      { id: 'cmt_b', category: 'fact', anchor, body: `${MARK} resolved`, replies: [], resolved: true, resolvedAt: '2026-12-10T00:00:00.000Z', createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' },
    ];
    s.revisions = [
      { id: 'sug_a', kind: 'replace', anchor, original: quote, proposed: `${MARK} replace`, note: `${MARK} why`, createdAt: '2026-12-10T00:00:00.000Z' },
      { id: 'sug_b', kind: 'insert', anchor: { ...anchor, end: 0, quote: '' }, original: '', proposed: `${MARK} insert`, createdAt: '2026-12-10T00:00:00.000Z' },
      { id: 'sug_c', kind: 'delete', anchor, original: quote, proposed: '', createdAt: '2026-12-10T00:00:00.000Z' },
    ];
  }
  return b;
}

const read = (b: Rec) => {
  const r = readBook(b);
  assert.equal(r.status, 'ok');
  return r.book;
};

test("the writer's own copy keeps every comment and suggestion: readBook (the shelf, a restored backup) keeps both arrays as stored", () => {
  const src = withNotes();
  const kept = read(structuredClone(src)) as unknown as { sections: Rec[] };
  const srcSecs = src.sections as Rec[];
  let carried = 0;
  kept.sections.forEach((s, i) => {
    assert.deepEqual(s.comments, srcSecs[i]!.comments, `section ${i} comments`);
    assert.deepEqual(s.revisions, srcSecs[i]!.revisions, `section ${i} revisions`);
    if (Array.isArray(s.comments)) carried++;
  });
  assert.ok(carried >= 5, 'every body chapter carries its notes');
});

test("the beta reader's reading copy (renderSnapshot: shares and ARC claim pages) is the same with or without the notes, and holds none of them", () => {
  const withIt = renderSnapshot(read(withNotes()), 'x');
  const without = renderSnapshot(read(plainBook()), 'x');
  assert.ok(JSON.stringify(read(withNotes())).includes(MARK), 'the book given carries the notes');
  assert.deepEqual(withIt, without);
  assert.equal(JSON.stringify(withIt).includes(MARK), false);
});

test('the server EPUB (POST /api/epub, every ARC copy) is byte for byte the same with or without the notes', async () => {
  const build = (b: Rec) => {
    const book = read(b);
    return studioEpub().build(epubState(book, book.exportPlatform), { lang: 'en' });
  };
  const a = await build(withNotes());
  const b = await build(plainBook());
  const ea = readZip(a.bytes);
  const eb = readZip(b.bytes);
  assert.deepEqual(ea.map((e) => e.name), eb.map((e) => e.name));
  // The OPF's dcterms:modified is the build's clock: two builds a second apart differ there and nowhere else
  // (it failed once on 20:10:28Z vs 20:10:29Z). Masked as book-epub-parity and arc-copy-import mask it; every
  // other byte, the OPF's included, is still compared.
  const untimed = (e: { name: string; data: Buffer }) =>
    e.name.endsWith('.opf')
      ? Buffer.from(e.data.toString('utf8').replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '<meta property="dcterms:modified">MASKED</meta>'))
      : e.data;
  ea.forEach((e, i) => assert.equal(untimed(e).toString('base64'), untimed(eb[i]!).toString('base64'), e.name));
  assert.equal(ea.map((e) => e.data.toString('utf8')).join('\n').includes(MARK), false);
});

test("the share's book look (the look job's studioLook) is the same with or without the notes, and holds none of them", async () => {
  const build = (b: Rec) => {
    const book = read(b);
    return studioLook(CLIENT).build(epubState(book, 'generic'), { lang: 'en', withStandalone: true });
  };
  const a = await build(withNotes());
  const b = await build(plainBook());
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a).includes(MARK), false);
});

/** The same book as a tab still running the build before per-note storage saves it (re-review I-1, 2026-12-10): no
 *  `comments`, each note a field "c:<id>" / "r:<id>" holding its raw stored form (src/book/editor/notes.ts). The server
 *  stores what it is sent, so such a book can reach every builder below until the writer's next save from this build. */
function withOldBuildFields(): Rec {
  const b = withNotes();
  for (const s of b.sections as Rec[]) {
    for (const [field, pre] of [['comments', 'c:'], ['revisions', 'r:']] as const) {
      const list = s[field] as Rec[] | undefined;
      if (!list) continue;
      delete s[field];
      list.forEach((n, i) => {
        const stored: Rec = { ...n, '~keys': Object.keys(n), '~pos': String.fromCharCode(76 + i) };
        if (Array.isArray(n.replies)) {
          const items: Rec = {};
          const order: Rec = {};
          (n.replies as Rec[]).forEach((r, j) => {
            items[String(r.id)] = { ...r, '~keys': Object.keys(r) };
            order[String(r.id)] = String.fromCharCode(76 + j);
          });
          stored.replies = { '~list': true, items, order };
        }
        s[pre + String(n.id)] = stored;
      });
    }
  }
  return b;
}

test("a book an older build saved (its notes as c:/r: fields) builds the same reading copy, EPUB and look as one without notes", async () => {
  const old = withOldBuildFields();
  assert.ok(JSON.stringify(read(structuredClone(old))).includes(MARK), 'the book given carries the notes, as fields');
  assert.ok(Object.keys((old.sections as Rec[]).find((s) => s.kind === 'body')!).some((k) => k.startsWith('c:')), 'as c: fields');
  const snap = renderSnapshot(read(structuredClone(old)), 'x');
  assert.deepEqual(snap, renderSnapshot(read(plainBook()), 'x'));
  assert.equal(JSON.stringify(snap).includes(MARK), false);
  const epub = async (b: Rec) => {
    const book = read(b);
    return readZip((await studioEpub().build(epubState(book, book.exportPlatform), { lang: 'en' })).bytes);
  };
  const untimed = (e: { name: string; data: Buffer }) =>
    e.name.endsWith('.opf') ? e.data.toString('utf8').replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '') : e.data.toString('base64');
  const ea = await epub(structuredClone(old));
  const eb = await epub(plainBook());
  assert.deepEqual(ea.map((e) => e.name), eb.map((e) => e.name));
  ea.forEach((e, i) => assert.equal(untimed(e), untimed(eb[i]!), e.name));
  assert.equal(ea.map((e) => e.data.toString('utf8')).join('\n').includes(MARK), false);
  const look = (b: Rec) => {
    const book = read(b);
    return studioLook(CLIENT).build(epubState(book, 'generic'), { lang: 'en', withStandalone: true });
  };
  const la = await look(structuredClone(old));
  assert.deepEqual(la, await look(plainBook()));
  assert.equal(JSON.stringify(la).includes(MARK), false);
});
