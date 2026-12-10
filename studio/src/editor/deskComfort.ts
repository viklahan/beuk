import { useSyncExternalStore } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { bookMeta } from '../book/store';
import { closureIfLoaded } from '../closure/index';
import { deskIsUntouchedSample, sampleRecord } from '../sample/sample';

/* BEUK:deskcomfort — two per-device writing-desk preferences kept only in localStorage, never in the book:
   C1. Typewriter scrolling (`beuk.typewriter.v1`, off by default): keeps the line being typed around 40% from the
       top of the active scroll container (normal desk `.center-body`, or `#manuscript` in Zen). Pauses when the
       writer scrolls by hand (wheel / touch / pointer) until the next keystroke; respects prefers-reduced-motion.
   C2. Pick up where I left off (`beuk.resumePlace.v1`, on by default): remembers the last chapter id and text caret
       offset per book id on this device so reopening lands right back where the writer stopped. Missing sections fall
       back cleanly, offsets past the end clamp to the end, and the untouched built-in sample book is never recorded. */

export const TYPEWRITER_KEY = 'beuk.typewriter.v1';
export const RESUME_KEY = 'beuk.resumePlace.v1';
export const TYPEWRITER_RATIO = 0.4;
const MAX_PLACES = 100;

export type SavedPlace = { sectionId: string; offset: number };
type ResumeStore = { enabled: boolean; places: Record<string, SavedPlace> };

/* ---- C1: Typewriter scrolling preference ---- */

let twCurrent: boolean | null = null;
const twSubs = new Set<() => void>();
const fireTw = () => twSubs.forEach((fn) => fn());

function readTwRaw(): boolean {
  try {
    return globalThis.localStorage?.getItem(TYPEWRITER_KEY) === 'on';
  } catch {
    return false;
  }
}

export function typewriterEnabled(): boolean {
  if (twCurrent === null) twCurrent = readTwRaw();
  return twCurrent;
}

export function setTypewriterEnabled(on: boolean): void {
  const next = !!on;
  twCurrent = next;
  try {
    if (next) globalThis.localStorage?.setItem(TYPEWRITER_KEY, 'on');
    else globalThis.localStorage?.removeItem(TYPEWRITER_KEY);
  } catch {
    /* storage unavailable: keep for this session */
  }
  fireTw();
}

export function useTypewriter(): boolean {
  return useSyncExternalStore(
    (fn) => {
      twSubs.add(fn);
      return () => twSubs.delete(fn);
    },
    typewriterEnabled,
    typewriterEnabled,
  );
}

/** Find the scroll container that owns the editor in both normal desk (.center-body) and Zen (#manuscript). */
export function findEditorScroller(host: HTMLElement | null): HTMLElement | null {
  if (!host) return null;
  if (typeof document !== 'undefined' && document.body?.classList.contains('zen')) return host;
  let cur: HTMLElement | null = host.parentElement;
  while (cur) {
    if (cur.classList.contains('center-body')) return cur;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const ov = window.getComputedStyle(cur).overflowY;
      if ((ov === 'auto' || ov === 'scroll') && cur.scrollHeight > cur.clientHeight) return cur;
    }
    cur = cur.parentElement;
  }
  return host.closest<HTMLElement>('.center-body') ?? host;
}

/** Scroll the container so the caret sits comfortably near ~40% from the top. */
export function scrollCaretTypewriter(editor: Editor, host: HTMLElement, opts?: { scroller?: HTMLElement | null }): boolean {
  if (editor.isDestroyed) return false;
  const scroller = opts?.scroller ?? findEditorScroller(host);
  if (!scroller) return false;
  const vh = scroller.clientHeight;
  if (!vh || vh <= 0) return false;
  let coords: { top: number; bottom: number };
  try {
    coords = editor.view.coordsAtPos(editor.state.selection.head);
  } catch {
    return false;
  }
  const rect = scroller.getBoundingClientRect();
  const targetY = rect.top + vh * TYPEWRITER_RATIO;
  const delta = coords.top - targetY;
  if (Math.abs(delta) < 2) return false;
  const maxScroll = Math.max(0, scroller.scrollHeight - vh);
  const nextTop = Math.max(0, Math.min(maxScroll > 0 ? maxScroll : Infinity, scroller.scrollTop + delta));
  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ top: nextTop, behavior: reduced ? 'auto' : 'smooth' });
  } else {
    scroller.scrollTop = nextTop;
  }
  return true;
}

