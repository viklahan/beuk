import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBook } from '../book/BookProvider';
import { closureIfLoaded, pageToast, type Closure } from '../closure/index';
import { useToast } from '../shell/Toasts';
import { toastIcon } from '../style/StyleTab';
import { translateCover } from '../cover/CoverMaker';
import markup from '../generated/import-markup.json';
import { useLocale } from '../i18n/LocaleProvider';
import { drawIcons } from '../insights/insights';
import { setSampleRecord, sampleSigOf } from '../sample/sample';
import { StackEntry, useConfirm } from '../shell/Dialog';
import { guardRoots } from '../style/session';
import { desk } from '../environment/page';
import { allTextArrived, whenAllArrived } from '../book/store';
import { serializeIfLoaded } from '../export/state';
import { leavesDialog } from '../export/ExportModal';
import { bringOffer } from './bring';
import { ImportWaits, deskSettled, importBegin, importPending, importRun, importUi, importWire } from './import';
import { isActiveAgoraDeskBook } from '../agora/state';

/** A chapter of the open book has not arrived in this tab (an import session would refuse: ImportWaits). */
const importWaits = (): boolean => !!desk.ydoc && !allTextArrived(desk.ydoc);

/** importRun, or — while a chapter of the open book has not arrived in this tab (ImportWaits) — the same call again
 *  the moment it has (for 1.0's own housekeeping of the report and its reopen button, nothing the writer asked now). */
function importWhenHere(fn: Parameters<typeof importRun>[0]): void {
  try {
    importRun(fn);
  } catch (e) {
    const y = desk.ydoc;
    if (!(e instanceof ImportWaits) || !y) throw e;
    void whenAllArrived(y).then(() => {
      if (desk.ydoc === y) importWhenHere(fn);
    });
  }
}

/* Step 5 wave 6 (G1, G2): 1.0's import in the studio — its markup, verbatim (client/index.html #importSummary and #irReopen
   under the Import button, #modalImportReport, #fileInput; extracted at build time into src/generated/import-markup.json),
   wired by 1.0's own initImport (its #btnImport is the sidebar's Import Document) and initImportReport. Nothing in it is
   React's: React puts the markup in place once (outside the book's generations: an import opens a new one, and the
   summary and the report stay over it), gives its words (1.0's data-i18n), puts the open report on the dialog stack,
   and runs every event on the report and the summary in an import session (src/import/import.ts). Every HTML string
   1.0 writes into them goes through the Style session's cleaner (guardRoots). */

/** 1.0's listeners on the report and the summary are all click listeners (initImport, initImportReport). */
const EVENTS = ['click'] as const;
/** The import dialogs' close controls (R50): the report's Close ("Open my book") and the summary's close. */
export const IMPORT_CLOSE = '#btnIrClose, #btnImportSummaryClose';
/** Every click on `root` opens an import session before 1.0's listener runs; its arrival back at the window (or the next
 *  task) closes it, writing what changed. While a whole-book write is in flight (an import, Undo the whole import), a
 *  click is HELD: kept, and given again to the same element (or the button of the same report item, redrawn) once the new
 *  book is open — the book it acts on is the one being written, so it waits for it (V's ruling 2026-11-04). */
export function importGuard(root: HTMLElement): () => void {
  const off: (() => void)[] = [];
  const held: (() => void)[] = [];
  const replay = () => {
    // the next task: the new generation is open (and, should another write have started, wait for it too)
    setTimeout(() => {
      const p = importPending();
      if (p) return void p.finally(replay);
      // (and the desk names the new book: drawn a moment after the write)
      void deskSettled().then(() => {
        for (const f of held.splice(0)) f();
      });
    }, 0);
  };
  for (const type of EVENTS) {
    let end: (() => void) | null = null;
    const open = (e: Event) => {
      const p = importPending();
      if (p) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const el = e.target instanceof Element ? e.target : null;
        const item = el?.closest('[data-irundo]')?.getAttribute('data-irundo') ?? null;
        held.push(() => {
          const again = el && el.isConnected ? el : item ? root.querySelector(`[data-irundo="${CSS.escape(item)}"]`) : null;
          if (again instanceof HTMLElement) again.click();
        });
        if (held.length === 1) void p.finally(replay);
        return;
      }
      end?.();
      try {
        end = importBegin();
      } catch (err) {
        // a chapter of the open book has not arrived in this tab: 1.0's listener does not run, and the writer is told why
        if (!(err instanceof ImportWaits)) throw err;
        end = null;
        // R50 (R47's rule): the writer can always leave — the report's Close ("Open my book"), the summary's close and
        // a click on the report's backdrop go through (1.0's handlers only hide them: irCloseReport, the summary's
        // style.display); only what would act on the book waits
        if (leavesDialog(root, e, IMPORT_CLOSE)) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        pageToast.fn(err.userMessage, 'alert-triangle');
        return;
      }
      const mine = end;
      setTimeout(() => {
        if (end === mine) {
          end = null;
          mine?.();
        }
      }, 0);
    };
    const close = () => {
      const e2 = end;
      end = null;
      if (!e2) return;
      e2();
    };
    root.addEventListener(type, open, true);
    window.addEventListener(type, close);
    off.push(() => {
      root.removeEventListener(type, open, true);
      window.removeEventListener(type, close);
      close();
    });
  }
  return () => off.forEach((f) => f());
}

