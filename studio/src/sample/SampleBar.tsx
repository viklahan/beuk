import { useEffect, useRef, useState } from 'react';
import { useBook } from '../book/BookProvider';
import { BookNotArrivedError, bookIdOf, bookMeta, forgetBook } from '../book/store';
import { useStats } from '../book/stats';
import { bookState, closureIfLoaded, loadClosure, loadSample, type Closure } from '../closure/index';
import { fmtNum } from '../history/HistoryDialog';
import { useLocale } from '../i18n/LocaleProvider';
import { useConfirm } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { useStartFirstBook } from './startFirst';
import {
  deskEmpty, deskIsUntouchedSample, emptyAfterSample, ensureSamplePictures, fillSamplePictures, newBookArrival,
  preRenameArrival, sampleArrival, sampleLoaded, samplePicsMissing, sampleSigOf, setSampleRecord, staleSweep, sweepFor,
} from './sample';
import { isActiveAgoraDeskBook, useAgoraState } from '../agora/state';

/* 1.0's sample bar in the sidebar (client/index.html .sample-bar:
   #btnSampleStory, #sampleNote, #btnNewBook; renderSampleButton,
   renderSampleNoteLive, renderNewBookButton, loadSampleStory,
   removeSampleStory, startNewBook).

   Every one of the three is a whole-book replace, and goes the way
   opening a backup goes (wave 1a): 1.0's confirm when 1.0 asks
   (sample.confirmLoad* over the writer's own book; sample.confirmRemove*
   over an edited sample; newbook.confirm* always), then the snapshot
   1.0 takes, then the new book opened as a new generation — refused,
   nothing written, if another tab replaced the book while the confirm
   waited (the live check).

   Wave 1c: the quick tour link (#btnTourAgain) under the three. Left out,
   each with its wave: newbook.confirmBodyShelf and unlinking from the shelf
   (wave 7); the writing log's per-book figures (wave 3). */

