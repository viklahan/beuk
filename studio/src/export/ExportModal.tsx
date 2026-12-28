import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AgoraExportSection } from '../agora/AgoraExportSection';
import { isAgoraExportAllowed } from '../agora/state';
import { isAgoraExportVisible, useAgoraState } from '../agora/state';
import { ArcSection, arcShown } from '../arc/ArcPanel';
import { AudiobookSection } from '../audiobook/AudiobookSection';
import { cloudIfLoaded } from '../cloud/cloud';
import { createPortal } from 'react-dom';
import { useBook } from '../book/BookProvider';
import { closureIfLoaded, closureT, exportEnv, loadClosure, pageEnv, type Closure } from '../closure/index';
import { coverReady } from '../cover/cover';
import { coverOpen, translateCover } from '../cover/CoverMaker';
import markup from '../generated/export-markup.json';
import { useLocale } from '../i18n/LocaleProvider';
import { drawIcons } from '../insights/insights';
import { StackEntry } from '../shell/Dialog';
import { BodyModalStack } from '../shell/BodyModalStack';
import { useToast } from '../shell/Toasts';
import { guardRoots } from '../style/session';
import { toastIcon } from '../style/StyleTab';
import { exportBegin, exportBody, exportLinger, exportRefused, exportReset, exportResume, exportRun, exportUi, loadSerialize, sayExportRefused, whenExportable } from './state';
import { groupExport, type ExportGroups, type GroupId } from './groups';
import { ExportProof } from './Proof';
import { OutlineExportSection, ProjectArchiveSection } from './OutlineArchiveSections';
import { printWire } from '../print/print';
import { importUi, importWire } from '../import/import';
import type * as Y from 'yjs';
import { arrivalGaps, watchBook } from '../book/store';
import { gapsWhat } from '../book/notArrived';

/** Ruling R48: why the export cannot be opened now — part of the book `ydoc` has not arrived in this tab (a chapter's
 *  text, a held picture's bytes: the export screen is built only once it can be exported) — as the writer reads it
 *  (next.notArrivedWait), re-read as the book changes; null when nothing is missing (or no book). */
