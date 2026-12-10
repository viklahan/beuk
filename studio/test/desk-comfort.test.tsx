import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { importBook, exportBook } from '../../src/book/editor/index';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { loadClosure, loadSample, type Closure } from '../src/closure/index';
import {
  RESUME_KEY,
  TYPEWRITER_KEY,
  TYPEWRITER_RATIO,
  attachTypewriterScroll,
  bookResumeId,
  findEditorScroller,
  isUntouchedSample,
  readSavedPlace,
  resetDeskComfort,
  resumeEnabled,
  saveBookPlace,
  scrollCaretTypewriter,
  setPendingResume,
  setResumeEnabled,
  setTypewriterEnabled,
  takePendingResume,
  typewriterEnabled,
} from '../src/editor/deskComfort';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { sampleArrival, setSampleRecord, sampleSigOf } from '../src/sample/sample';
import { backupClicked } from './backup-wait';
import { fixtures } from './fixtures';

/* BEUK:deskcomfort — Job C tests. Two device preferences (typewriter scrolling, pick up where I left off), both in
   localStorage and never in the book. jsdom has no layout: the typewriter arithmetic is tested on the pure function with
   given rects and heights; what only a real browser can show is listed in the report. */

type Rec = Record<string, unknown>;
let c: Closure;
vi.setConfig({ testTimeout: 90_000 });

beforeAll(async () => {
  c = await loadClosure();
  await loadSample();
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

beforeEach(() => {
  localStorage.clear();
  resetDeskComfort();
  resetSidePrefsCache();
  document.body.classList.remove('zen');
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  resetDeskComfort();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const open = (doc: Rec) => {
  const y = new Y.Doc();
  importBook(doc, y);
  return y;
};
const realBook = () => structuredClone(fixtures('real')[0]!.book) as Rec;

/* ---------- C1: typewriter, the preference ---------- */

describe('typewriter scrolling: the preference', () => {
  it('is off by default, and nothing is stored until the writer turns it on', () => {
    expect(typewriterEnabled()).toBe(false);
    expect(localStorage.getItem(TYPEWRITER_KEY)).toBeNull();
  });

  it('on is stored as "on" under beuk.typewriter.v1; off removes the key; a fresh read agrees', () => {
    expect(TYPEWRITER_KEY).toBe('beuk.typewriter.v1');
    setTypewriterEnabled(true);
    expect(localStorage.getItem(TYPEWRITER_KEY)).toBe('on');
    resetDeskComfort();
    expect(typewriterEnabled()).toBe(true);
    setTypewriterEnabled(false);
    expect(localStorage.getItem(TYPEWRITER_KEY)).toBeNull();
    resetDeskComfort();
    expect(typewriterEnabled()).toBe(false);
  });

  it('any stored value other than "on" reads as off', () => {
    localStorage.setItem(TYPEWRITER_KEY, 'true');
    resetDeskComfort();
    expect(typewriterEnabled()).toBe(false);
  });
});

/* ---------- C1: typewriter, the arithmetic ---------- */

type Geo = { clientHeight: number; scrollHeight: number; scrollTop: number; rectTop: number };
function fakeScroller(g: Geo) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => g.clientHeight });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => g.scrollHeight });
  el.scrollTop = g.scrollTop;
  el.getBoundingClientRect = () => ({ top: g.rectTop, bottom: g.rectTop + g.clientHeight, left: 0, right: 0, width: 0, height: g.clientHeight, x: 0, y: g.rectTop, toJSON: () => ({}) });
  const scrollTo = vi.fn();
  (el as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
  return { el, scrollTo };
}
function fakeEditor(coordsTop: () => number) {
  const handlers = new Map<string, Set<() => void>>();
  const dom = document.createElement('div');
  const ed = {
    isDestroyed: false,
    view: { dom, coordsAtPos: () => ({ top: coordsTop(), bottom: coordsTop() + 20 }) },
    state: { selection: { head: 7 } },
    on: (n: string, f: () => void) => {
      if (!handlers.has(n)) handlers.set(n, new Set());
      handlers.get(n)!.add(f);
    },
    off: (n: string, f: () => void) => handlers.get(n)?.delete(f),
  };
  const emit = (n: string) => handlers.get(n)?.forEach((f) => f());
  const count = (n: string) => handlers.get(n)?.size ?? 0;
  return { ed: ed as unknown as Editor, raw: ed, dom, emit, count };
}
function reduceMotion(on: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {} }));
}

