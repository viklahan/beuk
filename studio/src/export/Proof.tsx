import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { exportRun } from './state';

/* The proof (V, 2026-11-23: "Don't we need to show a complete book from start to end before exporting"): at the top of
   the export screen, under its title, the whole book is offered before any export. An OFFER, never a gate: nothing on
   the screen waits on it, nothing is disabled by it.

   - "Read the whole book on screen" opens a dialog on the dialog stack holding, in one scrolling frame, exactly what
     1.0's buildStandaloneHtml() returns for the open book (the page "Standalone HTML" downloads), built in the export
     session (src/export/state.ts) as every export is. The string is handed to the frame as it is: not parsed, not
     tidied, not drawn again. The frame is filled from a blob: address, which the served Content-Security-Policy allows
     for frames (Caddyfile: frame-src 'self' blob:), and not from srcdoc: measured in Chromium under that policy, in a
     sandboxed srcdoc frame a note's in-page link loads the studio's own address into the frame.

     The frame is sandbox="allow-same-origin" and nothing more (decided in the session that built it, 2026-11-24, reversing that session's
     own first brief of "no same-origin"; not a ruling of V's, and his to overturn): no script runs in it, no form is sent, no pop-up opens, the page around it is never navigated.
     The reasoning: the book is already drawn in the studio's own page, on the studio's origin, by the preview, so a
     frame of the same book that runs no script adds no exposure; and the same origin is what makes the proof usable:
     - a link inside the book (a note and its way back, the contents list: an address that is the page's own plus
       "#...") is the browser's own in-page jump and lands on its target. With no same-origin the same press did
       nothing (Chromium: "Not allowed to load local resource").
     - the page can listen inside the frame. Keys pressed and links pressed in a frame never reach the page around it;
       a listener this page puts on frame.contentDocument does hear them, though the frame runs no script (measured,
       Chromium 149). So Escape with the focus in the book closes the proof, as it does anywhere else in the dialog;
       and a link that LEAVES the book (an outside address, a file beside it, a mail address; by the left button, the
       middle one, or Enter) is stopped before the browser follows it: the reader keeps their place, the dialog says
       links out of the book are off here, and nothing is asked of the network (no blocked-frame report either).
     - what still gets through (nothing known does; a refresh written into the page would) shows as the frame's second
       load: the book is framed again from its first page and the dialog says why. Never a blank frame: while the page
       is built the dialog says so, a book with no section in it is said in words, and so is an error.
     - the keys a reader of printed books expects (2026-11-28, V's "go"), heard in the frame's document as Escape is:
       ArrowDown/ArrowUp are the browser's own line (measured, Chromium headless: 40px a press, the frame focused, the
       listener not in its way); PageDown/Space and PageUp/Shift+Space go a screen less two lines of the book's own
       line height, so the line the reader was on is still in sight; ArrowRight/ArrowLeft go a screen too (V: "arrow
       keys as next page"), mirrored in a right-to-left book (the page's own <html dir>: there ← goes on). Kept, where
       the print view's arrows are not (coordinator's ruling, 2026-11-28: the keys follow the DRAWN direction): this
       frame does draw a right-to-left book right to left (dir="rtl", and buildBookCss sets its text flush to the right edge), and the
       bar under it fills from the right, so ← goes the way its lines and its bar run; Home/End the
       top and the bottom. A screen is an instant jump, as a page turns. Not while a field in the book has the focus,
       with Ctrl/Alt/Meta held, or while composing. The frame takes the focus when the book arrives, so the keys work
       at once.
     - under the frame, a thin bar says how far through the book the reader is (by the scroll position) and the
       heading of the section they are reading next to it: the standalone page's own words, the first h1 of each
       section.book-section (chapter-title, part-title, toc-title, tp-title: sectionHtml's headings), the last one
       above the top third of the frame (at the very bottom: the last one in sight). Measured once a frame at most
       while it scrolls, when the frame is resized, and when the book itself grows after it arrived (a ResizeObserver
       on its <body>: a late typeface or picture), with a binary search over those headings; the dialog redraws only when the bar's tenth of a
       percent or the heading changes.
   - "Turn the print pages" is 1.0's own Print Interior View: a click on 1.0's #btnOpenSpreads, nothing new. 1.0 closes
     the export screen as the view opens (openPrintInteriorView), and that is unchanged; when the view opened from here
     closes, the export screen is opened again (onBack), so the writer ends where they started. Its own keys (1.0's
     pivKey, BEUK:proofkeys) turn the spreads there. */

