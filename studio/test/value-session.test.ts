import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { getMetaValue, importBook, setMetaValue } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, loadSample, setClosureLang, setClosureT, type BibleEntry, type Closure, type Note } from '../src/closure/index';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { covFlush, covReset, covRun, covRunPaused } from '../src/covenant/covenant';
import { styleFlush, styleReset, styleRun } from '../src/style/session';
import { exportReset, exportRun, loadSerialize } from '../src/export/state';
import { nbState, writeNotebook, writeNotes } from '../src/notebook/notebook';
import { ValueSession, patchValue } from '../src/book/valueSession';

/* Agora Part 0B, Task 9: long sessions write against their own base. A 1.0 session (the Covenant room, the Style tab,
   the export, the notebook) loads a copy of the book's values when it opens and writes back later; what another tab
   changed meanwhile must stay. Tab A is the studio's own session on desk.ydoc; tab B is a second Y.Doc holding the same
   book (synced by updates), written through the value door, as another tab's studio writes. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;

beforeAll(async () => {
  c = await loadClosure();
  await loadSample();
  await loadSerialize();
  setClosureT(t);
  setClosureLang('en');
});
beforeEach(() => {
  covReset();
  styleReset();
  exportReset();
});
afterEach(() => {
  covReset();
  styleReset();
  exportReset();
  desk.ydoc = null;
  desk.active = null;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SECS = (): Rec[] => [
  { id: 'vs1', kind: 'body', type: 'chapter', number: '1', title: 'The Quay', subtitle: '', content: 'At dawn Mara walked to the quay where Captain Hale was waiting.' },
  { id: 'vs2', kind: 'body', type: 'chapter', number: '2', title: 'Crossing', subtitle: '', content: 'They left Gullwick behind, and Mara watched the gulls.' },
];
const book = (extra: Rec = {}): Rec => ({ meta: { title: 'Two Tabs', author: 'Fixture', language: 'en', langSource: 'manual' }, sections: SECS(), images: [], ...extra });
/** Everything `from` has that `to` lacks, applied to `to` (as the relay hands it on). */
const sync = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'another tab');
/** Tab A: the book on the desk (the studio's sessions run on it). Tab B: the same book in a second doc. */
function twoTabs(doc: Rec): { a: Y.Doc; b: Y.Doc } {
  const a = new Y.Doc();
  importBook(doc, a);
  desk.ydoc = a;
  desk.active = null;
  const b = new Y.Doc();
  sync(a, b);
  return { a, b };
}
const both = (x: Y.Doc, y: Y.Doc) => {
  sync(x, y);
  sync(y, x);
};

