import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bodyFragment, exportBook, fragmentText, importBook, sectionByKey, sectionKeys } from '../../src/book/editor/index';
import { readBook } from '../../src/book/read';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { writeChapterText } from '../src/findreplace/book';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { loadPreview, type PreviewClosure } from '../src/preview/preview';
import { loadPrint, printRun } from '../src/print/print';
import {
  addCommentReply,
  addSectionComment,
  buildAnchor,
  readSectionComments,
  readSectionRevisions,
  setCommentResolved,
  writeRawRevisions,
} from '../src/revision/model';
import { styleEnter, styleRelease, styleState } from '../src/style/session';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';

/* The content is the writer's: the Editorial Revision Studio's comments and suggestions live on each section's own Y
   map (`comments`, `revisions`), never in the chapter's text, so a book with open suggestions and comments builds the
   very same files as the same book without them — the EPUB, the print document, Word, Markdown, the standalone HTML
   and the book preview — until a suggestion is Accepted. Each surface is reached the way the studio reaches it: the
   book on the desk (desk.ydoc), the export session (exportRun / printRun) and the preview's Style session. And the
   writer's own backup keeps every note, both ways, through 1.0's own backup writer and reader. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const MARK = 'PRIVATE-REVISION-NOTE';
const BOOK = () => structuredClone(fixtures('real').find((f) => f.name === 'real/salt-road-standalone')!.book) as Rec;

let c: Closure;
let pv: PreviewClosure;
beforeAll(async () => {
  installCanvas();
  c = await loadClosure();
  await loadPrint();
  pv = await loadPreview();
  setClosureT(t);
  setClosureLang('en');
}, 120_000);
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});

/** Every body chapter gets, through the model's own writes, a comment with a reply, a resolved comment, and a
 *  replacement, an insertion and a deletion suggested. */
function addNotes(y: Y.Doc): number {
  let n = 0;
  for (const key of sectionKeys(y)) {
    const sec = sectionByKey(y, key);
    if (!(sec instanceof Y.Map) || sec.get('kind') !== 'body') continue;
    const frag = bodyFragment(y, key);
    if (!frag) continue;
    const text = fragmentText(frag);
    if (text.length < 40) continue;
    const kept = addSectionComment(y, sec, { anchor: buildAnchor(text, 0, 12), body: `${MARK} comment`, category: 'continuity' });
    addCommentReply(y, sec, kept.id, `${MARK} reply`);
    const done = addSectionComment(y, sec, { anchor: buildAnchor(text, 20, 30), body: `${MARK} resolved`, category: 'fact' });
    setCommentResolved(y, sec, done.id, true);
    // the stored form Suggest mode writes (BEUK:suggest): the words proposed are a slice, the words it would replace
    // are `deleted`, placed by context (relative positions left out: this book has no editor open)
    const sug = (start: number, end: number, proposed: string, note?: string) => ({
      id: `sug_${n}_${start}`,
      author: 'dev_test',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      from: null,
      to: null,
      slice: proposed ? { content: [{ type: 'text', text: proposed }] } : null,
      deleted: text.slice(start, end),
      context: { before: text.slice(Math.max(0, start - 24), start), after: text.slice(end, end + 24) },
      ...(note ? { note } : {}),
    });
    // and the richer forms: words in two paragraphs with their marks (a paragraph split suggested), and a record
    // carried across a chapter's cut (detached: shown, never applied)
    const split = {
      ...sug(14, 14, ''),
      id: `sug_${n}_split`,
      slice: {
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: `${MARK} strong`, marks: [{ type: 'strong' }] }] },
          { type: 'paragraph', content: [{ type: 'text', text: `${MARK} em`, marks: [{ type: 'em' }] }] },
        ],
        openStart: 1,
        openEnd: 1,
      },
    };
    const gone = { ...sug(20, 26, `${MARK} detached`), id: `sug_${n}_gone`, detached: true };
    writeRawRevisions(y, sec, (list) => [...list, sug(0, 5, `${MARK} replace`, `${MARK} why`), sug(10, 10, `${MARK} insert`), sug(32, 38, ''), split, gone]);
    n++;
  }
  return n;
}

function onDesk(notes: boolean): Y.Doc {
  const y = new Y.Doc();
  importBook(BOOK(), y);
  if (notes) expect(addNotes(y)).toBeGreaterThanOrEqual(5);
  desk.ydoc = y;
  exportReset();
  styleRelease();
  return y;
}