/** Attach typewriter scrolling to a live Tiptap editor instance. */
export function attachTypewriterScroll(editor: Editor, host: HTMLElement): () => void {
  let paused = false;
  let kbdMove = false;
  let rafId = 0;

  const scroller = () => findEditorScroller(host);
  const pause = () => {
    paused = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
  const schedule = () => {
    if (!typewriterEnabled() || paused || editor.isDestroyed) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!typewriterEnabled() || paused || editor.isDestroyed) return;
      scrollCaretTypewriter(editor, host);
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if (!['Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    }
    paused = false;
    kbdMove = true;
    schedule();
  };
  const onUpdate = () => {
    if (!typewriterEnabled() || paused) return;
    schedule();
  };
  const onSelection = () => {
    if (!kbdMove) return;
    kbdMove = false;
    schedule();
  };

  const dom = editor.view.dom;
  dom.addEventListener('keydown', onKeyDown);
  editor.on('update', onUpdate);
  editor.on('selectionUpdate', onSelection);

  const attached = new Set<HTMLElement>();
  const bindScrollTargets = () => {
    const targets = [host, scroller()].filter((x): x is HTMLElement => !!x);
    for (const el of targets) {
      if (attached.has(el)) continue;
      attached.add(el);
      el.addEventListener('wheel', pause, { passive: true });
      el.addEventListener('touchstart', pause, { passive: true });
      el.addEventListener('pointerdown', pause, { passive: true });
    }
  };
  bindScrollTargets();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    dom.removeEventListener('keydown', onKeyDown);
    editor.off('update', onUpdate);
    editor.off('selectionUpdate', onSelection);
    for (const el of attached) {
      el.removeEventListener('wheel', pause);
      el.removeEventListener('touchstart', pause);
      el.removeEventListener('pointerdown', pause);
    }
    attached.clear();
  };
}

/* ---- C2: Pick up where I left off preference & per-book places ---- */

let resumeCache: ResumeStore | null = null;
const resumeSubs = new Set<() => void>();
const fireResume = () => resumeSubs.forEach((fn) => fn());

function readResumeStore(): ResumeStore {
  if (resumeCache) return resumeCache;
  const fallback: ResumeStore = { enabled: true, places: {} };
  try {
    const raw = globalThis.localStorage?.getItem(RESUME_KEY);
    if (!raw) {
      resumeCache = fallback;
      return resumeCache;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      resumeCache = fallback;
      return resumeCache;
    }
    const rec = parsed as Record<string, unknown>;
    const enabled = rec.enabled !== false;
    const places: Record<string, SavedPlace> = {};
    if (rec.places && typeof rec.places === 'object' && !Array.isArray(rec.places)) {
      for (const [bookId, v] of Object.entries(rec.places as Record<string, unknown>)) {
        if (!bookId || !v || typeof v !== 'object' || Array.isArray(v)) continue;
        const p = v as Record<string, unknown>;
        if (typeof p.sectionId !== 'string' || !p.sectionId) continue;
        const offset = typeof p.offset === 'number' && Number.isFinite(p.offset) && p.offset >= 0 ? Math.floor(p.offset) : 0;
        places[bookId] = { sectionId: p.sectionId, offset };
      }
    }
    resumeCache = { enabled, places };
    return resumeCache;
  } catch {
    resumeCache = fallback;
    return resumeCache;
  }
}

function writeResumeStore(store: ResumeStore): void {
  resumeCache = store;
  try {
    globalThis.localStorage?.setItem(RESUME_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable */
  }
}

export function resumeEnabled(): boolean {
  return readResumeStore().enabled;
}

export function setResumeEnabled(on: boolean): void {
  const cur = readResumeStore();
  const next: ResumeStore = { enabled: !!on, places: { ...cur.places } };
  writeResumeStore(next);
  fireResume();
}

export function useResumeEnabled(): boolean {
  return useSyncExternalStore(
    (fn) => {
      resumeSubs.add(fn);
      return () => resumeSubs.delete(fn);
    },
    resumeEnabled,
    resumeEnabled,
  );
}

/** Stable book key for localStorage resume records (book meta.bookId, falling back to device store id). */
export function bookResumeId(ydoc: Y.Doc | null, fallbackId?: string): string | null {
  if (!ydoc) return fallbackId || null;
  const meta = bookMeta(ydoc);
  const id = typeof meta.bookId === 'string' && meta.bookId.trim() ? meta.bookId.trim() : fallbackId || '';
  return id || null;
}

/** True when `ydoc` is the built-in sample book and has not yet been edited by the writer. */
export function isUntouchedSample(ydoc: Y.Doc | null): boolean {
  if (!ydoc) return false;
  if (!sampleRecord(ydoc)) return false;
  const c = closureIfLoaded();
  if (!c) return true; // sample record is present and closure not ready yet: fail safe and do not record
  return deskIsUntouchedSample(c, ydoc);
}

export function readSavedPlace(bookId: string | null): SavedPlace | null {
  if (!bookId) return null;
  const store = readResumeStore();
  if (!store.enabled) return null;
  const p = store.places[bookId];
  return p ? { ...p } : null;
}

export function saveBookPlace(bookId: string | null, sectionId: string | null, offset: number, ydoc?: Y.Doc | null): boolean {
  if (!bookId || !sectionId) return false;
  const store = readResumeStore();
  if (!store.enabled) return false;
  if (ydoc && isUntouchedSample(ydoc)) return false;
  const safeOffset = Number.isFinite(offset) && offset >= 0 ? Math.floor(offset) : 0;
  const prev = store.places[bookId];
  if (prev && prev.sectionId === sectionId && prev.offset === safeOffset) return false;
  const places: Record<string, SavedPlace> = { ...store.places };
  delete places[bookId];
  places[bookId] = { sectionId, offset: safeOffset };
  // Keep newest MAX_PLACES entries
  const keys = Object.keys(places);
  if (keys.length > MAX_PLACES) {
    for (const old of keys.slice(0, keys.length - MAX_PLACES)) delete places[old];
  }
  writeResumeStore({ enabled: store.enabled, places });
  return true;
}

/* ---- Pending caret restoration handoff (BookProvider -> ChapterEditor) ---- */

let pendingResume: { bookId: string; sectionId: string; offset: number } | null = null;

export function setPendingResume(bookId: string, sectionId: string, offset: number): void {
  pendingResume = { bookId, sectionId, offset: Math.max(0, Math.floor(offset)) };
}

export function takePendingResume(bookId: string | null, sectionId: string | null): number | null {
  if (!pendingResume || !bookId || !sectionId) return null;
  if (pendingResume.bookId !== bookId || pendingResume.sectionId !== sectionId) return null;
  const off = pendingResume.offset;
  pendingResume = null;
  return off;
}

/** Storage sync across tabs for both preferences. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === TYPEWRITER_KEY || e.key === null) {
      const next = readTwRaw();
      if (next !== twCurrent) {
        twCurrent = next;
        fireTw();
      }
    }
    if (e.key === RESUME_KEY || e.key === null) {
      resumeCache = null;
      fireResume();
    }
  });
}

/** Tests: forget cached values so storage is read afresh. */
export function resetDeskComfort(): void {
  twCurrent = null;
  resumeCache = null;
  pendingResume = null;
  fireTw();
  fireResume();
}
