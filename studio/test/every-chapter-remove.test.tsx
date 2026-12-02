import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import { exportBook, importBook, sectionAt, sectionList } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import * as everych from '../src/chapters/everych';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { EditorMeta } from '../src/editor/EditorMeta';
import { live } from '../src/history/history';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { DialogStackProvider, focusablesIn } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';

/* "Remove from every chapter…" (V, 2026-12-01: "We also need the option to remove from all chapters -> what we apply
   'use on all chapters'"; src/chapters/everych.ts removeFromEvery, EveryChapter.tsx). The counterpart of "Use on every
   chapter…" for the three settings that have a "none": the backdrop, the drop cap and the small-caps lead-in.

   What is held here:
   - Use on every chapter, then Remove from every chapter: each chapter is left with none; ONE Undo puts every
     chapter back as Use left it; the words are unchanged throughout (a hash of every section's text, before and after
     each step);
   - its scope is Use's: every body section that is not a Part, the open chapter included; a chapter left out of the
     export is one; a Part, front and back matter keep what they store; poems keep their stored drop cap and lead-in;
   - a chapter's own different backdrop goes too, whatever picture it was; its stored strength stays (as "No backdrop"
     in its own settings leaves it); a picture id that names nothing is no backdrop and is neither counted nor touched;
   - one Y transaction with a "Before a chapter change" snapshot in it; a failed History write changes nothing;
   - the button: beside "Use on every chapter…", disabled with the reason in its tooltip when no chapter carries any
     of the three; the dialog asks "Remove … from every chapter?" with the count, has Cancel, and its action is
     disabled until a setting is chosen (and a setting no chapter has cannot be chosen). */

type Rec = Record<string, unknown>;
const E = en as Record<string, string>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const im = (id: string, name: string) => ({ id, name, mediaType: 'image/png', ext: 'png', data: PNG });

/* Five chapters (c4 a prologue left out of the export), a Part, front and back matter, with mixed settings:
     c1  backdrop p1 Soft, drop cap off, lead-in on
     c2  backdrop p1 Soft, drop cap and lead-in not stored (both read as on)
     c3  backdrop p2 Strong (its own, different picture), drop cap on, lead-in off
     c4  no backdrop, drop cap on, lead-in on
     c5  backdrop "gone" (an id that is not in the library: no backdrop), drop cap off, lead-in off
   The Part, the dedication and the acknowledgments carry a backdrop, a drop cap and a lead-in, and must never move. */
const BOOK = (): Rec => ({
  meta: { title: 'Mixed Settings', author: 'A. Writer', language: 'en' },
  images: [im('p1', 'Harbour at dusk.png'), im('p2', 'Tide.png')],
  sections: [
    { id: 'f1', kind: 'front', type: 'dedication', title: 'Dedication', content: 'For the ferrymen.', backdropId: 'p2', backdropStrength: 'strong', dropCap: true, smallCaps: true },
    { id: 'c1', kind: 'body', type: 'chapter', number: '1', title: 'One', content: 'The *first* chapter.\n\nIts second paragraph — with a dash.', backdropId: 'p1', backdropStrength: 'soft', dropCap: false, smallCaps: true },
    { id: 'c2', kind: 'body', type: 'chapter', number: '2', title: 'Two', content: 'The second chapter.', backdropId: 'p1', backdropStrength: 'soft' },
    { id: 'pt', kind: 'body', type: 'part', number: 'II', title: 'The Harbour', content: '', backdropId: 'p2', backdropStrength: 'strong', dropCap: true, smallCaps: true },
    { id: 'c3', kind: 'body', type: 'chapter', number: '3', title: 'Three', content: 'The third chapter.\n\n> A quoted line.\n\n***\n\nAfter the break.', backdropId: 'p2', backdropStrength: 'strong', dropCap: true, smallCaps: false },
    { id: 'c4', kind: 'body', type: 'prologue', title: 'Prologue', content: 'Before it all.', included: false, backdropId: null, backdropStrength: 'whisper', dropCap: true, smallCaps: true },
    { id: 'c5', kind: 'body', type: 'chapter', number: '4', title: 'Four', content: 'The fourth chapter.', backdropId: 'gone', backdropStrength: 'spread', dropCap: false, smallCaps: false },
    { id: 'b1', kind: 'back', type: 'acknowledgments', title: 'Acknowledgments', content: 'Thanks.', backdropId: 'p2', backdropStrength: 'soft', dropCap: true, smallCaps: true },
  ],
});
const CHAPTERS = ['c1', 'c2', 'c3', 'c4', 'c5'];
const NOT_CHAPTERS = ['f1', 'pt', 'b1'];
type Rm = 'backdrop' | 'dropCap' | 'smallCaps';