const filesText = (files: EpubFile[]) => files.map((f) => f.path + '\u0001' + String(f.content)).join('\u0002');

/** What each surface builds from the book on the desk. */
async function surfaces(): Promise<Record<string, string>> {
  type Api = Record<string, (...a: unknown[]) => unknown>;
  const out = exportRun((cc) => {
    const a = cc.api as unknown as Api;
    return {
      epub: filesText(a.epubFiles!() as EpubFile[]),
      word: filesText(a.buildDocxFiles!() as EpubFile[]),
      markdown: String(a.buildMarkdown!()),
      html: String(a.buildStandaloneHtml!()),
    };
  })!;
  expect(out, 'the export session ran').toBeTruthy();
  await printRun((p) => (p.api as unknown as Api).preparePrintPress!());
  const print = printRun((p) => String((p.vars as { buildPrintHtml: () => unknown }).buildPrintHtml()));
  expect(print, 'the print session ran').toBeTruthy();
  expect(styleEnter(), 'the Style session read the book').toBeTruthy();
  const st = styleState() as unknown as { sections: Rec[] };
  pv.setState(st);
  const preview = st.sections.map((s) => String(pv.api.sectionHtml!(s))).join('\n');
  return { ...out, print: print!, preview };
}

describe('the content is the writer’s: a book with open suggestions and comments builds the same files as without them', () => {
  it('EPUB, print, Word, Markdown, standalone HTML and the book preview are identical, and none holds a note', async () => {
    // the package's modified date (closure: new Date(), which a Date.now stub does not reach; seen 2026-12-10, a
    // build either side of a second): every Date pinned, timers left real
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-12-10T12:00:00.000Z'));
    try {
      const y = onDesk(true);
      expect(JSON.stringify(exportBook(y)), 'the book on the desk carries the notes').toContain(MARK);
      const withNotes = await surfaces();
      onDesk(false);
      const without = await surfaces();
      for (const k of Object.keys(without)) {
        expect(withNotes[k]!.length, k).toBeGreaterThan(100);
        expect(withNotes[k], k).toBe(without[k]);
        expect(withNotes[k]!.includes(MARK), k).toBe(false);
      }
      // the control: the same comparison sees a one-word change in the chapter's text on every surface (so "the same"
      // above is a finding, not a comparison that cannot see a difference)
      const y3 = onDesk(false);
      const key = sectionKeys(y3).find((k) => (sectionByKey(y3, k) as Y.Map<unknown>).get('kind') === 'body' && !!bodyFragment(y3, k))!;
      writeChapterText(y3, key, fragmentText(bodyFragment(y3, key)!).replace(/\b(\w{4,})\b/, 'Changed'));
      exportReset();
      styleRelease();
      const changed = await surfaces();
      for (const k of Object.keys(without)) expect(changed[k], k).not.toBe(without[k]);
    } finally {
      vi.useRealTimers();
    }
  }, 240_000);
});

describe("the writer's own backup keeps every comment and suggestion", () => {
  it("1.0's backup writer (backupExportText) and reader (backupReadAsking) carry both arrays, and the book opened from it holds them on the same sections", async () => {
    const y = onDesk(true);
    const before = sectionKeys(y).map((k) => {
      const m = sectionByKey(y, k) as Y.Map<unknown>;
      return { id: m.get('id'), comments: readSectionComments(m), revisions: readSectionRevisions(m) };
    });
    expect(before.filter((s) => s.comments.length === 2 && s.revisions.length === 5 && s.revisions.some((r) => r.detached)).length).toBeGreaterThanOrEqual(5);
    const text = String(await c.api.backupExportText(exportBook(y), ''));
    expect(text).toContain(MARK);
    const back = (await c.api.backupReadAsking(text)) as { book: unknown } | null;
    expect(back && back.book).toBeTruthy();
    const read = readBook(back!.book);
    expect(read.status).toBe('ok');
    const y2 = new Y.Doc();
    importBook(read.book as unknown as Rec, y2);
    const after = sectionKeys(y2).map((k) => {
      const m = sectionByKey(y2, k) as Y.Map<unknown>;
      return { id: m.get('id'), comments: readSectionComments(m), revisions: readSectionRevisions(m) };
    });
    expect(after).toEqual(before);
  }, 120_000);
});
