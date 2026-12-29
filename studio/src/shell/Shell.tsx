import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useBook } from '../book/BookProvider';
import { Desk } from '../book/Desk';
import { Outline } from '../book/Outline';
import { SideStatus } from '../book/SideStatus';
import { useChapterOps } from '../chapters/ChapterOps';
import { useStructure } from '../structure/StructureUi';
import { OutlineBoard } from '../outline/OutlineBoard';
import { WorkshopPanel } from '../workshop/WorkshopPanel';
import { indexOfId } from '../structure/structure';
import { SampleBar } from '../sample/SampleBar';
import { HistoryDialog } from '../history/HistoryDialog';
import { InsightsDialog } from '../insights/InsightsDialog';
import { HouseEditorPanel } from '../houseEditor/HouseEditorPanel';
import { NotebookDialog } from '../notebook/NotebookDialog';
import { GoalsDialog } from '../goals/GoalsDialog';
import { CovenantHost, openCovenant } from '../covenant/CovenantDialog';
import { EnvironmentHost } from '../environment/EnvironmentHost';
import { cloudLoadStreak } from '../goals/goals';
import { probeCloud } from '../pictures/stock';
import { SettingsDialog, serverFacts } from '../settings/SettingsDialog';
import { useLocale } from '../i18n/LocaleProvider';
import { syncClosureLocale } from '../closure/index';
import { TourHost } from '../tour/TourHost';
import { StyleTab } from '../style/StyleTab';
import { PreviewPane } from '../preview/PreviewPane';
import { CoverMaker } from '../cover/CoverMaker';
import { EXPORT_BUILT_EVENT, ExportModal, exportBuilt, exportOpen, useExportWait } from '../export/ExportModal';
import { useToast } from './Toasts';
import { PrintModals } from '../print/PrintModals';
import { IMPORT_BUILT_EVENT, IMPORT_SLOT, ImportHost, importBuilt } from '../import/ImportHost';
import { exportEnv } from '../closure/index';
import { Icon } from './Icon';
import { PanelBoundary } from './PanelBoundary';
import { BookTitle } from './BookTitle';
import { LocalPill } from '../book/LocalPill';
import { CLOUD_SLOTS, CloudHost, CloudSlot } from '../cloud/CloudHost';
import { onAuthChange } from '../cloud/cloud';
import { LangMenu } from './LangMenu';
import { ThemeButton } from './ThemeButton';
import { useEditorialUi } from '../revision/state';
import { AgoraHost, AgoraModeStrip } from '../agora/AgoraHost';
import { isAgoraExportAllowed, setPendingAgoraComment, useAgoraState } from '../agora/state';
import { ExportCheckDialog, openCommentsByChapter } from '../agora/ExportCheckDialog';
import { useBookFeedback } from '../agora/FeedbackPanel';

/* The studio's frame, with 1.0's structure and ids (client/index.html
   <div id="app">): the top bar, the phone tab row, and the three panes —
   the outline (left), the writing page (centre) and the reader (right).
   Part C: the outline lists the open book's sections, the centre is the
   desk (an empty desk opens a backup; an open book edits the chosen
   chapter); wave 5a: Export opens 1.0's export modal, and the backup file is in 1.0's
   local pill (src/book/LocalPill.tsx). The reader
   stays bare. Step 5 wave 1a wires Project Settings and History (the book
   tools row); Import keeps its place and look, aria-disabled until its
   wave. Every label is an existing 1.0 string key. */
type MobilePane = 'structure' | 'center' | 'preview';

/* The Beuk mark in the top bar (client/assets/brand/beuk-mark-small.svg, as 1.0's top bar draws it): the body in
   the text colour (--ink), the gold (.bm-band) in --gold, so it follows Paper and Candlelight. */