describe('typewriter scrolling: where the caret line goes (scrollCaretTypewriter, given rects and heights)', () => {
  it('the target is 40% of the scroller height below the scroller top', () => {
    expect(TYPEWRITER_RATIO).toBe(0.4);
  });

  it('caret in the middle of a long chapter: scrolls by exactly (caret top - target) so the line lands at 40%', () => {
    reduceMotion(false);
    // scroller at screen y=100, 1000 px tall, 6000 px of content, scrolled 2000; caret line currently at screen y=900
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 2000, rectTop: 100 });
    const { ed } = fakeEditor(() => 900);
    const host = document.createElement('div');
    expect(scrollCaretTypewriter(ed, host, { scroller: el })).toBe(true);
    // target = 100 + 400 = 500; delta = 900 - 500 = 400; next = 2400
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 2400, behavior: 'smooth' });
  });

  it('caret above the target (typing near the top after the text was scrolled): scrolls up, never below 0', () => {
    reduceMotion(false);
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 150, rectTop: 100 });
    const { ed } = fakeEditor(() => 120); // delta = 120 - 500 = -380 -> 150 - 380 < 0 -> 0
    expect(scrollCaretTypewriter(ed, document.createElement('div'), { scroller: el })).toBe(true);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('caret at the very top of a chapter: the scroll stays 0 (top of the page is never scrolled past)', () => {
    reduceMotion(false);
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 0, rectTop: 100 });
    const { ed } = fakeEditor(() => 130);
    scrollCaretTypewriter(ed, document.createElement('div'), { scroller: el });
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('caret at the end of a long chapter: scroll is capped at scrollHeight - clientHeight', () => {
    reduceMotion(false);
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 4900, rectTop: 100 });
    const { ed } = fakeEditor(() => 1050); // delta 550 -> 5450 > max 5000
    scrollCaretTypewriter(ed, document.createElement('div'), { scroller: el });
    expect(scrollTo).toHaveBeenCalledWith({ top: 5000, behavior: 'smooth' });
  });

  it('a caret already within 2 px of the target does not scroll at all', () => {
    reduceMotion(false);
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 2000, rectTop: 100 });
    const { ed } = fakeEditor(() => 501); // target 500: delta 1
    expect(scrollCaretTypewriter(ed, document.createElement('div'), { scroller: el })).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('prefers-reduced-motion: the jump is instant (behavior auto), same destination', () => {
    reduceMotion(true);
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 2000, rectTop: 100 });
    const { ed } = fakeEditor(() => 900);
    scrollCaretTypewriter(ed, document.createElement('div'), { scroller: el });
    expect(scrollTo).toHaveBeenCalledWith({ top: 2400, behavior: 'auto' });
  });

  it('a scroller without scrollTo gets scrollTop set directly to the same destination', () => {
    reduceMotion(false);
    const { el } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 2000, rectTop: 100 });
    (el as unknown as { scrollTo: unknown }).scrollTo = undefined;
    const { ed } = fakeEditor(() => 900);
    scrollCaretTypewriter(ed, document.createElement('div'), { scroller: el });
    expect(el.scrollTop).toBe(2400);
  });

  it('a destroyed editor, a zero-height scroller and a caret that cannot be measured all do nothing', () => {
    const { el, scrollTo } = fakeScroller({ clientHeight: 1000, scrollHeight: 6000, scrollTop: 2000, rectTop: 100 });
    const gone = fakeEditor(() => 900);
    gone.raw.isDestroyed = true;
    expect(scrollCaretTypewriter(gone.ed, document.createElement('div'), { scroller: el })).toBe(false);
    const flat = fakeScroller({ clientHeight: 0, scrollHeight: 0, scrollTop: 0, rectTop: 0 });
    expect(scrollCaretTypewriter(fakeEditor(() => 900).ed, document.createElement('div'), { scroller: flat.el })).toBe(false);
    const bad = fakeEditor(() => 900);
    bad.raw.view.coordsAtPos = () => {
      throw new Error('no layout');
    };
    expect(scrollCaretTypewriter(bad.ed, document.createElement('div'), { scroller: el })).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(flat.scrollTo).not.toHaveBeenCalled();
  });
});

