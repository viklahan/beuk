import { useEffect, useRef, useState } from 'react';
import { BeukProgress } from '../shell/BeukProgress';
import { useBook } from '../book/BookProvider';
import { exportRefusalText, exportRefused } from '../export/state';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { applyTheme, getTheme } from '../theme/theme';
import { loadViewerBook } from './data';
import { loadPlace, savePlace } from './place';
import type { UiKey } from '../i18n/strings';
import type { ViewMode } from './types';
import { createBookViewer, type BookViewerHandle } from './viewer';

/* The book viewer's dialog (Export → "See the whole book first"): the whole window, on the dialog stack (Escape closes
   it; with the contents open, Escape closes the contents first). It says in words while the book is being set, when
   there is nothing in it, and an error. The viewer itself is ./viewer.ts. */

type Shown = { kind: 'preparing' } | { kind: 'book' } | { kind: 'empty' } | { kind: 'waiting'; text: string } | { kind: 'failed'; error: string };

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

/** The open viewer, for the tests and the e2e (window.beukViewer). */
export const viewerSeam: { handle: BookViewerHandle | null } = { handle: null };

export function BookViewer({ open, mode, onClose }: { open: boolean; mode: ViewMode; onClose: () => void }) {
  const { t } = useLocale();
  /* the remembered place is per book (its id), in this device's storage, never in the book */
  const bookId = useBook().book?.id ?? '';
  const idRef = useRef(bookId);
  idRef.current = bookId;
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Shown>({ kind: 'preparing' });
  const close = useRef(onClose);
  close.current = onClose;
  const tr = useRef(t);
  tr.current = t;

  useEffect(() => {
    if (!open) return;
    setShown({ kind: 'preparing' });
    let handle: BookViewerHandle | null = null;
    let dead = false;
    const cancel = afterPaint(() => {
      loadViewerBook(tr.current('misc.untitledBook'), mode)
        .then((book) => {
          if (dead) return;
          /* Agora 0B: no book because the export refused (a chapter on its way in this tab): the reason, never "empty" */
          const refused = book ? null : exportRefused();
          if (refused) {
            setShown({ kind: 'waiting', text: exportRefusalText(refused) });
            return;
          }
          if (!book || (!book.print && !book.ebook && !book.ebookLater && !book.printLater)) {
            setShown({ kind: 'empty' });
            return;
          }
          if (!host.current) return;
          const t0 = performance.now();
          handle = createBookViewer(host.current, book, {
            t: (k, p) => tr.current(k as UiKey, p),
            toggleTheme: () => void applyTheme(getTheme() === 'paper' ? 'candlelight' : 'paper'),
            place: { print: loadPlace(idRef.current, 'print'), ebook: loadPlace(idRef.current, 'ebook') },
            remember: (m, p) => {
              if (m === 'print') savePlace(idRef.current, 'print', p as { spread: number; open: boolean });
              else savePlace(idRef.current, 'ebook', p as { section: string; frac: number });
            },
            close: () => close.current(),
          });
          if (mode === 'ebook') handle.setMode('ebook');
          try {
            performance.measure('bv:viewer', { start: t0, end: performance.now() });
          } catch {
            /* no timeline */
          }
          viewerSeam.handle = handle;
          (window as unknown as { beukViewer?: unknown }).beukViewer = { state: () => handle?.state() ?? null };
          setShown({ kind: 'book' });
        })
        .catch((e: unknown) => {
          if (!dead) setShown({ kind: 'failed', error: e instanceof Error && e.message ? e.message : String(e) });
        });
    });
    return () => {
      dead = true;
      cancel();
      handle?.destroy();
      if (viewerSeam.handle === handle) {
        viewerSeam.handle = null;
        (window as unknown as { beukViewer?: unknown }).beukViewer = undefined;
      }
    };
  }, [open, mode]);

  /* once the book is shown, the focus is on the viewer itself (its keys work at once; no control is focused, so no
     tip shows), not on the first control the dialog stack found while the book was being set */
  useEffect(() => {
    if (shown.kind !== 'book') return;
    const v = host.current?.querySelector<HTMLElement>('.bv-viewer');
    try {
      v?.focus({ preventScroll: true });
    } catch {
      /* gone */
    }
  }, [shown.kind]);

  return (
    <Dialog open={open} onClose={onClose} id="modalBookViewer" z={70} labelledBy="bvTitle" className="bv-modal">
      <h2 id="bvTitle" className="bv-sr">
        {t('proof.title')}
      </h2>
      <div className="bv-host" ref={host} />
      {shown.kind !== 'book' ? (
        <div className="bv-state">
          <p role={shown.kind === 'failed' ? 'alert' : 'status'}>
            {shown.kind === 'preparing' ? t('proof.preparing') : shown.kind === 'empty' ? t('proof.empty') : shown.kind === 'waiting' ? shown.text : t('proof.failed', { error: shown.error })}
          </p>
          {/* BEUK:taskbusy — the Beuk progress bar while the book is prepared (its faces, the print bake, the model): no count
              to show, so the boat bobs and the words above carry the meaning */}
          {shown.kind === 'preparing' && <BeukProgress id="bvPreparingBar" label={t('proof.preparing')} />}
          <button className="tb-btn" type="button" id="btnBookViewerCloseState" onClick={onClose}>
            {t('exp.close')}
          </button>
        </div>
      ) : null}
    </Dialog>
  );
}