const MARK_BODY = 'M4.9.7l-3.6.4-.6 23.2c-.4 17.2-.2 886.8.2 891 .1.4 38.3.7 85 .7 82.4 0 85.3-.1 95.8-2.1 20.9-4.1 41.7-6.7 54.8-6.8 18.2-.2 71.9 2.6 85.1 4.4 22.5 3 83.8 5.1 103.9 3.4 38.6-3.1 73.4-12.8 107.6-30 16.6-8.2 23.9-12.7 38.9-23.4 27.7-19.9 52.7-45.7 73.2-75.5 29.7-43.1 48.3-95 55.4-154 2.2-18.2 2.5-67.9.6-84.5-6.8-57.4-23.9-105.2-53.5-149.5-11.6-17.3-21.1-28.6-38.6-46-44-43.8-98-72.5-157.1-83.4-25.3-4.6-30.5-5.1-58.5-5.1-30.2 0-42.9 1.5-70 8-26.5 6.4-50.2 16.8-74.5 32.9-20.6 13.6-41.7 35-56.1 56.8-5.7 8.8-18.4 32.6-17.7 33.4.2.2 3.8-2 8-4.9 23.4-16.3 57.4-29.3 89.8-34.4 15.9-2.4 49.2-2.4 64.5 0 49.4 7.9 92.9 30 129.3 66 42.5 41.9 65.6 92.3 70.3 153.6 1.8 23.5-1 51.1-7.7 75.8-11.2 41.4-34.2 79.8-65.6 109.8-16.5 15.8-38.8 29.3-70.3 42.5-8.7 3.6-27.9 10.4-34 12-32.9 8.7-45.9 11.9-50 12.4-9.7 1.4-32.1 6.9-41.2 10.1-14.4 5.3-32.7 14.5-46.3 23.6-9.8 6.5-15.6 11.4-27.1 22.8-8.4 8.4-17.1 18.2-20.5 23.1l-5.9 8.5-.3-457.3-.2-457.2-76.9 0c-42.3 0-78.1-.2-79.7-.4-1.6-.2-4.5-.1-6.5.1';
const MARK_GOLD = 'M27.3 20.1c-6.1 1.8-9.4 9.7-5.9 14.4 1.2 1.7 1.2 2.2-.5 4.4-4.3 5.4-1.1 13 6.4 15.3 5.8 1.8 117.2 1.7 123.4-.1 5-1.4 8.3-5.2 8.3-9.6 0-3.5-3-8-5.8-8.9-1.4-.5-1.7-1.4-1.4-4.4.5-4.9-3.3-9.7-8.6-11.2-4.7-1.3-111.4-1.2-115.9.1M32 224.9c-5.2.4-10.5 1.3-11.7 1.9-5.9 3.2-7.1 10.6-2.4 15.3 1.6 1.6 3.9 2.9 5 2.9 1.8 0 2.1.6 2.1 3.9 0 4.8 2.9 8.6 7.8 10.3 5.5 1.8 104.5 2.4 112.7.7 10.6-2.2 14.8-9.8 9.2-16.6-1.8-2.2-2.3-3.7-1.9-6.8.5-5-2.3-8.9-7.6-10.6-4.3-1.3-97.7-2.2-113.2-1M543.1 310.6c-1.3 1.7-2.1 4.1-2.1 6.5 0 3.3.8 4.8 5.3 9.7 24.9 27.2 41.2 64.5 47.3 108.8 2.4 17.4 2.4 53.2 0 73.4-3.6 29.5-7.9 49.6-16.3 75.5-13.3 41-33.7 79.9-57.9 110.5-3.3 4.1-7.6 10.4-9.6 14-13.8 24.7-41 55.8-60.1 68.8-8.8 6-29.8 17.9-38.4 21.8-15.9 7.2-41.8 17-51.3 19.3-1.9.5-13 3.4-24.5 6.4-11.5 3-23.2 5.8-26 6.1-9.3 1.3-32 6.8-39.8 9.7-13.3 4.9-31.6 14.3-44.2 22.7-12.9 8.5-32 25.9-41.7 37.9-7 8.7-7.6 9.7-5.2 9 1.1-.3 4.4-1.1 7.5-1.7 4.7-.9 7.3-2.4 15.9-9.1 19.1-14.9 40.1-27.6 60-36.5 15.6-6.9 49.3-17.7 68-21.9 43.6-9.6 67.8-18.2 97.5-34.3 34.5-18.7 57.8-36.4 85.5-64.8 26.7-27.3 46.3-55 64-90.4 22.4-44.7 34.5-86.8 39.5-137.9 1.9-19.6 1.9-57.3 0-75.1-4-37.6-16.4-73.6-35.1-101.7-5.6-8.5-7.9-11-14.3-15.6-7.2-5.1-20.7-13.7-21.5-13.7-.3 0-1.4 1.2-2.5 2.6M29 449.5c-7.5 1.8-10.4 5.2-9.7 11.4.4 3.6.1 5.1-1.4 7-4.3 5.3-1.1 13 6.4 15.3 6 1.8 117.3 1.8 123.4 0 7.3-2.2 10.6-9.5 6.8-15-1.2-1.6-1.3-2.7-.5-4.1 3-5.8-.3-13.3-6.8-15.1-5.9-1.6-111.2-1.2-118.2.5M20.3 660.1c-7.3 2.1-9.7 10.7-4.4 15.9 2.5 2.5 2.8 3.5 2.4 7.2-.6 5.4 2.1 9.3 7.5 10.8 2.3.6 25.2 1 62.2 1 37 0 59.9-.4 62.2-1 6.8-1.9 10-9.5 6.2-14.8-1.4-2-1.4-2.4 0-4.4 3.8-5.3.6-12.9-6.2-14.8-4.7-1.3-125.4-1.2-129.9.1M24.3 864.1c-6.1 1.8-9.4 9.7-5.9 14.4 1.2 1.7 1.2 2.2-.5 4.4-4.3 5.4-1.1 13 6.4 15.3 5.8 1.8 120.2 1.7 126.4 0 7.3-2.1 10.6-9.5 6.7-15-1.4-2-1.4-2.4 0-4.4 3.8-5.3.6-12.9-6.2-14.8-4.7-1.3-122.4-1.2-126.9.1';

