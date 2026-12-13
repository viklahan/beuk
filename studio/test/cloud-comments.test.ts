import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook } from '../../src/book/editor/index';
import { keyOfId, sectionByKey } from '../../src/book/editor/sections.js';
import { readBook } from '../../src/book/read.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import markup from '../src/generated/cloud-markup.json';
import { cloudFacts, loadClosure, resetCloudFacts, setClosureLang, setClosureT } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { bootCloud, cloudReset, cloudUi, deskChanged, deskSerialize, loadCloud, type CloudClosure } from '../src/cloud/cloud';
import { addCommentReply, addSectionComment, readSectionComments, readSectionRevisions, writeRawRevisions } from '../src/revision/model';
import { fixtures } from './fixtures';
import { browser, startShelf, type Shelf } from './cloud-server';

/* Found 2026-12-11 (OBSERVED on 5eefab4f): the shelf's save sent 1.0's serializeBook of the desk, and 1.0's
   normalizeSection builds each chapter from a fixed list of fields with neither `comments` nor `revisions`. The cloud
   copy carried no Revision Studio comment, reply or suggestion; opening it (another device, or this one's "open the
   newer copy") replaced the book with chapters that had none. Now the cloud copy carries each chapter's comments and
   suggestions exactly as the book holds them, and opening it brings them back. Against the REAL server (src/app.ts on
   PGlite, test/cloud-server.ts), as cloud-data.test.ts. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let cm: CloudClosure;
let shelf: Shelf;
const realFetch = globalThis.fetch;
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  cm = await loadCloud();
  shelf = await startShelf();
}, 60_000);
afterAll(async () => {
  globalThis.fetch = realFetch;
  await shelf.close();
});
afterEach(() => {
  globalThis.fetch = realFetch;
  cloudReset();
  resetCloudFacts();
  document.body.innerHTML = '';
  localStorage.clear();
});
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

let opened: Y.Doc | null = null;
function desk(book: Rec): Y.Doc {
  const y = new Y.Doc();
  importBook(structuredClone(book), y);
  cloudUi.ydoc = () => y;
  // as BookProvider does it: the shelf's copy arrives as a new generation made from the document alone (importToDevice)
  cloudUi.replace = async (doc) => {
    await tick(0);
    const y2 = new Y.Doc();
    importBook(structuredClone(doc), y2);
    cloudUi.ydoc = () => y2;
    deskChanged(y2);
    opened = y2;
    return y2;
  };
  // (wave 3b's #modalConflict, which 1.0's resolveConflict closes, as cloud-review.test.ts)
  document.body.innerHTML = markup.auth + markup.shelf + markup.account + markup.syncRow + markup.netPill + '<div class="modal-back" id="modalConflict"><p id="conflictBody"></p></div>';
  deskChanged(y);
  return y;
}
const CH = 'strysz0w'; // salt-road-book-one's first chapter with text
const sec = (y: Y.Doc) => sectionByKey(y, keyOfId(y, CH)!) as Y.Map<unknown>;
/** The chapter's comments and suggestions as the reader of the book sees them (what the Revision Studio shows). */
const notes = (y: Y.Doc) => ({ comments: readSectionComments(sec(y)), revisions: readSectionRevisions(sec(y)) });
const docSec = (doc: Rec) => (doc.sections as Rec[]).find((s) => s.id === CH)!;

describe('the cloud copy keeps the Revision Studio notes', () => {
  it('a comment, its reply and a suggestion ride the shelf save; opening the copy, here or on another device, brings them back', async () => {
    const b = browser(shelf.base);
    globalThis.fetch = b.fetch;
    const book = structuredClone(fixtures('real').find((f) => f.name === 'real/salt-road-book-one')!.book) as Rec;
    const y = desk(book);
    const text = String(docSec(book).content);
    const quote = text.slice(0, 12);
    const cmt = addSectionComment(y, sec(y), { anchor: { start: 0, end: 12, quote, prefix: '', suffix: text.slice(12, 44) }, body: 'CLOUD comment', category: 'general' });
    addCommentReply(y, sec(y), cmt.id, 'CLOUD reply');
    // the stored form Suggest mode writes (BEUK:suggest, as revision-outputs.test.ts): the words proposed are a slice,
    // the words it would replace are `deleted`, placed by context (relative positions left out: no editor is open)
    writeRawRevisions(y, sec(y), (list) => [
      ...list,
      {
        id: 'sug_cloud',
        author: 'dev_test',
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
        from: null,
        to: null,
        slice: { content: [{ type: 'text', text: 'CLOUD proposal' }] },
        deleted: quote,
        context: { before: '', after: text.slice(12, 36) },
      },
    ]);
    const held = notes(y);
    expect(held.comments.length).toBe(1);
    expect(held.comments[0]!.replies.map((r) => r.body)).toEqual(['CLOUD reply']);
    expect(held.revisions.map((r) => r.proposed)).toEqual(['CLOUD proposal']);
    const exported = docSec(exportBook(y) as Rec);

    // the body the save sends: each chapter's comments and suggestions exactly as the book's own export holds them
    const body = deskSerialize();
    expect(docSec(body).comments).toEqual(exported.comments);
    expect(docSec(body).revisions).toEqual(exported.revisions);

    // the shelf save itself (register, bring the book): the stored copy carries them
    await bootCloud();
    const reg = await b.fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'notes@example.test', password: 'correct horse battery' }) });
    cloudFacts.user = ((await reg.json()) as Rec).user;
    await cm.api.cloudBringBook();
    expect(cloudFacts.linkState).toBe('linked');
    const id = String(cloudFacts.linkedId);
    const stored = ((await (await b.fetch('/api/manuscripts/' + id)).json()) as { manuscript: { doc: Rec } }).manuscript.doc;
    expect(JSON.stringify(stored)).toContain('CLOUD comment');
    expect(JSON.stringify(stored)).toContain('CLOUD reply');
    expect(JSON.stringify(stored)).toContain('CLOUD proposal');

    // another device: the shelf's copy read and made into a book from the document alone (applyBookDoc's lines)
    const read = readBook(structuredClone(stored));
    expect(read.status).toBe('ok');
    const other = new Y.Doc();
    importBook(structuredClone((read as { book: Rec }).book), other);
    expect(notes(other)).toEqual(held);

    // this device: the shelf's copy replaces the book (the conflict's "keep the shelf's copy", 1.0's resolveConflict →
    // applyBookDoc → a new generation from the document alone, as "the shelf moved on" at sign-in does); the notes are in it
    opened = null;
    const m = ((await (await b.fetch('/api/manuscripts/' + id)).json()) as { manuscript: { doc: Rec; updatedAt: string; revision: number } }).manuscript;
    cloudFacts.conflict = { doc: m.doc, updatedAt: m.updatedAt, revision: m.revision };
    cm.api.resolveConflict('shelf');
    for (let i = 0; i < 40 && !opened; i++) await tick(50);
    expect(opened, 'the shelf copy was opened').toBeTruthy();
    expect(notes(opened!)).toEqual(held);
  }, 60_000);

  it('a book without notes sends exactly what 1.0 sends: no empty fields added', async () => {
    const book = structuredClone(fixtures('real').find((f) => f.name === 'real/salt-road-book-one')!.book) as Rec;
    desk(book);
    const body = deskSerialize();
    for (const s of body.sections as Rec[]) {
      expect('comments' in s, String(s.id)).toBe(false);
      expect('revisions' in s, String(s.id)).toBe(false);
    }
  });
});
