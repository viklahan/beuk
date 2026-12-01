import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { BeukProgress } from '../shell/BeukProgress';
import { useLocale } from '../i18n/LocaleProvider';
import { useToast } from '../shell/Toasts';
import { CANCELLABLE, deskBusyCancel, deskBusyJob, deskBusySubscribe, deskBusyUi, deskBusyVersion, type DeskJob, type DeskStage } from './deskJob';

/* The overlay while a book is brought to the desk (deskJob.ts): the import's own overlay (client/index.html
   BEUK:importbusy, #importBusy — its classes, its card, its keys' manner) with the Beuk progress bar (BEUK:progressbar,
   src/shell/progress.ts), so the studio has one busy look.
   - it is put on <body> and everything else on <body> is inert while it shows: nothing under it takes a click, the
     focus or a key. Keys are caught at the window, before any dialog under it hears them: Escape is Cancel while Cancel
     is offered (and never reaches a dialog below), Tab stays on the overlay; a focus that lands anywhere else (a click
     on the backdrop) is brought back;
   - the card names the book and the stage. A counted stage (pictures fetched, chapters saved or loaded, of the whole)
     puts the boat at that fraction, the fill behind it, and gives the track (role progressbar) its value; any other
     stage leaves the boat bobbing at the start with no fill and no aria-valuenow: never a made-up number. A screen
     reader hears each stage once, as it begins (a polite live region of its own), never every count;
   - Cancel only in a stage that has written nothing (CANCELLABLE); in any other the button is off and the note says why
     (a move to the new way of keeping books has its own note);
   - when it goes: a book that reached the desk puts the focus in its editor; a cancelled switch gives it back to what
     had it (the shelf's button, its dialog still open);
   - a quiet job (the import's own write, under #importBusy) draws nothing here. */

const COUNTED: ReadonlySet<DeskStage> = new Set<DeskStage>(['pictures', 'chapters', 'save']);

const focusOn = (el: HTMLElement | null | undefined): void => {
  try {
    el?.focus({ preventScroll: true });
  } catch {
    /* focus is a courtesy */
  }
};
/** The chapter editor of the book on the desk (as CloudHost's focusEditor reaches it). */
const focusEditor = (): boolean => {
  const h = document.getElementById('manuscript') as (HTMLElement & { beukEditor?: { commands: { focus: () => unknown } } }) | null;
  if (!h?.beukEditor) return false;
  try {
    h.beukEditor.commands.focus();
    return true;
  } catch {
    return false;
  }
};
/** An element the focus can go back to: still in the page and drawn (a button in a dialog closed since is neither). */
const canTake = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && el.isConnected && el !== document.body && el.getClientRects().length > 0;

export function DeskBusy() {
  const { t } = useLocale();
  const toast = useToast();
  deskBusyUi.cancelled = () => toast(t('deskbusy.cancelled'), 'X');
  useSyncExternalStore(deskBusySubscribe, deskBusyVersion, deskBusyVersion);
  const job = deskBusyJob();
  // put up OVERLAY_DELAY_MS into the job (deskJob.ts `visible`): a book that lands in a blink never puts anything over the
  // page (and never takes the focus); until then a second book is still refused by the job itself
  const shown = !!job && !job.quiet && job.visible;
  const box = useRef<HTMLDivElement | null>(null);
  const cancelBtn = useRef<HTMLButtonElement | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  const last = useRef<DeskJob | null>(null);
  const can = !!job && CANCELLABLE.has(job.stage) && !job.cancelled;
  const canRef = useRef(can);
  canRef.current = can;
  // the stage a screen reader is told, once per stage (its words as the stage began)
  const said = useRef<{ stage: DeskStage | null; words: string }>({ stage: null, words: '' });

  const into = (): void => focusOn(canRef.current ? cancelBtn.current : card.current);

  // the focus: on Cancel when it is offered, else on the card
  useLayoutEffect(() => {
    if (!shown) return;
    last.current = job;
    const b = box.current;
    if (!b) return;
    const at = document.activeElement;
    if (!b.contains(at) || (at === cancelBtn.current && !can)) into();
  });

  // while it shows: the rest of <body> inert, keys caught before anything below hears them, the focus kept on it
  useEffect(() => {
    if (!shown) return;
    const b = box.current;
    if (!b) return;
    const made: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el === b || el.hasAttribute('inert')) continue;
      el.setAttribute('inert', '');
      made.push(el);
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        deskBusyCancel();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopImmediatePropagation();
        into();
        return;
      }
      if (!b.contains(e.target as Node)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const onFocus = (e: FocusEvent): void => {
      if (!b.contains(e.target as Node)) into();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus, true);
      for (const el of made) el.removeAttribute('inert');
    };
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // when it goes: into the editor of the book that arrived; back to what had the focus when the switch was cancelled
  useEffect(() => {
    if (shown) return;
    const j = last.current;
    last.current = null;
    if (!j) return;
    const at = document.activeElement;
    if (at && at !== document.body) return; // something has the focus already
    if (j.cancelled) {
      if (canTake(j.back)) focusOn(j.back);
      return;
    }
    // the new book's editor is drawn in the frames after the desk changes
    let tries = 0;
    const go = (): void => {
      const now = document.activeElement;
      if (now && now !== document.body) return;
      if (focusEditor()) return;
      if (++tries < 10) setTimeout(go, 50);
      else if (canTake(j.back)) focusOn(j.back);
    };
    setTimeout(go, 0);
  }, [shown]);

  if (!shown) return null;
  const counted = COUNTED.has(job.stage) && job.total > 0;
  // a counted stage with nothing to count says what it is doing without a number
  const plain: Record<string, string> = { save: 'deskbusy.saveAll', pictures: 'deskbusy.fetch', chapters: 'deskbusy.device' };
  const words = counted
    ? t(('deskbusy.' + job.stage) as 'deskbusy.save', { done: job.n, total: job.total })
    : t((plain[job.stage] ?? 'deskbusy.' + job.stage) as 'deskbusy.read');
  if (said.current.stage !== job.stage) said.current = { stage: job.stage, words };
  const note = can ? null : job.stage === 'move' ? t('deskbusy.moveNote') : t('deskbusy.noCancel');
  return createPortal(
    <div
      className="ir-busy"
      id="deskBusy"
      ref={box}
      // a press on the backdrop keeps the focus where it is (on the overlay), never on <body>
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
    >
      <div className="ir-busy-card" ref={card} role="dialog" aria-modal="true" aria-labelledby="deskBusyTitle" aria-describedby="deskBusyStage" tabIndex={-1}>
        <p className="ir-busy-title" id="deskBusyTitle">
          {t('deskbusy.title')}
        </p>
        <p className="ir-busy-file" id="deskBusyBook">
          {job.title}
        </p>
        {/* the Beuk progress bar: the track is the progressbar, the boat a picture; a new stage starts a new bar */}
        <BeukProgress key={job.stage} id="deskBusyBar" label={t('deskbusy.bar')} done={counted ? job.n : 0} total={counted ? job.total : 0} text={words} />
        {/* what is seen moves with every count; what is said is the stage, once, as it begins */}
        <p className="ir-busy-stage" id="deskBusyStage">
          {words}
        </p>
        <p className="sr-only" id="deskBusySaid" aria-live="polite">
          {said.current.words}
        </p>
        {note && (
          <p className="ir-busy-note" id="deskBusyNote">
            {note}
          </p>
        )}
        <div className="ir-busy-actions">
          <button className="tb-btn" id="btnDeskBusyCancel" type="button" ref={cancelBtn} disabled={!can} onClick={() => deskBusyCancel()}>
            {t('deskbusy.cancel')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