const onDoc = (book: Rec = BOOK()) => {
  const y = new Y.Doc();
  importBook(structuredClone(book), y);
  return y;
};
const secs = (y: Y.Doc) => exportBook(y).sections as Rec[];
const byId = (list: Rec[]) => Object.fromEntries(list.map((s) => [String(s.id), s]));
const noHistory = (b: Rec) => {
  const o = { ...b };
  delete o.history;
  delete o.historyPool;
  return o;
};
/** The writer's words: every section's id, title and text, hashed. */
const words = (y: Y.Doc) => createHash('sha256').update(JSON.stringify(secs(y).map((s) => [s.id, s.title, s.subtitle ?? null, s.content]))).digest('hex');
const updates = (y: Y.Doc) => {
  const n = { count: 0 };
  y.on('update', () => {
    n.count++;
  });
  return n;
};
/** Whether a section shows the setting, as the chapter settings read it (a picture of the library; a switch on unless false). */
const shows = (s: Rec, row: Rm, library = ['p1', 'p2']): boolean =>
  row === 'backdrop' ? typeof s.backdropId === 'string' && library.includes(s.backdropId) : s[row] !== false;

let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});
beforeEach(() => {
  localStorage.clear();
  resetSidePrefsCache();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

describe('Use on every chapter, then Remove from every chapter', () => {
  // the chapter each setting is used from: one that shows it
  const FROM: Record<Rm, string> = { backdrop: 'c1', dropCap: 'c3', smallCaps: 'c1' };
  for (const row of ['backdrop', 'dropCap', 'smallCaps'] as Rm[]) {
    it(`${row}: every chapter is left with none; one Undo puts each back; the words never change`, () => {
      const y = onDoc();
      const w0 = words(y);
      const outside0 = byId(secs(y));
      everych.applyToEvery(c, y, FROM[row], [row]);
      expect(words(y), 'after Use').toBe(w0);
      const used = secs(y);
      for (const id of CHAPTERS) expect(shows(byId(used)[id]!, row), `${id} after Use`).toBe(true);

      const plan = everych.removalPlan(y, everych.ctxOf(c, y))!;
      expect(plan.chapters).toBe(5);
      expect(plan.rows.find((r) => r.id === row)).toMatchObject({ has: 5, reach: 5 });
      const n = updates(y);
      const rec = everych.removeFromEvery(c, y, row)!;
      expect(n.count, 'one transaction').toBe(1);
      expect(rec.counts).toEqual({ [row]: 5 });
      const removed = byId(secs(y));
      for (const id of CHAPTERS) expect(shows(removed[id]!, row), `${id} after Remove`).toBe(false);
      for (const id of NOT_CHAPTERS) expect(removed[id], id).toEqual(outside0[id]);
      expect(words(y), 'after Remove').toBe(w0);
      expect(everych.removalPlan(y, everych.ctxOf(c, y))!.rows.find((r) => r.id === row)!.has).toBe(0);

      expect(everych.undoEvery(c, rec)).toEqual({ restored: 5, skipped: 0 });
      expect(secs(y), 'one Undo: each chapter as Use left it').toEqual(used);
      expect(words(y), 'after Undo').toBe(w0);
    });
  }
});

describe('Remove from every chapter: what it removes', () => {
  it('the backdrop: every chapter\'s own, whatever picture; the strength stays as stored; an id that names nothing is left', () => {
    const y = onDoc();
    const w0 = words(y);
    const before = byId(secs(y));
    const plan = everych.removalPlan(y, everych.ctxOf(c, y))!;
    expect(plan.rows.map((r) => [r.id, r.has, r.reach, r.spared])).toEqual([
      ['backdrop', 3, 5, 0], // c1, c2 (p1) and c3 (its own p2); c4 has none, c5's id is no picture
      ['dropCap', 3, 5, 0], // c2 (not stored: on), c3, c4
      ['smallCaps', 3, 5, 0], // c1, c2, c4
    ]);
    const rec = everych.removeFromEvery(c, y, 'backdrop')!;
    expect(rec.counts).toEqual({ backdrop: 3 });
    const after = byId(secs(y));
    for (const id of ['c1', 'c2', 'c3']) {
      expect(after[id]!.backdropId, id).toBeNull();
      expect(after[id]!.backdropStrength, `${id} keeps its strength`).toBe(before[id]!.backdropStrength);
      const { backdropId: _a, ...rest } = after[id]!;
      const { backdropId: _b, ...was } = before[id]!;
      expect(rest, `${id}: nothing else moved`).toEqual(was);
    }
    for (const id of ['c4', 'c5', ...NOT_CHAPTERS]) expect(after[id], id).toEqual(before[id]);
    expect(after.c5!.backdropId).toBe('gone');
    expect(words(y)).toBe(w0);
  });

  it('the drop cap and the lead-in: turned off where they show, the key added where it was not stored', () => {
    for (const [row, want] of [
      ['dropCap', ['c2', 'c3', 'c4']],
      ['smallCaps', ['c1', 'c2', 'c4']],
    ] as [Rm, string[]][]) {
      const y = onDoc();
      const before = byId(secs(y));
      const rec = everych.removeFromEvery(c, y, row)!;
      expect(rec.counts, row).toEqual({ [row]: 3 });
      const after = byId(secs(y));
      for (const id of Object.keys(before)) {
        if (want.includes(id)) expect(after[id], `${row} ${id}`).toEqual({ ...before[id], [row]: false });
        else expect(after[id], `${row} ${id}`).toEqual(before[id]);
      }
      // Undo removes the key c2 did not store
      everych.undoEvery(c, rec);
      expect(Object.hasOwn(byId(secs(y)).c2!, row), `${row} c2`).toBe(false);
      expect(secs(y)).toEqual(Object.values(before));
    }
  });

  it('poems keep their stored drop cap and lead-in, and are not counted; a poem\'s backdrop goes as any chapter\'s', () => {
    const book = BOOK();
    for (const s of book.sections as Rec[]) if (s.id === 'c3' || s.id === 'c4') s.mode = 'verse';
    const y = onDoc(book);
    const plan = everych.removalPlan(y, everych.ctxOf(c, y))!;
    expect(plan.rows.map((r) => [r.id, r.has, r.reach, r.spared])).toEqual([
      ['backdrop', 3, 5, 0],
      ['dropCap', 1, 3, 2], // c2 only: c3 and c4 are poems
      ['smallCaps', 2, 3, 2], // c1, c2
    ]);
    const before = byId(secs(y));
    everych.removeFromEvery(c, y, 'dropCap');
    everych.removeFromEvery(c, y, 'backdrop');
    const after = byId(secs(y));
    expect(after.c3).toMatchObject({ mode: 'verse', dropCap: true, backdropId: null });
    expect(after.c4).toMatchObject({ mode: 'verse', dropCap: true });
    expect(after.c2!.dropCap).toBe(false);
    expect(after.c1!.dropCap).toBe(before.c1!.dropCap);
  });

  it('the plate fit is not a thing to remove: it is not offered', () => {
    const y = onDoc();
    expect(everych.removalPlan(y, everych.ctxOf(c, y))!.rows.map((r) => r.id)).toEqual(['backdrop', 'dropCap', 'smallCaps']);
    expect(everych.removeFromEvery(c, y, 'plateFit' as everych.RowId)).toBeNull();
  });

  it('when no chapter has it nothing is written: no transaction, no snapshot', () => {
    const y = onDoc();
    everych.removeFromEvery(c, y, 'backdrop');
    const before = exportBook(y);
    const n = updates(y);
    const rec = everych.removeFromEvery(c, y, 'backdrop')!;
    expect(rec).toMatchObject({ changes: [], snapId: null, counts: { backdrop: 0 } });
    expect(n.count).toBe(0);
    expect(exportBook(y)).toEqual(before);
    expect(everych.undoEvery(c, rec)).toBeNull();
  });

  it('a "Before a chapter change" snapshot of the book as it stood is in History; Undo removes it', () => {
    const y = onDoc();
    const before = exportBook(y);
    const rec = everych.removeFromEvery(c, y, 'smallCaps')!;
    const hist = live(c, y).state.history;
    expect(hist.length).toBe(1);
    expect(hist[0]).toMatchObject({ id: rec.snapId, auto: 'chapterop', name: '' });
    expect(t('history.auto.' + hist[0]!.auto)).toBe('Before a chapter change');
    expect(byId(hist[0]!.doc.sections as unknown as Rec[]).c1!.smallCaps).toBe(true);
    everych.undoEvery(c, rec);
    expect(live(c, y).state.history).toEqual([]);
    expect(noHistory(exportBook(y))).toEqual(noHistory(before));
  });

  it('if History cannot be packed nothing is removed', () => {
    const y = onDoc();
    const before = exportBook(y);
    const n = updates(y);
    const pack = vi.spyOn(c.api, 'histPack').mockImplementation(() => {
      throw new Error('no room');
    });
    expect(() => everych.removeFromEvery(c, y, 'backdrop')).toThrow('no room');
    pack.mockRestore();
    expect(n.count).toBe(0);
    expect(exportBook(y)).toEqual(before);
  });
});

/* ---- the button and its dialog ---- */

const $ = (id: string) => document.getElementById(id) as HTMLInputElement | null;
const indexOfId = (y: Y.Doc, id: string) => sectionList(y).findIndex((m) => m instanceof Y.Map && m.get('id') === id);
async function mount(y: Y.Doc, id: string) {
  const section = sectionAt(y, indexOfId(y, id)) as Y.Map<unknown>;
  const r = render(
    <LocaleProvider initial="en">
      <ToastProvider>
        <DialogStackProvider>
          <EditorMeta ydoc={y} section={section} />
        </DialogStackProvider>
      </ToastProvider>
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnEveryChRemove')).not.toBeNull(), { timeout: 20_000 });
  return r;
}
const press = (el: Element | null) =>
  act(async () => {
    (el as HTMLElement).focus();
    fireEvent.click(el!);
  });
const radio = (row: string) => $('everyChRm-' + row)!;
const toasts = () => [...document.querySelectorAll('#toasts .toast')].map((x) => x.querySelector('span')?.textContent ?? '');

describe('the button', () => {
  it('stands beside "Use on every chapter…"; disabled with the reason in its tooltip when no chapter has any of the three', async () => {
    const y = onDoc();
    await mount(y, 'c2');
    const btn = $('btnEveryChRemove')!;
    expect(btn.textContent).toBe('Remove from every chapter…');
    expect(btn.closest('.everych-open')).toBe($('btnEveryChapter')!.closest('.everych-open'));
    expect(btn.getAttribute('aria-disabled')).toBeNull();
    cleanup();
    const bare = BOOK();
    for (const s of bare.sections as Rec[]) if (s.kind === 'body' && s.type !== 'part') Object.assign(s, { backdropId: null, dropCap: false, smallCaps: false });
    const y2 = onDoc(bare);
    await mount(y2, 'c2');
    // disabled, and still in the Tab order so its reason can be reached on focus (aria-disabled, as the chapter menu)
    const off = $('btnEveryChRemove')!;
    expect(off.getAttribute('aria-disabled')).toBe('true');
    expect(off.title).toBe('No chapter has a backdrop, a drop cap or a small-caps lead-in to remove.');
    expect(off.tabIndex).toBe(0);
    await press(off);
    expect($('modalEveryChRemove'), 'pressing it opens nothing').toBeNull();
    // and it comes back when a chapter gets one
    const c4 = sectionList(y2).find((m) => m instanceof Y.Map && m.get('id') === 'c4') as Y.Map<unknown>;
    act(() => void c4.set('dropCap', true));
    expect($('btnEveryChRemove')!.getAttribute('aria-disabled')).toBeNull();
    expect($('btnEveryChRemove')!.title).toBe('');
  });
});

describe('the dialog', () => {
  it('nothing chosen and the action disabled when it opens; Cancel changes nothing', async () => {
    const y = onDoc();
    const before = exportBook(y);
    const n = updates(y);
    await mount(y, 'c1');
    await press($('btnEveryChRemove'));
    expect($('modalEveryChRemove')).not.toBeNull();
    expect($('everyChRmH')!.textContent).toBe('Remove from every chapter');
    for (const r of ['backdrop', 'dropCap', 'smallCaps']) {
      expect(radio(r).type).toBe('radio');
      expect(radio(r).checked, r).toBe(false);
    }
    expect($('everyChRm-plateFit')).toBeNull();
    expect($('btnEveryChRmApply')!.disabled).toBe(true);
    expect(focusablesIn(document.querySelector('#modalEveryChRemove [role="dialog"]') as HTMLElement).map((el) => el.id).at(-1)).toBe('btnEveryChRmCancel');
    await act(async () => void fireEvent.click(radio('backdrop')));
    expect($('everyChRmAsk')!.textContent).toBe(
      'Remove the backdrop from every chapter? Chapters with a backdrop now: 3 of 5. Each loses its own backdrop, whatever picture it is; the pictures stay in the book.',
    );
    expect($('btnEveryChRmApply')!.disabled).toBe(false);
    await press($('btnEveryChRmCancel'));
    expect($('modalEveryChRemove')).toBeNull();
    expect(document.activeElement).toBe($('btnEveryChRemove'));
    expect(n.count).toBe(0);
    expect(exportBook(y)).toEqual(before);
  });

  it('a setting no chapter has cannot be chosen, and says so', async () => {
    const book = BOOK();
    for (const s of book.sections as Rec[]) if (s.kind === 'body') s.backdropId = null;
    const y = onDoc(book);
    await mount(y, 'c1');
    await press($('btnEveryChRemove'));
    expect(radio('backdrop').disabled).toBe(true);
    expect(document.getElementById(radio('backdrop').getAttribute('aria-describedby')!)!.textContent).toBe('No chapter has it now.');
    expect(radio('dropCap').disabled).toBe(false);
  });

  it('Remove: the message says how many changed and carries Undo; Undo puts them back; the words never change', async () => {
    const y = onDoc();
    const w0 = words(y);
    const before = exportBook(y);
    await mount(y, 'c1');
    await press($('btnEveryChRemove'));
    await act(async () => void fireEvent.click(radio('dropCap')));
    expect($('everyChRmAsk')!.textContent).toBe('Remove the drop cap from every chapter? Chapters with a drop cap now: 3 of 5. Each has its drop cap turned off.');
    const n = updates(y);
    await press($('btnEveryChRmApply'));
    expect(n.count).toBe(1);
    expect($('modalEveryChRemove')).toBeNull();
    for (const id of CHAPTERS) expect(byId(secs(y))[id]!.dropCap, id).toBe(false);
    expect(words(y)).toBe(w0);
    expect(toasts()).toEqual(['Removed from every chapter. Drop cap: 3']);
    const undo = document.querySelector('#toasts .toast .toast-action') as HTMLButtonElement;
    expect(undo.textContent).toBe('Undo');
    await act(async () => void fireEvent.click(undo));
    expect(noHistory(exportBook(y))).toEqual(noHistory(before));
    expect(words(y)).toBe(w0);
    expect(toasts()).toEqual(['Undone']);
  });

  it('a write that fails says so, with the error, and changes nothing', async () => {
    const y = onDoc();
    const before = exportBook(y);
    await mount(y, 'c1');
    await press($('btnEveryChRemove'));
    await act(async () => void fireEvent.click(radio('backdrop')));
    const pack = vi.spyOn(c.api, 'histPack').mockImplementation(() => {
      throw new Error('no room');
    });
    await press($('btnEveryChRmApply'));
    pack.mockRestore();
    expect(toasts()).toEqual(['The setting could not be removed. Nothing was changed. The error was: no room']);
    expect(exportBook(y)).toEqual(before);
  });
});

describe('its words', () => {
  it('English is final; every count stands after a colon', () => {
    expect(E['everych.rmOpen']).toBe('Remove from every chapter…');
    expect(E['everych.rmApply']).toBe('Remove from every chapter');
    for (const k of ['everych.rmCount', 'everych.rmAskBackdrop', 'everych.rmAskDropCap', 'everych.rmAskSmallCaps', 'everych.rmDone']) expect(E[k], k).toMatch(/: \{n\}/);
  });
});
