/*
 * The book viewer (Export → "See the whole book first"): the prototype V accepted on 2026-11-28
 * (book-viewer-proto/index.html, "It has to be like this or better"), ported. Its layout, its closed-cover opening,
 * its corner fold with its light, the corner peek, its timings, the scrubber with chapter and part ticks and its
 * bubble, the contents panel, full screen, the Print ⇄ E-book switch, the 6-inch e-reader and its slide, controls that
 * fade after 2.4 s, Paper and Candlelight: all the prototype's, step for step (the function names are its own).
 *
 * The one intended difference: the prototype drew pictures of pages on a canvas; here every page is the live page
 * 1.0's Print Interior View builds (pivPageEl), real text, folded by leaf.ts (clip-path and transform, nothing laid out
 * while a page moves: the 60 fps gate, tools/book-viewer-gate). The canvas's per-page paint (the paper tone, the gutter
 * shade, the endpaper) is a "sheet" around each live page.
 *
 * Coordinates: the spread is laid out in 1.0's own page px (the leaf root, 2 × pageW by pageH) and fitted with one
 * scale() on its wrapper; the case, the page edges and the cover are placed in the stage's px, as the prototype placed
 * them. The stage runs left to right (physical; right-to-left turning is not in this version).
 */
import { constrainToSpine, cornerOf as foldCorner, foldFrame, mirrorPt } from './fold';
import { ebookFrame, ebookPageAt, ebookPageCount, ebookSectionAt, ebookText } from './ebookLayout';
import { createLeafStage } from './leaf';
import {
  clamp, COVER_MS, CONTROLS_FADE_MS, CURL, DRAG_START_PX, EBOOK_EASE, EBOOK_SLIDE_MS, easeInOut, easeOut, ebookDragTurn, ebookTap, lerp, PEEK_LEAVE_MS, PEEK_MS, peekK,
  REDUCED_FADE_MS, releaseCompletes, releaseMs, releaseVelocity, SHADOW, turnLift, turnMs, viewerKey, type Sample,
} from './timing';
import type { EbookPlace, PrintPlace } from './place';
import { progressElement } from '../shell/progress';
import type { Box, Dir, Pt, ViewMode } from './types';

/* ---------------- what the viewer is given ---------------- */
export type PrintPage = { n: number; blank: boolean; sectionId: string; title: string; chapter: string; kind: string; type: string };
export type PrintBook = {
  /** 1.0's page size in its own px (trim, plus bleed when bleed is on) */
  pageW: number; pageH: number;
  pages: PrintPage[];
  /** the live page for pages[i], built by 1.0 (pivPageEl) on the side it is drawn on */
  pageEl: (i: number, side: 'left' | 'right') => HTMLElement;
  /** BEUK:typeset — where the pages may differ from the PDF's, in the writer's words; none: they are the PDF's */
  note?: string;
};
export type EbookSection = { id: string; title: string; kind: string; type: string; body: DocumentFragment };
/** `dir` is the book's own direction (1.0's standalone page sets it on its <html>); it goes on each section, never on
 *  the multicol flow, whose columns (the pages) always run left to right. */
export type EbookBook = { sections: EbookSection[]; css: string; lang: string; dir?: 'ltr' | 'rtl' };
/** `ebookLater` / `printLater` build that half the first time it is wanted, when it is not given at once. */
export type ViewerBook = { title: string; author: string; trimLabel: string; cover: string | null; print: PrintBook | null; ebook: EbookBook | null; ebookLater?: () => EbookBook | null; printLater?: () => PrintLater | Promise<PrintLater> };
type PrintLater = { book: PrintBook; trimLabel: string } | null;
export type ViewerEnv = {
  t: (key: string, params?: Record<string, unknown>) => string;
  /** the studio's own Paper / Candlelight switch */
  toggleTheme: () => void;
  close: () => void;
  reduced?: () => boolean;
  /** where the reader left this book (src/viewer/place.ts); none: the first time, on the closed cover */
  place?: { print?: PrintPlace | null; ebook?: EbookPlace | null };
  /** where the reader now is, each time it settles (written by the host, never into the book) */
  remember?: (mode: ViewMode, place: PrintPlace | EbookPlace) => void;
};
export type BookViewerHandle = { destroy(): void; mode(): ViewMode; setMode(m: ViewMode): void; state(): Record<string, unknown> };

const SVG = {
  toc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  theme: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
};

const px = (v: number) => (Math.round(v * 100) / 100 || 0) + 'px';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.appendChild(e);
  return e;
}
/** Place an element by translate, sized (the stage never positions with left/top offsets). */
function place(e: HTMLElement, x: number, y: number, w?: number, h?: number) {
  e.style.setProperty('translate', px(x) + ' ' + px(y));
  if (w !== undefined) e.style.setProperty('width', px(w));
  if (h !== undefined) e.style.setProperty('height', px(h));
}
const button = (cls: string, parent: HTMLElement, label: string, html: string, title?: string) => {
  const b = el('button', cls, parent);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  if (title) b.title = title;
  b.innerHTML = html;
  return b;
};

/** The case colour: the cover art's spine-side edge average (1.0's hcTone: the left 3 px columns of a 24 × 36 draw),
 *  darkened × 0.82 (the prototype's). Null when there is no art or no canvas. */
function coverTone(img: HTMLImageElement): string | null {
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 36;
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, 24, 36);
    const d = g.getImageData(0, 0, 3, 36).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]!; gg += d[i + 1]!; b += d[i + 2]!; n++; }
    if (!n) return null;
    const k = 0.82 / n;
    return 'rgb(' + Math.round(r * k) + ', ' + Math.round(gg * k) + ', ' + Math.round(b * k) + ')';
  } catch {
    return null;
  }
}