type Shown = { kind: 'preparing' } | { kind: 'book'; url: string } | { kind: 'empty' } | { kind: 'failed'; error: string };
/** What the dialog says under the frame: a link out of the book was stopped ("off": the reader is where they were), or
 *  the frame left the book and it was framed again ("back": from its first page). */
type Notice = null | 'off' | 'back';
type Rec = Record<string, unknown>;
/** Where the reader is: how far through the book (tenths of a percent, by the scroll position), the heading of the
 *  section they are reading (the page's own words; empty before the first), and the book's language and direction. */
type Where = { permille: number; title: string; lang: string; dir: 'rtl' | 'ltr' };
const XLINK = 'http://www.w3.org/1999/xlink';

/** A key pressed here belongs to a field, not to the reading. */
function typing(at: Element | null): boolean {
  if (!at || typeof at.closest !== 'function') return false;
  return !!at.closest('input, textarea, select') || !!(at as HTMLElement).isContentEditable;
}

/** Where a reading key takes the book's scroll, from `top`: null for a key that is not one of them (ArrowDown and
 *  ArrowUp are the browser's own). `screen` is a screen less the overlap; `end` the bottom. */
function proofKeyTarget(key: string, shift: boolean, rtl: boolean, top: number, screen: number, end: number): number | null {
  if (key === ' ') return top + (shift ? -screen : screen);
  if (shift) return null;
  switch (key) {
    case 'PageDown':
      return top + screen;
    case 'PageUp':
      return top - screen;
    case 'ArrowRight':
      return top + (rtl ? -screen : screen);
    case 'ArrowLeft':
      return top + (rtl ? screen : -screen);
    case 'Home':
      return 0;
    case 'End':
      return end;
    default:
      return null;
  }
}

/** Whether the link `a`, pressed in the book's document, stays in the book: it has no address, or its address is the
 *  page's own with (or without) a "#..." part. Anything else leaves: another page, a file, a mail address. */
function staysInBook(a: Element, doc: Document): boolean {
  const raw = a.getAttribute('href') ?? a.getAttributeNS(XLINK, 'href');
  if (raw === null) return true;
  if (raw.trim().startsWith('#')) return true;
  try {
    const to = new URL(raw, doc.baseURI), here = new URL(doc.URL);
    to.hash = '';
    here.hash = '';
    return to.href === here.href;
  } catch {
    return false;
  }
}

/** 1.0's standalone page for the open book, in the export session; null when no section is in the book. */
function buildProof(): string | null {
  const out = exportRun((c) => {
    const sections = (c.getState() as unknown as { sections?: Rec[] }).sections ?? [];
    // 1.0's own test of what is in the book (buildStandaloneHtml filters by it): included, and not an empty page
    if (!sections.some((s) => c.api.inBook(s))) return null;
    return String(c.api.buildStandaloneHtml());
  });
  return out ?? null;
}

/** After the browser has painted what was just committed (the "preparing" line), then `fn`. */
function afterPaint(fn: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame = 0;
  const later = () => {
    timer = setTimeout(fn, 0);
  };
  if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(later);
  else later();
  return () => {
    if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    if (timer) clearTimeout(timer);
  };
}