let built = false;
export const IMPORT_BUILT_EVENT = 'beuk:import';
/** Whether 1.0's Import button is wired (the sidebar's button and the tour's last step wait for it). */
export const importBuilt = (): boolean => built;
function setBuilt(v: boolean): void {
  built = v;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(IMPORT_BUILT_EVENT));
}

/** The sidebar's slot (right under the Import button): 1.0's #importSummary and #irReopen go in it. */
export const IMPORT_SLOT = 'importSlot';

export function ImportHost() {
  const { t, lang } = useLocale();
  const bk = useBook();
  const confirm = useConfirm();
  const toast = useToast();
  const tRef = useRef(t);
  tRef.current = t;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  // 1.0's import toasts outside any part's call (its refusals, "Imported …") reach the page's toaster — also on a device
  // with no book yet, where nothing else has set it (the cover maker sets the same toaster once a book is open)
  pageToast.fn = (msg, icon) => toast(msg, toastIcon(icon));
  const host = useRef<HTMLDivElement | null>(null);
  const back = useRef<HTMLElement | null>(null);
  const closure = useRef<Closure | null>(null);
  const [open, setOpen] = useState(false);
  const live = useRef(bk);
  live.current = bk;
  if (!host.current && typeof document !== 'undefined') {
    host.current = document.createElement('div');
    host.current.className = 'im-host';
  }
  importUi.confirm = (o) => confirm(o as never);
  importUi.replace = async (doc, from) => {
    if (isActiveAgoraDeskBook()) {
      toastRef.current(tRef.current('agora.guardImportTitle'), 'Info');
      return null;
    }
    // BEUK:deskbusy: the import's own overlay (#importBusy) is up; its write takes the desk's lock without a second one
    const b = await live.current.replaceWith(doc, from, undefined, { quiet: true });
    return b ? b.ydoc : null;
  };
  const pendingImportTour = useRef<{ title: string; chapters: number } | null>(null);
  const wasReportOpen = useRef(false);
  const importFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const emitImportTour = () => {
    const info = pendingImportTour.current;
    if (!info) return;
    pendingImportTour.current = null;
    if (importFallbackTimer.current) {
      clearTimeout(importFallbackTimer.current);
      importFallbackTimer.current = null;
    }
    window.dispatchEvent(new CustomEvent('beuk:first-import', { detail: info }));
  };

  importUi.onImported = (info) => {
    pendingImportTour.current = info;
    if (importFallbackTimer.current) clearTimeout(importFallbackTimer.current);
    // If the Import Report does not open for this file, still offer the post-import tour once settled
    importFallbackTimer.current = setTimeout(() => {
      if (!back.current?.classList.contains('open')) emitImportTour();
    }, 950);
  };

  importUi.sampleArrived = (ydoc) => {
    const c = closureIfLoaded();
    let sig: string | null = null;
    try {
      sig = c ? sampleSigOf(c, ydoc) : null;
    } catch {
      sig = null; // unknown: the sample reads as edited (wave 1c's fail-safe)
    }
    setSampleRecord(ydoc, sig);
  };

  // wired once the desk has started (with a book, or none yet: an import onto the empty desk opens the first one)
  const bookOpen = bk.phase !== 'starting';
  useLayoutEffect(() => {
    const el = host.current;
    const slot = document.getElementById(IMPORT_SLOT);
    if (!el || !slot || !bookOpen) return;
    document.body.appendChild(el);
    let alive = true;
    const off: (() => void)[] = [];
    // Capture clicks on #btnImport before 1.0's native listener so an active Agora circle cannot be replaced by an import.
    const onImportCapture = (e: Event) => {
      const target = e.target instanceof Element ? e.target.closest('#btnImport') : null;
      if (!target || !isActiveAgoraDeskBook()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      toastRef.current(tRef.current('agora.guardImportTitle'), 'Info');
    };
    document.addEventListener('click', onImportCapture, true);
    off.push(() => document.removeEventListener('click', onImportCapture, true));
    void importWire()
      .then((c) => {
        if (!alive) return;
        closure.current = c;
        // 1.0's import opens a zip and an EPUB with JSZip (1.0 loads it with the page; 5a loads it when a book opens, and
        // a device with no book yet has none open)
        void importUi.jszip();
        // 1.0's own static markup (no script, no handler: the extractor checks): the summary and the reopen button under
        // the Import button, as 1.0 has them; the report, the file input and the overlay over the page while an import
        // runs (BEUK:importbusy: 1.0's handleImportFile draws it, its initImport wires its Cancel) at the end of the page
        slot.innerHTML = markup.summary + markup.reopen;
        el.innerHTML = markup.report + markup.fileInput + markup.busy;
        const modal = el.querySelector<HTMLElement>('#modalImportReport')!;
        back.current = modal;
        drawIcons(slot);
        drawIcons(el);
        translateCover(c, slot);
        translateCover(c, el);
        for (const r of [modal, slot]) {
          guardRoots.add(r);
          off.push(() => guardRoots.delete(r));
          off.push(importGuard(r));
        }
        const mo = new MutationObserver(() => setOpen(modal.classList.contains('open')));
        mo.observe(modal, { attributes: true, attributeFilter: ['class'] });
        off.push(() => mo.disconnect());
        // 1.0's initImport (the Import button opens #fileInput; a file chosen is handleImportFile's) and initImportReport,
        // once on this markup
        // (the desk's Y.Doc is set by EnvironmentHost's effect: until 1.0's code runs, the next task tries again)
        const init = () => {
          if (!alive) return;
          // R48: wired for whichever book is open, never waiting on one. 1.0's initImport and initImportReport only add
          // listeners; while a chapter of the open book has not arrived they are added outside an import session (which
          // would refuse), and what the writer then does is refused with the reason (importGuard, handleImportFile)
          const wire = (cc: Closure) => {
            cc.api.initImport();
            cc.api.initImportReport();
            return true;
          };
          const ran = importWaits() ? (serializeIfLoaded() ? wire(c) : undefined) : importRun(wire);
          if (ran) {
            setBuilt(true);
            // the test seam (e2e): is a whole-book write still in flight
            (window as unknown as { beukImport?: unknown }).beukImport = { pending: () => !!importPending(), ready: true };
            // a book kept by /old-fonts on its way here (bring.ts)
            off.push(bringOffer({
              ask: async (name) => (await confirm({ title: tRef.current('legacy.bring.title'), body: tRef.current('legacy.bring.body', { name }), yes: tRef.current('legacy.bring.yes'), no: tRef.current('legacy.bring.no') })) === true,
              bring: (file) => c.api.handleImportFile(file),
            }));
          }
          else setTimeout(init, 20);
        };
        init();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (built) setBuilt(false);
      off.forEach((f) => f());
      back.current = null;
      setOpen(false);
      slot.innerHTML = '';
      el.innerHTML = '';
      el.remove();
    };
  }, [bookOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // another book on the desk (1.0's applyBookDoc): the summary is hidden, and the reopen button follows the book's own
  // report. The generation an import opened is not another book: its summary stays.
  const ydoc = bk.book?.ydoc ?? null;
  useEffect(() => {
    if (!ydoc || !closure.current) return;
    // (a whole-book write of the import in flight: the generation it opens is the import's own)
    if (importUi.ownArrival !== ydoc && !importPending()) {
      const box = document.getElementById('importSummary');
      if (box) box.style.display = 'none';
    }
    if (!importPending()) importWhenHere((cc) => cc.api.irSyncReopen());
  }, [ydoc]);

  useEffect(() => {
    if (wasReportOpen.current && !open && pendingImportTour.current) {
      emitImportTour();
    }
    wasReportOpen.current = open;
  }, [open]);

  useEffect(() => {
    return () => {
      if (importFallbackTimer.current) {
        clearTimeout(importFallbackTimer.current);
        importFallbackTimer.current = null;
      }
    };
  }, []);

  // a language change: 1.0's words again (irOnLangChange: the reopen button, and the report if it is open)
  const first = useRef(lang);
  useEffect(() => {
    if (first.current === lang) return;
    first.current = lang;
    const c = closure.current;
    const slot = document.getElementById(IMPORT_SLOT);
    if (!c || !host.current || !slot) return;
    translateCover(c, slot);
    translateCover(c, host.current);
    importWhenHere((cc) => cc.api.irOnLangChange());
  }, [lang]);

  const box = { get current() { return back.current?.querySelector<HTMLElement>('.modal') ?? null; } };
  const closeReport = () => {
    try {
      importRun((cc) => cc.api.irCloseReport());
    } catch (e) {
      if (!(e instanceof ImportWaits)) throw e;
      // R50: Escape always closes the report (1.0's irCloseReport only hides it), outside a session while one refuses
      closure.current?.api.irCloseReport();
    }
  };
  return open && back.current ? createPortal(<StackEntry box={box} onClose={closeReport} />, back.current) : null;
}
