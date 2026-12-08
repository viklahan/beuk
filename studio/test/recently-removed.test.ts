import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { attachBody, bodyEntries, exportBook, importBook, keyOfId, sectionKeys, removeSection, insertSectionsAt } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { chopDelete, chopMenuItems, chopMessage, chopRestore, chopUndo, emptyRemoved, removedList, type ChopEnv } from '../src/chapters/chop';
import { loadClosure, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { snapshotLabel } from '../src/history/HistoryDialog';
import { live, restoreSection } from '../src/history/history';
import { libraryView } from '../src/pictures/imagelib';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { toggleIncluded } from '../src/structure/structure';

/* Batch 1 (V 2026-12-08, "go batch 1, keep until emptied"): every page the writer writes can be deleted; a deleted
   section waits in the book's `removed` list until the writer restores it or empties the list (no timer); a page
   Beuk builds is left out or put back, never deleted. A section is in the book or in the list: never both, never
   neither. Nothing that reads the book's sections (export, counts) sees the list. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
});

function fixture() {
  const book = c.api.buildEmptyBook();
  const mk = c.api.mkSection;
  const fw = mk('front', 'foreword', 'Foreword', { content: 'Quillwort harbour words first.' });
  const pf = mk('front', 'preface', 'Preface', { content: 'A short preface.' });
  const c1 = mk('body', 'chapter', 'Harbour', { number: '1', content: 'Alpha one.' });
  const c2 = mk('body', 'chapter', 'Lantern', { number: '2', content: 'Bravo marrowbone text.' });
  const c3 = mk('body', 'chapter', 'Tide', { number: '3', content: 'Charlie text.' });
  const ab = mk('back', 'about', 'About the Author', { content: 'Lives by the sea.' });
  book.sections = book.sections.filter((s) => s.kind === 'front').concat([fw, pf, c1, c2, c3], [ab]);
  const ydoc = new Y.Doc();
  importBook(book, ydoc);
  return { ydoc, fw, pf, c1, c2, c3, ab };
}
const env = (ydoc: Y.Doc, activeId: string | null = null): ChopEnv => ({ c, ydoc, t: t as ChopEnv['t'], activeId });
const secs = (ydoc: Y.Doc) => exportBook(ydoc).sections as Rec[];
/** The sections' ids (a display read: a chapter whose text lives in another tab still has its id). */
const ids = (ydoc: Y.Doc) => (exportBook(ydoc, { pending: 'mark' }).sections as Rec[]).map((s) => s.id);
const nums = (ydoc: Y.Doc) => secs(ydoc).filter((s) => s.type === 'chapter').map((s) => s.number).join(',');
const book = (ydoc: Y.Doc) => {
  const b = exportBook(ydoc);
  delete b.history;
  delete b.historyPool;
  return JSON.stringify(b);
};
const live1 = () => true;
function updates<T>(ydoc: Y.Doc, fn: () => T): [T, number] {
  let n = 0;
  const on = () => n++;
  ydoc.on('update', on);
  const r = fn();
  ydoc.off('update', on);
  return [r, n];
}
const epubText = (y: Y.Doc): string => {
  const b = exportBook(y);
  const st = arriveForExport(c, structuredClone(b));
  exportSafe(c, st as never, b);
  return (c.api.epubFiles('generic') as EpubFile[]).map((f) => (typeof f.content === 'string' ? f.content : '')).join('\n');
};
function done<R>(r: R | 'keepOne' | null): R {
  if (!r || r === 'keepOne') throw new Error('refused');
  return r;
}

describe('delete: every page the writer writes, into Recently removed', () => {
  it('a Foreword is deleted in one transaction: out of the book, into `removed` exactly as it stood, with its place', () => {
    const f = fixture();
    const before = secs(f.ydoc).find((s) => s.id === f.fw.id)!;
    const idx = ids(f.ydoc).indexOf(f.fw.id);
    const [r, n] = updates(f.ydoc, () => chopDelete(env(f.ydoc), f.fw.id));
    expect(n).toBe(1);
    const d = done(r);
    expect(ids(f.ydoc)).not.toContain(f.fw.id);
    const list = removedList(f.ydoc);
    expect(list.length).toBe(1);
    expect(list[0]!.section).toEqual(before);
    expect(list[0]!.anchor).toEqual({ idx, prevId: ids(f.ydoc)[idx - 1], nextId: f.pf.id });
    expect(Number.isNaN(Date.parse(list[0]!.removedAt))).toBe(false);
    expect(exportBook(f.ydoc).removed).toEqual(list);
    expect(chopMessage(d.rec, t as ChopEnv['t'])).toBe(t('rm.deletedKept', { name: 'Foreword' }));
  });

  it('back matter too; a chapter too (renumbered as before)', () => {
    const f = fixture();
    done(chopDelete(env(f.ydoc), f.ab.id));
    done(chopDelete(env(f.ydoc), f.c2.id));
    expect(nums(f.ydoc)).toBe('1,2');
    expect(removedList(f.ydoc).map((e) => e.section.id)).toEqual([f.ab.id, f.c2.id]);
  });

  it('Undo on the toast takes it back out of the list: the book is exactly as before, `removed` absent', () => {
    const f = fixture();
    const pre = book(f.ydoc);
    const d = done(chopDelete(env(f.ydoc), f.pf.id));
    expect(chopUndo(env(f.ydoc), d.rec, live1).ok).toBe(true);
    expect(removedList(f.ydoc)).toEqual([]);
    expect('removed' in exportBook(f.ydoc)).toBe(false);
    expect(book(f.ydoc)).toBe(pre);
  });

  it('a page Beuk builds is never deleted; its menu offers Leave out / Put back, which flips the eye', () => {
    const f = fixture();
    const tp = secs(f.ydoc).find((s) => s.type === 'titlepage')!;
    expect(chopDelete(env(f.ydoc), String(tp.id))).toBeNull();
    let items = chopMenuItems(c, f.ydoc, String(tp.id), t as ChopEnv['t'], () => '');
    expect(items.map((i) => [i.act, i.label])).toEqual([['leave', t('chop.leaveOut')]]);
    toggleIncluded(c, f.ydoc, String(tp.id));
    expect(secs(f.ydoc).find((s) => s.id === tp.id)!.included).toBe(false);
    items = chopMenuItems(c, f.ydoc, String(tp.id), t as ChopEnv['t'], () => '');
    expect(items.map((i) => [i.act, i.label])).toEqual([['leave', t('chop.putBack')]]);
    // a written page's menu now carries Delete
    expect(chopMenuItems(c, f.ydoc, f.pf.id, t as ChopEnv['t'], () => '').some((i) => i.act === 'del')).toBe(true);
  });

  it('nothing that reads the book sees the list: the EPUB and the word count are a book without that chapter', () => {
    const f = fixture();
    expect(epubText(f.ydoc)).toContain('marrowbone');
    done(chopDelete(env(f.ydoc), f.c2.id));
    expect(removedList(f.ydoc).length).toBe(1);
    expect(epubText(f.ydoc)).not.toContain('marrowbone');
    c.setState(live(c, f.ydoc).state);
    const withList = c.api.bookWordTotal();
    // the same book with the chapter simply gone (no list)
    const b = exportBook(f.ydoc);
    delete b.removed;
    const y2 = new Y.Doc();
    importBook(b, y2);
    c.setState(live(c, y2).state);
    expect(withList).toBe(c.api.bookWordTotal());
  });
});

describe('Restore', () => {
  it('puts it back between the same neighbours, renumbered, out of the list; its own snapshot and Undo', () => {
    const f = fixture();
    const pre = book(f.ydoc);
    done(chopDelete(env(f.ydoc), f.c2.id));
    const [r, n] = updates(f.ydoc, () => chopRestore(env(f.ydoc), f.c2.id));
    expect(n).toBe(1);
    const d = r!;
    expect(d.activeId).toBe(f.c2.id);
    expect(ids(f.ydoc)).toEqual(JSON.parse(pre).sections.map((s: Rec) => s.id));
    expect(nums(f.ydoc)).toBe('1,2,3');
    expect('removed' in exportBook(f.ydoc)).toBe(false);
    expect(chopMessage(d.rec, t as ChopEnv['t'])).toBe(t('rm.restored', { name: 'Lantern' }));
    expect(snapshotLabel(d.rec.snap, t as never)).toBe(t('history.auto.chopRestore', { name: 'Lantern' }));
    // Undo of the restore: back in the list, out of the book
    expect(chopUndo(env(f.ydoc), d.rec, live1).ok).toBe(true);
    expect(ids(f.ydoc)).not.toContain(f.c2.id);
    expect(removedList(f.ydoc).map((e) => e.section.id)).toEqual([f.c2.id]);
  });

  it('with both neighbours gone too, it goes to the end of its own group', () => {
    const f = fixture();
    done(chopDelete(env(f.ydoc), f.pf.id)); // neighbours: Foreword before, Harbour after
    done(chopDelete(env(f.ydoc), f.fw.id));
    done(chopDelete(env(f.ydoc), f.c1.id));
    chopRestore(env(f.ydoc), f.pf.id);
    const list = secs(f.ydoc);
    const at = list.findIndex((s) => s.id === f.pf.id);
    expect(list[at]!.kind).toBe('front');
    expect(list.slice(at + 1).every((s) => s.kind !== 'front')).toBe(true);
    expect(list[at + 1]!.id).toBe(f.c2.id);
  });

  it('an entry whose section is back in the book (a History restore) is not shown and cannot be restored twice', () => {
    const f = fixture();
    done(chopDelete(env(f.ydoc), f.c3.id));
    const entry = removedList(f.ydoc)[0]!;
    // the section comes back by another door, the list untouched
    const b = exportBook(f.ydoc);
    (b.sections as Rec[]).push(entry.section);
    const y2 = new Y.Doc();
    importBook(b, y2);
    expect(removedList(y2)).toEqual([]);
    expect(chopRestore(env(y2), f.c3.id)).toBeNull();
    expect(secs(y2).filter((s) => s.id === f.c3.id).length).toBe(1);
  });
});

describe('Empty', () => {
  it('removes everything in the list for good; the book is untouched', () => {
    const f = fixture();
    done(chopDelete(env(f.ydoc), f.fw.id));
    done(chopDelete(env(f.ydoc), f.c2.id));
    const sections = JSON.stringify(secs(f.ydoc));
    emptyRemoved(f.ydoc);
    expect(removedList(f.ydoc)).toEqual([]);
    expect('removed' in exportBook(f.ydoc)).toBe(false);
    expect(JSON.stringify(secs(f.ydoc))).toBe(sections);
  });
});

/* The final review's findings (2026-12-08), each pinned before its fix. */
describe('review: the list holds under two writers, History, pictures and stale Undo', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const sync = (a: Y.Doc, b: Y.Doc) => {
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  };

  it('two tabs deleting at once (the book had no list yet): both sections wait in the list, none is lost', () => {
    const f = fixture();
    // tab B: the spine, and each chapter's text arrived (as the relay attaches it)
    const y2 = new Y.Doc();
    Y.applyUpdate(y2, Y.encodeStateAsUpdate(f.ydoc));
    for (const [key, body] of bodyEntries(f.ydoc)) {
      const d = new Y.Doc();
      Y.applyUpdate(d, Y.encodeStateAsUpdate(body));
      attachBody(y2, key, d);
    }
    done(chopDelete(env(f.ydoc), f.pf.id)); // tab A
    done(chopDelete(env(y2), f.c2.id)); // tab B, before either hears of the other
    sync(f.ydoc, y2);
    for (const y of [f.ydoc, y2]) {
      expect(ids(y)).not.toContain(f.pf.id);
      expect(ids(y)).not.toContain(f.c2.id);
      expect(removedList(y).map((e) => e.section.id).sort()).toEqual([f.pf.id, f.c2.id].sort());
    }
    // and again once the list exists: a restore in one tab and a delete in the other both stand
    chopRestore(env(f.ydoc), f.pf.id);
    done(chopDelete(env(y2), f.c3.id));
    sync(f.ydoc, y2);
    for (const y of [f.ydoc, y2]) {
      expect(ids(y)).toContain(f.pf.id);
      expect(removedList(y).map((e) => e.section.id).sort()).toEqual([f.c2.id, f.c3.id].sort());
    }
  });

  it('a picture only a removed section uses is in use (the library never calls it unused)', () => {
    const f = fixture();
    const b = exportBook(f.ydoc);
    b.images = [{ id: 'rmimg1', name: 'lamp.png', mediaType: 'image/png', data: PNG }];
    (b.sections as Rec[]).find((s) => s.id === f.c2.id)!.plateId = 'rmimg1';
    const y = new Y.Doc();
    importBook(b, y);
    done(chopDelete(env(y), f.c2.id));
    const v = libraryView(c, y);
    expect(v.unused.map((im) => im.id)).not.toContain('rmimg1');
    expect((v.usage.rmimg1 ?? []).length).toBe(1);
  });

  it('a section brought back by History leaves the stored list, not only the shown one', () => {
    const f = fixture();
    const d = done(chopDelete(env(f.ydoc), f.c3.id));
    expect(restoreSection(c, f.ydoc, d.rec.snapId, f.c3.id)).not.toBeNull();
    expect(ids(f.ydoc)).toContain(f.c3.id);
    expect('removed' in exportBook(f.ydoc)).toBe(false);
  });

  it('an older Undo after the section came back and went again is refused, never bringing back stale text', () => {
    const f = fixture();
    const t1 = done(chopDelete(env(f.ydoc), f.c2.id));
    chopRestore(env(f.ydoc), f.c2.id);
    // an edit, then deleted again
    const plain = { ...secs(f.ydoc).find((s) => s.id === f.c2.id)!, content: 'Bravo, rewritten.' };
    const k = keyOfId(f.ydoc, f.c2.id)!;
    const at = sectionKeys(f.ydoc).indexOf(k);
    f.ydoc.transact(() => {
      removeSection(f.ydoc, k);
      insertSectionsAt(f.ydoc, at, [plain]);
    });
    done(chopDelete(env(f.ydoc), f.c2.id));
    const r = chopUndo(env(f.ydoc), t1.rec, live1);
    expect(r.ok).toBe(false);
    expect(ids(f.ydoc)).not.toContain(f.c2.id);
    expect(removedList(f.ydoc).find((e) => e.section.id === f.c2.id)!.section.content).toBe('Bravo, rewritten.');
  });
});

