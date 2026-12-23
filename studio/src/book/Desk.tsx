import { Fragment, useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import * as Y from 'yjs';
import { bodyFragment, escKey, fragmentText, sectionByKey, sectionKeys, sectionMapHasBody } from '@book/editor/index.js';
import { ChapterEditor } from '../editor/ChapterEditor';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { useBook } from './BookProvider';
import type { OutlineRow } from './outlineRows';
import { textArrived, watchBook } from './store';
import { SecTypeControl } from '../structure/StructureUi';
import { useStartFirstBook } from '../sample/startFirst';
import { SplitDivider, SplitReferencePane } from '../revision/SplitReferencePane';
import { useEditorialUi } from '../revision/state';
import { RunPage, RunRule, runRows, ScriveningsButton, useRunMoves } from '../scrivenings/Scrivenings';
import { useScrivenings } from '../scrivenings/setting';
import { useAgoraState, isAgoraEditorReadOnly } from '../agora/state';

/* The writing desk (the centre pane's page).
   - Empty desk: 1.0's "Open a backup…" button, and the page takes a
     dropped .beuk-backup.json.
   - Open book: the chosen chapter's editor (one TipTap instance, keyed by
     book and section, so choosing another section unmounts it), and a
     quiet note for anything the import had to change (textWarnings), naming
     the chapter.
   - A chapter whose text has not arrived in this tab yet (another tab's new
     chapter, its body doc still on its way: store.ts textArrived) gets no
     editor, only a quiet note saying so: nothing on this tab may write into a
     body that has not arrived (that write would merge with the real text when
     it comes). The editor opens the moment the text arrives.
   The manuscript page keeps the BOOK's direction and language, never the
   interface's (an Arabic chrome around an English book). */
/** Every section's text, in book order (a section without a text body, or whose text has not arrived, counts as ""). */
function sectionTexts(ydoc: Y.Doc): string[] {
  return sectionKeys(ydoc).map((k) => {
    const b = textArrived(ydoc, k) ? bodyFragment(ydoc, k) : null;
    return b ? fragmentText(b) : '';
  });
}

/** Re-render when the arrival of the text of the section at `index` changes (store.ts textArrived): its body doc's
 *  arrival is one of its transactions (watchBook). The render itself reads textArrived again, so a render for a section
 *  just chosen never trusts the state of the one before. */
function useArrived(ydoc: Y.Doc | null, index: number | null): boolean {
  const read = (): boolean => {
    if (!ydoc || index === null) return true;
    const k = sectionKeys(ydoc)[index];
    return k === undefined || textArrived(ydoc, k);
  };
  const [arrived, setArrived] = useState(read);
  const now = useRef(arrived);
  now.current = arrived;
  useEffect(() => {
    const on = (docKey = '') => {
      // a keystroke in a chapter whose text is here changes nothing here (no read per keystroke)
      if (docKey !== '' && now.current) return;
      const next = read();
      if (next !== now.current) setArrived(next); // (no render for a change that leaves it as it was)
    };
    on();
    if (!ydoc) return;
    return watchBook(ydoc, (k) => on(k));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ydoc, index]);
  return arrived;
}

export function Desk() {
  const { t, lang, dir } = useLocale();
  const bk = useBook();
  const input = useRef<HTMLInputElement>(null);
  const splitShellRef = useRef<HTMLDivElement>(null);
  const [dropping, setDropping] = useState(false);
  const startFirst = useStartFirstBook();
  const revUi = useEditorialUi();
  const arrived = useArrived(bk.book?.ydoc ?? null, bk.phase === 'open' ? bk.active : null);
  // BEUK:scrivenings — every chapter on one page, while the open section is one of them
  const deskRef = useRef<HTMLDivElement>(null);
  const oneOn = useScrivenings();
  const run = oneOn && bk.phase === 'open' ? runRows(bk.rows) : [];
  const oneAt = run.findIndex((r) => r.index === bk.active && !r.isPart);
  const one = oneAt >= 0;
  const moves = useRunMoves(deskRef, one, run);
  useAgoraState(); // a member who may only read has no toolbar: the switch stands above the page for them (below)
  /** The first book, then the cursor in its first chapter (the editor mounts a moment after the book opens). */
  const startWriting = async () => {
    if (!(await startFirst())) return;
    for (let i = 0; i < 40; i++) {
      // the writer has already gone somewhere else (the book's name, a menu): leave the cursor where they put it
      const at = document.activeElement;
      if (at && at !== document.body && at.id !== 'btnStartWriting') return;
      const ed = document.querySelector<HTMLElement>('#manuscript [contenteditable="true"]');
      if (ed) return ed.focus();
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropping(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) void bk.openBackupFile(f);
  };
  const dragProps = {
    onDragOver: (e: DragEvent) => {
      if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
        e.preventDefault();
        setDropping(true);
      }
    },
    onDragLeave: () => setDropping(false),
    onDrop,
  };

  if (bk.phase !== 'open') {
    return (
      <div className={'ms-page desk-empty' + (dropping ? ' drop-on' : '')} id="manuscript" dir="ltr" lang="en" {...dragProps}>
        <p className="ms-placeholder" lang={lang}>
          {bk.phase === 'empty' ? (
            // a first visit: the invitation is the way in. Pressing it opens the first book and puts the cursor in it
            <button type="button" className="ms-start" id="btnStartWriting" onClick={() => void startWriting()}>
              {t('editor.placeholder')}
            </button>
          ) : (
            t('editor.placeholder')
          )}
        </p>
        {bk.phase === 'empty' && (
          <div className="desk-actions" lang={lang}>
            <button type="button" className="tb-btn" id="btnOpenBackup" onClick={() => input.current?.click()}>
              <Icon name="FolderOpen" />
              <span>{t('local.openBackup')}</span>
            </button>
            <input
              ref={input}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void bk.openBackupFile(f);
              }}
            />
          </div>
        )}
      </div>
    );
  }

  const spine = bk.book!.ydoc;
  const key = bk.active === null ? undefined : sectionKeys(spine)[bk.active];
  const sec = key === undefined ? undefined : sectionByKey(spine, key);
  // the chapter's text: its body doc's fragment (model v3), only once it has arrived (read now, in this render: the
  // hook's state only brings the render when it arrives)
  void arrived;
  const hasText = key !== undefined && sec instanceof Y.Map && sectionMapHasBody(sec);
  const here = hasText && textArrived(spine, key!);
  const fragment = here ? bodyFragment(spine, key!) : null;
  const waiting = hasText && !here;
  const row = bk.rows.find((r) => r.index === bk.active);

  const splitStyle = revUi.splitOpen
    ? ({ '--split-ratio': `${Math.round(revUi.splitRatio * 100)}%` } as CSSProperties)
    : undefined;

  const beside = (r: OutlineRow) => (
    <Fragment key={'run:' + r.id}>
      <RunRule row={r} open={moves.open} />
      {!r.isPart && <RunPage ydoc={spine} row={r} open={moves.open} />}
    </Fragment>
  );

  return (
    <div
      ref={splitShellRef}
      className={'desk-split-shell' + (revUi.splitOpen ? ' is-split' : '')}
      style={splitStyle}
    >
      <div className="desk-main">
        <div ref={deskRef} className={'desk' + (dropping ? ' drop-on' : '') + (one ? ' is-one' : '')} onKeyDown={moves.onKeyDown} {...dragProps}>
          {bk.notes.map(({ warning, chapter }, i) => (
            <p className="ms-note" role="status" key={i} lang={lang}>
              <Icon name="Info" />
              <span>{t('next.textWarning', { n: warning.count, chapter })}</span>
            </p>
          ))}
          {/* wave 3a: 1.0's Zen calm fold (BEUK:zencalm) before #secSettings: shown only in Zen (1.0's .zen-fold CSS); 1.0's
              setZenMode wires its click and zenFoldSync writes its summary and aria-expanded */}
          <button type="button" className="zen-fold" id="zenDetailsToggle" aria-expanded="false" aria-controls="secSettings editorMeta">
            {/* Outside Zen the fold is hidden but still carries its icon, so the tooltip scan counts it: it gets 1.0's own
                base summary (zenFoldSync's t("zen.details")) as its name until Zen writes the full one. 1.0's span starts
                empty and is named only once Zen has run (reported to V). React owns no children here, so 1.0's
                textContent writes never fight a render. */}
            <span
              className="zf-sum"
              id="zenDetailsSum"
              ref={(el) => {
                if (el && !document.body.classList.contains('zen')) el.textContent = t('zen.details');
              }}
            />
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {sec instanceof Y.Map && <SecTypeControl key="sectype" section={sec} />}
          {bk.active !== null && isAgoraEditorReadOnly() && (
            <div className="desk-view">
              <ScriveningsButton className="tb-btn" />
            </div>
          )}
          {one && run.slice(0, oneAt).map(beside)}
          {one && <RunRule key={'rule:' + run[oneAt]!.id} row={run[oneAt]!} open={null} />}
          {fragment && bk.active !== null ? (
            <ChapterEditor
              key={bk.book!.id + ':' + bk.book!.epoch + ':' + bk.active}
              fragment={fragment}
              dir={bk.bookDir}
              lang={bk.bookLang}
              label={row?.name || t('side.untitled')}
              section={bk.active}
              sectionType={() => (sec instanceof Y.Map ? sec.get(escKey('type')) : undefined)}
              sectionTexts={() => sectionTexts(bk.book!.ydoc)}
              sectionMap={sec instanceof Y.Map ? sec : null}
            />
          ) : (
            <div className="ms-page" id="manuscript" dir={bk.bookDir} lang={bk.bookLang}>
              {waiting && (
                <p className="ms-note" role="status" id="bodyNotArrived" lang={lang} dir={dir}>
                  <Icon name="Info" />
                  <span>{t('next.bodyNotArrived')}</span>
                </p>
              )}
            </div>
          )}
          {one && run.slice(oneAt + 1).map(beside)}
        </div>
      </div>
      {revUi.splitOpen && (
        <>
          <SplitDivider containerRef={splitShellRef} />
          <SplitReferencePane
            ydoc={spine}
            activeSectionMap={sec instanceof Y.Map ? sec : null}
            activeIndex={bk.active}
          />
        </>
      )}
    </div>
  );
}