export function useExportWait(ydoc: Y.Doc | null): string | null {
  const { t } = useLocale();
  const tt = t as (k: string, p?: Record<string, unknown>) => string;
  const read = (): string | null => {
    const g = ydoc ? arrivalGaps(ydoc) : null;
    return g ? tt('next.notArrivedWait', { what: gapsWhat(g, tt) }) : null;
  };
  const [why, setWhy] = useState<string | null>(read);
  useEffect(() => {
    setWhy(read());
    if (!ydoc) return;
    return watchBook(ydoc, () => setWhy(read()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ydoc, t]);
  return why;
}

/* Step 5 wave 5a (inventory F1, F7, F8): 1.0's export modal and package inspector — their markup, verbatim
   (client/index.html #modalExport and #modalInspector, extracted at build time into src/generated/export-markup.json):
   the eleven platform presets and their detail, the package tree, the store-ready EPUB download, Inspect Package, the
   structural validator, the accessibility audit, the Markdown download and copy, the standalone HTML download.
   Nothing in it is React's: 1.0's own initExport wires it (its click on #btnExport — here the top bar's "Export book",
   exportOpen — runs 1.0's refreshExportTree and opens the modal), 1.0's handlers close it; React puts the markup in
   place, gives its words (1.0's setElText on every data-i18n), hides the sections of later waves, and puts each open
   dialog on the dialog stack (Escape closes only the top one, Tab stays inside it, focus returns to the opener).

   1.0's listeners run inside the export session (src/export/state.ts): every event on either dialog opens it before
   1.0's listener runs and the event's arrival back at the window closes it, so a handler runs on 1.0's (corrected)
   state of the open book and only a preset chosen is written. Every HTML string 1.0 writes into the dialogs goes
   through the Style session's cleaner (guardRoots).

   The screen, short (V, 2026-11-23): once the markup is placed its parts are moved, the very nodes, into six groups with
   one open at a time (src/export/groups.ts), and the proof of the whole book is offered above them (src/export/Proof.tsx:
   an offer, never a gate). 1.0's markup and handlers are as they were. */

/** The modal's sections that belong to later waves (their buttons reach inert stand-ins): hidden. The archive (wave 7) is
 *  hidden by 1.0 itself until a shelf is linked. (Wave 5b: the print preflight and the print interior are 1.0's own now,
 *  src/print. Wave 5c: Word and the box set, the submission manuscript and the ACX script too. Wave 5d: the store-ready
 *  check, its entry where 1.0 has it.) */
export const LATER_WAVES: string[] = [];
function hideLater(root: HTMLElement): void {
  for (const id of LATER_WAVES) {
    const sec = root.querySelector('#' + id)?.closest<HTMLElement>('.fmt-sec');
    if (sec) sec.style.display = 'none';
  }
}

const EVENTS = ['click', 'change', 'input', 'keydown', 'pointerdown', 'pointerup'] as const;

/* Ruling R34 / R35b (Task 8): while part of the book has not arrived in this tab, the export session does not open
   (exportRefused). What the writer does in the export's dialogs then is stopped before 1.0's listener (it would run on
   no state of this book: a download built from it could miss a chapter, or carry a picture by its name only), and the
   reason is said: next.notArrivedWait, once for the events of one gesture.
   Ruling R47 / R50: the writer can always leave. A dialog's close control, a click on its backdrop (the dialog root
   itself, 1.0's .modal-back), Escape and Tab, and Enter or Space on a close control, go through as they are: 1.0's close
   listeners and the dialog stack (on the document) see them. Only what would act on the book waits.
   The export and print dialogs' close controls are recognised by the marker each carries in 1.0's markup, its
   data-i18n "<x>.close" (btnCloseExport, btnCloseInspector, btnAcxClose, btnMsClose, btnCloseStore, btnClosePrint,
   btnClosePrintView; a test holds the set to both markup files). */
export const CLOSE_CONTROL = '[data-i18n$=".close"]';
/** Whether `e` on dialog `root` is the writer leaving it (R47 / R50): Escape, Tab, a click on the backdrop, or a click /
 *  Enter / Space on one of its close controls (`close`, a selector). */
export function leavesDialog(root: HTMLElement, e: Event, close: string = CLOSE_CONTROL): boolean {
  const onClose = (): boolean => {
    const el = e.target instanceof Element ? e.target.closest(close) : null;
    return !!el && root.contains(el);
  };
  if (e.type === 'keydown') {
    const k = (e as KeyboardEvent).key;
    return k === 'Escape' || k === 'Tab' || ((k === 'Enter' || k === ' ' || k === 'Spacebar') && onClose());
  }
  return e.target === root || onClose();
}

/** Every event on `root` opens the export session before 1.0's listener runs; the event's arrival back at the window
 *  (or the next task) closes it, writing what changed (wave 5b: the print dialogs too, src/print/PrintModals.tsx). An
 *  event the session refuses (part of the book has not arrived in this tab) goes no further, and the reason is said. */
export function exportGuard(root: HTMLElement): () => void {
  const off: (() => void)[] = [];
  for (const type of EVENTS) {
    let end: (() => void) | null = null;
    const open = (e: Event) => {
      end?.();
      end = exportBegin();
      if (!end && exportRefused()) {
        if (leavesDialog(root, e)) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        sayExportRefused();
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
      // wave 5c: what 1.0's listener continues with straight after the event (an async function's next step, before
      // anything it waits on is wrapped) still runs on the open book's state, until the next task
      exportLinger();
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

/** 1.0's vendored JSZip (client/assets/vendor/jszip.min.js, 1.0's integrity), as 1.0 links it: the browser's
 *  buildEpubBlob zips with it. */
let jszipLoad: Promise<void> | null = null;
export function loadJszip(): Promise<void> {
  if ((window as unknown as { JSZip?: unknown }).JSZip) return Promise.resolve();
  if (!jszipLoad) {
    jszipLoad = new Promise<void>((resolve) => {
      const s = document.createElement('script');
      s.src = '/assets/vendor/jszip.min.js';
      s.setAttribute('integrity', markup.jszipSri);
      s.onload = () => resolve();
      s.onerror = () => {
        jszipLoad = null; // 1.0's own check says "JSZip is still loading" where it reads window.JSZip
        resolve();
      };
      document.head.appendChild(s);
    });
  }
  return jszipLoad;
}

// wave 6: the import reads an EPUB, a zip and a .docx's parts with the same JSZip
importUi.jszip = loadJszip;

/** Whether the modal's markup is in place and wired (the top bar's opener waits for it). Announced on the window. */
let built = false;
let opener: HTMLButtonElement | null = null;
/** The open book's export screen in its groups (null before the modal is built). */
let grouped: ExportGroups | null = null;
export const exportBuilt = (): boolean => built;
export const EXPORT_BUILT_EVENT = 'beuk:export';
function setBuilt(v: boolean): void {
  built = v;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EXPORT_BUILT_EVENT));
}

/** Open 1.0's export modal: 1.0's own #btnExport click (initExport), on the open book's state. Nothing before it is built.
 *  While part of the book has not arrived in this tab, it does not open, and the reason is said (R34). */
export function exportOpen(): void {
  if (!built || !opener) return;
  if (!isAgoraExportAllowed()) return; // the button says why (src/shell/Shell.tsx)
  const b = opener;
  const end = exportBegin();
  if (!end) return sayExportRefused();
  try {
    b.click();
  } finally {
    end();
  }
}

/** The dialogs this component puts in place (wave 5c: and 1.0's ACX script and submission manuscript dialogs; wave 5d:
 *  the store-ready check's). */
const DLGS = ['modal', 'insp', 'acx', 'ms', 'store'] as const;
type Dlg = (typeof DLGS)[number];
type Backs = Record<Dlg, HTMLElement | null>;
const NO_BACKS: Backs = { modal: null, insp: null, acx: null, ms: null, store: null };
const CLOSED: Record<Dlg, boolean> = { modal: false, insp: false, acx: false, ms: false, store: false };

export function ExportModal() {
  const { lang } = useLocale();
  const toast = useToast();
  const bk = useBook();
  const ydoc = bk.book?.ydoc ?? null;
  const host = useRef<HTMLDivElement | null>(null);
  const backs = useRef<Backs>(NO_BACKS);
  const closure = useRef<Closure | null>(null);
  const [open, setOpen] = useState<Record<Dlg, boolean>>(CLOSED);
  // where the proof's block is drawn: the place the grouping makes under the modal's title
  const [proofHost, setProofHost] = useState<HTMLElement | null>(null);
  // ARC slice 1: the ARC panel's section (src/arc/ArcPanel.tsx), appended to the modal's box once it is built; the
  // archive group claims it (src/export/groups.ts). Hidden unless signed in with the book on the shelf (arcShown), so a
  // section with nothing in it never shows the archive group by itself.
  const ag = useAgoraState();
  const agoraVisible = isAgoraExportVisible(ag);
  const [agoraSec, setAgoraSec] = useState<HTMLElement | null>(null);
  const [arcSec, setArcSec] = useState<HTMLElement | null>(null);
  const [outlineExportSec, setOutlineExportSec] = useState<HTMLElement | null>(null);
  const [projectArchiveSec, setProjectArchiveSec] = useState<HTMLElement | null>(null);
  const [audiobookSec, setAudiobookSec] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (arcSec) arcSec.hidden = !arcShown();
  });
  // Mount #agoraExportSec right before #betaSec ("Beta readers") ONLY while Agora is available;
  // when Agora is off it stays completely absent from the DOM so solo export layout & tests stay identical.
  useLayoutEffect(() => {
    const modal = backs.current.modal;
    if (!modal || !agoraVisible) {
      setAgoraSec((prev) => {
        prev?.remove();
        return null;
      });
      return;
    }
    const existing = modal.querySelector<HTMLElement>('#agoraExportSec');
    if (existing) {
      setAgoraSec(existing);
      return;
    }
    const sec = document.createElement('div');
    sec.id = 'agoraExportSec';
    sec.className = 'fmt-sec';
    const beta = modal.querySelector<HTMLElement>('#betaSec');
    const archiveBody = modal.querySelector<HTMLElement>('#exgBody-archive');
    if (beta) {
      beta.before(sec);
    } else if (archiveBody) {
      const archive = archiveBody.querySelector<HTMLElement>('#archiveSec');
      const arc = archiveBody.querySelector<HTMLElement>('#arcSec');
      const pa = archiveBody.querySelector<HTMLElement>('#projectArchiveSec');
      if (archive) archive.after(sec);
      else if (arc) arc.before(sec);
      else if (pa) pa.before(sec);
      else archiveBody.append(sec);
    } else {
      (modal.querySelector<HTMLElement>('.modal') ?? modal).append(sec);
    }
    setAgoraSec(sec);
  }, [agoraVisible, proofHost]);
  exportUi.toast = (msg, icon) => toast(msg, toastIcon(icon));
  if (!host.current && typeof document !== 'undefined') {
    host.current = document.createElement('div');
    host.current.className = 'ex-host';
  }

  useLayoutEffect(() => {
    const el = host.current;
    if (!el || !ydoc) return;
    document.body.appendChild(el);
    let alive = true;
    const off: (() => void)[] = [];
    void loadJszip(); // the browser's buildEpubBlob zips with it; nothing in the modal waits on it
    // 1.0's initExport runs on the book's state: built once every part of the book is here (at once, nearly always)
    void Promise.all([loadClosure(), loadSerialize(), whenExportable(ydoc)])
      .then(([c]) => {
        if (!alive) return;
        // 1.0's downloadBlob and the page's fetch (held to the served policy), as the cover maker installs them
        coverReady(c);
        closure.current = c;
        // 1.0's own static markup (no script, no handler: the extractor checks), in 1.0's order: the ACX script's and the
        // submission manuscript's dialogs (wave 5c), the export modal, the store-ready check's (wave 5d), the package
        // inspector
        el.innerHTML = markup.acx + markup.ms + markup.modal + markup.store + markup.inspector;
        const modal = el.querySelector<HTMLElement>('#modalExport')!;
        const insp = el.querySelector<HTMLElement>('#modalInspector')!;
        const acx = el.querySelector<HTMLElement>('#modalAcx')!;
        const ms = el.querySelector<HTMLElement>('#modalManuscript')!;
        const store = el.querySelector<HTMLElement>('#modalStore')!;
        backs.current = { modal, insp, acx, ms, store };
        // the screen in its groups, before 1.0 wires it (the nodes are moved, never made again: initExport finds each by
        // its id) and before the icons and words are given, so the groups' headers get theirs with everything else
        const groups = groupExport(modal);
        grouped = groups;
        off.push(() => {
          groups.destroy();
          if (grouped === groups) grouped = null;
        });
        setProofHost(groups.proofHost);
        hideLater(modal);
        drawIcons(el);
        translateCover(c, el);
        const openNow = () => ({ modal: modal.classList.contains('open'), insp: insp.classList.contains('open'), acx: acx.classList.contains('open'), ms: ms.classList.contains('open'),
          store: store.classList.contains('open') });
        for (const r of [modal, insp, acx, ms, store]) {
          guardRoots.add(r);
          off.push(() => guardRoots.delete(r));
          off.push(exportGuard(r));
          const mo = new MutationObserver(() => setOpen(openNow()));
          mo.observe(r, { attributes: true, attributeFilter: ['class'] });
          off.push(() => mo.disconnect());
        }
        // 1.0's initExport, once on this markup; its #btnExport is the top bar's "Export book" (exportOpen)
        const page$ = pageEnv.$;
        const stub = document.createElement('button');
        pageEnv.$ = (id) => (id === 'btnExport' ? stub : page$(id));
        try {
          exportRun((cc) => {
            cc.vars.inspFilesCache = [];
            cc.vars.inspCurrent = '';
            cc.api.initExport();
            // wave 5c: 1.0's own msInit and acxInit (1.0 runs them at start-up, on the same page): the dialogs' buttons
            // and their bodies' listeners; #btnMsOpen and #btnAcxOpen are in the export modal
            cc.api.msInit();
            cc.api.acxInit();
            // wave 5d: 1.0's own initStoreReady (1.0 runs it at start-up): the export modal's #btnStoreReady opens the
            // check (openStoreReady), the selects, the server panel's buttons, Download report and Close; its "Open the
            // cover maker" is 2.0's opener (the maker on the Style session's state, as Project Settings opens it)
            cc.vars.openCoverMaker = () => coverOpen();
            cc.api.initStoreReady();
            // wave 7a: the sign-in dialog is 1.0's own (src/cloud): 1.0's storeAct, buildEpub and the print-ready panel close
            // the export modal and open it, as in 1.0 (5a's noOpen and 5d's stand-in, which kept both modals open, are gone)
            exportEnv.openAuth = () => cloudIfLoaded()?.api.openAuth();
            off.push(() => {
              exportEnv.openAuth = () => undefined;
            });
          });
          off.push(archiveWire(c, modal));
        } finally {
          pageEnv.$ = page$;
        }
        opener = stub;
        // wave 7b (H7): 1.0's betaInit line on #btnExport (after initExport's): a fresh share section, its list loaded
        const betaOpen = () => {
          const cm = cloudIfLoaded();
          if (!cm) return;
          const b = cm.api.beta as { newLink: unknown; error: string };
          b.newLink = null;
          b.error = '';
          cm.api.betaRenderSection();
          if (cm.api.betaGate() === 'ready') void cm.api.betaLoadShares();
        };
        stub.addEventListener('click', betaOpen);

        (window as unknown as { beukExport?: unknown }).beukExport = exportSeam;
        // wave 5b: 1.0's initPrint and initPrintView on this markup (the print section) and the print dialogs
        // (src/print/print.ts); the modal is usable once they are wired
        // wave 6: 1.0's import around Add a Book (src/import/import.ts: its answers resume in the export session)
        return Promise.all([printWire(), importWire()]).then(() => {
          if (!alive) return;
          setBuilt(true);
          // wave 7b: 1.0's betaInjectDom puts the share section after the archive (this modal is built again for each
          // book), and 1.0's renderCloudChrome shows the archive and the beta links for a signed-in writer
          const cm = cloudIfLoaded();
          cm?.api.betaInjectDom();
          cm?.api.renderCloudChrome();
          // ARC slice 1: the ARC panel's section, once, after the share section (the grouping moves it into the archive)
          const box = modal.querySelector<HTMLElement>('.modal') ?? modal;
          let sec = box.querySelector<HTMLElement>('#arcSec');
          if (!sec) {
            sec = document.createElement('div');
            sec.id = 'arcSec';
            sec.className = 'fmt-sec';
            sec.hidden = !arcShown();
            box.append(sec);
          }
          setArcSec(sec);
          let oeSec = box.querySelector<HTMLElement>('#outlineExportSec');
          if (!oeSec) {
            oeSec = document.createElement('div');
            oeSec.id = 'outlineExportSec';
            oeSec.className = 'fmt-sec';
            box.append(oeSec);
          }
          setOutlineExportSec(oeSec);
          let paSec = box.querySelector<HTMLElement>('#projectArchiveSec');
          if (!paSec) {
            paSec = document.createElement('div');
            paSec.id = 'projectArchiveSec';
            paSec.className = 'fmt-sec';
            box.append(paSec);
          }
          setProjectArchiveSec(paSec);
          // the one-click audiobook, before 1.0's script for a narrator (the same group: groups.ts)
          let abSec = box.querySelector<HTMLElement>('#audiobookSec');
          if (!abSec) {
            abSec = document.createElement('div');
            abSec.id = 'audiobookSec';
            abSec.className = 'fmt-sec';
            const acx = box.querySelector('#btnAcxOpen')?.closest('.fmt-sec');
            if (acx) acx.before(abSec);
            else box.append(abSec);
          }
          setAudiobookSec(abSec);
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (built) setBuilt(false);
      opener = null;
      off.forEach((f) => f());
      backs.current = NO_BACKS;
      setOpen(CLOSED);
      setProofHost(null);
      setAgoraSec(null);
      setArcSec(null);
      setOutlineExportSec(null);
      setProjectArchiveSec(null);
      el.innerHTML = '';
      el.remove();
      exportReset();
    };
  }, [ydoc]); // eslint-disable-line react-hooks/exhaustive-deps

  // a language change: 1.0's words again, and the presets 1.0 draws (their detail line and the download's label)
  const first = useRef(lang);
  useEffect(() => {
    if (first.current === lang) return;
    first.current = lang;
    const c = closure.current, root = host.current;
    if (!c || !root || !backs.current.modal) return;
    translateCover(c, root);
    if (backs.current.modal.classList.contains('open')) exportRun((cc) => cc.api.renderPlatformPresets());
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = (k: Dlg) => ({ get current() { return backs.current[k]?.querySelector<HTMLElement>('.modal') ?? null; } });
  // locked review copy (task 4): the stack's close (Escape) of the export modal and the manuscript dialog empties their
  // password fields, as 1.0's Escape handler does (BEUK:lockcopy: lockFieldsClear, 1.0's own)
  const LOCK_SCOPE: Partial<Record<Dlg, 'docx' | 'ms'>> = { modal: 'docx', ms: 'ms' };
  const stackClose = (k: Dlg) => {
    backs.current[k]?.classList.remove('open');
    const scope = LOCK_SCOPE[k];
    if (!scope) return;
    // (while part of the book has not arrived the session does not open: the password fields are emptied all the same)
    const end = exportBegin();
    try {
      (end ? closureIfLoaded() : closure.current)?.api.lockFieldsClear(scope);
    } finally {
      end?.();
    }
  };
  return (
    <>
      {DLGS.map((k) => {
        const back = backs.current[k];
        return open[k] && back ? createPortal(<StackEntry key={k} box={box(k)} onClose={() => stackClose(k)} />, back) : null;
      })}
      <LockPdfStack />
      {proofHost ? createPortal(<ExportProof />, proofHost) : null}
      {agoraSec ? createPortal(<AgoraExportSection onCloseExport={() => stackClose('modal')} />, agoraSec) : null}
      {arcSec ? createPortal(<ArcSection />, arcSec) : null}
      {outlineExportSec ? createPortal(<OutlineExportSection />, outlineExportSec) : null}
      {audiobookSec ? createPortal(<AudiobookSection />, audiobookSec) : null}
      {projectArchiveSec ? createPortal(<ProjectArchiveSection />, projectArchiveSec) : null}
    </>
  );
}

/** Locked review copy (task 4): the print-ready PDF's password dialog (#modalLockPdf) — 1.0's own lockPdfDialog makes it
 *  on first use and appends it to <body>, and 1.0's lockPdfOpen / lockPdfClose open and close it — takes its place on the
 *  dialog stack while it is open, as the export modal's dialogs do: Tab stays inside it, Escape closes only it (its own
 *  keydown does, and the stack's close is 1.0's Close button: closed and emptied), focus returns to the opener. 1.0's
 *  lockPdfOpen has already moved focus to the password field when the stack sees it open, so the opener is named: the
 *  print-ready panel's "Download locked copy" link, the dialog's one opener. */
export const LOCK_PDF_OPENER = '#printReadyNote [data-pr-locked]:not([hidden])';
function LockPdfStack() {
  return <BodyModalStack id="modalLockPdf" closeSel="#btnLockPdfClose" opener={() => document.querySelector<HTMLElement>(LOCK_PDF_OPENER)} />;
}

/** Wave 7b (H1's archive): 1.0's four archive buttons, as 1.0's initCloud wires them — each builds its file with 1.0's
 *  own export code in the export session (the click opened it; what the build waits on resumes in it) and hands it to
 *  1.0's cloudArchiveExport in the shelf's module. 2.0's sample keeps its pictures on the desk (4c: samplePicsReady and
 *  samplePicsHold never hold here). */
function archiveWire(c: Closure, modal: HTMLElement): () => void {
  const off: (() => void)[] = [];
  const arc = (format: string, blob: Blob, filename: string, preset: unknown) => cloudIfLoaded()?.api.cloudArchiveExport(format, blob, filename, preset);
  const jszipMissing = () => {
    if ((window as unknown as { JSZip?: unknown }).JSZip) return false;
    exportUi.toast(closureT()('toast.jszipLoading'), 'loader');
    return true;
  };
  const on = (id: string, fn: () => unknown) => {
    const b = modal.querySelector<HTMLElement>('#' + id);
    if (!b) return;
    b.addEventListener('click', fn);
    off.push(() => b.removeEventListener('click', fn));
  };
  on('btnArcEpub', async () => {
    if (jszipMissing()) return;
    c.api.epubTitleFlag(); // 1.0's BEUK:titleflag: a blank or placeholder title is flagged, the build goes on
    const blob = (await exportResume(c.api.buildEpubBlob())) as Blob;
    return arc('epub', blob, c.api.platformFilename(), (c.getState() as unknown as { exportPlatform?: unknown }).exportPlatform);
  });
  on('btnArcMd', () => arc('markdown', new Blob([c.api.buildMarkdown()], { type: 'text/markdown;charset=utf-8' }), c.api.slug(c.getState().meta.title) + '.md', null));
  on('btnArcHtml', () => arc('html', new Blob([c.api.buildStandaloneHtml()], { type: 'text/html;charset=utf-8' }), c.api.slug(c.getState().meta.title) + '.html', null));
  on('btnArcDocx', async () => {
    if (jszipMissing()) return;
    const blob = (await exportResume(c.api.buildDocxBlob())) as Blob;
    return arc('docx', blob, c.api.slug(c.getState().meta.title) + '.docx', null);
  });
  return () => off.forEach((f) => f());
}

/** The test seam (e2e): 1.0's export code on the open book's (corrected) state, inside the export session. */
export const exportSeam = {
  run<T>(fn: (api: Closure['api'], c: Closure) => T): T | undefined {
    return exportRun((c) => fn(c.api, c));
  },
  /** The body 1.0's buildEpub posts for the open book (1.0's serializeBook on the export's state). */
  body: (lang: string) => exportBody(lang),
  /** The export screen's groups: open one by its id (null closes them all), or the one that holds an element; which is open. */
  group: (id: GroupId | null): void => grouped?.open(id),
  reveal: (selector: string): boolean => !!grouped && grouped.reveal(document.querySelector(selector)),
  openGroup: (): GroupId | null => grouped?.openId() ?? null,
  ready: true,
};