const openTab = (url: string) => {
  try {
    window.open(url, '_blank', 'noopener');
  } catch {
    /* blocked pop-up: nothing to do */
  }
};

/* wave 5 cutover, task 1: 1.0's BEUK:panes (client/index.html panesFold, PANES_KEY) — either side column folds away from the
   tab on its seam and comes back from it; this device remembers which are folded. Same key, same {left, right} shape. */
export const PANES_KEY = 'beuk.panes.v1';
type Folds = { left: boolean; right: boolean }; // look: data, not a style (1.0's beuk.panes.v1 shape)
function readFolds(): Folds {
  try {
    const o = JSON.parse(localStorage.getItem(PANES_KEY) || 'null') as { left?: unknown; right?: unknown } | null;
    return { left: !!(o && o.left), right: !!(o && o.right) }; // look: data, not a style
  } catch {
    return { left: false, right: false }; // look: data, not a style
  }
}

let arisLoad: Promise<typeof import('../aris/index.js') | undefined> | null = null; // aris mount
export function Shell() {
  const { t, dir, lang } = useLocale();
  // 1.0's code in the closure reads t() and the interface language at call time
  syncClosureLocale(t as (k: string, p?: Record<string, unknown>) => string, lang);
  const bk = useBook();
  const agoraBook = useAgoraState().activeBook;
  const inAgora = agoraBook !== null;
  const [mobile, setMobile] = useState<MobilePane>('structure');
  const [folds, setFolds] = useState<Folds>(readFolds);
  const revUi = useEditorialUi();
  const autoFoldedRightRef = useRef(false);
  const foldsRef = useRef(folds);
  foldsRef.current = folds;
  useEffect(() => {
    if (revUi.splitOpen) {
      if (!foldsRef.current.right && window.innerWidth < 1600) {
        autoFoldedRightRef.current = true;
        setFolds((f) => ({ ...f, right: true })); // look: data, not a style
        requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      }
    } else if (autoFoldedRightRef.current) {
      autoFoldedRightRef.current = false;
      setFolds((f) => ({ ...f, right: false })); // look: data, not a style
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  }, [revUi.splitOpen]);
  // 1.0's panesFold.set(side, !folded): remember (both sides, as 1.0 writes them), then a resize so the reader and the
  // editor re-measure for their new width. (1.0's restore at start passes keep=false: nothing is written for it.)
  const fold = (side: 'left' | 'right') => {
    if (side === 'right') autoFoldedRightRef.current = false;
    const next = { ...folds, [side]: !folds[side] };
    // 1.0 changes the class first, then dispatches: commit the fold-* class now so resize listeners measure the new width
    flushSync(() => setFolds(next));
    try {
      localStorage.setItem(PANES_KEY, JSON.stringify(next));
    } catch {
      /* 1.0: storage refused, nothing kept */
    }
    window.dispatchEvent(new Event('resize'));
  };
  // 1.0's beukSupportLoad: Support shows only while /api/config/public gives a plain support address
  const [support, setSupport] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void serverFacts().then((f) => {
      if (!gone) setSupport(f.support);
    });
    return () => {
      gone = true;
    };
  }, []);
  // wave 3a: 1.0's cloudAfterSignIn → cloudLoadStreak — with a shelf and a writer signed in, the server's streak
  useEffect(() => {
    void probeCloud()
      .then(() => cloudLoadStreak())
      .catch(() => undefined);
  }, []);
  const [dialog, setDialog] = useState<'history' | 'settings' | 'insights' | 'notebook' | 'goals' | null>(null);
  // BEUK:houseeditor — Beuk's own editor sits beside the page, where the reader is, and stays while the writer works
  const [house, setHouse] = useState(false);
  const bookOpen = bk.phase === 'open';
  // (alive: an import that resolves after the studio has gone mounts nothing — a test file's page may be gone by then)
  useEffect(() => { if (!bookOpen) return; let alive = true; void (arisLoad ??= import('../aris/index.js').catch(() => undefined)).then((m) => { if (!m || !alive) return; void m.mountArisInTopbar(); onAuthChange(m.arisAuthChanged); }); return () => { alive = false; }; }, [bookOpen]); // aris mount; a later sign-in or sign-out re-asks (the one ask would otherwise go stale)
  const ops = useChapterOps({ openHistory: () => setDialog('history') });
  const structure = useStructure();
  // 1.0's centre tabs: the chapter content, the Typography Studio (wave 4a) and the outline board; then the Workshop
  const [center, setCenter] = useState<'content' | 'outline' | 'type' | 'workshop'>('content');
  // the reader and the page measure themselves again when the panel takes or gives back the column
  useEffect(() => void window.dispatchEvent(new Event('resize')), [house]);
  const showOutline = center === 'outline' && bookOpen;
  const showType = center === 'type' && bookOpen;
  const showWorkshop = center === 'workshop' && bookOpen;
  const showContent = !showOutline && !showType && !showWorkshop;
  /** 1.0's olOpen: the desk, that section, the caret in its page. */
  const openOnDesk = (id: string) => {
    const y = bk.book?.ydoc;
    if (!y) return;
    const i = indexOfId(y, id);
    if (i === null) return;
    setCenter('content');
    bk.select(i);
    requestAnimationFrame(() => {
      const host = document.getElementById('manuscript') as (HTMLElement & { beukEditor?: { commands: { focus: () => unknown } } }) | null;
      host?.beukEditor?.commands.focus();
    });
  };
  const [mstyle, setMstyle] = useState(false);
  const tab = (pane: MobilePane, style: boolean) => () => {
    // 1.0: a centre tab on a phone is the Write or the Style tab (currentCenterTab "content" / "type")
    if (pane === 'center') setCenter(style ? 'type' : 'content');
    setMobile(pane);
    setMstyle(style);
  };
  const active = (pane: MobilePane, style: boolean) => (mobile === pane && mstyle === style ? 'active' : undefined);
  // wave 5a: 1.0's export modal opens once its markup is wired (src/export/ExportModal.tsx); 1.0's export code reaches
  // Project Settings (the audit's "Open Project Settings") and the phone's pane switch ("Take me there")
  const [exportReady, setExportReady] = useState(exportBuilt());
  useEffect(() => {
    const on = () => setExportReady(exportBuilt());
    window.addEventListener(EXPORT_BUILT_EVENT, on);
    on();
    return () => window.removeEventListener(EXPORT_BUILT_EVENT, on);
  }, []);
  // V 2026-12-16: a circle's reviewers and viewers do not export; the button says so (its title, and when pressed)
  const exportBarred = !isAgoraExportAllowed(agoraBook);
  const exportBarredWhy = exportBarred ? t('agora.exportOwnersOnly') : null;
  const canExport = bookOpen && exportReady && !exportBarred;
  // Agora Part 3: a circle book with comments still open says so before Export opens (ExportCheckDialog)
  const circleFeedback = useBookFeedback(inAgora ? (bk.spine ?? null) : null, t('misc.untitledBook'));
  const openGroups = useMemo(() => (inAgora ? openCommentsByChapter(circleFeedback) : []), [inAgora, circleFeedback]);
  const [exportCheck, setExportCheck] = useState(false);
  const startExport = () => (openGroups.length ? setExportCheck(true) : exportOpen());
  // nothing left open (resolved elsewhere) or another book: the warning goes, and the press is spent — it never comes
  // back by itself when a comment is added later (review I-1)
  const noneOpen = openGroups.length === 0;
  useEffect(() => {
    if (noneOpen) setExportCheck(false);
  }, [noneOpen]);
  useEffect(() => setExportCheck(false), [agoraBook?.agoraBookId]);
  const toComment = (id: string | undefined) => {
    setExportCheck(false);
    if (id) setPendingAgoraComment(id);
  };
  // R48: an Export that is not ready because part of the book has not arrived in this tab says why (its title, and a
  // toast when pressed), as the studio's other waiting controls do
  const exportWait = useExportWait(bookOpen && !exportReady ? (bk.book?.ydoc ?? null) : null);
  const toast = useToast();
  // wave 6: 1.0's Import button works once 1.0's initImport has wired it (src/import/ImportHost.tsx)
  const [importReady, setImportReady] = useState(importBuilt());
  useEffect(() => {
    const on = () => setImportReady(importBuilt());
    window.addEventListener(IMPORT_BUILT_EVENT, on);
    on();
    return () => window.removeEventListener(IMPORT_BUILT_EVENT, on);
  }, []);
  exportEnv.openSettings = () => setDialog('settings');
  exportEnv.setMobilePane = (pane) => {
    if (pane === 'structure' || pane === 'center' || pane === 'preview') {
      setMobile(pane);
      setMstyle(false);
    }
  };

  return (
    <div id="app" dir={dir}>
      <AgoraModeStrip />
      <header id="topbar">
        <div className="brand">
          <svg className="brand-mark" width="24" height="31" viewBox="0 0 703 916" aria-hidden="true" focusable="false">
            <path fill="currentColor" d={MARK_BODY} />
            <path className="bm-band" d={MARK_GOLD} />
          </svg>
          <div className="brand-txt">
            <div className="brand-name">beuk</div>
            <div className="brand-sub">beuk.studio</div>
          </div>
          <span className="brand-tagline" id="brandTagline">
            {t('brand.tagline')}
          </span>
        </div>
        <div className="brand-div" aria-hidden="true" />
        <div className="book-id">
          <BookTitle />
          <div className="book-author" id="projectAuthorDisplay">
            {bk.author}
          </div>
        </div>
        {/* wave 7a: 1.0's offline pill, before the local pill; its account button, after the language menu (src/cloud/CloudHost.tsx) */}
        <CloudSlot id={CLOUD_SLOTS.net} />
        <LocalPill />
        <AgoraHost />
        <LangMenu />
        <CloudSlot id={CLOUD_SLOTS.account} />
        <ThemeButton />
        <button type="button" className="tb-btn" id="btnHomeport" data-tip="tips.homeport" aria-label={t('top.homeportAria')} onClick={() => openTab('/?home')}>
          <Icon name="Anchor" />
          <span className="tb-label lbl-collapse">{t('top.homeport')}</span>
        </button>
        <button type="button" className="tb-btn" id="btnHelp" data-tip="tips.help" aria-label={t('top.helpAria')} onClick={() => openTab('/help/')}>
          <Icon name="LifeBuoy" />
          <span className="tb-label lbl-collapse">{t('top.help')}</span>
        </button>
        {support && (
          <button type="button" className="tb-btn" id="btnSupport" data-tip="tips.support" data-tip-place="bottom" aria-label={t('top.supportAria')} onClick={() => openTab('/help/#support')}>
            {/* a mail icon: this button writes to a human (/help/#support); the coffee cup is kept for the Ko-fi tip jar, /support (V 2026-12-03) */}
            <Icon name="Mail" />
            <span className="tb-label lbl-collapse">{t('top.support')}</span>
          </button>
        )}
        {/* wave 5a, round 2: 1.0's #btnExport opens the export modal (its aria-label is 1.0's own English, with no key);
            the backup is in the local pill (src/book/LocalPill.tsx), where 1.0 keeps it */}
        <button
          type="button"
          className="tb-btn primary"
          id="btnExport"
          data-tip="tips.export"
          aria-label={t('top.exportAria')}
          aria-disabled={canExport ? undefined : 'true'}
          title={!canExport ? (exportBarredWhy ?? exportWait ?? undefined) : undefined}
          onClick={canExport ? startExport : (exportBarredWhy ?? exportWait) ? () => toast((exportBarredWhy ?? exportWait)!, 'Info') : undefined}
        >
          <Icon name="Download" />
          <span className="tb-label">{t('top.export')}</span>
        </button>
      </header>
      {/* wave 7b: 1.0's update bar ("A new Beuk is ready"), under the header (src/cloud/CloudHost.tsx) */}
      <CloudSlot id={CLOUD_SLOTS.update} />

      <nav id="mobileTabs">
        <button type="button" data-mpane="structure" className={active('structure', false)} onClick={tab('structure', false)}>
          <Icon name="ListTree" />
          {t('tabs.structure')}
        </button>
        <button type="button" data-mpane="center" className={active('center', false)} onClick={tab('center', false)}>
          <Icon name="PenLine" />
          {t('tabs.write')}
        </button>
        <button type="button" data-mpane="center" data-mstyle="1" className={active('center', true)} onClick={tab('center', true)}>
          <Icon name="Type" />
          {t('tabs.style')}
        </button>
        <button type="button" data-mpane="preview" className={active('preview', false)} onClick={tab('preview', false)}>
          <Icon name="TabletSmartphone" />
          {t('tabs.preview')}
        </button>
      </nav>

      <main id="panes" data-mobile={mobile} className={[folds.left ? 'fold-left' : '', folds.right ? 'fold-right' : '', house && bookOpen ? 'with-house' : ''].filter(Boolean).join(' ') || undefined}>
        {/* 1.0's two seam tabs (their titles and aria-labels are 1.0's own English, which has no key) */}
        <button
          type="button"
          className="pane-fold"
          id="foldLeft"
          aria-controls="pane-structure"
          aria-expanded={folds.left ? 'false' : 'true'}
          title={folds.left ? 'Show the left column' : 'Hide the left column'}
          aria-label={folds.left ? 'Show the left column' : 'Hide the left column'}
          onClick={() => fold('left')}
        >
          <Icon name="ChevronLeft" />
        </button>
        <button
          type="button"
          className="pane-fold"
          id="foldRight"
          aria-controls="pane-preview"
          aria-expanded={folds.right ? 'false' : 'true'}
          title={folds.right ? 'Show the reader' : 'Hide the reader'}
          aria-label={folds.right ? 'Show the reader' : 'Hide the reader'}
          onClick={() => fold('right')}
        >
          <Icon name="ChevronRight" />
        </button>
        <aside id="pane-structure" className="pane">
          <div className="side-actions">
            {/* wave 6: 1.0's Import Document (#btnImport), wired by 1.0's own initImport (src/import/ImportHost.tsx): it opens
                1.0's #fileInput */}
            <button
              type="button"
              className="side-btn"
              id="btnImport"
              aria-disabled={importReady && !inAgora ? undefined : 'true'}
              title={inAgora ? t('agora.guardImportTitle') : t('side.importTitle')}
            >
              <Icon name="FileUp" />
              {t('side.import')}
            </button>
            <button
              type="button"
              className="side-btn"
              id="btnSettings2"
              aria-disabled={bookOpen ? undefined : 'true'}
              onClick={bookOpen ? () => setDialog('settings') : undefined}
            >
              <Icon name="SlidersHorizontal" />
              {t('side.settings')}
            </button>
          </div>
          {/* wave 6: 1.0's "Recognised in your manuscript" summary and the import report's reopen button, under the Import
              button as in 1.0 (their markup is 1.0's, put in place by ImportHost) */}
          {/* wave 7b: 1.0's bulk import hint, right under the side actions (src/cloud/CloudHost.tsx; 1.0's renderBulkChrome shows it) */}
          <CloudSlot id={CLOUD_SLOTS.bulkHint} />
          <div id={IMPORT_SLOT} style={{ display: 'contents' }} />
          {bk.phase !== 'starting' && <SampleBar openHistory={() => setDialog('history')} />}
          {structure.matterLib}
          <div id="structureScroll">
            <Outline tools={ops.tools} structure={structure} removed={ops.removed} />
          </div>
          {/* BEUK:sidebar — 1.0's book tools row: History (wave 1a), Insights and Notes (wave 1c); Goals (wave 3a); the Covenant (wave 3b) */}
          <div className="side-dock">
            {/* BEUK:houseeditor — Beuk's own editor, on a line of her own: the row below has no room for a seventh name */}
            <button
              className="side-tool side-house"
              id="btnHouseEditor"
              data-tip="ared.open"
              type="button"
              aria-expanded={house && bookOpen ? 'true' : 'false'}
              aria-disabled={bookOpen ? undefined : 'true'}
              onClick={bookOpen ? () => setHouse(!house) : undefined}
            >
              <Icon name="Feather" />
              <span className="side-tool-lab">{t('ared.button')}</span>
            </button>
            <div className="side-tools" id="sideTools" role="group" aria-label={t('side.toolsAria')}>
              <button
                className="side-tool"
                id="btnInsights"
                data-tip="tips.insights"
                type="button"
                aria-label={t('insights.open')}
                aria-disabled={bookOpen ? undefined : 'true'}
                onClick={bookOpen ? () => setDialog('insights') : undefined}
              >
                <Icon name="Activity" />
                <span className="side-tool-lab">{t('side.toolInsights')}</span>
              </button>
              <button
                className="side-tool"
                id="btnGoals"
                data-tip="tips.goals"
                type="button"
                aria-label={t('goals.open')}
                aria-disabled={bookOpen ? undefined : 'true'}
                onClick={bookOpen ? () => setDialog('goals') : undefined}
              >
                <Icon name="Target" />
                <span className="side-tool-lab">{t('side.toolGoals')}</span>
              </button>
              <button
                className="side-tool"
                id="btnHistory"
                data-tip="tips.history"
                type="button"
                aria-label={t('history.open')}
                aria-disabled={bookOpen ? undefined : 'true'}
                onClick={bookOpen ? () => setDialog('history') : undefined}
              >
                <Icon name="History" />
                <span className="side-tool-lab">{t('side.toolHistory')}</span>
              </button>
              {/* wave 7b: 1.0's reader Comments button, after History (src/cloud/CloudHost.tsx) */}
              <CloudSlot id={CLOUD_SLOTS.beta} />

              <button
                className="side-tool"
                id="btnBible"
                data-tip="tips.bible"
                type="button"
                aria-label={t('bible.open')}
                aria-disabled={bookOpen ? undefined : 'true'}
                onClick={bookOpen ? () => openCovenant() : undefined}
              >
                <Icon name="BookMarked" />
                <span className="side-tool-lab">{t('side.toolBible')}</span>
              </button>
              <button
                className="side-tool"
                id="btnNotebook"
                data-tip="tips.notebook"
                type="button"
                aria-label={t('nb.open')}
                aria-disabled={bookOpen ? undefined : 'true'}
                onClick={bookOpen ? () => setDialog('notebook') : undefined}
              >
                <Icon name="NotebookPen" />
                <span className="side-tool-lab">{t('side.toolNotebook')}</span>
              </button>
            </div>
            {/* wave 7a: the shelf line (#syncRow), 1.0's own */}
            <CloudSlot id={CLOUD_SLOTS.sync} />
            {bookOpen && <SideStatus />}
          </div>
        </aside>

        <section id="pane-center" className="pane">
          <div className="center-tabs" role="tablist">
            <button type="button" className={'ctab' + (showContent ? ' active' : '')} id="tabBtnContent" role="tab" aria-selected={showContent ? 'true' : 'false'} onClick={() => setCenter('content')}>
              <Icon name="PenLine" />
              {t('tab.content')}
            </button>
            <button
              type="button"
              className={'ctab' + (showType ? ' active' : '')}
              id="tabBtnType"
              role="tab"
              aria-selected={showType ? 'true' : 'false'}
              aria-disabled={bookOpen ? undefined : 'true'}
              onClick={bookOpen ? () => setCenter('type') : undefined}
            >
              <Icon name="Type" />
              {t('tab.type')}
            </button>
            <button
              type="button"
              className={'ctab' + (showOutline ? ' active' : '')}
              id="tabBtnOutline"
              role="tab"
              aria-selected={showOutline ? 'true' : 'false'}
              aria-disabled={bookOpen ? undefined : 'true'}
              onClick={bookOpen ? () => setCenter('outline') : undefined}
            >
              <Icon name="LayoutGrid" />
              {t('ol.tab')}
            </button>
            <button
              type="button"
              className={'ctab' + (showWorkshop ? ' active' : '')}
              id="tabBtnWorkshop"
              role="tab"
              aria-selected={showWorkshop ? 'true' : 'false'}
              aria-disabled={bookOpen ? undefined : 'true'}
              onClick={bookOpen ? () => setCenter('workshop') : undefined}
            >
              <Icon name="Sparkles" />
              {t('ws.tab')}
            </button>
          </div>
          <div className={'center-body' + (showContent && revUi.splitOpen ? ' is-split-active' : '')} role="tabpanel">
            <div id="panelContent" className="center-inner" style={showContent ? undefined : { display: 'none' }}>
              <PanelBoundary id="desk">
                <Desk />
              </PanelBoundary>
            </div>
            {bookOpen ? (
              <PanelBoundary id="type">
                <StyleTab key={bk.book!.id + ':' + bk.book!.epoch} shown={showType} />
              </PanelBoundary>
            ) : (
              <div id="panelType" className="center-inner" style={{ display: 'none' }} />
            )}
            <div id="panelOutline" className="center-inner ol-inner" style={showOutline ? undefined : { display: 'none' }}>
              <PanelBoundary id="outline">
                <OutlineBoard shown={showOutline} onOpen={openOnDesk} />
              </PanelBoundary>
            </div>
            <div id="panelWorkshop" className="center-inner ws-inner" style={showWorkshop ? undefined : { display: 'none' }}>
              <PanelBoundary id="workshop">
                <WorkshopPanel shown={showWorkshop} />
              </PanelBoundary>
            </div>
          </div>
        </section>

        <section id="pane-preview" className="pane" aria-label={t('tabs.preview')}>
          <PanelBoundary id="preview">
            <PreviewPane mobile={mobile} />
          </PanelBoundary>
        </section>
        {house && bookOpen && (
          <PanelBoundary id="houseEditor">
            <HouseEditorPanel
              key={bk.book!.id + ':' + bk.book!.epoch}
              onClose={() => setHouse(false)}
              toPage={() => {
                setCenter('content');
                setMobile('center');
                setMstyle(false);
              }}
            />
          </PanelBoundary>
        )}
      </main>
      {ops.menu}
      <TourHost
        center={center}
        setCenter={setCenter}
        onWrite={() => {
          // 1.0's tourAct("write"): the page, the Write tab on a phone, the caret in the chapter
          setCenter('content');
          setMobile('center');
          setMstyle(false);
          const host = document.getElementById('manuscript') as (HTMLElement & { beukEditor?: { commands: { focus: () => unknown } } }) | null;
          if (host?.beukEditor) host.beukEditor.commands.focus();
          else host?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
        }}
      />
      <PanelBoundary id="history">
        <HistoryDialog open={dialog === 'history' && bookOpen} onClose={() => setDialog(null)} />
      </PanelBoundary>
      <PanelBoundary id="settings">
        <SettingsDialog open={dialog === 'settings' && bookOpen} onClose={() => setDialog(null)} />
      </PanelBoundary>
      <PanelBoundary id="insights">
        <InsightsDialog open={dialog === 'insights' && bookOpen} onClose={() => setDialog(null)} />
      </PanelBoundary>
      <PanelBoundary id="notebook">
        <NotebookDialog open={dialog === 'notebook' && bookOpen} onClose={() => setDialog(null)} />
      </PanelBoundary>
      <PanelBoundary id="goals">
        <GoalsDialog open={dialog === 'goals' && bookOpen} onClose={() => setDialog(null)} />
      </PanelBoundary>
      <EnvironmentHost setCenter={setCenter} />
      <CovenantHost />
      {bookOpen ? <CoverMaker key={bk.book!.id + ':' + bk.book!.epoch} /> : null}
      {bookOpen ? <ExportModal key={'export:' + bk.book!.id + ':' + bk.book!.epoch} /> : null}
      {agoraBook ? (
        <ExportCheckDialog
          open={exportCheck && openGroups.length > 0}
          role={agoraBook.role}
          groups={openGroups}
          onClose={() => setExportCheck(false)}
          onResolve={() => toComment(openGroups[0]?.comments[0]?.id)}
          onOpenComment={(id) => toComment(id)}
          onExportAnyway={() => {
            setExportCheck(false);
            exportOpen();
          }}
        />
      ) : null}
      {/* wave 5b: 1.0's print view and Print Interior View, in place before the preview starts (its full screen wires them) */}
      <PrintModals />
      {/* wave 6: 1.0's import and its report, outside the book's generations (an import opens a new one) */}
      <ImportHost />
      {/* wave 7a: 1.0's shelf, sign-in and account (src/cloud/CloudHost.tsx) */}
      <CloudHost />
    </div>
  );
}