export function SampleBar({ openHistory }: { openHistory?: () => void } = {}) {
  const { t, lang } = useLocale();
  const bk = useBook();
  const stats = useStats();
  const toast = useToast();
  const confirm = useConfirm();
  const startFirst = useStartFirstBook();
  const [c, setC] = useState<Closure | null>(() => closureIfLoaded());
  const [busy, setBusy] = useState(false);
  const warned = useRef(false);
  const ydoc = bk.book?.ydoc ?? null;
  const inAgora = useAgoraState().activeBook !== null;

  useEffect(() => {
    if (!c) void loadClosure().then(setC).catch(() => undefined);
  }, [c]);

  // the sample's pictures, on any book that waits for them: fetched from /assets/sample/, filled in place (1.0's
  // samplePicsWarm / samplePicsArrived); told once when they cannot be fetched
  useEffect(() => {
    if (!c || !ydoc || inAgora || isActiveAgoraDeskBook()) return;
    let alive = true;
    const book = bk.book!;
    // Task 7: the check reads the whole book (OpenBook.export()). While part of it has not arrived in this tab the export
    // refuses (BookNotArrivedError): the check waits for the chapters' text (bodiesReady), or a moment for a held
    // picture's bytes, and asks again; nothing is filled from a book that is not all here
    // (a held picture's bytes: asked again after 1 s, then twice as long each time up to 30 s — review M5: never a
    // whole export every second for the life of the tab)
    const waiting = async (): Promise<boolean> => {
      for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
        try {
          return samplePicsMissing(c, book.export()) > 0;
        } catch (e) {
          if (!(e instanceof BookNotArrivedError)) throw e;
          if (e.sections.length) await book.bodiesReady;
          else await new Promise((r) => setTimeout(r, wait));
          if (!alive) return false;
        }
      }
    };
    void waiting()
      .then((w) => {
        if (!w || !alive) return;
        return ensureSamplePictures(c).then(() => {
          if (!alive || !bk.isLive(ydoc)) return;
          const r = fillSamplePictures(c, ydoc);
          if (r.missing && !warned.current) {
            warned.current = true;
            toast(t('sample.picsOffline'), 'ImageOff');
          }
          if (!r.missing) warned.current = false;
        });
      })
      .catch(() => undefined); // the book closed or went stale while it waited: a new one runs this again
    return () => {
      alive = false;
    };
    // the open book (a new generation is a new Y.Doc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, ydoc]);

  // 1.0's sampleSweepPreRename / sampleSweepStaleCover, on a book that arrived from outside (device restore, backup):
  // an old copy of the sample is replaced by the current one, or given the current cover and author, its earlier
  // state in History first. Only a book 1.0's own tests identify as the sample is touched (sample.ts sweepFor).
  useEffect(() => {
    if (!c || !ydoc || inAgora || isActiveAgoraDeskBook() || !bk.takeOutsideArrival(ydoc)) return;
    const sw = sweepFor(c, ydoc, t('misc.untitledBook'));
    if (!sw) return;
    const history = openHistory ? { label: t('history.open'), onClick: openHistory } : undefined;
    void (async () => {
      try {
        if (sw.kind === 'prerename' || sw.staleCover) await loadSample();
        if (!bk.isLive(ydoc)) return;
        if (sw.kind === 'prerename') {
          // on its own (no writer action): it follows the desk's book, never taking the registry's last book from the
          // writer's current one (ruling R32, store.ts mayTakeLast)
          const b = await bk.replaceWith(preRenameArrival(c, ydoc), ydoc, { by: 'auto', follows: bookIdOf(ydoc) });
          if (!b) return;
          let sig: string | null = null;
          try {
            sig = sampleSigOf(c, b.ydoc);
          } catch {
            sig = null; // unknown: reads as edited, Remove asks first
          }
          setSampleRecord(b.ydoc, sig);
          toast(t('sample.legacyUpdated', { old: sw.oldTitle }), 'BookOpen', history);
        } else {
          const untouched = deskIsUntouchedSample(c, ydoc);
          const snapped = staleSweep(c, ydoc, sw, untouched);
          if (untouched) {
            let sig: string | null = null;
            try {
              sig = sampleSigOf(c, ydoc);
            } catch {
              sig = null;
            }
            setSampleRecord(ydoc, sig);
          }
          if (snapped) toast(t(sw.oldAuthor ? 'sample.authorUpdated' : 'sample.coverUpdated'), sw.oldAuthor ? 'BookOpen' : 'Image', history);
        }
      } catch {
        /* fail-safe: a sweep that cannot finish leaves the book as it was */
      }
    })();
    // the book that arrived (a new generation is a new Y.Doc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, ydoc]);

  if (!c || inAgora) return null;
  const loaded = sampleLoaded(ydoc);
  const live = stats?.words ?? 0;
  // 1.0's sampleShippedWords is the sample counted as the stats count the desk; 1.0 ships that count as SAMPLE_WORDS
  // (test/sample.test.tsx holds them equal), so the button states it without loading the sample's text (wave 1c)
  const shipped = c.api.SAMPLE_WORDS;

  /** 1.0's loadSampleStory → applySampleBookSync. */
  const load = async () => {
    if (isActiveAgoraDeskBook()) {
      toast(t('agora.guardBlocked'), 'Info');
      return;
    }
    const from = ydoc;
    if (from && sampleLoaded(from)) return;
    const untouched = deskIsUntouchedSample(c, from);
    if (from && !deskEmpty(c, from) && !untouched) {
      // the title only: read from the book's meta value (no whole-book export, so no chapter has to have arrived)
      const title = String(bookMeta(from).title || '') || t('misc.untitledBook');
      const ok = await confirm({ title: t('sample.confirmLoadTitle'), body: t('sample.confirmLoadBody', { title }), yes: t('sample.confirmLoadYes'), no: t('confirm.keep') });
      if (ok !== true) return;
    }
    try {
      await loadSample(); // the sample's text is its own chunk, fetched now
    } catch {
      return toast(t('local.blocked'), 'HardDrive');
    }
    if (from ? !bk.isLive(from) : bk.book !== null) return toast(t('next.bookReplaced'), 'Info');
    const doc = sampleArrival(c, from, untouched);
    const b = await bk.replaceWith(doc, from);
    if (!b) {
      if (from && !bk.isLive(from)) toast(t('next.bookReplaced'), 'Info');
      return;
    }
    let sig: string | null = null;
    try {
      sig = sampleSigOf(c, b.ydoc);
    } catch {
      sig = null; // unknown: the sample reads as edited, Remove asks first
    }
    setSampleRecord(b.ydoc, sig);
    const { state } = bookState(c, b.ydoc);
    c.setState(state);
    toast(t('toast.sampleLoaded', { words: fmtNum(c.api.bookWordTotal(), lang), chapters: state.sections.filter((x) => x.type === 'chapter').length }), 'BookOpen');
  };

  /** 1.0's removeSampleStory → clearDeskToEmpty. */
  const remove = async () => {
    if (isActiveAgoraDeskBook()) {
      toast(t('agora.guardBlocked'), 'Info');
      return;
    }
    const from = ydoc;
    if (!from || !sampleLoaded(from)) return;
    if (!deskIsUntouchedSample(c, from)) {
      const ok = await confirm({ title: t('sample.confirmRemoveTitle'), body: t('sample.confirmRemoveBody'), yes: t('sample.confirmRemoveYes'), no: t('sample.keepReading') });
      if (ok !== true) return;
    }
    if (!bk.isLive(from)) return toast(t('next.bookReplaced'), 'Info');
    const sampleId = bk.book!.id;
    const doc = emptyAfterSample(c, from);
    const b = await bk.replaceWith(doc, from);
    if (!b) return;
    void forgetBook(sampleId); // nothing of the sample stays behind on this device (BEUK:remnants)
    toast(t('toast.sampleRemoved'), 'BookX');
  };

  /** 1.0's startNewBook → startNewBookNow. */
  const startNew = async () => {
    if (isActiveAgoraDeskBook()) {
      toast(t('agora.guardBlocked'), 'Info');
      return;
    }
    const from = ydoc;
    if (!from) return void (await startFirst()); // a first visit: there is no book yet, so this opens the first one
    if (sampleLoaded(from)) return remove();
    if (deskEmpty(c, from)) return toast(t('newbook.already'), 'File');
    const ok = await confirm({ title: t('newbook.confirmTitle'), body: t('newbook.confirmBody'), yes: t('newbook.yes'), no: t('newbook.no') });
    if (ok !== true) return;
    if (!bk.isLive(from)) return toast(t('next.bookReplaced'), 'Info');
    const { doc } = newBookArrival(c, from, t('newbook.snap'));
    const b = await bk.replaceWith(doc, from);
    if (!b) return;
    toast(t('newbook.done'), 'FilePlus');
  };

  const run = (fn: () => Promise<void>) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sample-bar">
      <button type="button" className="side-btn sample-btn" id="btnSampleStory" aria-busy={busy || undefined} onClick={run(loaded ? remove : load)}>
        <Icon name={loaded ? 'BookX' : 'BookOpen'} />
        {loaded ? t('side.sampleRemove') : t('side.sampleLoad', { n: fmtNum(shipped, lang), count: shipped })}
      </button>
      <p className="sample-note" id="sampleNote">
        {loaded ? t('side.sampleNoteLoaded', { n: fmtNum(live, lang), count: live }) : t('side.sampleNoteLoad')}
      </p>
      {/* BEUK:newbook — always there (V, 2026-11-21): a writer should never have to hunt for the way to a fresh desk.
          startNew decides what the press means: with no book on this device it opens the first one, over the sample
          it removes the sample, on an empty book it says the desk is ready, and over a book of one's own it asks
          first and keeps that book in History. */}
      <button type="button" className="tour-again" id="btnNewBook" title={t('newbook.title')} onClick={run(startNew)}>
        {t('newbook.btn')}
      </button>
      {/* BEUK:tour — the replay link; tour/tour.ts starts it (1.0's tourInit listens on #btnTourAgain). The space is
          1.0's: its two links are inline-blocks with a line break between them in the markup */}
      {' '}
      <button type="button" className="tour-again" id="btnTourAgain">
        {t('tour.show')}
      </button>
    </div>
  );
}

