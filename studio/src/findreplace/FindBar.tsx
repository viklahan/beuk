import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type * as Y from 'yjs';
import { sectionByKey, sectionKeys, toText } from '@book/editor/index.js';
import { closureIfLoaded, loadClosure, type Closure } from '../closure/index';
import { useBook } from '../book/BookProvider';
import { arrivingRefusal } from '../book/notArrived';
import { watchBook } from '../book/store';
import { settleActiveEditor } from '../editor/active';
import { toBook } from '../editor/bridge';
import { applyTextEdit, editorText } from '../editor/insert';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { chapterText, countBook, planDashes, planReplace, type Plan } from './book';
import type { DashChoice } from './dash';
import { clearMatches, showMatches } from './highlight';
import { applyEdits, findIn, readDoc, type FindOpts, type Match, type Reading } from './match';
import { ReplacePreview } from './ReplacePreview';
import { isMac, openFind, setFind, shortcutOf, useFind } from './state';
import { suggestModeActive } from '../revision/gate';
import type { UiKey } from '../i18n/strings';

/* BEUK:findreplace — the find bar (V, 2026-12-02: writers asked for Find and Replace). It sits above the writing page,
   under the toolbar, and stays there while the writer works (not a dialog).

   OPENING: the toolbar's Find button, Ctrl/Cmd+F (Find), Ctrl+H on Windows and Linux or Cmd+Shift+H on a Mac (Find
   and Replace: Cmd+H hides the app on a Mac). The shortcuts act while the studio has focus and no dialog is open;
   Escape in the bar closes it and puts the cursor back in the page.

   FIND, in the open chapter: the count as the writer types; Enter / the down arrow selects the next match, Shift+Enter
   / the up arrow the one before (both wrap), scrolled into view and marked on the page (highlight.ts). In a generated
   page (1.0's AUTO_TYPES) nothing is searched, and the bar says so. Whole book adds the list of chapters with their
   counts; choosing one opens it at its first match.

   REPLACE: Replace changes the selected match and moves to the next (pressed with no match selected, it first selects
   the next one); Replace all in this chapter changes every match of the open chapter as ONE edit (one step of the
   editor's own undo) and says how many, with Undo. Both write through the toolbar's own path (insert.ts
   applyTextEdit) after match.ts has checked the change. Replace in all chapters… opens the preview (ReplacePreview).
   The More menu holds Replace em dashes…: the writer's choice (dash.ts), then the same preview, over this chapter or
   the whole book as the bar's scope says. */

const CHOICES: { id: DashChoice; key: UiKey }[] = [
  { id: 'comma', key: 'fr.dashComma' },
  { id: 'en', key: 'fr.dashEn' },
  { id: 'em', key: 'fr.dashEm' },
  { id: 'custom', key: 'fr.dashCustom' },
];

type Props = { editor: Editor | null; ydoc: Y.Doc | null; sectionMap: Y.Map<unknown> | null; sectionType: () => unknown };