export function ExportProof({ onBack }: { onBack: () => void }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<Shown>({ kind: 'preparing' });
  // a new number is a new frame element: the book framed again after the frame went somewhere else
  const [frameNo, setFrameNo] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);
  const [where, setWhere] = useState<Where | null>(null);
  const loads = useRef(0);
  const url = useRef<string | null>(null);
  const release = () => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  };

  /** Open or close the dialog; either way it starts from "preparing" (never yesterday's frame for a moment). */
  const show = (on: boolean) => {
    setShown({ kind: 'preparing' });
    setNotice(null);
    setWhere(null);
    setOpen(on);
  };
  useEffect(() => {
    if (!open) return;
    loads.current = 0;
    const cancel = afterPaint(() => {
      try {
        const html = buildProof();
        if (html === null) {
          setShown({ kind: 'empty' });
          return;
        }
        url.current = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
        setShown({ kind: 'book', url: url.current });
      } catch (e) {
        setShown({ kind: 'failed', error: e instanceof Error && e.message ? e.message : String(e) });
      }
    });
    return () => {
      cancel();
      release();
    };
  }, [open]);

  /** The book has arrived in `f`: this page listens in the frame's own document (see the header). */
  const listen = (f: HTMLIFrameElement) => {
    let doc: Document | null = null;
    try {
      doc = f.contentDocument;
    } catch {
      doc = null;
    }
    if (!doc) return;
    const book = doc;
    const root = book.documentElement;
    const rtl = (root?.getAttribute('dir') ?? '').trim().toLowerCase() === 'rtl';
    const lang = root?.getAttribute('lang') ?? '';
    const scroller = () => book.scrollingElement ?? book.documentElement;
    // the page's section headings, in order (the first h1 of each section; a section with none has no heading)
    const heads = Array.from(book.querySelectorAll('section.book-section'))
      .map((s) => s.querySelector('h1'))
      .filter((h): h is HTMLHeadingElement => !!h);
    /** One line of the book, in pixels: its body's computed line height (a number when the browser gives pixels). */
    const line = () => {
      try {
        const v = book.defaultView?.getComputedStyle(book.body).lineHeight ?? '';
        const px = v.endsWith('px') ? parseFloat(v) : NaN;
        return px > 0 ? px : 24;
      } catch {
        return 24;
      }
    };
    /* ---- where the reader is ---- */
    let grows: ResizeObserver | null = null;
    const measure = () => {
      if (!book.defaultView) {
        grows?.disconnect(); // this book has left the dialog
        return;
      }
      const el = scroller();
      const h = el.clientHeight;
      const max = el.scrollHeight - h;
      const top = el.scrollTop;
      const permille = max > 0 ? Math.round(Math.min(1, Math.max(0, top / max)) * 1000) : 1000;
      const mark = max <= 0 || top >= max - 2 ? h : h / 3;
      let lo = 0, hi = heads.length - 1, at = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (heads[mid]!.getBoundingClientRect().top <= mark) {
          at = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      const title = at >= 0 ? (heads[at]!.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
      setWhere((w) => (w && w.permille === permille && w.title === title && w.lang === lang ? w : { permille, title, lang, dir: rtl ? 'rtl' : 'ltr' }));
    };
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      const run = () => {
        queued = false;
        measure();
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
      else setTimeout(run, 0);
    };
    book.addEventListener('scroll', later, { passive: true });
    book.defaultView?.addEventListener('resize', later);
    // the book growing after it arrived (a typeface or a picture landing late): this page's ResizeObserver on the
    // frame's <body> (measured, Chromium headless: it fires when the frame's content grows, the frame running no script)
    if (typeof ResizeObserver === 'function' && book.body) {
      try {
        grows = new ResizeObserver(later);
        grows.observe(book.body);
      } catch {
        grows = null;
      }
    }
    // Escape with the focus in the book: the dialog stack's own listener is on this page's document and never hears it.
    // The reading keys are heard here too (see the header).
    book.addEventListener('keydown', (e) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        show(false);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (typing(e.target as Element | null)) return;
      const el = scroller();
      const h = el.clientHeight;
      const end = Math.max(0, el.scrollHeight - h);
      const to = proofKeyTarget(e.key, e.shiftKey, rtl, el.scrollTop, Math.max(h - 2 * line(), Math.round(h / 2)), end);
      if (to === null) return;
      e.preventDefault();
      el.scrollTop = Math.max(0, Math.min(end, to));
      later();
    });
    // a link that leaves the book is stopped where it is pressed; one inside the book is the browser's own jump
    const onLink = (e: Event) => {
      const at = e.target as Element | null;
      const a = at && typeof at.closest === 'function' ? at.closest('a, area') : null;
      if (!a || staysInBook(a, book)) return;
      e.preventDefault();
      setNotice('off');
    };
    book.addEventListener('click', onLink);
    book.addEventListener('auxclick', onLink);
    measure();
    // the keys work at once: the book has the focus
    try {
      f.focus({ preventScroll: true });
    } catch {
      /* the frame went away */
    }
  };
  const onLoad = (e: { currentTarget: HTMLIFrameElement }) => {
    loads.current++;
    if (loads.current < 2) {
      listen(e.currentTarget); // the book itself
      return;
    }
    // the frame loaded something else (nothing above stopped it): the book again, and the reason in words
    loads.current = 0;
    setWhere(null);
    setFrameNo((n) => n + 1);
    setNotice('back');
  };

  /* ---- 1.0's Print Interior View, and the way back ---- */
  const watching = useRef<(() => void) | null>(null);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => () => watching.current?.(), []);
  const printPages = useCallback(() => {
    const opener = document.getElementById('btnOpenSpreads');
    const view = document.getElementById('modalPrintView');
    const screen = document.getElementById('modalExport');
    if (!opener) return;
    watching.current?.();
    // true while the click made here is being heard: 1.0's own button, pressed by the writer later, ends the watch
    let ours = false;
    if (view) {
      let seen = false;
      const off: (() => void)[] = [];
      const stop = () => {
        off.forEach((f) => f());
        watching.current = null;
      };
      const mo = new MutationObserver(() => {
        if (view.classList.contains('open')) seen = true;
        else if (seen) {
          stop();
          back.current();
        }
      });
      mo.observe(view, { attributes: true, attributeFilter: ['class'] });
      off.push(() => mo.disconnect());
      // the view never opened and the writer went on (the export screen opened again, or 1.0's own button was
      // pressed): this watch is over, so 1.0's button stays what it was
      if (screen) {
        const so = new MutationObserver(() => {
          if (!seen && screen.classList.contains('open') && !ours) stop();
        });
        so.observe(screen, { attributes: true, attributeFilter: ['class'] });
        off.push(() => so.disconnect());
      }
      const own = () => {
        if (!ours) stop();
      };
      opener.addEventListener('click', own, true);
      off.push(() => opener.removeEventListener('click', own, true));
      watching.current = stop;
    }
    ours = true;
    try {
      opener.click();
    } finally {
      // the click's own task: 1.0's listener closes the export screen now, or once its pictures are warm
      setTimeout(() => {
        ours = false;
      }, 0);
    }
  }, []);

  return (
    <>
      <div className="exp-proof-txt">
        <h3>
          <Icon name="Eye" />
          {t('proof.h')}
        </h3>
        <p>{t('proof.sub')}</p>
      </div>
      <div className="fmt-actions">
        <button className="tb-btn" id="btnProofRead" type="button" onClick={() => show(true)}>
          <Icon name="ScrollText" />
          {t('proof.read')}
        </button>
        <button className="tb-btn" id="btnProofPrint" type="button" onClick={printPages}>
          <Icon name="BookOpen" />
          {t('proof.print')}
        </button>
      </div>
      <Dialog open={open} onClose={() => show(false)} id="modalProof" z={70} labelledBy="proofH" describedBy="proofNote" className="wide proof-modal">
        <h2>
          <Icon name="ScrollText" />
          <span id="proofH">{t('proof.title')}</span>
        </h2>
        <p className="m-sub" id="proofNote">
          {t('proof.note')}
        </p>
        {shown.kind === 'book' ? (
          <>
            {/* Tab stays in the dialog: the browser itself walks the Tab order through the frame's links, so Shift+Tab
                from the frame's first link would land on whatever stands before the frame in the page (the export
                screen, under this dialog). This stop takes that step and hands it to Close, the dialog's last control.
                It is not in the dialog stack's own list (aria-hidden), so Tab from Close still goes to the frame. */}
            <span className="proof-guard" tabIndex={0} aria-hidden="true" onFocus={() => document.getElementById('btnProofClose')?.focus()} />
            <iframe key={frameNo} className="proof-frame" title={t('proof.frame')} sandbox="allow-same-origin" referrerPolicy="no-referrer" src={shown.url} tabIndex={0} onLoad={onLoad} />
            {/* how far through the book, and the heading being read (the book's own words, in its language): the row
                runs in the book's direction, so the bar fills from the side its first page is on */}
            {where ? (
              <div className="proof-where" dir={where.dir}>
                <span className="proof-chapter" lang={where.lang || undefined}>
                  {where.title}
                </span>
                <div className="proof-bar" role="progressbar" aria-label={t('proof.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(where.permille / 10)}>
                  <span className="proof-bar-fill" style={{ inlineSize: where.permille / 10 + '%' }} />
                </div>
              </div>
            ) : null}
          </>
        ) : (
          <p className="proof-state" role={shown.kind === 'failed' ? 'alert' : 'status'}>
            {shown.kind === 'preparing' ? t('proof.preparing') : shown.kind === 'empty' ? t('proof.empty') : t('proof.failed', { error: shown.error })}
          </p>
        )}
        {notice ? (
          <p className="proof-off" role="status">
            {t(notice === 'off' ? 'proof.linkOff' : 'proof.linkBack')}
          </p>
        ) : null}
        <div className="modal-actions">
          <button className="tb-btn" id="btnProofClose" type="button" onClick={() => show(false)}>
            {t('exp.close')}
          </button>
        </div>
      </Dialog>
    </>
  );
}