export function createBookViewer(host: HTMLElement, B: ViewerBook, env: ViewerEnv): BookViewerHandle {
  const { t } = env;
  const reduced = () => (env.reduced ? env.reduced() : typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  /* one animation frame, cancelled with the viewer (review M4) */
  const frameIds = new Set<number>();
  const frameOnce = (fn: () => void) => {
    const id = requestAnimationFrame(() => { frameIds.delete(id); fn(); });
    frameIds.add(id);
  };
  const off: (() => void)[] = [];
  const on = <T extends EventTarget>(target: T, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions | boolean) => {
    target.addEventListener(type, fn as unknown as EventListener, opts);
    off.push(() => target.removeEventListener(type, fn as unknown as EventListener, opts));
  };

  /* ================= the markup (the prototype's) ================= */
  const root = el('div', 'bv-viewer', host);
  root.dir = 'ltr';
  root.tabIndex = -1;
  const stageEl = el('div', 'bv-stage', root);
  const printView = el('div', 'bv-view bv-printview', stageEl);
  const bookWrap = el('div', 'bv-bookwrap', printView);
  const caseEl = el('div', 'bv-case', bookWrap);
  const stackL = el('div', 'bv-stack', bookWrap), stackR = el('div', 'bv-stack', bookWrap);
  const pagesEl = el('div', 'bv-pages', bookWrap);
  pagesEl.setAttribute('role', 'region');
  pagesEl.setAttribute('aria-label', t('bv.pagesAria'));
  const spreadWrap = el('div', 'bv-spread', pagesEl);
  const leafRoot = el('div', 'bv-leafroot', spreadWrap);
  const slotL = el('div', 'bv-slot', leafRoot), slotR = el('div', 'bv-slot', leafRoot);
  const warm = el('div', 'bv-warm', pagesEl);
  warm.setAttribute('aria-hidden', 'true');
  warm.setAttribute('inert', ''); /* pages built ahead, out of sight: never in the tab order */
  const coverStage = el('div', 'bv-coverstage', bookWrap);
  const closedShadow = el('div', 'bv-closedshadow', coverStage);
  const cover = el('div', 'bv-cover', coverStage);
  cover.tabIndex = 0;
  cover.setAttribute('role', 'button');
  cover.setAttribute('aria-label', t('bv.openBook'));
  /* no hover tip (the studio's tips show a control's name): the pointer usually rests over the cover as the viewer
     opens, and the hint under the book already says how to open it (the prototype showed none) */
  cover.setAttribute('data-tip-text', '');
  const cvFront = el('div', 'bv-face bv-cv-front', cover);
  let coverImg: HTMLImageElement | null = null;
  if (B.cover) {
    coverImg = el('img', '', cvFront);
    coverImg.alt = '';
    coverImg.draggable = false;
    coverImg.src = B.cover;
  } else {
    const typo = el('div', 'bv-cv-typo', cvFront);
    el('div', 'bv-cv-title', typo).textContent = B.title;
    el('div', 'bv-cv-author', typo).textContent = B.author;
  }
  el('div', 'bv-cv-spine', cvFront);
  el('div', 'bv-cv-hinge', cvFront);
  el('div', 'bv-cv-sheen', cvFront);
  const cvBack = el('div', 'bv-face bv-cv-back', cover);
  const cvEndpaper = el('div', 'bv-cv-endpaper', cvBack);

  const ebookView = el('div', 'bv-view bv-ebookview off', stageEl);
  ebookView.setAttribute('inert', '');
  const reader = el('div', 'bv-reader', ebookView);
  const screen = el('div', 'bv-screen', reader);
  screen.setAttribute('role', 'region');
  screen.setAttribute('aria-label', t('bv.reader'));
  const ebPort = el('div', 'bv-ebport', screen);
  const flow = el('div', 'bv-ebflow', ebPort);
  const ebHead = el('div', 'bv-ebhead', screen);
  const ebFoot = el('div', 'bv-ebfoot', screen);
  const ebChap = el('span', '', ebFoot), ebPos = el('span', '', ebFoot);
  const ebWait = el('div', 'bv-ebwait', screen);
  ebWait.textContent = t('bv.setting');
  // BEUK:progressbar — the Beuk progress bar under the words while the pages are set: indeterminate (the setting is one
  // measuring pass with no count to show), the boat bobbing, the words carrying the meaning
  ebWait.appendChild(progressElement(t('bv.setting')));

  const top = el('header', 'bv-chrome bv-top', root);
  const brand = el('div', 'bv-brand', top);
  el('span', 'bv-word', brand).textContent = 'beuk';
  const bookName = el('span', 'bv-bookname', brand);
  bookName.id = 'bvBookName';
  const seg = el('div', 'bv-seg', top);
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', t('bv.view'));
  const mPrint = el('button', '', seg), mEbook = el('button', '', seg);
  mPrint.type = mEbook.type = 'button';
  mPrint.textContent = t('bv.print');
  mPrint.title = t('bv.printTip');
  mEbook.textContent = t('bv.ebook');
  mEbook.title = t('bv.ebookTip');
  const tools = el('div', 'bv-tools', top);
  const fontDown = button('bv-ib bv-txt', tools, t('bv.smaller'), 'A&minus;', t('bv.smaller'));
  const fontUp = button('bv-ib bv-txt', tools, t('bv.larger'), 'A+', t('bv.larger'));
  const bToc = button('bv-ib', tools, t('bv.contents'), SVG.toc, t('bv.contentsTip'));
  const bTheme = button('bv-ib', tools, t('bv.theme'), SVG.theme, t('bv.theme'));
  const bFull = button('bv-ib', tools, t('bv.full'), SVG.full, t('bv.full'));
  const bClose = button('bv-ib', tools, t('exp.close'), SVG.close, t('exp.close'));
  bClose.id = 'btnBookViewerClose';

  const bottom = el('footer', 'bv-chrome bv-bottom', root);
  const bPrev = button('bv-ib', bottom, t('bv.prev'), SVG.prev);
  const scrubWrap = el('div', 'bv-scrubwrap', bottom);
  const meta = el('div', 'bv-scrubmeta', scrubWrap);
  const whereEl = el('span', 'bv-where', meta), posEl = el('span', 'bv-pos', meta);
  const scrub = el('div', 'bv-scrub', scrubWrap);
  scrub.setAttribute('role', 'slider');
  scrub.tabIndex = 0;
  scrub.setAttribute('aria-label', t('bv.position'));
  scrub.setAttribute('aria-valuemin', '0');
  scrub.setAttribute('aria-valuemax', '100');
  el('div', 'bv-rail', scrub);
  const scrubFill = el('div', 'bv-fill', scrub);
  const ticks = el('div', 'bv-ticks', scrub);
  const thumb = el('div', 'bv-thumb', scrub);
  const bubble = el('div', 'bv-bubble', scrub);
  bubble.hidden = true;
  const bNext = button('bv-ib', bottom, t('bv.next'), SVG.next);

  const toc = el('nav', 'bv-panel bv-toc', root);
  toc.hidden = true;
  toc.setAttribute('aria-label', t('bv.contents'));
  el('h2', '', toc).textContent = t('bv.contents');
  const tocList = el('ol', '', toc);
  const hintEl = el('div', 'bv-hint', root);
  const live = el('div', 'bv-sr', root);
  live.setAttribute('aria-live', 'polite');

  /* ================= the print book ================= */
  /* the print half: given, or built the first time print is wanted (B.printLater: a viewer opened as an e-book does not
     wait for the print model) */
  let PB: PrintBook | null = null;
  const hasP = !!B.print || !!B.printLater;
  let pages: PrintPage[] = [];
  let P = 0;
  let SPREADS = 0;
  const spreadPages = (s: number) => ({ lhs: s >= 1 && 2 * s <= P ? 2 * s - 1 : -1, rhs: 2 * s + 1 <= P ? 2 * s : -1 });
  const spreadOf = (n: number) => Math.floor(n / 2);
  /* sections as they fall in print: first page (folio), last page */
  type PSec = { id: string; title: string; kind: string; type: string; n: number; end: number };
  const printSecs: PSec[] = [];
  const chapterOf = (i: number): string => {
    if (i < 0) return '';
    const pg = pages[i]!;
    if (pg.chapter) return pg.chapter;
    if (pg.title) return pg.title;
    for (let k = i - 1; k >= 0; k--) if (pages[k]!.title) return pages[k]!.title;
    return '';
  };

  /* the layout, in the stage's px (L.*) and 1.0's page px (the leaf root) */
  let NW = 576, NH = 864;
  const lhsBox: Box = { x: 0, y: 0, w: NW, h: NH }, rhsBox: Box = { x: NW, y: 0, w: NW, h: NH };
  const spine = { x: NW, top: 0, bottom: NH };
  const L = { pw: 0, ph: 0, sq: 0, stack: 0, spineX: 0, top: 0, s: 1, vw: 0, vh: 0, ox: 0, oy: 0, rect: { x: 0, y: 0 } };
  let cur = 0;
  /* opening: the cover is swinging open (moving, not yet open): a layout meanwhile places the book where it is going */
  const book = { open: false, moving: false, opening: false };
  type Anim = { t0: number; dur: number; ease: (x: number) => number; path: (e: number) => Pt; done: () => void };
  type Turn = { active: boolean; dir: Dir; from: number; to: number; G: Pt; P: Pt; base?: Pt; peek: boolean; drag: boolean; queue: Dir | null; corner?: 'top' | 'bottom'; leaving?: boolean; anim?: Anim | null; begun?: boolean };
  let T: Turn = { active: false } as Turn;
  let F: { t0: number; dur: number; layer: HTMLElement } | null = null;
  const stage = createLeafStage(leafRoot, { curl: CURL, shadow: SHADOW });
  /** The print half's pages, sections and page size, taken in (at boot, or on the first switch to print). */
  function adoptPrint(pb: PrintBook) {
    PB = pb;
    pages = pb.pages;
    P = pages.length;
    SPREADS = P ? Math.ceil((P + 1) / 2) : 0;
    printSecs.length = 0;
    for (const p of pages) {
      if (!p.sectionId) continue;
      const last = printSecs[printSecs.length - 1];
      if (last && last.id === p.sectionId) { last.end = p.n; continue; }
      printSecs.push({ id: p.sectionId, title: p.title, kind: p.kind, type: p.type, n: p.n, end: p.n });
    }
    NW = pb.pageW;
    NH = pb.pageH;
    Object.assign(lhsBox, { x: 0, y: 0, w: NW, h: NH });
    Object.assign(rhsBox, { x: NW, y: 0, w: NW, h: NH });
    Object.assign(spine, { x: NW, top: 0, bottom: NH });
    leafRoot.style.setProperty('width', px(2 * NW));
    leafRoot.style.setProperty('height', px(NH));
    place(slotL, 0, 0, NW, NH);
    place(slotR, NW, 0, NW, NH);
  }
  /* the print half being made (it may wait for the book's faces and the across bake: re-review 2) */
  let printComing: Promise<void> | null = null;
  const nameBook = (trimLabel: string, note?: string) => {
    bookName.textContent = [byline(), trimLabel, note].filter(Boolean).join(' · ');
    bookName.title = note ?? '';
    if (note) later(() => hint(note, 9000), 6500); // (after the words on how to open the book)
  };
  const adoptLater = (got: PrintLater) => {
    if (!got || destroyed) return;
    adoptPrint(got.book);
    layoutPrint();
    mount(cur);
    nameBook(got.trimLabel, got.book.note);
  };
  /** The print half, when it is here; else it is asked for (once) and null is returned meanwhile. */
  const needP = (): PrintBook | null => {
    if (!PB && B.printLater && !printComing) {
      const make = B.printLater;
      B.printLater = undefined;
      /* Agora 0B: null when the export refused (a chapter on its way in this tab): asked for again at the next switch */
      const kept = (g: PrintLater) => {
        if (!g) B.printLater = make;
        adoptLater(g);
      };
      const got = make();
      if (got && typeof (got as Promise<PrintLater>).then === 'function') {
        printComing = (got as Promise<PrintLater>).then(kept, () => undefined).finally(() => { printComing = null; });
      } else kept(got as PrintLater);
    }
    return PB;
  };
  if (B.print) adoptPrint(B.print);

  function layoutPrint() {
    const vw = root.clientWidth, vh = root.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const TOP = 64, BOTTOM = 114;
    const availW = Math.max(200, vw - 40), availH = Math.max(200, vh - TOP - BOTTOM);
    const tw = NW / 96, th = NH / 96;
    const sqIn = 0.125, stackIn = 0.125;
    const caseWin = 2 * tw + 2 * (sqIn + stackIn), caseHin = th + 2 * sqIn;
    const ppi = Math.min(availW / caseWin, availH / caseHin);
    L.pw = Math.round(tw * ppi * dpr) / dpr;
    L.ph = Math.round(th * ppi * dpr) / dpr;
    L.sq = sqIn * ppi;
    L.stack = stackIn * ppi;
    L.spineX = Math.round((vw / 2) * dpr) / dpr;
    L.top = Math.round((TOP + availH / 2 - L.ph / 2) * dpr) / dpr;
    L.s = L.pw / NW;
    L.vw = vw;
    L.vh = vh;
    spreadWrap.style.setProperty('transform', 'translate(' + px(L.spineX - L.pw) + ', ' + px(L.top) + ') scale(' + (Math.round(L.s * 100000) / 100000) + ')');
    place(caseEl, L.spineX - L.pw - L.stack - L.sq, L.top - L.sq, 2 * L.pw + 2 * (L.stack + L.sq), L.ph + 2 * L.sq);
    for (const e of [cover, closedShadow]) place(e, L.spineX, L.top - L.sq, L.pw + L.sq, L.ph + 2 * L.sq);
    coverStage.style.setProperty('perspective-origin', px(L.spineX) + ' ' + px(L.top + L.ph / 2));
    /* the back face is mirrored twice (the cover's −180deg and its own 180deg), so its local x runs from the left
       fore-edge: the endpaper sits L.sq in, and lands exactly on the left page when the cover is open */
    place(cvEndpaper, L.sq, L.sq, L.pw, L.ph);
    placeStacks();
    bookWrap.style.setProperty('transition', 'none');
    bookWrap.style.setProperty('transform', book.open || book.opening ? 'none' : 'translateX(' + px(-(L.pw + L.sq) / 2) + ')');
    void bookWrap.offsetWidth;
    bookWrap.style.removeProperty('transition');
    const r = root.getBoundingClientRect();
    L.rect = { x: r.left, y: r.top };
  }
  function placeStacks() {
    const frac = SPREADS > 1 ? cur / (SPREADS - 1) : 0;
    const wl = L.stack * (0.15 + 0.85 * frac), wr = L.stack * (0.15 + 0.85 * (1 - frac));
    place(stackL, L.spineX - L.pw - wl, L.top + 3, wl, L.ph - 6);
    place(stackR, L.spineX + L.pw, L.top + 3, wr, L.ph - 6);
    const show = book.open ? '1' : '0';
    stackL.style.setProperty('opacity', show);
    stackR.style.setProperty('opacity', show);
    caseEl.style.setProperty('opacity', show);
    slotL.style.setProperty('opacity', book.open || book.moving ? '1' : '0');
  }
  /* client px → the leaf root's px */
  const toBook = (x: number, y: number): Pt => ({ x: (x - L.rect.x - (L.spineX - L.pw)) / L.s, y: (y - L.rect.y - L.top) / L.s });

  /* ---- the pages: each live page in a sheet (the canvas's paint: tone, gutter; an endpaper where there is none) ---- */
  const sheets = new Map<string, HTMLElement>(); /* "i:side" -> sheet */
  function sheet(i: number, side: 'left' | 'right'): HTMLElement {
    const key = i + ':' + side;
    let s = sheets.get(key);
    if (s) return s;
    s = el('div', 'bv-sheet bv-sheet-' + (side === 'left' ? 'lhs' : 'rhs'));
    s.style.setProperty('width', px(NW));
    s.style.setProperty('height', px(NH));
    if (i < 0 || !PB) el('div', 'bv-endpaper', s);
    else {
      s.appendChild(PB.pageEl(i, side));
      el('div', 'bv-tone', s);
      el('div', 'bv-gutter', s);
    }
    sheets.set(key, s);
    return s;
  }
  const sheetsOf = (sp: number) => { const p = spreadPages(sp); return { lhs: sheet(p.lhs, 'left'), rhs: sheet(p.rhs, 'right') }; };
  /* the destination's pages built and laid out ahead (current spread ±2 built, released beyond ±4) */
  function ensureSpread(sp: number) {
    if (sp < 0 || sp >= SPREADS) return;
    const s = sheetsOf(sp);
    for (const e of [s.lhs, s.rhs]) {
      if (e.isConnected) continue;
      warm.appendChild(e);
      /* laid out now, in this (idle) task, and its pictures decoded ahead: measured 2026-11-29 on a long book with
         pictures, a page inserted ahead was otherwise laid out, and its pictures decoded, in the frames of the next turn */
      void e.offsetHeight;
      decodeAhead(e);
    }
  }
  function keepNear(c: number) {
    const keep = new Set<string>();
    for (let d = -4; d <= 4; d++) {
      const p = spreadPages(c + d);
      if (c + d < 0 || c + d >= SPREADS) continue;
      keep.add(p.lhs + ':left');
      keep.add(p.rhs + ':right');
    }
    if (T.active) for (const sp of [T.from, T.to]) { const p = spreadPages(sp); keep.add(p.lhs + ':left'); keep.add(p.rhs + ':right'); }
    for (const [k, s] of sheets) if (!keep.has(k)) { s.remove(); sheets.delete(k); }
  }
  let warmJob = 0;
  function warmAround(c: number) {
    keepNear(c);
    const order = [c + 1, c - 1, c + 2, c - 2];
    let k = 0;
    const job = ++warmJob;
    const step = () => {
      if (job !== warmJob || k >= order.length) return;
      if (busy()) { later(step, 120); return; }
      ensureSpread(order[k++]!);
      later(step, 30);
    };
    later(step, 60);
  }
  function mount(sp: number) {
    const s = sheetsOf(sp);
    if (slotL.firstChild !== s.lhs || slotL.childNodes.length !== 1) slotL.replaceChildren(s.lhs);
    if (slotR.firstChild !== s.rhs || slotR.childNodes.length !== 1) slotR.replaceChildren(s.rhs);
  }

  /** Ask the browser to decode the pictures in `box` now (img elements, and the data: pictures of inline
   *  background images, the backdrops), off the motion's frames. */
  function decodeAhead(box: Element) {
    const srcs = new Set<string>();
    for (const im of box.querySelectorAll('img')) if (im.src) srcs.add(im.src);
    for (const x of box.querySelectorAll<HTMLElement>('[style*="url("]')) {
      const v = x.getAttribute('style') || '';
      const a = v.indexOf('url(');
      if (a < 0) continue;
      const b = v.indexOf(')', a);
      const u = v.slice(a + 4, b < 0 ? undefined : b).trim().replace(/^['"]|['"]$/g, '');
      if (u.startsWith('data:image/')) srcs.add(u);
    }
    for (const u of srcs) {
      if (decoded.has(u)) continue;
      decoded.add(u);
      if (typeof Image !== 'function') continue;
      const im = new Image();
      im.src = u;
      if (typeof im.decode === 'function') void im.decode().catch(() => undefined);
    }
  }
  const decoded = new Set<string>();

  /* ---- the frame loop: runs only while something moves ---- */
  let raf = 0;
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function drawTurn() {
    if (!T.active || !T.begun) return;
    const box = T.dir > 0 ? rhsBox : lhsBox;
    stage.draw(foldFrame(box, T.G, T.P, CURL));
  }
  /* the motion's clock is performance.now(), where every animation's t0 was taken (a browser's frame timestamp is
     the same clock; a test DOM's need not be) */
  function frame() {
    raf = 0;
    const now = performance.now();
    let more = false;
    if (T.active && T.anim) {
      const an = T.anim, tt = clamp((now - an.t0) / an.dur, 0, 1);
      T.P = constrainToSpine(an.path(an.ease(tt)), T.G, spine);
      if (tt >= 1) { T.anim = null; drawTurn(); an.done(); return; }
      more = true;
    }
    if (F) {
      const e = clamp((now - F.t0) / F.dur, 0, 1);
      F.layer.style.setProperty('opacity', String(Math.round(easeInOut(e) * 1000) / 1000));
      if (e >= 1) { F.layer.remove(); F = null; mount(cur); } else more = true;
    }
    if (T.active && T.drag) more = false;
    drawTurn();
    if (more) kick();
  }

  /* ---- turning ---- */
  const cornerOf = (dir: Dir, which: 'top' | 'bottom'): Pt => (dir > 0 ? foldCorner(rhsBox, 'rhs', which) : foldCorner(lhsBox, 'lhs', which));
  const mirror = (G: Pt) => mirrorPt(G, spine.x);
  /** The leaf for a turn from `cur` towards `to` in `dir`: the front page, the destination beneath it, the leaf's back. */
  function beginLeaf(dir: Dir, to: number) {
    const s = sheetsOf(to);
    stage.begin({ box: dir > 0 ? rhsBox : lhsBox, front: dir > 0 ? slotR : slotL, under: dir > 0 ? s.rhs : s.lhs, back: dir > 0 ? s.lhs : s.rhs });
    T.begun = true;
  }
  function endLeaf() {
    if (T.begun) stage.end();
    T.begun = false;
  }
  function finishTurn() {
    const q = T.queue;
    const to = T.to;
    endLeaf();
    cur = to;
    T = { active: false } as Turn;
    mount(cur);
    placeStacks();
    warmAround(cur);
    syncChrome();
    if (q) turn(q, { fast: true });
  }
  function cancelTurn() {
    endLeaf();
    T = { active: false } as Turn;
    mount(cur);
  }
  function turn(dir: Dir, opt: { fast?: boolean; corner?: 'top' | 'bottom' } = {}) {
    if (ui.mode !== 'print' || !SPREADS) return;
    if (book.moving) return;
    if (!book.open) { if (dir > 0) openBook(); return; }
    if (T.active && T.drag) return;
    if (T.active && !T.peek) { T.queue = dir; return; } /* one queued turn: holding a key riffles */
    if (F) return;
    const target = cur + dir;
    if (target < 0) { closeBook(); return; }
    if (target > SPREADS - 1) return;
    goTo(target, opt);
  }
  function goTo(target: number, opt: { fast?: boolean; corner?: 'top' | 'bottom' } = {}) {
    if (target === cur && !T.active) return;
    if (reduced()) { if (T.active) cancelTurn(); crossfade(target); return; }
    const dir: Dir = target > cur ? 1 : -1;
    const peeking = T.active && T.peek && T.dir === dir && T.to === target;
    if (T.active && !peeking) cancelTurn();
    const G = peeking ? T.G : cornerOf(dir, opt.corner || 'bottom');
    const P0 = peeking ? { x: T.P.x, y: T.P.y } : { x: G.x, y: G.y };
    const G2 = mirror(G);
    const isTop = G.y <= 1;
    const lift = (isTop ? -1 : 1) * turnLift(NH, CURL);
    const dur = turnMs(!!opt.fast, target - cur);
    const begun = peeking && T.begun;
    T = { active: true, dir, from: cur, to: target, G, P: P0, peek: false, drag: false, queue: null, begun };
    ensureSpread(target);
    if (!begun) beginLeaf(dir, target);
    T.anim = { t0: performance.now(), dur, ease: opt.fast ? easeOut : easeInOut, path: (e) => ({ x: lerp(P0.x, G2.x, e), y: lerp(P0.y, G2.y, e) - lift * Math.sin(Math.PI * e) }), done: finishTurn };
    kick();
  }
  /* reduced motion: every turn is a 240 ms cross-fade */
  function crossfade(to: number) {
    if (F) { F.layer.remove(); F = null; }
    ensureSpread(to);
    const s = sheetsOf(to);
    const layer = el('div', 'bv-fade', leafRoot);
    layer.setAttribute('aria-hidden', 'true');
    const a = el('div', 'bv-slot', layer), b = el('div', 'bv-slot', layer);
    place(a, 0, 0, NW, NH);
    place(b, NW, 0, NW, NH);
    a.appendChild(s.lhs);
    b.appendChild(s.rhs);
    layer.style.setProperty('opacity', '0');
    F = { t0: performance.now(), dur: REDUCED_FADE_MS, layer };
    cur = to;
    placeStacks();
    warmAround(cur);
    syncChrome();
    kick();
  }
  function jumpToSpread(s: number) {
    s = clamp(s, 0, SPREADS - 1);
    if (!book.open) { cur = s; mount(cur); placeStacks(); openBook(); return; }
    if (s === cur) return;
    goTo(s, { fast: false });
  }

  /* ---- the cover: open / close ---- */
  function openBook() {
    if (book.open || book.moving || !SPREADS) return;
    book.moving = true;
    book.opening = true;
    hint(t('bv.hintOpen'), 4200);
    mount(cur);
    syncFocusables();
    const done = () => { book.moving = false; book.opening = false; book.open = true; cover.style.setProperty('visibility', 'hidden'); placeStacks(); syncChrome(); syncFocusables(); warmAround(cur); };
    if (reduced()) {
      cover.style.setProperty('transition', 'none');
      bookWrap.style.setProperty('transition', 'none');
      cover.style.setProperty('transform', 'rotateY(-180deg)');
      bookWrap.style.setProperty('transform', 'none');
      closedShadow.style.setProperty('opacity', '0');
      void cover.offsetWidth;
      cover.style.removeProperty('transition');
      bookWrap.style.removeProperty('transition');
      done();
      return;
    }
    placeStacks();
    closedShadow.style.setProperty('opacity', '0');
    bookWrap.style.setProperty('transform', 'none');
    cover.style.setProperty('transform', 'rotateY(-180deg)');
    caseEl.style.setProperty('opacity', '1');
    later(done, COVER_MS + 20);
  }
  function closeBook() {
    if (!book.open || book.moving) return;
    book.open = false;
    cover.style.setProperty('visibility', 'visible');
    if (reduced()) {
      cover.style.setProperty('transition', 'none');
      bookWrap.style.setProperty('transition', 'none');
      cover.style.setProperty('transform', 'none');
      bookWrap.style.setProperty('transform', 'translateX(' + px(-(L.pw + L.sq) / 2) + ')');
      closedShadow.style.setProperty('opacity', '1');
      void cover.offsetWidth;
      cover.style.removeProperty('transition');
      bookWrap.style.removeProperty('transition');
      placeStacks();
      syncChrome();
      syncFocusables();
      return;
    }
    book.moving = true;
    placeStacks();
    frameOnce(() => {
      cover.style.setProperty('transform', 'none');
      bookWrap.style.setProperty('transform', 'translateX(' + px(-(L.pw + L.sq) / 2) + ')');
      later(() => closedShadow.style.setProperty('opacity', '1'), 500);
      later(() => { book.moving = false; placeStacks(); syncChrome(); syncFocusables(); }, COVER_MS + 20);
    });
    syncChrome();
  }

  /* ---- pointer: drag, click, corner peek ---- */
  const inRect = (r: Box, p: Pt) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  type Down = { x: number; y: number; bx: number; by: number; id: number; dragging: boolean | 'swipe'; dir?: Dir; samples: Sample[] };
  let down: Down | null = null;
  function edgeZone(p: Pt): 0 | Dir {
    if (inRect(rhsBox, p) && p.x > rhsBox.x + NW * 0.8 && cur < SPREADS - 1) return 1;
    if (inRect(lhsBox, p) && p.x < lhsBox.x + NW * 0.2 && cur > 0) return -1;
    return 0;
  }
  function cornerZone(p: Pt): { dir: Dir; corner: 'top' | 'bottom' } | null {
    const z = edgeZone(p);
    if (!z) return null;
    if (p.y > NH * 0.8) return { dir: z, corner: 'bottom' };
    if (p.y < NH * 0.2) return { dir: z, corner: 'top' };
    return null;
  }
  function setPeek(z: { dir: Dir; corner: 'top' | 'bottom' } | null) {
    if (ui.mode !== 'print' || !book.open || book.moving || reduced() || F) return;
    if (T.active && !T.peek) return;
    if (!z) {
      if (T.active && T.peek && !T.leaving) {
        const P0 = { x: T.P.x, y: T.P.y }, G = T.G;
        T.leaving = true;
        T.anim = { t0: performance.now(), dur: PEEK_LEAVE_MS, ease: easeOut, path: (e) => ({ x: lerp(P0.x, G.x, e), y: lerp(P0.y, G.y, e) }), done: cancelTurn };
        kick();
      }
      return;
    }
    if (T.active && T.peek && !T.leaving && T.dir === z.dir && T.corner === z.corner) return;
    const G = cornerOf(z.dir, z.corner);
    const k = peekK(NW, CURL);
    const tgt = { x: G.x - z.dir * k, y: G.y + (z.corner === 'bottom' ? -1 : 1) * k * 0.7 };
    const same = T.active && T.peek && T.dir === z.dir;
    const P0 = T.active && T.peek ? { x: T.P.x, y: T.P.y } : { x: G.x, y: G.y };
    if (T.active && !same) cancelTurn();
    const begun = same && T.begun;
    T = { active: true, peek: true, dir: z.dir, corner: z.corner, from: cur, to: cur + z.dir, G, P: P0, drag: false, queue: null, begun };
    ensureSpread(cur + z.dir);
    if (!begun) beginLeaf(z.dir, cur + z.dir);
    T.anim = { t0: performance.now(), dur: PEEK_MS, ease: easeOut, path: (e) => ({ x: lerp(P0.x, tgt.x, e), y: lerp(P0.y, tgt.y, e) }), done: () => drawTurn() };
    kick();
  }
  on(pagesEl, 'pointerdown', (e: PointerEvent) => {
    if (ui.mode !== 'print' || !book.open || book.moving) return;
    const b = toBook(e.clientX, e.clientY);
    if (T.active && !T.peek) { /* a turn in flight finishes first; a click on a page queues the next */
      if (inRect(rhsBox, b)) T.queue = 1; else if (inRect(lhsBox, b)) T.queue = -1;
      return;
    }
    try { pagesEl.setPointerCapture(e.pointerId); } catch { /* jsdom */ }
    down = { x: e.clientX, y: e.clientY, bx: b.x, by: b.y, id: e.pointerId, dragging: false, samples: [{ x: e.clientX, t: performance.now() }] };
  });
  on(pagesEl, 'pointermove', (e: PointerEvent) => {
    const x = e.clientX, y = e.clientY;
    if (!down) {
      if (e.pointerType === 'mouse') {
        const b = toBook(x, y);
        setPeek(cornerZone(b));
        pagesEl.style.setProperty('cursor', edgeZone(b) ? 'grab' : inRect(rhsBox, b) || inRect(lhsBox, b) ? 'pointer' : 'default');
      }
      return;
    }
    if (e.pointerId !== down.id) return;
    down.samples.push({ x, t: performance.now() });
    if (down.samples.length > 6) down.samples.shift();
    const dx = x - down.x, dy = y - down.y;
    if (!down.dragging) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      const dir: Dir = T.active && T.peek ? T.dir : dx < 0 ? 1 : -1;
      if (cur + dir < 0 || cur + dir > SPREADS - 1) { down = null; return; }
      if (reduced()) { down.dragging = 'swipe'; down.dir = dir; return; }
      let G: Pt, base: Pt, begun = false;
      if (T.active && T.peek && T.dir === dir) { G = T.G; base = { x: T.P.x, y: T.P.y }; begun = !!T.begun; }
      else {
        if (T.active) cancelTurn();
        const r = dir > 0 ? rhsBox : lhsBox;
        const z = edgeZone({ x: down.bx, y: down.by });
        G = z === dir ? { x: down.bx, y: down.by } : { x: dir > 0 ? r.x + r.w : r.x, y: clamp(down.by, r.y, r.y + r.h) };
        base = { x: G.x, y: G.y };
      }
      T = { active: true, dir, from: cur, to: cur + dir, G, P: base, base, peek: false, drag: true, queue: null, begun };
      ensureSpread(cur + dir);
      if (!begun) beginLeaf(dir, cur + dir);
      down.dragging = true;
      pagesEl.style.setProperty('cursor', 'grabbing');
    }
    if (down.dragging === true && T.base) {
      T.P = constrainToSpine({ x: T.base.x + dx / L.s, y: T.base.y + dy / L.s }, T.G, spine);
      kick();
    }
  });
  function endPointer(e: PointerEvent, cancelled: boolean) {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    down = null;
    pagesEl.style.removeProperty('cursor');
    if (d.dragging === 'swipe') { if (!cancelled && d.dir) turn(d.dir); return; }
    /* the drag's turn is gone (a resize, a mode switch, the viewer closing): nothing left to release (review M2) */
    if (d.dragging && !(T.active && T.drag && T.G)) return;
    if (d.dragging) {
      const vx = releaseVelocity(d.samples, e.clientX, performance.now());
      const G2 = mirror(T.G);
      const progress = Math.abs(T.P.x - T.G.x) / Math.max(1, Math.abs(G2.x - T.G.x));
      const complete = releaseCompletes(progress, vx, T.dir, cancelled);
      const P0 = { x: T.P.x, y: T.P.y }, tgt = complete ? G2 : T.G;
      const dist = Math.hypot(tgt.x - P0.x, tgt.y - P0.y) * L.s;
      T.drag = false;
      T.anim = { t0: performance.now(), dur: releaseMs(dist, L.pw), ease: easeOut, path: (e2) => ({ x: lerp(P0.x, tgt.x, e2), y: lerp(P0.y, tgt.y, e2) }), done: complete ? finishTurn : cancelTurn };
      kick();
      return;
    }
    if (cancelled) return;
    /* a click: the outer part of a page turns it */
    const b = { x: d.bx, y: d.by };
    const corner = b.y < NH / 2 ? 'top' : 'bottom';
    if (T.active && T.peek) { goTo(cur + T.dir, { corner: T.corner }); return; }
    if (inRect(rhsBox, b) && b.x > rhsBox.x + NW * 0.4) turn(1, { corner });
    else if (inRect(lhsBox, b) && b.x < lhsBox.x + NW * 0.6) turn(-1, { corner });
  }
  on(pagesEl, 'pointerup', (e: PointerEvent) => endPointer(e, false));
  on(pagesEl, 'pointercancel', (e: PointerEvent) => endPointer(e, true));
  on(pagesEl, 'pointerleave', (e: PointerEvent) => { if (!down && e.pointerType === 'mouse') setPeek(null); });
  on(cover, 'click', () => openBook());
  on(cover, 'keydown', (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); openBook(); } });

  /* something is moving, or about to (a pointer is down): the background work waits for it (review I4) */
  const busy = () => T.active || book.moving || !!F || !!down;
  /* What can take the focus is what can be seen (review I3): the cover only while it is the closed book on show; the
     view not shown is inert. */
  function syncFocusables() {
    cover.tabIndex = ui.mode === 'print' && !book.open && !book.moving ? 0 : -1;
    if (ui.mode === 'print') { ebookView.setAttribute('inert', ''); printView.removeAttribute('inert'); }
    else { printView.setAttribute('inert', ''); ebookView.removeAttribute('inert'); }
  }

  /* ================= the e-book ================= */
  /* the e-book's data: given, or built the first time the e-book is wanted (a long book with pictures costs seconds
     to read into sections, so opening in print never pays for it) */
  let E: EbookBook | null = B.ebook;
  const hasE = !!B.ebook || !!B.ebookLater;
  const needE = (): EbookBook | null => {
    if (!E && B.ebookLater) {
      const make = B.ebookLater;
      B.ebookLater = undefined;
      E = make();
      if (!E) B.ebookLater = make; /* Agora 0B: the export refused (a chapter on its way): asked again at the next switch */
      ebookCss();
    }
    return E;
  };
  const EB = { pics: [] as { im: HTMLImageElement; p: number }[], page: 0, pages: 1, step: 1, starts: [] as number[], ready: false, scale: 1, key: '', pendingPage: null as number | null, W: 0, H: 0, padX: 0 };
  const ebStyle = el('style', '', root);
  function ebookCss() {
    if (!E) return;
    ebStyle.textContent = E.css + '\n' +
      '.bv-ebflow .bv-ebsec { break-before: column; }\n' +
      '.bv-ebflow .bv-ebsec:first-child { break-before: auto; }\n' +
      '.bv-ebflow img { max-width: 100%; max-height: var(--eb-h); }\n' +
      '.bv-ebflow figure { break-inside: avoid; }\n' +
      '.bv-ebflow .plate-page { height: var(--eb-h); }\n' +
      '.bv-ebflow .cover-page { height: var(--eb-h); display: flex; align-items: center; justify-content: center; }\n' +
      '.bv-ebflow .cover-page img.cover-img { width: auto; max-width: 100%; height: auto; max-height: var(--eb-h); }\n';
  }
  ebookCss();
  /* The reading copy goes into the page only when it is first laid out (review I4: not at open, and in the background
     only while nothing moves). Each section carries the book's direction and language (review I2): the flow itself has
     neither, so its columns, the pages, run left to right whatever the book's direction, as ebPlace and the paging
     assume. Nothing in it is in the tab order, and its links never navigate (review I1, see activateLink). */
  let flowBuilt = false;
  function ensureFlow() {
    if (flowBuilt || !needE() || !E) return;
    flowBuilt = true;
    const book = E;
    book.sections.forEach((s, i) => {
      const sec = el('section', 'bv-ebsec', flow);
      sec.setAttribute('data-i', String(i));
      sec.setAttribute('dir', book.dir === 'rtl' ? 'rtl' : 'ltr');
      sec.setAttribute('lang', book.lang || 'en');
      sec.appendChild(s.body);
    });
    for (const x of flow.querySelectorAll<HTMLElement>('a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable]')) x.tabIndex = -1;
    for (const a of flow.querySelectorAll<HTMLElement>('a[href], area[href]')) {
      const href = (a.getAttribute('href') || '').trim();
      if (href && !href.startsWith('#') && !a.hasAttribute('title')) a.setAttribute('title', href);
    }
  }
  ebHead.textContent = B.title;
  let ebJob = 0;
  function layoutEbook(): Promise<void> {
    if (!needE()) return Promise.resolve();
    ensureFlow();
    const vw = root.clientWidth, vh = root.clientHeight;
    const z = ebookFrame(vw, vh);
    place(reader, Math.round((vw - z.devW) / 2), Math.round(z.TOP + (z.availH - z.devH) / 2), Math.round(z.devW), Math.round(z.devH));
    place(screen, Math.round(z.bez), Math.round(z.bez), z.scrW, z.scrH);
    const tx = ebookText(z.scrW, z.scrH, EB.scale);
    const { padX, padT, padB, W, H } = tx;
    const key = [W, H, EB.scale].join('x');
    const metaPx = Math.max(9, Math.round(z.scrW * 0.019));
    place(ebHead, 0, Math.round(padT * 0.36));
    ebHead.style.setProperty('width', px(z.scrW));
    ebHead.style.setProperty('font-size', px(metaPx));
    ebHead.style.setProperty('padding-inline', px(padX));
    place(ebFoot, 0, z.scrH - Math.round(padB * 0.34) - metaPx * 1.3);
    ebFoot.style.setProperty('width', px(z.scrW));
    ebFoot.style.setProperty('font-size', px(metaPx));
    ebFoot.style.setProperty('padding-inline', px(padX));
    if (key === EB.key) return Promise.resolve();
    const frac = EB.ready && EB.pages > 1 ? EB.page / (EB.pages - 1) : 0;
    EB.key = key;
    EB.ready = false;
    ebWait.hidden = false;
    Object.assign(EB, { W, H, padX, step: z.scrW });
    place(flow, padX, padT, W, H);
    flow.style.setProperty('column-width', px(W));
    flow.style.setProperty('column-gap', px(tx.gap));
    flow.style.setProperty('--eb-h', px(H));
    flow.style.setProperty('font-size', px(tx.fontPx));
    flow.style.setProperty('transition', 'none');
    flow.style.setProperty('transform', 'translate3d(0px, 0px, 0px)');
    const job = ++ebJob;
    const imgs = [...flow.querySelectorAll('img')];
    return Promise.all(imgs.map((im) => (im.complete ? 0 : new Promise((r) => { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); }))))
      .then(() => (document.fonts ? document.fonts.ready : undefined))
      .then(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
      .then(() => new Promise<void>((done) => {
        /* the measuring pass reads the flow's layout: never while the print book is moving (review I4) */
        const measure = () => {
          if (job !== ebJob || destroyed) return done();
          if (ui.mode !== 'ebook' && busy()) { later(measure, 120); return; }
          measureFlow();
          done();
        };
        measure();
      }));
    function measureFlow() {
        const fr = flow.getBoundingClientRect();
        EB.pages = ebookPageCount(flow.scrollWidth, padX, EB.step);
        EB.starts = [...flow.querySelectorAll('.bv-ebsec')].map((s) => ebookPageAt(s.getBoundingClientRect().left - fr.left, EB.step, EB.pages));
        /* where each picture falls, so the ones near the page shown are decoded ahead (ebNear) */
        EB.pics = [...flow.querySelectorAll('img')].map((im) => ({ im, p: ebookPageAt(im.getBoundingClientRect().left - fr.left, EB.step, EB.pages) }));
        EB.ready = true;
        ebWait.hidden = true;
        EB.page = EB.pendingPage != null ? clamp(EB.pendingPage, 0, EB.pages - 1) : Math.round(frac * (EB.pages - 1));
        EB.pendingPage = null;
        ebPlace(false);
        syncChrome();
        buildTicks();
        buildToc();
    }
  }
  function ebPlace(animate: boolean) {
    ebNear(EB.page);
    const x = -EB.page * EB.step;
    if (!animate || reduced()) { flow.style.setProperty('transition', 'none'); flow.style.setProperty('transform', 'translate3d(' + px(x) + ', 0px, 0px)'); }
    else { flow.style.setProperty('transition', 'transform ' + EBOOK_SLIDE_MS + 'ms ' + EBOOK_EASE); flow.style.setProperty('transform', 'translate3d(' + px(x) + ', 0px, 0px)'); }
  }
  /** The e-book's pictures within two pages of `p`, decoded ahead (measured 2026-11-29: the first slides after the
   *  reading copy was laid out dropped frames decoding them). */
  function ebNear(p: number) {
    for (const x of EB.pics) {
      if (Math.abs(x.p - p) > 2 || decoded.has(x.im.src)) continue;
      decoded.add(x.im.src);
      if (typeof x.im.decode === 'function') void x.im.decode().catch(() => undefined);
    }
  }
  function ebGo(p: number, how?: 'fade') {
    if (!EB.ready) return;
    p = clamp(p, 0, EB.pages - 1);
    if (p === EB.page) { ebPlace(true); return; }
    EB.page = p;
    if (how === 'fade' || reduced()) {
      const a = typeof ebPort.animate === 'function' ? ebPort.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-in' }) : null;
      const swap = () => { ebPlace(false); if (typeof ebPort.animate === 'function') ebPort.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, easing: 'ease-out' }); };
      if (a && a.finished) a.finished.then(swap, swap); else swap();
    } else ebPlace(true);
    syncChrome();
  }
  const ebSection = (p: number) => ebookSectionAt(EB.starts, p);
  /* Links in the reading copy never navigate (review I1): an in-book link (#id) turns the reader to its target's page;
     any other link does nothing here (its title says where it goes). */
  const linkAt = (n: EventTarget | null): HTMLElement | null => {
    const x = n as Element | null;
    const a = x && typeof x.closest === 'function' ? (x.closest('a[href], area[href]') as HTMLElement | null) : null;
    return a && flow.contains(a) ? a : null;
  };
  function activateLink(a: HTMLElement) {
    const href = (a.getAttribute('href') || '').trim();
    if (!href.startsWith('#') || href.length < 2 || !EB.ready) return;
    let id = href.slice(1);
    try { id = decodeURIComponent(id); } catch { /* as written */ }
    const target = [...flow.querySelectorAll<HTMLElement>('[id]')].find((x) => x.id === id) || [...flow.querySelectorAll<HTMLElement>('a[name]')].find((x) => x.getAttribute('name') === id);
    if (!target) return;
    const p = ebookPageAt(target.getBoundingClientRect().left - flow.getBoundingClientRect().left, EB.step, EB.pages);
    ebGo(p, Math.abs(p - EB.page) > 1 ? 'fade' : undefined);
  }
  on(flow, 'click', (e: MouseEvent) => {
    const a = linkAt(e.target);
    if (!a) return;
    e.preventDefault();
    activateLink(a);
  });
  on(flow, 'auxclick', (e: MouseEvent) => { if (linkAt(e.target)) e.preventDefault(); });
  /* the boxes the reader and the book sit in are clipped, never scrolled: a focus or a find in page scrolling one would
     leave the wrong page in view, so any scroll is put back at once */
  for (const box of [root, stageEl, printView, bookWrap, pagesEl, ebookView, reader, screen, ebPort]) {
    on(box, 'scroll', () => { if (box.scrollLeft || box.scrollTop) { box.scrollLeft = 0; box.scrollTop = 0; } });
  }
  /* e-book pointer: tap zones and a finger-follow slide */
  let ebDown: { x: number; y: number; id: number; drag: boolean; samples: Sample[]; link: HTMLElement | null } | null = null;
  on(screen, 'pointerdown', (e: PointerEvent) => {
    if (!EB.ready) return;
    try { screen.setPointerCapture(e.pointerId); } catch { /* jsdom */ }
    ebDown = { x: e.clientX, y: e.clientY, id: e.pointerId, drag: false, samples: [{ x: e.clientX, t: performance.now() }], link: linkAt(e.target) };
  });
  on(screen, 'pointermove', (e: PointerEvent) => {
    if (!ebDown || e.pointerId !== ebDown.id) return;
    const dx = e.clientX - ebDown.x;
    ebDown.samples.push({ x: e.clientX, t: performance.now() });
    if (ebDown.samples.length > 6) ebDown.samples.shift();
    if (!ebDown.drag && Math.abs(dx) > DRAG_START_PX) ebDown.drag = true;
    if (ebDown.drag && !reduced()) {
      const edge = (EB.page === 0 && dx > 0) || (EB.page === EB.pages - 1 && dx < 0);
      flow.style.setProperty('transition', 'none');
      flow.style.setProperty('transform', 'translate3d(' + px(-EB.page * EB.step + (edge ? dx * 0.25 : dx)) + ', 0px, 0px)');
    }
  });
  function ebEnd(e: PointerEvent, cancelled: boolean) {
    if (!ebDown || e.pointerId !== ebDown.id) return;
    const d = ebDown;
    ebDown = null;
    const dx = e.clientX - d.x;
    if (d.drag) {
      const go = ebookDragTurn(dx, releaseVelocity(d.samples, e.clientX, performance.now()), EB.step, cancelled);
      if (go) ebGo(EB.page + go); else ebPlace(true);
      return;
    }
    if (cancelled) return;
    /* a tap on a link is the link's, not a page turn (with the pointer captured, the browser may send the click to the
       screen rather than the link, so the tap itself follows it) */
    if (d.link) { activateLink(d.link); return; }
    const r = screen.getBoundingClientRect();
    ebGo(EB.page + ebookTap(r.width ? (d.x - r.left) / r.width : 0.5));
  }
  on(screen, 'pointerup', (e: PointerEvent) => ebEnd(e, false));
  on(screen, 'pointercancel', (e: PointerEvent) => ebEnd(e, true));

  /* ================= shared chrome ================= */
  const ui: { mode: ViewMode } = { mode: 'print' };
  const pct = (f: number) => t('bv.pct', { p: Math.round(f * 100) });
  const pagesLabel = (sp: number) => {
    const p = spreadPages(sp);
    if (p.lhs >= 0 && p.rhs >= 0) return t('bv.pp', { a: pages[p.lhs]!.n, b: pages[p.rhs]!.n, n: P });
    const one = p.lhs >= 0 ? p.lhs : p.rhs;
    return one >= 0 ? t('bv.p', { a: pages[one]!.n, n: P }) : '';
  };
  const byline = () => (B.author ? t('bv.byline', { title: B.title, author: B.author }) : B.title);
  function position(): { frac: number; pos: string; where: string } {
    if (ui.mode === 'print') {
      if (!book.open) return { frac: 0, pos: t('bv.coverPos', { n: P }), where: byline() };
      const sp = spreadPages(cur);
      return { frac: SPREADS > 1 ? cur / (SPREADS - 1) : 0, pos: pagesLabel(cur), where: chapterOf(sp.rhs >= 0 ? sp.rhs : sp.lhs) || chapterOf(sp.lhs) };
    }
    if (!EB.ready) return { frac: 0, pos: '…', where: '' };
    const f = EB.pages > 1 ? EB.page / (EB.pages - 1) : 0;
    return { frac: f, pos: pct(f), where: (E && E.sections[ebSection(EB.page)]?.title) || '' };
  }
  let lastLive = '';
  /** The settled place, handed to the host to remember (after boot; the print spread only when settled, which cur is). */
  function rememberNow() {
    if (!remembering || !env.remember) return;
    if (ui.mode === 'print') {
      if (PB) env.remember('print', { spread: cur, open: book.open || book.opening });
      return;
    }
    if (!EB.ready || !E) return;
    const i = ebSection(EB.page), sec = E.sections[i];
    if (!sec) return;
    const a = EB.starts[i] ?? 0, b = i + 1 < EB.starts.length ? EB.starts[i + 1]! : EB.pages;
    env.remember('ebook', { section: sec.id, frac: Math.max(0, Math.min(0.999, (EB.page - a) / Math.max(1, b - a))) });
  }
  function syncChrome() {
    rememberNow();
    const p = position();
    whereEl.textContent = p.where;
    posEl.textContent = p.pos;
    thumb.style.setProperty('inset-inline-start', p.frac * 100 + '%');
    scrubFill.style.setProperty('width', p.frac * 100 + '%');
    scrub.setAttribute('aria-valuenow', String(Math.round(p.frac * 100)));
    scrub.setAttribute('aria-valuetext', p.pos + (p.where ? ', ' + p.where : ''));
    const say = p.pos + (p.where ? ' · ' + p.where : '');
    if (say !== lastLive) { live.textContent = say; lastLive = say; }
    if (ui.mode === 'ebook' && EB.ready && E) {
      ebChap.textContent = E.sections[ebSection(EB.page)]?.title || '';
      ebPos.textContent = pct(EB.pages > 1 ? EB.page / (EB.pages - 1) : 0);
    }
    const atStart = ui.mode === 'print' ? !book.open : EB.page === 0;
    const atEnd = ui.mode === 'print' ? book.open && cur >= SPREADS - 1 : EB.page >= EB.pages - 1;
    bPrev.disabled = atStart;
    bNext.disabled = atEnd;
    const here = currentTocKey();
    tocList.querySelectorAll('li').forEach((li) => li.classList.toggle('bv-here', li.getAttribute('data-key') === here));
  }
  type Entry = { title: string; kind: string; type: string; num: string; key: string; go: () => void };
  function tocEntries(): Entry[] {
    if (ui.mode === 'print') return printSecs.map((s) => ({ title: s.title, kind: s.kind, type: s.type, num: String(s.n), key: s.id, go: () => jumpToSpread(spreadOf(s.n)) }));
    if (!E) return [];
    return E.sections.map((s, i) => ({
      title: s.title, kind: s.kind, type: s.type, key: s.id,
      num: EB.ready && EB.pages > 1 ? pct(EB.starts[i]! / (EB.pages - 1)) : '',
      go: () => { if (s.type === 'cover') ebGo(0, 'fade'); else ebGo(EB.starts[i]!, Math.abs(EB.starts[i]! - EB.page) > 1 ? 'fade' : undefined); },
    }));
  }
  function currentTocKey(): string {
    if (ui.mode === 'print') {
      if (!book.open) return '';
      const sp = spreadPages(cur), pg = sp.rhs >= 0 ? sp.rhs : sp.lhs;
      if (pg < 0) return '';
      let k = '';
      printSecs.forEach((s) => { if (s.n <= pages[pg]!.n) k = s.id; });
      return k;
    }
    return EB.ready && E ? E.sections[ebSection(EB.page)]?.id || '' : '';
  }
  function buildToc() {
    tocList.textContent = '';
    let inPart = false;
    for (const en of tocEntries()) {
      if (en.type === 'cover' || !en.title) continue;
      const li = el('li', '', tocList);
      if (en.type === 'part') inPart = true;
      if (en.kind === 'back' || en.type === 'epilogue') inPart = false;
      li.className = en.kind === 'front' ? 'bv-front' : en.kind === 'back' ? 'bv-back-matter' : en.type === 'part' ? 'bv-part' : inPart && en.type === 'chapter' ? 'bv-chap' : '';
      li.setAttribute('data-key', en.key);
      const b = el('button', '', li);
      b.type = 'button';
      const tt = el('span', 'bv-t', b);
      tt.textContent = en.type === 'part' ? t('bv.part', { title: en.title }) : en.title;
      el('span', 'bv-n', b).textContent = en.num;
      b.addEventListener('click', () => { en.go(); showToc(false); });
    }
    syncChrome();
  }
  function tickList(): { f: number; part: boolean }[] {
    if (ui.mode === 'print') return printSecs.filter((s) => s.kind === 'body').map((s) => ({ f: SPREADS > 1 ? spreadOf(s.n) / (SPREADS - 1) : 0, part: s.type === 'part' }));
    if (!EB.ready || !E) return [];
    return E.sections.map((s, i) => ({ s, i })).filter((x) => x.s.kind === 'body').map((x) => ({ f: EB.pages > 1 ? EB.starts[x.i]! / (EB.pages - 1) : 0, part: x.s.type === 'part' }));
  }
  function buildTicks() {
    ticks.textContent = '';
    for (const tk of tickList()) {
      const d = el('div', 'bv-tick' + (tk.part ? ' bv-tick-part' : ''), ticks);
      d.style.setProperty('inset-inline-start', tk.f * 100 + '%');
    }
  }
  /* the scrubber */
  let scrubbing: { go: () => void } | null = null;
  function scrubTarget(frac: number) {
    if (ui.mode === 'print') {
      const s = Math.round(frac * (SPREADS - 1)), sp = spreadPages(s), pg = sp.rhs >= 0 ? sp.rhs : sp.lhs;
      return { go: () => jumpToSpread(s), label: pagesLabel(s), where: chapterOf(pg), f: SPREADS > 1 ? s / (SPREADS - 1) : 0 };
    }
    const p = Math.round(frac * (EB.pages - 1));
    const f = EB.pages > 1 ? p / (EB.pages - 1) : 0;
    return { go: () => ebGo(p, Math.abs(p - EB.page) > 1 ? 'fade' : undefined), label: pct(f), where: (E && E.sections[ebSection(p)]?.title) || '', f };
  }
  function scrubAt(e: PointerEvent) {
    const r = scrub.getBoundingClientRect();
    const tg = scrubTarget(clamp(r.width ? (e.clientX - r.left) / r.width : 0, 0, 1));
    bubble.hidden = false;
    bubble.textContent = '';
    const b = document.createElement('b');
    b.textContent = tg.where || '';
    bubble.append(tg.label + (tg.where ? ' · ' : ''), b);
    bubble.style.setProperty('inset-inline-start', tg.f * 100 + '%');
    thumb.style.setProperty('inset-inline-start', tg.f * 100 + '%');
    return tg;
  }
  on(scrub, 'pointerdown', (e: PointerEvent) => { try { scrub.setPointerCapture(e.pointerId); } catch { /* jsdom */ } scrubbing = scrubAt(e); });
  on(scrub, 'pointermove', (e: PointerEvent) => { if (scrubbing) scrubbing = scrubAt(e); });
  on(scrub, 'pointerup', () => { if (!scrubbing) return; const tg = scrubbing; scrubbing = null; bubble.hidden = true; tg.go(); syncChrome(); });
  on(scrub, 'pointercancel', () => { scrubbing = null; bubble.hidden = true; syncChrome(); });
  on(scrub, 'keydown', (e: KeyboardEvent) => {
    /* the slider's own keys: a step either way, Home, End (as the reading keys) */
    if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); next(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); prev(); }
  });

  /* ---- mode switch: keep the reader's place by section ---- */
  function setMode(m: ViewMode) {
    if (m === ui.mode) return;
    if (m === 'ebook' && !hasE) return;
    if (m === 'print' && !needP()) {
      /* still being made: the e-book stays, says so, and print follows when it is here */
      if (printComing) {
        hint(t('proof.preparing'), 60000);
        const waiting = printComing;
        void waiting.then(() => {
          if (destroyed) return;
          hint('', 0);
          if (PB) setMode('print');
        });
      }
      return;
    }
    if (m === 'ebook' && !needE()) return; /* Agora 0B: not here (the export refused): the print stays */
    if (m === 'ebook') {
      let target: { ei: number; frac: number } | null = null;
      const sp = spreadPages(cur), pg = book.open ? (sp.rhs >= 0 ? sp.rhs : sp.lhs) : -1;
      const EE = needE();
      if (pg >= 0 && EE) {
        let i = -1;
        printSecs.forEach((s, k) => { if (s.n <= pages[pg]!.n) i = k; }); /* a blank verso belongs to the section before it */
        const s = printSecs[i];
        if (s) {
          const ei = EE.sections.findIndex((x) => x.id === s.id);
          const frac = Math.min(0.999, (pages[pg]!.n - s.n) / Math.max(1, s.end - s.n + 1));
          if (ei >= 0) target = { ei, frac };
        }
      }
      if (!target && ebookPlace && EE) {
        const ei = EE.sections.findIndex((x) => x.id === ebookPlace!.section);
        if (ei >= 0) target = { ei, frac: ebookPlace.frac };
      }
      ebookPlace = null;
      if (T.active) cancelTurn();
      ui.mode = 'ebook';
      printView.classList.add('off');
      ebookView.classList.remove('off');
      const apply = () => {
        if (target && EB.ready) {
          const a = EB.starts[target.ei]!, b = target.ei + 1 < EB.starts.length ? EB.starts[target.ei + 1]! : EB.pages;
          EB.page = clamp(a + Math.floor(target.frac * Math.max(1, b - a)), 0, EB.pages - 1);
        } else if (EB.ready && !target) EB.page = 0;
        ebPlace(false);
        syncChrome();
      };
      void layoutEbook().then(apply);
      apply();
    } else {
      ui.mode = 'print';
      ebookView.classList.add('off');
      printView.classList.remove('off');
      if (EB.ready && E) {
        const i = ebSection(EB.page), s = E.sections[i]!;
        if (s.type === 'cover') { if (book.open) closeBook(); }
        else {
          const ps = printSecs.find((x) => x.id === s.id);
          const b = i + 1 < EB.starts.length ? EB.starts[i + 1]! : EB.pages;
          const frac = (EB.page - EB.starts[i]!) / Math.max(1, b - EB.starts[i]!);
          if (ps) {
            const n = Math.min(ps.end, ps.n + Math.floor(frac * (ps.end - ps.n + 1)));
            cur = clamp(spreadOf(n), 0, SPREADS - 1);
            mount(cur);
            placeStacks();
            warmAround(cur);
            if (!book.open) openBook();
          }
        }
      }
    }
    root.setAttribute('data-mode', ui.mode);
    syncFocusables();
    mPrint.setAttribute('aria-pressed', String(ui.mode === 'print'));
    mEbook.setAttribute('aria-pressed', String(ui.mode === 'ebook'));
    fontDown.hidden = fontUp.hidden = ui.mode !== 'ebook';
    buildTicks();
    buildToc();
    syncChrome();
  }
  on(mPrint, 'click', () => setMode('print'));
  on(mEbook, 'click', () => setMode('ebook'));
  on(fontDown, 'click', () => { EB.scale = clamp(+(EB.scale - 0.1).toFixed(2), 0.7, 1.6); void layoutEbook(); });
  on(fontUp, 'click', () => { EB.scale = clamp(+(EB.scale + 0.1).toFixed(2), 0.7, 1.6); void layoutEbook(); });

  function next() { if (ui.mode === 'print') turn(1); else ebGo(EB.page + 1); }
  function prev() { if (ui.mode === 'print') turn(-1); else ebGo(EB.page - 1); }
  function home() { if (ui.mode === 'print') { if (!book.open) openBook(); else jumpToSpread(0); } else ebGo(0, 'fade'); }
  function end() { if (ui.mode === 'print') jumpToSpread(SPREADS - 1); else ebGo(EB.pages - 1, 'fade'); }
  on(bPrev, 'click', prev);
  on(bNext, 'click', next);

  /* panels */
  function showToc(show: boolean) {
    toc.hidden = !show;
    if (show) {
      buildToc();
      const h = tocList.querySelector<HTMLButtonElement>('li.bv-here button') || tocList.querySelector<HTMLButtonElement>('button');
      if (h) h.focus({ preventScroll: false });
    } else if (toc.contains(document.activeElement)) root.focus({ preventScroll: true });
    wake();
  }
  on(bToc, 'click', () => showToc(toc.hidden));
  on(bTheme, 'click', () => { env.toggleTheme(); });
  on(bClose, 'click', () => env.close());
  const fsTarget = (): HTMLElement => (root.closest('.modal-back') as HTMLElement | null) || root;
  function toggleFull() {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    const tgt = fsTarget() as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (!d.fullscreenElement && !d.webkitFullscreenElement) {
        const req = tgt.requestFullscreen || tgt.webkitRequestFullscreen;
        if (req) void Promise.resolve(req.call(tgt)).catch(() => undefined);
      } else {
        const ex = d.exitFullscreen || d.webkitExitFullscreen;
        if (ex) void Promise.resolve(ex.call(d)).catch(() => undefined);
      }
    } catch { /* not allowed here */ }
  }
  on(bFull, 'click', toggleFull);

  /* keys: on the dialog (the focus is inside it) */
  const keyTarget: HTMLElement = (host.closest('.modal') as HTMLElement | null) || host;
  on(keyTarget, 'keydown', (e: KeyboardEvent) => {
    const at = e.target as HTMLElement | null;
    const tag = at && at.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (at && at.isContentEditable)) return;
    if (e.key === 'Escape') {
      if (!toc.hidden) { e.preventDefault(); showToc(false); }
      return; /* otherwise the dialog closes */
    }
    /* Enter on a link in the reading copy: the link's, never the browser's navigation (review I1) */
    const link = e.key === 'Enter' ? linkAt(at) : null;
    if (link) { e.preventDefault(); activateLink(link); return; }
    /* while a pointer is down (a drag), the reading keys wait for it (review M2) */
    if (down || ebDown) return;
    /* Space and Enter on a button press it, as everywhere */
    if ((e.key === ' ' || e.key === 'Enter') && at && (at.tagName === 'BUTTON' || at.getAttribute('role') === 'button')) return;
    const a = viewerKey(e, ui.mode === 'print' && !book.open);
    if (!a) return;
    e.preventDefault();
    wake();
    if (a === 'next') next();
    else if (a === 'prev') prev();
    else if (a === 'home') home();
    else if (a === 'end') end();
    else if (a === 'full') toggleFull();
    else if (a === 'toc') showToc(toc.hidden);
    else if (a === 'mode') setMode(ui.mode === 'print' ? 'ebook' : 'print');
    else if (a === 'open') openBook();
  });

  /* chrome fades while reading, returns on pointer move */
  let idleT: ReturnType<typeof setTimeout> | null = null;
  function wake() {
    root.classList.remove('bv-idle');
    if (idleT) { clearTimeout(idleT); timers.delete(idleT); }
    idleT = later(() => {
      if (!toc.hidden || scrubbing || down || ebDown) { wake(); return; }
      if (root.querySelector('.bv-chrome:hover')) { wake(); return; }
      if (root.contains(document.activeElement) && document.activeElement !== root && root.querySelector('.bv-chrome:focus-within, .bv-cover:focus')) { wake(); return; }
      root.classList.add('bv-idle');
    }, CONTROLS_FADE_MS);
  }
  on(root, 'pointermove', wake, { passive: true });
  on(root, 'pointerdown', wake, { passive: true });
  on(root, 'focusin', wake);

  let hintT: ReturnType<typeof setTimeout> | null = null;
  function hint(text: string, ms: number) {
    hintEl.textContent = text;
    hintEl.classList.remove('bv-gone');
    if (hintT) { clearTimeout(hintT); timers.delete(hintT); }
    hintT = later(() => hintEl.classList.add('bv-gone'), ms);
  }

  let rzT: ReturnType<typeof setTimeout> | null = null;
  const onResize = () => {
    if (T.active) { const wasTurn = !T.peek && T.anim && T.anim.done === finishTurn; const to = T.to; endLeaf(); if (wasTurn) cur = to; T = { active: false } as Turn; down = null; mount(cur); }
    if (F) { F.layer.remove(); F = null; mount(cur); }
    layoutPrint();
    syncChrome();
    if (rzT) { clearTimeout(rzT); timers.delete(rzT); }
    rzT = later(() => { if (ui.mode === 'ebook') void layoutEbook(); }, 140);
  };
  on(window, 'resize', onResize);
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    let first = true;
    ro = new ResizeObserver(() => { if (first) { first = false; return; } onResize(); });
    ro.observe(root);
  }

  /* boot */
  let destroyed = false;
  let remembering = false;
  let ebookPlace: EbookPlace | null = env.place?.ebook ?? null;
  nameBook(B.trimLabel, B.print?.note);
  if (coverImg) {
    const img = coverImg;
    const tone = () => { const c = coverTone(img); if (c) root.style.setProperty('--bv-case', c); };
    if (img.complete) tone(); else img.addEventListener('load', tone, { once: true });
    if (typeof img.decode === 'function') void img.decode().catch(() => undefined); /* before the cover swings */
  }
  layoutPrint();
  /* where the reader left off: the spread, open at once (no cover ritual after the first time); a book left on its
     cover opens on its cover */
  const was = env.place?.print;
  if (was && SPREADS) cur = clamp(was.spread, 0, SPREADS - 1);
  if (SPREADS) mount(cur);
  if (was && was.open && SPREADS) openAtOnce();
  else hint(t('bv.hintCover'), 6000);
  root.setAttribute('data-mode', 'print');
  mPrint.setAttribute('aria-pressed', 'true');
  mEbook.setAttribute('aria-pressed', 'false');
  mPrint.disabled = !hasP;
  mEbook.disabled = !hasE;
  fontDown.hidden = fontUp.hidden = true;
  if (!hasP && hasE) setMode('ebook');
  buildTicks();
  buildToc();
  syncFocusables();
  syncChrome();
  wake();
  try { root.focus({ preventScroll: true }); } catch { /* jsdom */ }
  /* the reading copy is laid out in the background so the switch is instant */
  /* The reading copy is laid out on the first switch to the e-book, not in the background: measured 2026-11-29 on a
     376-page book with pictures, a background layout started while nothing moved still spilled its layout and picture
     decoding into the turns that followed (frames of 33-129 ms). */
  if (SPREADS) warmAround(cur);
  remembering = true;

  /** The book open on its current spread, without the cover's motion (a remembered place). */
  function openAtOnce() {
    book.open = true;
    for (const e of [cover, bookWrap]) e.style.setProperty('transition', 'none');
    cover.style.setProperty('transform', 'rotateY(-180deg)');
    cover.style.setProperty('visibility', 'hidden');
    bookWrap.style.setProperty('transform', 'none');
    closedShadow.style.setProperty('opacity', '0');
    void cover.offsetWidth;
    for (const e of [cover, bookWrap]) e.style.removeProperty('transition');
    placeStacks();
  }

  return {
    destroy() {
      rememberNow();
      remembering = false;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      for (const id of timers) clearTimeout(id);
      for (const id of frameIds) cancelAnimationFrame(id);
      frameIds.clear();
      timers.clear();
      for (const f of off) f();
      ro?.disconnect();
      if (T.begun) stage.end();
      const d = document as Document;
      try { if (d.fullscreenElement && fsTarget().contains(d.fullscreenElement)) void d.exitFullscreen().catch(() => undefined); } catch { /* fine */ }
      root.remove();
    },
    mode: () => ui.mode,
    setMode,
    state: () => ({
      mode: ui.mode, open: book.open, moving: book.moving, spread: cur, spreads: SPREADS, turning: T.active, peek: !!T.peek, drag: !!T.drag, fading: !!F,
      ebPage: EB.page, ebPages: EB.pages, ebReady: EB.ready, ebStep: EB.step, toc: !toc.hidden, idle: root.classList.contains('bv-idle'),
      pos: posEl.textContent, where: whereEl.textContent,
    }),
  };
}