export function FindBar({ editor, ydoc, sectionMap, sectionType }: Props) {
  const { t, lang } = useLocale();
  const toast = useToast();
  const bk = useBook();
  const fs = useFind();
  const [c, setC] = useState<Closure | null>(closureIfLoaded());
  const [tick, setTick] = useState(0);
  const [cur, setCur] = useState(-1);
  const [menu, setMenu] = useState(false);
  const [dashAsk, setDashAsk] = useState(false);
  const [preview, setPreview] = useState<{ plan: Plan; title: UiKey; what: string | null; emptyTo: boolean } | null>(null);
  const [bookList, setBookList] = useState<ReturnType<typeof countBook> | null>(null);
  const findEl = useRef<HTMLInputElement>(null);
  const afterOffset = useRef<number | null>(null);

  useEffect(() => {
    if (!c) void loadClosure().then(setC);
  }, [c]);
  // e2e probes (e2e/findreplace-shots.mjs) read every section's text as stored here, to compare before and after
  useEffect(() => {
    if (!ydoc) return;
    const w = window as unknown as { beukFind?: unknown };
    const probe = { texts: () => sectionKeys(ydoc).map((k) => chapterText(ydoc, k)) };
    w.beukFind = probe;
    return () => {
      if (w.beukFind === probe) delete w.beukFind;
    };
  }, [ydoc]);

  // the shortcuts, while this chapter's editor is mounted
  useEffect(() => {
    const mac = isMac();
    const on = (e: KeyboardEvent) => {
      const k = shortcutOf(e, mac);
      if (!k || document.querySelector('.modal-back.open')) return;
      e.preventDefault();
      openFind(k === 'replace');
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, []);
  useEffect(() => {
    if (fs.open) {
      findEl.current?.focus();
      findEl.current?.select();
    }
  }, [fs.open, fs.focusTick]);

  // the open chapter, read again on every change of its text
  useEffect(() => {
    if (!editor || !fs.open) return;
    const on = () => setTick((n) => n + 1);
    editor.on('update', on);
    return () => {
      editor.off('update', on);
    };
  }, [editor, fs.open]);

  // the match the selection stands on, as the writer moves it
  const matchesRef = useRef<Match[]>([]);
  useEffect(() => {
    if (!editor || !fs.open) return;
    const on = () => {
      const { from, to } = editor.state.selection;
      setCur(matchesRef.current.findIndex((m) => m.from === from && m.to === to));
    };
    editor.on('selectionUpdate', on);
    return () => {
      editor.off('selectionUpdate', on);
    };
  }, [editor, fs.open]);

  const generated = !!c && c.api.AUTO_TYPES.includes(String(sectionType() ?? ''));
  const opts: FindOpts = { query: fs.query, matchCase: fs.matchCase, wholeWord: fs.wholeWord };
  const reading: Reading | null = useMemo(() => {
    if (!editor || editor.isDestroyed || !fs.open || generated) return null;
    return readDoc(toBook(editor.state.doc) as never, toText(toBook(editor.state.doc)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, fs.open, generated, tick]);
  const matches: Match[] = useMemo(() => (reading && fs.query ? findIn(reading, opts) : []), [reading, fs.query, fs.matchCase, fs.wholeWord]); // eslint-disable-line react-hooks/exhaustive-deps

  matchesRef.current = matches;
  // which match the selection is on (after a change of the text, the one at the selection, or the one a Replace moved to)
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (afterOffset.current !== null && matches.length) {
      const at = afterOffset.current;
      afterOffset.current = null;
      const i = matches.findIndex((m) => m.start >= at);
      go(i >= 0 ? i : 0);
      return;
    }
    afterOffset.current = null;
    const { from, to } = editor.state.selection;
    setCur(matches.findIndex((m) => m.from === from && m.to === to));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches, editor]);
  // the page's marks follow the matches
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (!fs.open || !matches.length) clearMatches(editor);
    else showMatches(editor, matches, cur);
  }, [editor, fs.open, matches, cur]);
  useEffect(() => () => {
    if (editor && !editor.isDestroyed) clearMatches(editor);
  }, [editor]);
  // a chapter chosen from the Whole book list opens at its first match
  useEffect(() => {
    if (fs.goFirst && editor && matches.length) {
      setFind({ goFirst: false });
      go(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fs.goFirst, editor, matches]);

  // Whole book: the chapters and their counts, read again (a moment after) whenever the book changes
  useEffect(() => {
    if (!fs.open || fs.scope !== 'book' || !ydoc || !c || !fs.query) {
      setBookList(null);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const count = () => setBookList(countBook(ydoc, c.api.AUTO_TYPES, opts));
    count();
    const off = watchBook(ydoc, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(count, 400);
    });
    return () => {
      if (timer) clearTimeout(timer);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fs.open, fs.scope, fs.query, fs.matchCase, fs.wholeWord, ydoc, c]);

  if (!fs.open) return null;

  function go(i: number) {
    const ed = editor;
    const m = matches[i];
    if (!ed || ed.isDestroyed || !m) return;
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, m.from, m.to)));
    setCur(i);
    try {
      const dom = ed.view.domAtPos(m.from).node;
      const el = dom.nodeType === 1 ? (dom as Element) : dom.parentElement;
      el?.scrollIntoView({ block: 'center' });
    } catch {
      /* a position the page does not draw: nothing to scroll to */
    }
  }
  const step = (dir: 1 | -1) => {
    if (!editor || !matches.length) return;
    if (cur >= 0) return go((cur + dir + matches.length) % matches.length);
    const { from } = editor.state.selection;
    if (dir === 1) {
      const i = matches.findIndex((m) => m.from >= from);
      go(i >= 0 ? i : 0);
    } else {
      let i = -1;
      matches.forEach((m, j) => {
        if (m.from < from) i = j;
      });
      go(i >= 0 ? i : matches.length - 1);
    }
  };
  const close = () => {
    setFind({ open: false });
    setMenu(false);
    if (editor && !editor.isDestroyed) {
      clearMatches(editor);
      editor.view.focus();
    }
  };

  const replaceOne = () => {
    if (!editor || !reading) return;
    if (cur < 0) return step(1);
    const m = matches[cur]!;
    const next = applyEdits(reading, [{ start: m.start, end: m.end, to: fs.to }]);
    if (next === null) {
      toast(t('fr.unsafe'), 'TriangleAlert');
      return;
    }
    // just past what the replacement wrote: its length in the text, which may hold more than the typed characters
    // (BEUK:supsubs: a typed tag is written with the escape's backslash); only the match's run changes length
    const at = m.end + (next.length - reading.text.length);
    afterOffset.current = at;
    applyTextEdit(editor, { text: next, start: at, end: at });
  };
  const replaceAll = () => {
    if (!editor || !reading || !matches.length) return;
    const edits = matches.map((m) => ({ start: m.start, end: m.end, to: fs.to }));
    let use = edits;
    let next = applyEdits(reading, use);
    if (next === null) {
      use = edits.filter((e) => applyEdits(reading, [e]) !== null);
      next = use.length ? applyEdits(reading, use) : null;
    }
    if (next === null) {
      toast(t('fr.unsafe'), 'TriangleAlert');
      return;
    }
    const ed = editor;
    if (suggestModeActive()) {
      // BEUK:suggest (review M2): the words do not move until Accept, so every match is still where it was read; each
      // becomes its own suggestion (one edit of the chapter would be one suggestion over everything between them).
      // Nothing was replaced, so the toast says what was suggested and offers no Undo: Reject is the way back.
      for (const e of use) {
        const one = applyEdits(reading, [e]);
        if (one !== null) applyTextEdit(ed, { text: one, start: e.start, end: e.start });
      }
      toast(t('next.rev.summarySug', { count: use.length, n: use.length }) + (edits.length - use.length ? ' · ' + t('fr.unsafe') : ''), 'ReplaceAll');
      return;
    }
    const before = editorText(ed);
    applyTextEdit(ed, { text: next, start: 0, end: 0 });
    const after = editorText(ed).text;
    const left = edits.length - use.length;
    toast(t('fr.doneChapter', { n: use.length }) + (left ? ' · ' + t('fr.unsafe') : ''), 'ReplaceAll', {
      label: t('chop.undo'),
      ms: c?.api.CHOP_TOAST_MS,
      onClick: () => {
        if (ed.isDestroyed || editorText(ed).text !== after) {
          toast(t('fr.undoChanged'), 'Info');
          return;
        }
        applyTextEdit(ed, before);
        toast(t('chop.undone'), 'Undo2');
      },
    });
  };
  const openKey = (): string | null => {
    if (!ydoc || !sectionMap) return null;
    return sectionKeys(ydoc).find((k) => sectionByKey(ydoc, k) === sectionMap) ?? null;
  };
  const replaceBook = () => {
    if (!ydoc || !c || !fs.query) return;
    const why = arrivingRefusal(ydoc, t);
    if (why) return toast(why, 'Info');
    settleActiveEditor();
    setPreview({ plan: planReplace(ydoc, c.api.AUTO_TYPES, opts, fs.to), title: 'fr.pvTitle', what: t('fr.pvWhat', { find: fs.query, to: fs.to }), emptyTo: fs.to === '' });
  };
  const dashes = (choice: DashChoice, custom: string) => {
    setDashAsk(false);
    if (!ydoc || !c) return;
    const why = arrivingRefusal(ydoc, t);
    if (why) return toast(why, 'Info');
    settleActiveEditor();
    const key = openKey();
    const only = fs.scope === 'chapter' ? new Set(key ? [key] : []) : undefined;
    setPreview({ plan: planDashes(ydoc, c.api.AUTO_TYPES, choice, custom, only), title: 'fr.dashTitle', what: null, emptyTo: choice === 'custom' && custom === '' });
  };

  const onFindKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      step(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  const onReplaceKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      replaceOne();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const fmt = (n: number) => new Intl.NumberFormat(lang).format(n);
  const count = !fs.query || generated ? '' : cur >= 0 ? t('fr.count', { i: fmt(cur + 1), n: fmt(matches.length) }) : matches.length ? t('fr.countAll', { n: fmt(matches.length) }) : t('fr.none');
  const here = openKey();
  const listed = bookList ? bookList.filter((x) => x.n === null || x.n > 0) : [];

  return (
    <div className="fr-bar" id="findBar" role="search" aria-label={t('fr.bar')}>
      <div className="fr-row fr-main">
        <button type="button" className="tool-btn fr-toggle" aria-expanded={fs.replace} title={t('fr.replaceToggle')} aria-label={t('fr.replaceToggle')} onClick={() => setFind({ replace: !fs.replace })}>
          <Icon name={fs.replace ? 'ChevronDown' : 'ChevronRight'} />
        </button>
        <input
          ref={findEl}
          className="txt-input fr-input"
          id="frFind"
          type="search"
          placeholder={t('fr.findPh')}
          aria-label={t('fr.findPh')}
          value={fs.query}
          spellCheck={false}
          onChange={(e) => setFind({ query: e.target.value })}
          onKeyDown={onFindKey}
        />
        <span className="fr-count" id="frCount" aria-live="polite">
          {count}
        </span>
        <button type="button" className="tool-btn" id="frPrev" title={t('fr.prev')} aria-label={t('fr.prev')} disabled={!matches.length} onClick={() => step(-1)}>
          <Icon name="ChevronUp" />
        </button>
        <button type="button" className="tool-btn" id="frNext" title={t('fr.next')} aria-label={t('fr.next')} disabled={!matches.length} onClick={() => step(1)}>
          <Icon name="ChevronDown" />
        </button>
        <div className="fr-more">
          <button type="button" className="tool-btn" id="frMore" aria-haspopup="menu" aria-expanded={menu} title={t('fr.more')} aria-label={t('fr.more')} onClick={() => setMenu((m) => !m)}>
            <Icon name="Ellipsis" />
          </button>
          {menu && (
            <div className="fr-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                id="frEmDash"
                onClick={() => {
                  setMenu(false);
                  setDashAsk(true);
                }}
              >
                {t('fr.emDash')}
              </button>
            </div>
          )}
        </div>
        <button type="button" className="tool-btn" id="frClose" title={t('fr.close')} aria-label={t('fr.close')} onClick={close}>
          <Icon name="X" />
        </button>
      </div>
      <div className="fr-row fr-opts">
        <select className="txt-input fr-scope" id="frScope" aria-label={t('fr.scope')} value={fs.scope} onChange={(e) => setFind({ scope: e.target.value === 'book' ? 'book' : 'chapter' })}>
          <option value="chapter">{t('fr.scopeChapter')}</option>
          <option value="book">{t('fr.scopeBook')}</option>
        </select>
        <label className="fr-check">
          <input type="checkbox" id="frCase" checked={fs.matchCase} onChange={(e) => setFind({ matchCase: e.target.checked })} />
          {t('fr.matchCase')}
        </label>
        <label className="fr-check">
          <input type="checkbox" id="frWord" checked={fs.wholeWord} onChange={(e) => setFind({ wholeWord: e.target.checked })} />
          {t('fr.wholeWord')}
        </label>
      </div>
      {fs.replace && (
        <div className="fr-row fr-replace">
          <input className="txt-input fr-input" id="frTo" type="text" placeholder={t('fr.replacePh')} aria-label={t('fr.replacePh')} value={fs.to} spellCheck={false} onChange={(e) => setFind({ to: e.target.value })} onKeyDown={onReplaceKey} />
          <button type="button" className="tool-btn" id="frReplace" title={t('fr.replace')} aria-label={t('fr.replace')} disabled={!matches.length} onClick={replaceOne}>
            <Icon name="Replace" />
            <span className="tl">{t('fr.replace')}</span>
          </button>
          <button type="button" className="tool-btn" id="frReplaceAll" title={t('fr.replaceAll')} aria-label={t('fr.replaceAll')} disabled={!matches.length} onClick={replaceAll}>
            <Icon name="ReplaceAll" />
            <span className="tl">{t('fr.replaceAll')}</span>
          </button>
          <button type="button" className="tool-btn" id="frReplaceBook" title={t('fr.replaceBook')} aria-label={t('fr.replaceBook')} disabled={!fs.query} onClick={replaceBook}>
            <Icon name="BookCopy" />
            <span className="tl">{t('fr.replaceBook')}</span>
          </button>
        </div>
      )}
      {generated && <p className="fr-meta">{t('fr.generated')}</p>}
      {fs.scope === 'book' && bookList && (
        <div className="fr-book" id="frBook">
          <p className="fr-meta">{listed.length ? t('fr.inBook') : t('fr.none')}</p>
          {listed.length > 0 && (
            <ul>
              {listed.map(({ section, n }) => (
                <li key={section.key}>
                  <button
                    type="button"
                    className={'fr-book-row' + (section.key === here ? ' is-here' : '')}
                    disabled={n === null}
                    onClick={() => {
                      if (section.key === here) {
                        go(0);
                        return;
                      }
                      setFind({ goFirst: true });
                      bk.select(section.index);
                    }}
                  >
                    <span className="fr-ch-name">{section.title || t('side.untitled')}</span>
                    <span className="fr-ch-n">{n === null ? '…' : fmt(n)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {listed.some((x) => x.n === null) && <p className="fr-meta">{arrivingRefusal(ydoc, t)}</p>}
        </div>
      )}
      {dashAsk && <DashDialog onClose={() => setDashAsk(false)} onShow={dashes} />}
      {preview && ydoc && <ReplacePreview ydoc={ydoc} plan={preview.plan} title={preview.title} what={preview.what} emptyTo={preview.emptyTo} onClose={() => setPreview(null)} />}
    </div>
  );
}

function DashDialog({ onClose, onShow }: { onClose: () => void; onShow: (choice: DashChoice, custom: string) => void }) {
  const { t } = useLocale();
  const [choice, setChoice] = useState<DashChoice>('comma');
  const [custom, setCustom] = useState('');
  return (
    <Dialog open onClose={onClose} id="modalEmDash" z={70} labelledBy="frDashH" modalStyle={{ maxWidth: 520 }}>
      <h2 id="frDashH">{t('fr.dashTitle')}</h2>
      <p className="m-sub">{t('fr.dashIntro')}</p>
      <div className="fr-choices" role="radiogroup" aria-labelledby="frDashH">
        {CHOICES.map((ch) => (
          <label key={ch.id} className="fr-choice">
            <input type="radio" name="frDash" value={ch.id} checked={choice === ch.id} onChange={() => setChoice(ch.id)} />
            <span>{t(ch.key)}</span>
          </label>
        ))}
        {choice === 'custom' && (
          <input className="txt-input" id="frDashCustom" type="text" value={custom} placeholder={t('fr.dashCustomPh')} aria-label={t('fr.dashCustomPh')} onChange={(e) => setCustom(e.target.value)} />
        )}
      </div>
      <div className="modal-actions">
        <button type="button" className="tb-btn" onClick={onClose}>
          {t('ws.rename.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnDashShow" onClick={() => onShow(choice, custom)}>
          {t('fr.dashShow')}
        </button>
      </div>
    </Dialog>
  );
}