describe('Task 9: a long session writes against the base it loaded', () => {
  it('Review Focus 4: Covenant room open in tab A; tab B adds an entry; A edits another entry and its 300 ms save runs: both entries', async () => {
    const { a, b } = twoTabs(book({ bible: { entries: [{ id: 'e1', type: 'character', name: 'Mara' }, { id: 'e2', type: 'place', name: 'Gullwick' }] } }));
    // A's room is open: its session holds the Covenant as it loaded it
    expect(covRun((cc) => (cc.api.bibleAllEntries() as BibleEntry[]).map((e) => e.id))).toEqual(['e1', 'e2']);
    // A types into Mara's notes (the room's typing: written after 300 ms of quiet)
    covRunPaused((cc) => {
      const e = ((cc.getState() as Rec).bible as { entries: Rec[] }).entries.find((x) => x.id === 'e1')!;
      e.notes = 'Keeper of the light';
    });
    // meanwhile tab B adds an entry, and it reaches A before A's save
    const bb = getMetaValue(b, 'bible') as { entries: Rec[] };
    setMetaValue(b, 'bible', { ...bb, entries: [...bb.entries, { id: 'e3', type: 'character', name: 'Hale' }] });
    sync(b, a);
    await sleep(400); // A's 300 ms save runs
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const got = getMetaValue(y, 'bible') as { entries: Rec[] };
      expect(got.entries.map((e) => e.id).sort(), name).toEqual(['e1', 'e2', 'e3']);
      expect(got.entries.find((e) => e.id === 'e1')!.notes, name).toBe('Keeper of the light');
    }
    // and A's room reads B's entry now (its state is built again: it no longer matches the book)
    expect(covRun((cc) => (cc.api.bibleAllEntries() as BibleEntry[]).map((e) => e.id).sort())).toEqual(['e1', 'e2', 'e3']);
  });

  it('style session open in A; B changes the cover recipe; A changes the theme: both', async () => {
    const { a, b } = twoTabs(book({ coverRecipe: { layout: 'classic', bgType: 'solid', bgColor: '#232a33', bgColor2: '#c9a959', texture: 'linen', bgImageId: null, title: 'Two Tabs', subtitle: '', author: 'Fixture', tagline: '', series: '' } }));
    const before = getMetaValue(a, 'theme') as Rec | undefined;
    // A's Style tab is open (its session holds the book's values as it loaded them)
    styleRun(() => undefined);
    // A drags the body size (a range: written after 300 ms of quiet)
    styleRun((cc) => {
      ((cc.getState() as unknown as Rec).theme as Rec).fontSize = 13;
    }, true);
    // meanwhile B's cover maker changes the background, and it reaches A before A's save
    setMetaValue(b, 'coverRecipe', { ...(getMetaValue(b, 'coverRecipe') as Rec), bgColor: '#7a1f1f' });
    sync(b, a);
    await sleep(400);
    styleFlush();
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      expect((getMetaValue(y, 'coverRecipe') as Rec).bgColor, name).toBe('#7a1f1f');
      expect((getMetaValue(y, 'theme') as Rec).fontSize, name).toBe(13);
    }
    expect(before?.fontSize).not.toBe(13);
  });

  it('export session: A changes print trim while B changes store check: both', () => {
    const { a, b } = twoTabs(book({ printTrim: '6x9', storeCheck: { store: 'kdp', binding: 'paperback', ink: '', attestSpine: false } }));
    exportRun(() => undefined); // A's export screen is open
    exportRun((cc) => {
      // B picks the hardcover binding while A's call runs; it reaches A before A's call ends
      setMetaValue(b, 'storeCheck', { ...(getMetaValue(b, 'storeCheck') as Rec), binding: 'hardcover' });
      sync(b, a);
      (cc.getState() as Rec).printTrim = '5x8';
    });
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      expect(getMetaValue(y, 'printTrim'), name).toBe('5x8');
      expect((getMetaValue(y, 'storeCheck') as Rec).binding, name).toBe('hardcover');
    }
    // and A's next call reads B's binding (its state is built again: it no longer matches the book)
    expect(exportRun((cc) => ((cc.getState() as Rec).storeCheck as Rec).binding)).toBe('hardcover');
  });

  /* The two above change two different keys; the old flushes already wrote only the keys a call changed, so they
     held there. Within one key the stale session wrote its whole value over the other tab's change: */
  it('style session open in A; B changes the theme\'s line height; A changes its body size: both (one value, two fields)', async () => {
    const { a, b } = twoTabs(book({ theme: { bodyFont: 'EB Garamond', headFont: 'Libre Baskerville', fontSize: 11, lineHeight: 1.5 } }));
    styleRun(() => undefined);
    styleRun((cc) => {
      ((cc.getState() as unknown as Rec).theme as Rec).fontSize = 13;
    }, true);
    setMetaValue(b, 'theme', { ...(getMetaValue(b, 'theme') as Rec), lineHeight: 1.8 });
    sync(b, a);
    await sleep(400);
    styleFlush();
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const th = getMetaValue(y, 'theme') as Rec;
      expect([th.fontSize, th.lineHeight], name).toEqual([13, 1.8]);
    }
  });

  it('export session: A changes the inside margin while B changes the top margin: both (one value, two fields)', () => {
    const { a, b } = twoTabs(book({ printMarginMode: 'custom', printCustomMargins: { inside: 0.75, outside: 0.5, top: 0.6, bottom: 0.6 } }));
    exportRun(() => undefined);
    exportRun((cc) => {
      setMetaValue(b, 'printCustomMargins', { ...(getMetaValue(b, 'printCustomMargins') as Rec), top: 1.1 });
      sync(b, a);
      const st = cc.getState() as Rec;
      st.printCustomMargins = { ...(st.printCustomMargins as Rec), inside: 1 };
    });
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const m = getMetaValue(y, 'printCustomMargins') as Rec;
      expect([m.inside, m.top], name).toEqual([1, 1.1]);
    }
  });

  it('notebook: A and B each add a note while both notebooks are open: both', () => {
    const { a, b } = twoTabs(book());
    // one note to start with, written as 1.0 saves it, then both tabs have it
    writeNotes(c, a, nbState(c, a), [{ id: 'n0', title: 'First', body: '' }]);
    sync(a, b);
    // both notebooks open: each holds the notes as it loaded them
    const sa = nbState(c, a), sb = nbState(c, b);
    writeNotes(c, b, sb, [{ id: 'nB', title: 'From B', body: '' } as Note, ...sb.notebook.notes]);
    sync(b, a);
    writeNotes(c, a, sa, [{ id: 'nA', title: 'From A', body: '' } as Note, ...sa.notebook.notes]);
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const notes = (getMetaValue(y, 'notebook') as { notes: Note[] }).notes;
      expect(notes.map((n) => n.id).sort(), name).toEqual(['n0', 'nA', 'nB']);
    }
  });

  it('a session that changes nothing writes nothing (no transaction)', () => {
    const { a } = twoTabs(book({ bible: { entries: [{ id: 'e1', type: 'character', name: 'Mara' }] }, printTrim: '6x9' }));
    writeNotes(c, a, nbState(c, a), [{ id: 'n0', title: 'First', body: 'Text' }]);
    let n = 0;
    a.on('afterTransaction', () => n++);
    const seen: Record<string, number> = {};
    const step = (name: string, fn: () => void) => {
      const was = n;
      fn();
      seen[name] = n - was;
    };
    step('covenant', () => {
      covRun((cc) => cc.api.bibleAllEntries());
      covFlush();
    });
    step('style', () => {
      styleRun((cc) => cc.api.bookColour());
      styleFlush();
    });
    step('export', () => void exportRun((cc) => cc.api.platformPreset()));
    step('notes', () => {
      const s = nbState(c, a);
      writeNotes(c, a, s, s.notebook.notes);
    });
    step('notebook', () => {
      const s = nbState(c, a);
      writeNotebook(c, a, s.notebook.notes, s.research.files);
    });
    expect(seen).toEqual({ covenant: 0, style: 0, export: 0, notes: 0, notebook: 0 });
  });
});

