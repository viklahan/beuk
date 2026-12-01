import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent } from 'react';
import { BeukProgress } from '../shell/BeukProgress';
import { useLocale } from '../i18n/LocaleProvider';
import { useToast } from '../shell/Toasts';
import { CANCELLABLE, deskBusyCancel, deskBusyJob, deskBusySubscribe, deskBusyUi, deskBusyVersion, type DeskStage } from './deskJob';

/* The overlay while a book is brought to the desk (deskJob.ts): the import's own overlay (client/index.html
   BEUK:importbusy, #importBusy — its classes, its card, its keys' manner) with the Beuk progress bar (BEUK:progressbar,
   src/shell/progress.ts), so the studio has one busy look.
   - the page under it is greyed and takes no click; Tab stays on the overlay; Escape is Cancel while Cancel is offered;
   - the card names the book and the stage. A counted stage (pictures fetched, chapters saved or loaded, of the whole)
     puts the boat at that fraction, the fill behind it, and gives the track (role progressbar) its value; any other
     stage leaves the boat bobbing at the start with no fill and no aria-valuenow: never a made-up number;
   - Cancel only in a stage that has written nothing (CANCELLABLE); in any other the button is off and the note says why
     (a move to the new way of keeping books has its own note);
   - a quiet job (the import's own write, under #importBusy) draws nothing here. */

const COUNTED: ReadonlySet<DeskStage> = new Set<DeskStage>(['pictures', 'chapters', 'save']);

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
  const backRef = useRef<Element | null>(null);
  const can = !!job && CANCELLABLE.has(job.stage) && !job.cancelled;

  // the focus: on Cancel when it is offered, else on the card; given back when the overlay goes
  useLayoutEffect(() => {
    if (!shown) return;
    if (job.back && !backRef.current) backRef.current = job.back;
    const b = box.current;
    if (!b) return;
    const at = document.activeElement;
    if (!b.contains(at) || (at === cancelBtn.current && !can)) {
      const to = can ? cancelBtn.current : card.current;
      try {
        to?.focus({ preventScroll: true });
      } catch {
        /* focus is a courtesy */
      }
    }
  });
  useEffect(() => {
    if (shown) return;
    const back = backRef.current;
    backRef.current = null;
    if (!back) return;
    const at = document.activeElement;
    if ((!at || at === document.body) && back instanceof HTMLElement && back.isConnected && back !== document.body) {
      try {
        back.focus({ preventScroll: true });
      } catch {
        /* focus is a courtesy */
      }
    }
  }, [shown]);

  if (!shown) return null;
  const counted = COUNTED.has(job.stage) && job.total > 0;
  // a counted stage with nothing to count says what it is doing without a number
  const plain: Record<string, string> = { save: 'deskbusy.saveAll', pictures: 'deskbusy.fetch', chapters: 'deskbusy.device' };
  const words = counted
    ? t(('deskbusy.' + job.stage) as 'deskbusy.save', { done: job.n, total: job.total })
    : t((plain[job.stage] ?? 'deskbusy.' + job.stage) as 'deskbusy.read');
  const note = can ? null : job.stage === 'move' ? t('deskbusy.moveNote') : t('deskbusy.noCancel');
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      deskBusyCancel();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      (can ? cancelBtn.current : card.current)?.focus();
    }
  };
  return (
    <div className="ir-busy" id="deskBusy" ref={box} onKeyDown={onKey}>
      <div className="ir-busy-card" ref={card} role="dialog" aria-modal="true" aria-labelledby="deskBusyTitle" aria-describedby="deskBusyStage" tabIndex={-1}>
        <p className="ir-busy-title" id="deskBusyTitle">
          {t('deskbusy.title')}
        </p>
        <p className="ir-busy-file" id="deskBusyBook">
          {job.title}
        </p>
        {/* the Beuk progress bar: the track is the progressbar, the boat a picture; a new stage starts a new bar */}
        <BeukProgress key={job.stage} id="deskBusyBar" label={t('deskbusy.bar')} done={counted ? job.n : 0} total={counted ? job.total : 0} text={words} />
        <p className="ir-busy-stage" id="deskBusyStage" aria-live="polite">
          {words}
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
    </div>
  );
}