describe('typewriter scrolling: which element scrolls', () => {
  it('normal desk: the .center-body ancestor; Zen: the manuscript itself; no host: null', () => {
    const body = document.createElement('div');
    body.className = 'center-body';
    const host = document.createElement('div');
    host.id = 'manuscript';
    body.appendChild(host);
    document.body.appendChild(body);
    expect(findEditorScroller(host)).toBe(body);
    document.body.classList.add('zen');
    expect(findEditorScroller(host)).toBe(host);
    expect(findEditorScroller(null)).toBeNull();
    body.remove();
  });
});

/* ---------- C1: typewriter, when it acts (the event wiring) ---------- */

describe('typewriter scrolling: when it acts', () => {
  let frames: Map<number, () => void>;
  let nextFrame: number;
  let scrollTo: ReturnType<typeof vi.fn>;
  let host: HTMLElement;
  let setup: ReturnType<typeof fakeEditor>;
  let detach: () => void;

  const flush = () => {
    const run = [...frames.values()];
    frames = new Map();
    run.forEach((f) => f());
  };
  const key = (k: string, mods: Partial<KeyboardEventInit> = {}) => setup.dom.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...mods }));

  beforeEach(() => {
    reduceMotion(false);
    frames = new Map();
    nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
      frames.set(nextFrame, f);
      return nextFrame++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const wrap = document.createElement('div');
    wrap.className = 'center-body';
    const g = { clientHeight: 1000, scrollHeight: 6000, scrollTop: 2000, rectTop: 100 };
    Object.defineProperty(wrap, 'clientHeight', { configurable: true, get: () => g.clientHeight });
    Object.defineProperty(wrap, 'scrollHeight', { configurable: true, get: () => g.scrollHeight });
    wrap.getBoundingClientRect = () => ({ top: g.rectTop, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) });
    wrap.scrollTop = g.scrollTop;
    scrollTo = vi.fn();
    (wrap as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    host = document.createElement('div');
    wrap.appendChild(host);
    document.body.appendChild(wrap);
    setup = fakeEditor(() => 900);
    detach = attachTypewriterScroll(setup.ed, host);
  });
  afterEach(() => {
    detach();
    host.parentElement?.remove();
  });

  it('switch off (the default): typing does not scroll', () => {
    key('a');
    flush();
    setup.emit('update');
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('switch on: a keystroke scrolls the caret line to 40% (once, on the next frame)', () => {
    setTypewriterEnabled(true);
    key('a');
    expect(scrollTo).not.toHaveBeenCalled();
    flush();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 2400, behavior: 'smooth' });
  });

  it('after a manual scroll (wheel, touch or pointer) nothing moves on typing updates until the next keystroke', () => {
    setTypewriterEnabled(true);
    key('a');
    flush();
    scrollTo.mockClear();
    host.dispatchEvent(new Event('wheel', { bubbles: true }));
    setup.emit('update');
    setup.emit('selectionUpdate');
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
    key('b'); // the next keystroke resumes it
    flush();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('touchstart and pointerdown on the page pause it the same way as the wheel', () => {
    setTypewriterEnabled(true);
    for (const type of ['touchstart', 'pointerdown']) {
      key('a');
      flush();
      scrollTo.mockClear();
      host.dispatchEvent(new Event(type, { bubbles: true }));
      setup.emit('update');
      flush();
      expect(scrollTo, type).not.toHaveBeenCalled();
    }
  });

  it('a wheel over the scroll container itself (the scrollbar side of the page) also pauses it', () => {
    setTypewriterEnabled(true);
    key('a');
    flush();
    scrollTo.mockClear();
    host.parentElement!.dispatchEvent(new Event('wheel'));
    setup.emit('update');
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keyboard caret moves (arrow key then selectionUpdate) follow; a mouse selection change does not', () => {
    setTypewriterEnabled(true);
    setup.emit('selectionUpdate'); // no key pressed: a click
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
    key('ArrowDown');
    flush();
    scrollTo.mockClear();
    key('ArrowDown');
    setup.emit('selectionUpdate');
    flush();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('a shortcut chord such as Ctrl+C is not a keystroke that resumes a paused page', () => {
    setTypewriterEnabled(true);
    host.dispatchEvent(new Event('wheel'));
    key('c', { ctrlKey: true });
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('turning the switch off in the middle of a frame cancels the scroll', () => {
    setTypewriterEnabled(true);
    key('a');
    setTypewriterEnabled(false);
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('detaching removes every listener', () => {
    setTypewriterEnabled(true);
    expect(setup.count('update')).toBe(1);
    expect(setup.count('selectionUpdate')).toBe(1);
    detach();
    expect(setup.count('update')).toBe(0);
    expect(setup.count('selectionUpdate')).toBe(0);
    key('a');
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
    detach = () => undefined;
  });
});

/* ---------- C2: pick up where I left off, the store ---------- */

describe('pick up where I left off: the stored places', () => {
  it('on by default; a place is remembered per book as section id + text offset under beuk.resumePlace.v1', () => {
    expect(RESUME_KEY).toBe('beuk.resumePlace.v1');
    expect(resumeEnabled()).toBe(true);
    expect(saveBookPlace('book-a', 'ch2', 41)).toBe(true);
    expect(readSavedPlace('book-a')).toEqual({ sectionId: 'ch2', offset: 41 });
    expect(JSON.parse(localStorage.getItem(RESUME_KEY)!)).toEqual({ enabled: true, places: { 'book-a': { sectionId: 'ch2', offset: 41 } } });
    resetDeskComfort(); // a fresh start reads it back from storage
    expect(readSavedPlace('book-a')).toEqual({ sectionId: 'ch2', offset: 41 });
  });

  it('two books keep separate places; updating one leaves the other', () => {
    saveBookPlace('book-a', 'ch1', 5);
    saveBookPlace('book-b', 'ch9', 77);
    saveBookPlace('book-a', 'ch3', 8);
    expect(readSavedPlace('book-a')).toEqual({ sectionId: 'ch3', offset: 8 });
    expect(readSavedPlace('book-b')).toEqual({ sectionId: 'ch9', offset: 77 });
    expect(readSavedPlace('book-c')).toBeNull();
  });

  it('saving the same place twice writes once (second call reports false); a fractional offset floors; a negative one becomes 0', () => {
    expect(saveBookPlace('b', 's', 3.9)).toBe(true);
    expect(readSavedPlace('b')).toEqual({ sectionId: 's', offset: 3 });
    expect(saveBookPlace('b', 's', 3)).toBe(false);
    saveBookPlace('b', 's', -4);
    expect(readSavedPlace('b')).toEqual({ sectionId: 's', offset: 0 });
  });

  it('with no book id or no section id, nothing is recorded', () => {
    expect(saveBookPlace(null, 's', 1)).toBe(false);
    expect(saveBookPlace('b', null, 1)).toBe(false);
    expect(localStorage.getItem(RESUME_KEY)).toBeNull();
    expect(readSavedPlace(null)).toBeNull();
  });

  it('switch off: nothing is recorded and nothing is read back, but the places already kept survive turning it on again', () => {
    saveBookPlace('b', 'ch2', 10);
    setResumeEnabled(false);
    expect(resumeEnabled()).toBe(false);
    expect(JSON.parse(localStorage.getItem(RESUME_KEY)!).enabled).toBe(false);
    expect(readSavedPlace('b')).toBeNull();
    expect(saveBookPlace('b', 'ch3', 20)).toBe(false);
    setResumeEnabled(true);
    expect(readSavedPlace('b')).toEqual({ sectionId: 'ch2', offset: 10 });
  });

  it('only the newest 100 books are kept', () => {
    for (let i = 0; i < 101; i++) saveBookPlace('book-' + i, 's', i);
    const places = JSON.parse(localStorage.getItem(RESUME_KEY)!).places as Record<string, unknown>;
    expect(Object.keys(places).length).toBe(100);
    expect(places['book-0']).toBeUndefined();
    expect(places['book-1']).toEqual({ sectionId: 's', offset: 1 });
    expect(places['book-100']).toEqual({ sectionId: 's', offset: 100 });
  });

  it('damaged storage reads as defaults: on, no places; bad entries are dropped, a bad offset becomes 0', () => {
    localStorage.setItem(RESUME_KEY, '{not json');
    resetDeskComfort();
    expect(resumeEnabled()).toBe(true);
    expect(readSavedPlace('x')).toBeNull();
    localStorage.setItem(RESUME_KEY, JSON.stringify({ enabled: true, places: { good: { sectionId: 's', offset: 4 }, nosec: { offset: 1 }, str: 'x', neg: { sectionId: 's2', offset: -3 }, nan: { sectionId: 's3', offset: 'a' } } }));
    resetDeskComfort();
    expect(readSavedPlace('good')).toEqual({ sectionId: 's', offset: 4 });
    expect(readSavedPlace('nosec')).toBeNull();
    expect(readSavedPlace('str')).toBeNull();
    expect(readSavedPlace('neg')).toEqual({ sectionId: 's2', offset: 0 });
    expect(readSavedPlace('nan')).toEqual({ sectionId: 's3', offset: 0 });
  });

  it('the book id is the book meta bookId, else the fallback id; no book and no fallback is null', () => {
    const y = open(realBook());
    const id = bookResumeId(y);
    expect(id).toBe((exportBook(y).meta as Rec).bookId);
    expect(typeof id).toBe('string');
    expect(bookResumeId(null, 'fallback')).toBe('fallback');
    expect(bookResumeId(null)).toBeNull();
  });

  it('the pending caret is handed over once, and only to the book and section it was set for', () => {
    setPendingResume('b', 'ch2', 12.7);
    expect(takePendingResume('b', 'ch1')).toBeNull();
    expect(takePendingResume('other', 'ch2')).toBeNull();
    expect(takePendingResume('b', 'ch2')).toBe(12);
    expect(takePendingResume('b', 'ch2')).toBeNull();
  });
});

describe('pick up where I left off: the built-in sample book never records a place', () => {
  it('an untouched sample is not recorded; once the writer has edited it, it is', () => {
    const y = open(sampleArrival(c, null, false));
    setSampleRecord(y, sampleSigOf(c, y));
    expect(isUntouchedSample(y)).toBe(true);
    expect(saveBookPlace('sample-id', 'ch1', 30, y)).toBe(false);
    expect(localStorage.getItem(RESUME_KEY)).toBeNull();
    expect(readSavedPlace('sample-id')).toBeNull();
    // the writer edits it: the fingerprint no longer matches
    y.transact(() => {
      const meta = { ...(exportBook(y).meta as Rec), publisher: 'Edited by the writer' };
      y.getMap('meta').set('meta', meta);
    });
    expect(isUntouchedSample(y)).toBe(false);
    expect(saveBookPlace('sample-id', 'ch1', 30, y)).toBe(true);
    expect(readSavedPlace('sample-id')).toEqual({ sectionId: 'ch1', offset: 30 });
  });

  it('a book that is not the sample is recorded when its doc is passed', () => {
    const y = open(realBook());
    expect(isUntouchedSample(y)).toBe(false);
    expect(saveBookPlace('real', 's', 2, y)).toBe(true);
  });
});

/* ---------- through the studio ---------- */

const backupFile = (book: unknown) =>
  new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-09T00:00:00.000Z', book })], 'dc.beuk-backup.json', { type: 'application/json' });

function makeBook(): Rec {
  const base = realBook();
  const tpl = structuredClone((base.sections as Rec[]).find((s) => s.kind === 'body' && s.type === 'chapter')!);
  for (const k of ['synopsis', 'status', 'tags', 'pov', 'threads', 'custom', 'sceneCards']) delete tpl[k];
  const words = (n: string) => `${n} opens here with some plain words for the caret to walk through.`;
  base.sections = ['ch1', 'ch2', 'ch3'].map((id, i) => ({ ...structuredClone(tpl), scenes: [], id, kind: 'body', type: 'chapter', title: 'Chapter ' + (i + 1), included: true, content: words('Chapter ' + (i + 1)) }));
  base.activeSection = 0;
  return base;
}

const mount = () =>
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );

async function openStudio(book: Rec) {
  mount();
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(book)] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
}
const manuscript = () => document.getElementById('manuscript') as HTMLDivElement & { beukText: { read: () => { text: string; start: number; end: number }; select: (s: number, e: number) => unknown } };
/** the editor's data-section is the section's index on the desk (ch1 is 0) */
const idx = (id: string) => String(Number(id.slice(2)) - 1);
const goTo = async (id: string) => {
  const row = document.querySelector<HTMLElement>(`.sec-item[data-index]`) && Array.from(document.querySelectorAll<HTMLElement>('.sec-item[data-index]')).find((r) => r.textContent?.includes('Chapter ' + id.slice(2)));
  expect(row, id).toBeTruthy();
  await act(async () => {
    fireEvent.click(row!);
  });
  await waitFor(() => expect(manuscript().dataset.section).toBe(String(Number(id.slice(2)) - 1)), { timeout: 10_000 });
};
const caretTo = async (offset: number) => {
  await act(async () => {
    manuscript().beukText.select(offset, offset);
  });
};
async function exported(): Promise<string> {
  let blob: Blob | null = null;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    blob = b as Blob;
    return 'blob:test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await backupClicked(() => fireEvent.click(document.getElementById('btnLocalBackup')!));
  const out = JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec };
  vi.restoreAllMocks();
  const b = out.book;
  delete b.history;
  delete b.historyPool;
  return JSON.stringify(b);
}
const savedPlace = () => {
  const raw = localStorage.getItem(RESUME_KEY);
  const places = raw ? (JSON.parse(raw).places as Record<string, { sectionId: string; offset: number }>) : {};
  const ids = Object.keys(places);
  return ids.length ? { bookId: ids[0]!, ...places[ids[0]!]! } : null;
};
async function openAndStop(section: string, offset: number) {
  await openStudio(makeBook());
  await goTo(section);
  await caretTo(offset);
  await waitFor(() => expect(savedPlace()).toMatchObject({ sectionId: section, offset }), { timeout: 5_000 });
  const p = savedPlace()!;
  cleanup(); // the writer closes the tab
  return p;
}
async function reopen() {
  resetDeskComfort(); // a new page load: the module reads storage afresh
  mount();
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(manuscript().dataset.section).toBeTruthy(), { timeout: 10_000 });
}

describe('pick up where I left off, through the studio', () => {
  it('the place is restored: reopening lands in the chapter and at the caret offset the writer stopped at', async () => {
    const p = await openAndStop('ch2', 14);
    expect(p.sectionId).toBe('ch2');
    await reopen();
    expect(manuscript().dataset.section).toBe(idx('ch2'));
    await waitFor(() => expect(manuscript().beukText.read().start).toBe(14));
  });

  it('two books keep separate places', async () => {
    const p = await openAndStop('ch3', 9);
    // a second book's place is kept alongside, under its own id
    saveBookPlace('another-book', 'ch1', 2);
    expect(JSON.parse(localStorage.getItem(RESUME_KEY)!).places[p.bookId]).toEqual({ sectionId: 'ch3', offset: 9 });
    await reopen();
    expect(manuscript().dataset.section).toBe(idx('ch3'));
    expect(readSavedPlace('another-book')).toEqual({ sectionId: 'ch1', offset: 2 });
  });

  it('a section that is gone: the book opens as it does today (the first chapter), no crash', async () => {
    const p = await openAndStop('ch2', 14);
    localStorage.setItem(RESUME_KEY, JSON.stringify({ enabled: true, places: { [p.bookId]: { sectionId: 'removed-section', offset: 14 } } }));
    await reopen();
    expect(manuscript().dataset.section).toBe(idx('ch1'));
    expect(manuscript().beukText.read().start).toBe(0);
  });

  it('an offset past the end of the chapter puts the caret at the end', async () => {
    const p = await openAndStop('ch2', 14);
    localStorage.setItem(RESUME_KEY, JSON.stringify({ enabled: true, places: { [p.bookId]: { sectionId: 'ch2', offset: 99999 } } }));
    await reopen();
    expect(manuscript().dataset.section).toBe(idx('ch2'));
    const t = manuscript().beukText.read();
    await waitFor(() => expect(manuscript().beukText.read().start).toBe(t.text.length));
    expect(t.text).toBe('Chapter 2 opens here with some plain words for the caret to walk through.');
  });

  it('switch off: the book opens as today (first chapter) and no place is recorded while it is off', async () => {
    const p = await openAndStop('ch2', 14);
    const before = localStorage.getItem(RESUME_KEY);
    localStorage.setItem(RESUME_KEY, JSON.stringify({ enabled: false, places: { [p.bookId]: { sectionId: 'ch2', offset: 14 } } }));
    await reopen();
    expect(manuscript().dataset.section).toBe(idx('ch1'));
    await goTo('ch3');
    await caretTo(5);
    await new Promise((r) => setTimeout(r, 600));
    expect(JSON.parse(localStorage.getItem(RESUME_KEY)!).places[p.bookId]).toEqual({ sectionId: 'ch2', offset: 14 });
    expect(before).not.toBeNull();
  });
});

describe('the settings switches and the book', () => {
  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
  async function openSettings() {
    await act(async () => {
      fireEvent.click(document.getElementById('btnSettings2')!);
    });
    await waitFor(() => expect($('setTypewriterScroll')).not.toBeNull(), { timeout: 10_000 });
  }

  it('Project Settings shows both switches: typewriter off, pick-up-where-I-left-off on, with their labels', async () => {
    await openStudio(makeBook());
    await openSettings();
    expect($('setTypewriterScroll').checked).toBe(false);
    expect($('setResumePlace').checked).toBe(true);
    expect(document.getElementById('typewriterScrollRow')!.textContent).toContain('Typewriter scrolling');
    expect(document.getElementById('resumePlaceRow')!.textContent).toContain('Pick up where I left off');
  });

  it('turning typewriter on stores "on" and marks the page; turning pick-up off stores enabled:false; both reach the device only', async () => {
    await openStudio(makeBook());
    expect(manuscript().dataset.typewriter).toBeUndefined();
    await openSettings();
    await act(async () => {
      fireEvent.click($('setTypewriterScroll'));
    });
    expect(localStorage.getItem(TYPEWRITER_KEY)).toBe('on');
    expect(manuscript().dataset.typewriter).toBe('on');
    await act(async () => {
      fireEvent.click($('setResumePlace'));
    });
    expect(JSON.parse(localStorage.getItem(RESUME_KEY)!).enabled).toBe(false);
    expect($('setResumePlace').checked).toBe(false);
    await act(async () => {
      fireEvent.click($('setTypewriterScroll'));
    });
    expect(localStorage.getItem(TYPEWRITER_KEY)).toBeNull();
    expect(manuscript().dataset.typewriter).toBeUndefined();
  });

  it("the book's saved form is byte-for-byte the same after using both switches, moving the caret and changing chapter", async () => {
    await openStudio(makeBook());
    const before = await exported();
    expect(before).not.toContain('typewriter');
    expect(before).not.toContain('resumePlace');
    await openSettings();
    await act(async () => {
      fireEvent.click($('setTypewriterScroll'));
      fireEvent.click($('setResumePlace'));
      fireEvent.click($('setResumePlace'));
    });
    await goTo('ch3');
    await caretTo(11);
    await goTo('ch1');
    expect(savedPlace()).not.toBeNull(); // the device did learn something
    const after = await exported();
    expect(after).toBe(before);
    expect(after).not.toContain('beuk.typewriter');
    expect(after).not.toContain('beuk.resumePlace');
  });
});