/* Fix round 1 (review I-1): a session writes the difference between ITS OWN load-time serialized form and its serialized
   form now — never the raw stored value against 1.0's normalized one. Each book below stores a value 1.0's normalizer
   fills in (a cover recipe without wrap or elements, an entry without a description, three of four margins, a note
   without a title or body); tab B sets one of those fields; tab A then changes something else in the same value. */
const RECIPE = (): Rec => ({ layout: 'classic', bgType: 'solid', bgColor: '#232a33', bgColor2: '#c9a959', texture: 'linen', bgImageId: null, title: 'Two Tabs', subtitle: '', author: 'Fixture', tagline: '', series: '' });
describe("fix round 1 (I-1): a session never writes 1.0's normalization over another tab's field", () => {
  async function styleBgAfterB(bChange: (r: Rec) => Rec): Promise<{ a: Y.Doc; b: Y.Doc }> {
    const { a, b } = twoTabs(book({ coverRecipe: RECIPE() }));
    styleRun(() => undefined); // A's Style tab is open
    setMetaValue(b, 'coverRecipe', bChange(getMetaValue(b, 'coverRecipe') as Rec));
    sync(b, a); // B's change reaches A before A writes
    styleRun((cc) => {
      ((cc.getState() as unknown as Rec).coverRecipe as Rec).bgColor = '#7a1f1f';
    }, true);
    await sleep(400);
    styleFlush();
    both(a, b);
    return { a, b };
  }

  it("style: B sets the cover recipe's wrap (the stored recipe has none); A changes the background: B's wrap stays", async () => {
    const { a, b } = await styleBgAfterB((r) => ({ ...r, wrap: { trim: '5x8', pages: 240, paper: 'cream', binding: 'case' } }));
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const r = getMetaValue(y, 'coverRecipe') as Rec & { wrap: Rec };
      expect(r.bgColor, name).toBe('#7a1f1f');
      expect(r.wrap, name).toEqual({ trim: '5x8', pages: 240, paper: 'cream', binding: 'case' });
    }
  });

  it("style: B sets an element's font (the stored recipe has no elements); A changes the background: B's font stays", async () => {
    const { a, b } = await styleBgAfterB((r) => ({ ...r, elements: { title: { font: 'Cinzel', size: 90, color: '#faf6ec' } } }));
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const r = getMetaValue(y, 'coverRecipe') as Rec & { elements: Record<string, Rec> };
      expect(r.bgColor, name).toBe('#7a1f1f');
      expect(r.elements, name).toEqual({ title: { font: 'Cinzel', size: 90, color: '#faf6ec' } });
    }
  });

  it("Covenant: B writes the description of an entry stored without one; A edits another entry: B's description stays", async () => {
    const { a, b } = twoTabs(book({ bible: { entries: [{ id: 'e1', type: 'character', name: 'Mara' }, { id: 'e2', type: 'place', name: 'Gullwick' }] } }));
    covRun((cc) => cc.api.bibleAllEntries()); // A's room is open
    // A types into Mara's notes (held for the 300 ms pause); B's description reaches A before A's save
    covRunPaused((cc) => {
      ((cc.getState() as Rec).bible as { entries: Rec[] }).entries.find((x) => x.id === 'e1')!.notes = 'Keeper of the light';
    });
    const bb = getMetaValue(b, 'bible') as { entries: Rec[] };
    setMetaValue(b, 'bible', { ...bb, entries: bb.entries.map((e) => (e.id === 'e2' ? { ...e, description: 'A fishing town' } : e)) });
    sync(b, a);
    await sleep(400);
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const got = (getMetaValue(y, 'bible') as { entries: Rec[] }).entries;
      expect(got.find((e) => e.id === 'e1')!.notes, name).toBe('Keeper of the light');
      expect(got.find((e) => e.id === 'e2')!.description, name).toBe('A fishing town');
    }
  });

  it("export: B sets an element's font (the stored recipe has none); A's store check sets the wrap's page count: B's font stays", () => {
    // (the print keys and the audio plan reach the book normalized already: readBook fills them on every open; a cover
    // recipe it keeps as stored, so the store check's recipe write is the export's path to 1.0's defaults)
    const { a, b } = twoTabs(book({ coverRecipe: RECIPE() }));
    exportRun(() => undefined); // A's export screen is open
    exportRun((cc) => {
      setMetaValue(b, 'coverRecipe', { ...(getMetaValue(b, 'coverRecipe') as Rec), elements: { title: { font: 'Cinzel', size: 90, color: '#faf6ec' } } });
      sync(b, a);
      const r = (cc.getState() as Rec).coverRecipe as Rec;
      r.wrap = { ...(r.wrap as Rec), pages: 300 }; // 1.0's storeAct wrapPages
    });
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const r = getMetaValue(y, 'coverRecipe') as Rec & { wrap: Rec; elements: Rec };
      expect(r.wrap.pages, name).toBe(300);
      expect(r.elements, name).toEqual({ title: { font: 'Cinzel', size: 90, color: '#faf6ec' } });
    }
  });

  it("notebook: B writes the body of a note stored without one; A adds a note: B's body stays", () => {
    const { a, b } = twoTabs(book({ notebook: { notes: [{ id: 'n0', title: 'First' }] } }));
    const sa = nbState(c, a); // A's notebook is open
    const nb = getMetaValue(b, 'notebook') as { notes: Rec[] };
    setMetaValue(b, 'notebook', { notes: nb.notes.map((n) => ({ ...n, body: 'Written in B' })) });
    sync(b, a);
    writeNotes(c, a, sa, [{ id: 'nA', title: 'From A', body: '' } as Note, ...sa.notebook.notes]);
    both(a, b);
    for (const [name, y] of [['A', a], ['B', b]] as const) {
      const notes = (getMetaValue(y, 'notebook') as { notes: Rec[] }).notes;
      expect(notes.map((n) => n.id), name).toEqual(['nA', 'n0']);
      expect(notes.find((n) => n.id === 'n0')!.body, name).toBe('Written in B');
    }
  });
});

