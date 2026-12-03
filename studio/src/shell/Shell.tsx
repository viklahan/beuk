import { useEffect, useState } from 'react';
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
  const [mobile, setMobile] = useState<MobilePane>('structure');
  const [folds, setFolds] = useState<Folds>(readFolds);
  // 1.0's panesFold.set(side, !folded): remember (both sides, as 1.0 writes them), then a resize so the reader and the
  // editor re-measure for their new width. (1.0's restore at start passes keep=false: nothing is written for it.)
  const fold = (side: 'left' | 'right') => {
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
  const bookOpen = bk.phase === 'open';
  useEffect(() => { if (bookOpen) void (arisLoad ??= import('../aris/index.js').catch(() => undefined)).then((m) => { if (!m) return; void m.mountArisInTopbar(); onAuthChange(m.arisAuthChanged); }); }, [bookOpen]); // aris mount; a later sign-in or sign-out re-asks (the one ask would otherwise go stale)
  const ops = useChapterOps({ openHistory: () => setDialog('history') });
  const structure = useStructure();
  // 1.0's centre tabs: the chapter content, the Typography Studio (wave 4a) and the outline board; then the Workshop
  const [center, setCenter] = useState<'content' | 'outline' | 'type' | 'workshop'>('content');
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
  const canExport = bookOpen && exportReady;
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
      <header id="topbar">
        <div className="brand">
          <svg className="brand-mark" width="26" height="31" viewBox="0 0 44 52" aria-hidden="true" focusable="false">
            <rect x="7" y="3" width="9" height="46" rx="2.5" fill="currentColor" />
            <rect className="bm-band" x="7" y="13" width="9" height="2.4" />
            <rect className="bm-band" x="7" y="36" width="9" height="2.4" />
            <circle cx="27" cy="35" r="12.5" fill="currentColor" />
            <circle className="bm-eye" cx="27" cy="35" r="6" />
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
          aria-label="Export book"
          aria-disabled={canExport ? undefined : 'true'}
          title={!canExport && exportWait ? exportWait : undefined}
          onClick={canExport ? () => exportOpen() : exportWait ? () => toast(exportWait, 'Info') : undefined}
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

      <main id="panes" data-mobile={mobile} className={[folds.left ? 'fold-left' : '', folds.right ? 'fold-right' : ''].filter(Boolean).join(' ') || undefined}>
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
            <button type="button" className="side-btn" id="btnImport" aria-disabled={importReady ? undefined : 'true'} title={t('side.importTitle')}>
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
            <Outline tools={ops.tools} structure={structure} />
          </div>
          {/* BEUK:sidebar — 1.0's book tools row: History (wave 1a), Insights and Notes (wave 1c); Goals (wave 3a); the Covenant (wave 3b) */}
          <div className="side-dock">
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
          <div className="center-body" role="tabpanel">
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
      </main>
      {ops.menu}
      <TourHost
        onWrite={() => {
          // 1.0's tourAct("write"): the page, the Write tab on a phone, the caret in the chapter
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
      {/* wave 5b: 1.0's print view and Print Interior View, in place before the preview starts (its full screen wires them) */}
      <PrintModals />
      {/* wave 6: 1.0's import and its report, outside the book's generations (an import opens a new one) */}
      <ImportHost />
      {/* wave 7a: 1.0's shelf, sign-in and account (src/cloud/CloudHost.tsx) */}
      <CloudHost />
    </div>
  );
}