describe('ValueSession: the base a session writes against', () => {
  it('base() is the value read at construction; flush writes only what changed from it, then the base is what was written', () => {
    const { a, b } = twoTabs(book({ theme: { fontSize: 11, lineHeight: 1.5 } }));
    const t0 = getMetaValue(a, 'theme') as Rec; // (as the book stores it after readBook)
    const vs = new ValueSession(a, ['theme', 'goals']);
    expect(vs.base('theme')).toEqual(t0);
    expect(vs.base('goals')).toEqual(getMetaValue(a, 'goals'));
    setMetaValue(b, 'theme', { ...t0, lineHeight: 1.8 });
    sync(b, a);
    const after = { theme: { ...t0, fontSize: 13 } };
    expect(vs.flush(after)).toEqual(['theme']);
    expect(getMetaValue(a, 'theme')).toEqual({ ...t0, fontSize: 13, lineHeight: 1.8 }); // B's line height stays
    after.theme.fontSize = 99; // the base is a copy, not the caller's object
    expect(vs.base('theme')).toEqual({ ...t0, fontSize: 13 });
    vs.reset();
    expect(vs.base('theme')).toEqual({ ...t0, fontSize: 13, lineHeight: 1.8 });
  });

  it('nothing changed: no transaction, also with an origin; a change runs under the origin given; undefined removes a key', () => {
    const { a } = twoTabs(book({ printTrim: '6x9' }));
    const vs = new ValueSession(a, ['printTrim']);
    const origins: unknown[] = [];
    a.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
    expect(vs.changed({ printTrim: '6x9' })).toEqual([]);
    expect(vs.flush({ printTrim: '6x9' }, 'mine')).toEqual([]);
    expect(origins).toEqual([]);
    expect(vs.flush({ printTrim: '5x8' }, 'mine')).toEqual(['printTrim']);
    expect(origins).toEqual(['mine']);
    expect(vs.flush({ printTrim: undefined })).toEqual(['printTrim']);
    expect(getMetaValue(a, 'printTrim')).toBeUndefined();
    expect(vs.base('printTrim')).toBeUndefined();
  });

  it('a key that is not one of its keys is refused (a caller error, never a silent write)', () => {
    const { a } = twoTabs(book());
    const vs = new ValueSession(a, ['theme']);
    expect(() => vs.base('bible')).toThrow(/not one of this session's keys/);
    expect(() => vs.flush({ bible: {} })).toThrow(/not one of this session's keys/);
  });
});

/* Task 11, ruling R57: the e2e "1.0 reads the notebook made in 2.0 and saves it byte for byte" was red on 0B only. A note
   stored before its files were attached ({id, title, body, at}) gained `files` at the end, after `at`, where 1.0's
   nbPack writes it before `at`. patchValue orders an object's keys as the session's `now` does; a stored key the
   session never had stays, after them. Values never change; only the order. */
describe('patchValue: the key order is the session\'s (R57)', () => {
  it('a stored note without files, and a session whose note has files before at: the result is exactly the session\'s', () => {
    const base = { id: 'n1', title: 'Made in 2.0', body: 'A note.', at: '2026-11-30T10:24:02.547Z' };
    const prev = { id: 'n1', title: 'Made in 2.0', body: 'A note.', at: '2026-11-30T10:24:02.547Z' };
    const now = { id: 'n1', title: 'Made in 2.0', body: 'A note.', files: ['f1', 'f2'], at: '2026-11-30T10:24:02.547Z' };
    const out = patchValue(base, prev, now);
    expect(JSON.stringify(out)).toBe(JSON.stringify(now));
    // the same through a notebook's list of notes (the list branch patches each kept note)
    const list = patchValue({ notes: [base] }, { notes: [prev] }, { notes: [now] });
    expect(JSON.stringify(list)).toBe(JSON.stringify({ notes: [now] }));
  });

  it('a stored key the session never had stays, after the session\'s keys, its value untouched; a key the session removed goes', () => {
    const base = { id: 'n1', foreign: { kept: 1 }, title: 'Old', gone: 'x', at: 't0' };
    const prev = { id: 'n1', title: 'Old', gone: 'x', at: 't0' };
    const now = { at: 't1', id: 'n1', title: 'New' };
    const out = patchValue(base, prev, now) as Record<string, unknown>;
    expect(Object.keys(out)).toEqual(['at', 'id', 'title', 'foreign']);
    expect(out).toEqual({ at: 't1', id: 'n1', title: 'New', foreign: { kept: 1 } });
    expect(out.foreign).toEqual(base.foreign);
  });

  it('a field the serializer filled in but the session did not change keeps its stored form, in the session\'s place', () => {
    // 1.0 normalizes `folder` to '' in both prev and now; the stored note has none: it stays absent (R53), and the
    // order of the keys that are there is the session's
    const base = { title: 'T', id: 'n1', at: 't0' };
    const prev = { id: 'n1', title: 'T', folder: '', at: 't0' };
    const now = { id: 'n1', title: 'T2', folder: '', at: 't0' };
    const out = patchValue(base, prev, now) as Record<string, unknown>;
    expect(Object.keys(out)).toEqual(['id', 'title', 'at']);
    expect(out).toEqual({ id: 'n1', title: 'T2', at: 't0' });
  });
});
