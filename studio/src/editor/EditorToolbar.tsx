import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { bookState, closureIfLoaded, loadClosure, type Closure, type ClosureApi } from '../closure';
import type { UiKey } from '../i18n/strings';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { envRun } from '../environment/page';
import { Icon, type IconName } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { isMac } from '../findreplace/state';
import { activeEditor } from './active';
import { applyTextEdit, editorText, textArea } from './insert';
import { ImageDialog } from '../pictures/ImageDialog';
import { PicturesDialog } from '../pictures/PicturesDialog';
import { InsertSignatureDialog } from '../signatures/InsertSignatureDialog';
import { IMG_AUTO_REFUSED } from '../pictures/scene';
import { PoemButton, type Poem } from './PoemMode';
import { CharPaletteButton } from './CharPalette';
import { KerningButton } from './KerningControl';
import { SnippetButton } from './snippets';
import { cycleDeskSpacing, DESK_SPACING_NAME, isDeskSpacingKey, useDeskSpacing } from './deskSpacing';
import { AF_KINDS, anyCounted, autoFormatCounts, type AfCounts } from './autoformatCount';
import { openFind } from '../findreplace/state';
import { chapterText, writeChapterText } from '../findreplace/book';
import { sectionByKey, sectionKeys } from '@book/editor/index.js';
import {
  autoFormatEdit, footnoteEdit, footnoteNumber, linkEdit, linkWordsOf, marginEdit, marginLastName, marginWordsOf, textAction, type ToolKind,
} from './tools';
import { fmtNum } from '../history/HistoryDialog';
import { expandAnchorForComment, useSectionEditorial } from '../revision/model';
import { ScriveningsButton } from '../scrivenings/Scrivenings';
import { openCommentComposer, suggestModeActive, suggestModeAvailable, toggleSplitView, toggleWriteMode, useEditorialUi } from '../revision/state';

/* BEUK:toolbar — 1.0's #insertToolbar (client/index.html, the markup around
   line 3011, the click handler in initEditor): the Format, Structure, Blocks
   and Assist groups with 1.0's data-insert kinds, data-collapse levels,
   icons and keys, and the Footnote, Link and Margin note dialogs (1.0's
   #modalFootnote, #modalLink, #modalMargin: ids, keys, z-index 66, their
   Enter / Ctrl+Enter / Escape keys).

   Each action is 1.0's own text edit (tools.ts, through the browser
   closure) written into the editor as one transaction and one undo step
   (insert.ts). Bold and Italic stay the editor's marks (step 4).

   Insert Image (wave 2b) opens 1.0's picture dialog (pictures/ImageDialog);
   the scene bar a new scene break opens is pictures/SceneBar.

   Left out, with their waves: Dictate (wave 3) and the Focus cluster — Read
   Aloud and Zen (wave 3).

   BEUK:poemmode — the toolbar opens with the P button (PoemMode.tsx), in a
   group of its own, on a chapter that can be a poem. It is 2.0's own: 1.0
   has no such button. While the chapter is a poem the toolbar keeps the
   poem's tools only: Bold, Italic, Link, the Em dash (and its palette) and
   the footnote; Redact, the quotation, attribution, lists and scene break,
   the whole Blocks group (the Verse tool with it: every line of the chapter
   is kept already), Suggest mode and Auto-Format step aside, and come back
   with prose. Auto-Format's run and Suggest mode's keys, reached another
   way in a poem, say why they do nothing (poem.autoformatBlocked,
   poem.suggestBlocked). Nothing here changes the chapter's text. (The Verse
   tool's off state, aria-disabled with its reason, stays for any surface
   that still shows it.)

   BEUK:charpalette — the Em dash tool is a split button: its main part is
   unchanged (the same data-insert, the same 1.0 edit), its small ▾ opens the
   special-characters palette (CharPalette.tsx).

   BEUK:deskspacing — Spacing, after Find: the desk's line spacing on this
   device (deskSpacing.ts), Standard → 1.5 lines → Double; also
   Ctrl+Shift+2 (Cmd+Shift+2 on a Mac) while a chapter is open. It changes
   only how the desk shows the text, never the book. */

type Btn = { kind: ToolKind | 'bold' | 'italic'; icon: IconName; label: UiKey; title: UiKey };

const FORMAT: Btn[] = [
  { kind: 'link', icon: 'Link', label: 'tool.link', title: 'tool.linkTitle' },
  { kind: 'redact', icon: 'EyeOff', label: 'tool.redact', title: 'tool.redactTitle' },
];
const STRUCTURE: Btn[] = [
  { kind: 'blockquote', icon: 'Quote', label: 'tool.blockquote', title: 'tool.blockquoteTitle' },
  { kind: 'attribution', icon: 'Signature', label: 'tool.attribution', title: 'tool.attributionTitle' },
  { kind: 'ul', icon: 'List', label: 'tool.ul', title: 'tool.ulTitle' },
  { kind: 'ol', icon: 'ListOrdered', label: 'tool.ol', title: 'tool.olTitle' },
  { kind: 'scenebreak', icon: 'Sparkle', label: 'tool.sceneBreak', title: 'tool.sceneBreakTitle' },
  { kind: 'emdash', icon: 'Minus', label: 'tool.emDash', title: 'tool.emDashTitle' },
  { kind: 'endnote', icon: 'NotebookPen', label: 'tool.footnote', title: 'tool.footnoteTitle' },
];
const BLOCKS: Btn[] = [
  { kind: 'columns', icon: 'Columns2', label: 'tool.columns', title: 'tool.columnsTitle' },
  { kind: 'hanging', icon: 'IndentIncrease', label: 'tool.hanging', title: 'tool.hangingTitle' },
  { kind: 'verse', icon: 'Feather', label: 'tool.verse', title: 'tool.verseTitle' },
  { kind: 'center', icon: 'AlignCenter', label: 'tool.center', title: 'tool.centerTitle' },
  { kind: 'right', icon: 'AlignRight', label: 'tool.right', title: 'tool.rightTitle' },
  { kind: 'texts', icon: 'MessagesSquare', label: 'tool.texts', title: 'tool.textsTitle' },
  { kind: 'letter', icon: 'MailOpen', label: 'tool.letter', title: 'tool.letterTitle' },
  { kind: 'transcript', icon: 'MicVocal', label: 'tool.transcript', title: 'tool.transcriptTitle' },
  { kind: 'log', icon: 'SquareTerminal', label: 'tool.log', title: 'tool.logTitle' },
  { kind: 'insert', icon: 'StickyNote', label: 'tool.insert', title: 'tool.insertTitle' },
  { kind: 'margin', icon: 'PenLine', label: 'tool.margin', title: 'tool.marginTitle' },
  { kind: 'sideways', icon: 'RotateCw', label: 'tool.sideways', title: 'tool.sidewaysTitle' },
  { kind: 'upsidedown', icon: 'FlipVertical2', label: 'tool.upsideDown', title: 'tool.upsideDownTitle' },
];
/** The kinds 1.0 refuses (silently) on a generated section (its AUTO_TYPES): the three dialogs and Auto-Format. */
const AUTO_GUARDED = new Set<string>(['endnote', 'link', 'margin', 'autoformat']);

/* BEUK:autoformatreport — Auto-Format's message says what it changed, in the interface's language: each kind with its
   exact count (autoformatCount.ts: 1.0's steps replayed and checked against 1.0's own result), or, when nothing
   changed, that nothing needed to. Its Undo gives the chapter back exactly. (1.0's own toasts were plain English with
   no key, the same words whatever it did; 1.0 is not changed.) */
const AF_KEYS: Readonly<Record<(typeof AF_KINDS)[number], UiKey>> = {
  quotes: 'af.quotes',
  dashes: 'af.dashes',
  ellipses: 'af.ellipses',
  sceneBreaks: 'af.sceneBreaks',
  noteLabels: 'af.noteLabels',
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type T = (key: any, p?: Record<string, unknown>) => string;
/** The message's list: each kind that changed, with its count (plural-correct: the count's own form), then spacing. */
export function autoFormatSaid(n: AfCounts, t: T, lang: string): string {
  const parts = AF_KINDS.filter((k) => n[k] > 0).map((k) => t(AF_KEYS[k], { n: new Intl.NumberFormat(lang).format(n[k]), count: n[k] }));
  if (n.spacing) parts.push(t('af.spacing'));
  let list: string;
  try {
    list = new Intl.ListFormat(lang, { style: 'short', type: 'unit' }).format(parts);
  } catch {
    list = parts.join(', ');
  }
  return t('af.done', { list });
}

type Props = {
  editor: Editor | null;
  marks: { strong: boolean; em: boolean };
  onMark: (name: 'strong' | 'em') => void;
  /** The open section's `type` (1.0's AUTO_TYPES refuse the dialogs and Auto-Format). */
  sectionType: () => unknown;
  /** Every section's text, in book order (the margin dialog offers the book's last margin name). */
  sectionTexts: () => string[];
  /** The book (Auto-Format's quotes follow its language: 1.0's curlify reads bookLang() from the state). */
  ydoc: Y.Doc | null;
  /** BEUK:poemmode — the open section's own Y map and its Poem Mode as stored (PoemMode.tsx usePoem). */
  sectionMap?: Y.Map<unknown> | null;
  poem?: Poem;
  /** Filled with the toolbar's tool runner, so the floating selection toolbar (SelectionToolbar) opens the same dialogs
   *  and makes the same edits. */
  actionRef?: MutableRefObject<((kind: ToolKind) => void) | null>;
};
const NO_POEM: Poem = { can: false, on: false, align: 'center', gap: 'normal', keep: true, bg: '' };

function withClosure(fn: (c: ClosureApi, whole: Closure) => void): void {
  const c = closureIfLoaded();
  if (c) fn(c.api, c);
  else void loadClosure().then((l) => fn(l.api, l));
}

export const EditorToolbar = forwardRef<HTMLDivElement, Props>(function EditorToolbar({ editor, marks, onMark, sectionType, sectionTexts, ydoc, sectionMap = null, poem = NO_POEM, actionRef }, ref) {
  const { t, lang } = useLocale();
  const toast = useToast();
  const [fn, setFn] = useState<{ n: number } | null>(null);
  const [lnk, setLnk] = useState<{ words: string } | null>(null);
  const [mn, setMn] = useState<{ name: string; words: string } | null>(null);
  const [img, setImg] = useState(false);
  const [pics, setPics] = useState(false); // BEUK:pictures — the Pictures screen
  const [sigOpen, setSigOpen] = useState(false); // BEUK:signatures — the Insert signature dialog
  const spacing = useDeskSpacing();
  // the Editorial Revision Studio (src/revision): Suggest mode, a comment on the selection, the split reference view
  const revUi = useEditorialUi();
  const { comments, revisions } = useSectionEditorial(sectionMap);
  const openEditorialCount = revisions.length + comments.filter((c) => !c.resolved).length;
  const startComment = () => {
    const raw = live() ?? activeEditor()?.editor ?? null;
    const ed = raw && !raw.isDestroyed ? raw : null;
    if (!ed) return;
    const snap = editorText(ed);
    openCommentComposer(expandAnchorForComment(snap.text, snap.start, snap.end));
  };

  // BEUK:deskspacing, and the revision studio's three: the shortcuts, while a chapter's toolbar is up (not over a dialog)
  useEffect(() => {
    const mac = isMac();
    const on = (e: KeyboardEvent) => {
      if (document.querySelector('.modal-back.open')) return;
      if (isDeskSpacingKey(e, mac)) {
        e.preventDefault();
        cycleDeskSpacing();
        return;
      }
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.isComposing) return;
      // AltGr is Ctrl+Alt to the browser on Windows and Linux (German AltGr+M is µ, Polish AltGr+letters): its
      // characters always type. (A Mac has no AltGr; Cmd+Option types nothing, and is the shortcut there.)
      if (!mac && typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) return;
      // the desk's keys, not every field's (review M4): from the comment box, a reply, a Covenant field or any other
      // input, the keys stay that field's; the chapter's own editable page is the desk
      const at = e.target instanceof Element ? e.target : null;
      if (at && !at.closest('#manuscript') && (at.closest('input, textarea, select') || (at as HTMLElement).isContentEditable)) return;
      const k = e.key.toLowerCase();
      // Suggest mode: Ctrl/Cmd+Alt+Shift+X, Google Docs' own (Ctrl+Shift+E is Firefox's Network Monitor). By the key's
      // place (KeyX), as Option changes the letter a Mac reports
      if (e.shiftKey && e.altKey && (k === 'x' || e.code === 'KeyX')) {
        if (!suggestModeAvailable()) return; // held back (state.ts): the keys do what they did before
        e.preventDefault();
        // BEUK:poemmode — Suggest mode rests in a poem; the keys say so
        if (poem.on) {
          toast(t('poem.suggestBlocked'), 'Info');
          return;
        }
        toggleWriteMode();
      } else if (e.altKey && !e.shiftKey && (k === 'm' || e.code === 'KeyM')) {
        e.preventDefault();
        const raw = (editor && !editor.isDestroyed ? editor : null) ?? activeEditor()?.editor ?? null;
        const ed = raw && !raw.isDestroyed ? raw : null;
        if (!ed) return;
        const snap = editorText(ed);
        openCommentComposer(expandAnchorForComment(snap.text, snap.start, snap.end));
      } else if (!e.shiftKey && !e.altKey && e.key === '\\') {
        // by the character, not the key's place: code Backslash is # on a German keyboard (review M4); where \ needs
        // AltGr there is no shortcut, and the Split button stays
        e.preventDefault();
        toggleSplitView();
      }
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [editor, poem.on, t, toast]);

  const live = (): Editor | null => (editor && !editor.isDestroyed ? editor : null);
  const back = () => {
    const ed = live();
    if (ed) ed.view.focus();
  };

  const run = (kind: ToolKind | 'autoformat') => {
    const ed = live();
    if (!ed) return;
    withClosure((c, whole) => {
      if (AUTO_GUARDED.has(kind) && c.AUTO_TYPES.includes(String(sectionType() ?? ''))) return;
      const cur = editorText(ed);
      if (kind === 'endnote') return setFn({ n: footnoteNumber(c, cur.text) });
      if (kind === 'link') return setLnk({ words: linkWordsOf(cur) });
      if (kind === 'margin') return setMn({ name: marginLastName(c, sectionTexts()), words: marginWordsOf(cur) });
      if (kind === 'autoformat') {
        // BEUK:poemmode — Auto-Format is off in a poem (its quotes, dashes and spacing are the poem's own); it says so
        if (poem.on) {
          toast(t('poem.autoformatBlocked'), 'Info');
          ed.view.focus();
          return;
        }
        // BEUK:suggest (review M2): Auto-format changes the chapter's form throughout (quotes, dashes, spaces), which
        // Suggest mode never records; it is refused with the mode's own word, not made one suggestion over the chapter
        if (suggestModeActive()) {
          toast(t('next.rev.suggestKeepsWords'), 'Info');
          return;
        }
        // 1.0's state for this book: its language picks the quotes. A display read (R37): Auto-format changes only the
        // open chapter, so a chapter of another tab still arriving here never stops it
        if (ydoc) bookState(whole, ydoc, { display: true });
        const next = autoFormatEdit(c, cur);
        const was = textArea(cur.text, 0, 0).value;
        const clean = next.text === was; // 1.0 compares its textarea (no CR) before and after
        if (clean) {
          ed.view.focus();
          toast(t('af.clean'), 'WandSparkles');
          return;
        }
        const counts = autoFormatCounts(c, was, next.text);
        applyTextEdit(ed, next);
        ed.view.focus();
        const after = editorText(ed).text;
        const map = sectionMap;
        // (a change none of the kinds names, such as a tab indent in a verse made spaces, is said without numbers)
        toast(counts && anyCounted(counts) ? autoFormatSaid(counts, t, lang) : t('af.uncounted'), 'WandSparkles', {
          label: t('chop.undo'),
          ms: c.CHOP_TOAST_MS,
          onClick: () => {
            // in Suggest mode (turned on since) the late Undo is a change of words like any other: refused
            if (suggestModeActive()) {
              toast(t('next.rev.suggestKeepsWords'), 'Info');
              return;
            }
            // the chapter as it was, exactly: through the editor while it is open (one more step of its undo), else
            // through the chapter's own text; neither when the chapter has changed since
            if (!ed.isDestroyed && editorText(ed).text === after) {
              applyTextEdit(ed, cur);
              toast(t('chop.undone'), 'Undo2');
              return;
            }
            const key = ydoc && map ? sectionKeys(ydoc).find((k) => sectionByKey(ydoc, k) === map) : undefined;
            if (ed.isDestroyed && ydoc && key && chapterText(ydoc, key) === after) {
              writeChapterText(ydoc, key, cur.text);
              toast(t('chop.undone'), 'Undo2');
              return;
            }
            toast(t('fr.undoChanged'), 'Info');
          },
        });
        return;
      }
      const next = textAction(c, kind, cur);
      if (next) applyTextEdit(ed, next);
      ed.view.focus();
    });
  };
  if (actionRef) actionRef.current = (k) => run(k);

  const showPoem = poem.can && !!ydoc && !!sectionMap;
  const button = (b: Btn, collapse: number) => {
    const isMark = b.kind === 'bold' || b.kind === 'italic';
    // BEUK:poemmode: in a chapter that is a poem the Verse tool is off, and says why
    const off = b.kind === 'verse' && poem.on;
    return (
      <button
        key={b.kind}
        type="button"
        className="tool-btn"
        data-collapse={collapse}
        data-insert={b.kind}
        title={off ? t('tool.verseInPoem') : t(b.title)}
        aria-disabled={off ? 'true' : undefined}
        aria-pressed={isMark ? (b.kind === 'bold' ? marks.strong : marks.em) : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (off ? undefined : b.kind === 'bold' ? onMark('strong') : b.kind === 'italic' ? onMark('em') : run(b.kind as ToolKind))}
      >
        <Icon name={b.icon} />
        <span className="tl">{t(b.label)}</span>
      </button>
    );
  };

  return (
    <>
      <div className="toolbar" id="insertToolbar" role="toolbar" aria-controls="manuscript" ref={ref}>
        {showPoem && (
          <>
            <div className="tool-group" data-tg="mode">
              <PoemButton ydoc={ydoc!} section={sectionMap!} poem={poem} />
            </div>
            <span className="tool-break" aria-hidden="true" />
          </>
        )}
        <div className="tool-group" data-tg="format">
          {showPoem && <span className="tool-sep" aria-hidden="true" />}
          {button({ kind: 'bold', icon: 'Bold', label: 'tool.bold', title: 'tool.boldTitle' }, 1)}
          {button({ kind: 'italic', icon: 'Italic', label: 'tool.italic', title: 'tool.italicTitle' }, 1)}
          {/* BEUK:poemmode — in a poem the prose-only tools step aside: of Format, Link stays */}
          {(poem.on ? FORMAT.filter((b) => b.kind === 'link') : FORMAT).map((b) => button(b, 1))}
        </div>
        <span className="tool-break" aria-hidden="true" />
        <div className="tool-group" data-tg="structure">
          <span className="tool-sep" aria-hidden="true" />
          {/* (of Structure, the Em dash and the footnote stay) */}
          {(poem.on ? STRUCTURE.filter((b) => b.kind === 'emdash' || b.kind === 'endnote') : STRUCTURE).map((b) =>
            b.kind === 'emdash' ? (
              // BEUK:charpalette — the split button: the Em dash tool as it was, and its ▾
              <div className="cp-wrap" key={b.kind}>
                {button(b, 2)}
                <CharPaletteButton editor={live} sectionType={sectionType} />
              </div>
            ) : (
              button(b, 2)
            ),
          )}
        </div>
        {/* (and the Blocks group goes whole) */}
        {!poem.on && (
          <>
            <span className="tool-break" aria-hidden="true" />
            <div className="tool-group" data-tg="blocks">
              <span className="tool-sep" aria-hidden="true" />
              {BLOCKS.map((b) => button(b, 2))}
            </div>
          </>
        )}
        <span className="tool-break" aria-hidden="true" />
        <div className="tool-group" data-tg="assist">
          <span className="tool-sep" aria-hidden="true" />
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnInsertImage"
            title={t('tool.insertImageTitle')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              // 1.0's openImageModal: a generated section takes no picture
              withClosure((c) => {
                if (c.AUTO_TYPES.includes(String(sectionType() ?? ''))) toast(IMG_AUTO_REFUSED, 'Image');
                else if (ydoc) setImg(true);
              });
            }}
          >
            <Icon name="ImagePlus" />
            <span className="tl">{t('tool.insertImage')}</span>
          </button>
          {/* BEUK:pictures — every picture of the book and where it is used (V, 2026-12-13): beside Insert picture */}
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnPictures"
            title={t('tool.picturesTitle')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (ydoc) setPics(true);
            }}
          >
            <Icon name="Images" />
            <span className="tl">{t('tool.pictures')}</span>
          </button>
          {/* BEUK:signatures — a "::: signature" block at the caret (a generated section takes none, as it takes no picture) */}
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnInsertSignature"
            title={t('sig.toolbarTitle')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              withClosure((c) => {
                if (c.AUTO_TYPES.includes(String(sectionType() ?? ''))) toast(IMG_AUTO_REFUSED, 'Signature');
                else setSigOpen(true);
              });
            }}
          >
            <Icon name="Signature" />
            <span className="tl">{t('sig.toolbarLabel')}</span>
          </button>
          {/* wave 3a: 1.0's Dictate (dictToggle; right-click: the language picker); dictSyncUi keeps its state */}
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnDictate"
            aria-pressed="false"
            title={t('dict.titleIdleLang')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              const b = e.currentTarget;
              envRun((c) => c.api.dictToggle(b));
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const b = e.currentTarget;
              envRun((c) => c.api.dictOpenLangPicker(b));
            }}
          >
            <Icon name="Mic" />
            <span className="tl" id="dictBtnLabel">
              {t('dict.label')}
            </span>
          </button>
          {/* BEUK:findreplace — Find (and Replace): the find bar above the page (src/findreplace/FindBar.tsx) */}
          <button type="button" className="tool-btn" data-collapse={3} id="btnFind" title={t('fr.findTitle')} aria-haspopup="true" onMouseDown={(e) => e.preventDefault()} onClick={() => openFind(false)}>
            <Icon name="Search" />
            <span className="tl">{t('fr.find')}</span>
          </button>
          {/* BEUK:deskspacing — the desk's line spacing (this device only; never the book) */}
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnDeskSpacing"
            data-spacing={spacing}
            aria-pressed={spacing !== 'standard'}
            title={t('ds.title', { setting: t(DESK_SPACING_NAME[spacing]) })}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => cycleDeskSpacing()}
          >
            <Icon name="UnfoldVertical" />
            <span className="tl">{t('ds.label')}</span>
          </button>
          {/* BEUK:snippets — reusable Notebook snippets inserted verbatim at the caret */}
          <SnippetButton ydoc={ydoc} editor={live} sectionType={sectionType} />
          {/* Kerning control — shown when Project Settings enables meta.kerningToolbar */}
          <KerningButton ydoc={ydoc} editor={live()} sectionMap={sectionMap} />
          {/* The Editorial Revision Studio (src/revision): Suggest mode, an inline comment, the split reference view */}
          {suggestModeAvailable() && !poem.on && <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnSuggestMode"
            aria-pressed={revUi.mode === 'suggest'}
            data-tip="next.rev.suggestTitle"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleWriteMode()}
          >
            <Icon name="FilePenLine" />
            <span className="tl">{t('next.rev.suggestMode')}</span>
          </button>}
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnAddComment"
            data-tip="next.rev.commentTitle"
            onMouseDown={(e) => e.preventDefault()}
            onClick={startComment}
          >
            <Icon name="MessageSquareQuote" />
            <span className="tl">{t('next.rev.comment')}</span>
            {openEditorialCount > 0 && <span className="rev-tb-cnt">{fmtNum(openEditorialCount, lang)}</span>}
          </button>
          <button
            type="button"
            className="tool-btn"
            data-collapse={3}
            id="btnSplitView"
            aria-pressed={revUi.splitOpen}
            data-tip="next.rev.splitTitle"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleSplitView()}
          >
            <Icon name="Columns2" />
            <span className="tl">{t('next.rev.split')}</span>
          </button>
          {/* BEUK:scrivenings — every chapter on one page (src/scrivenings) */}
          {!poem.on && (
            <button type="button" className="tool-btn accent" id="btnBeautify" title={t('tool.autoFormatTitle')} onMouseDown={(e) => e.preventDefault()} onClick={() => run('autoformat')}>
              <Icon name="WandSparkles" />
              <span className="tl">{t('tool.autoFormat')}</span>
            </button>
          )}
        </div>
        <span className="tool-break" aria-hidden="true" />
        {/* wave 3a: 1.0's read & focus cluster — Read Aloud (its popover, drawn by 1.0's raRefresh) and Zen */}
        <div className="tool-group focus-cluster" data-tg="focus">
          <span className="tool-sep" aria-hidden="true" />
          <div className="ra-wrap">
            <button
              type="button"
              className="tool-btn"
              id="btnReadAloud"
              data-tip="tips.readAloud"
              aria-haspopup="dialog"
              aria-expanded="false"
              aria-label={t('top.readAloudAria')}
              onClick={() => envRun((c) => c.api.raTogglePop())}
            >
              <Icon name="Volume2" />
              <span>{t('top.readAloud')}</span>
            </button>
            <div id="raPop" role="dialog" aria-label={t('top.readAloud')} hidden>
              <div className="ra-head">
                <span>{t('top.readAloud')}</span>
                <span className="ra-status" id="raStatus" />
              </div>
              <div className="ra-controls">
                <button className="tb-btn ra-ctl" id="raPlay" type="button" onClick={() => envRun((c) => c.api.raPlay())}>
                  <Icon name="Play" />
                  <span id="raPlayLabel">{t('ra.play')}</span>
                </button>
                <button className="tb-btn ra-ctl" id="raPause" type="button" onClick={() => envRun((c) => c.api.raPause())}>
                  <Icon name="Pause" />
                  <span>{t('ra.pause')}</span>
                </button>
                <button className="tb-btn ra-ctl" id="raStop" type="button" onClick={() => envRun((c) => c.api.raStop())}>
                  <Icon name="Square" />
                  <span>{t('ra.stop')}</span>
                </button>
              </div>
              <label className="ra-voice-lab" htmlFor="raVoice">
                {t('ra.voice')}
              </label>
              <select
                className="txt-input"
                id="raVoice"
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  envRun((c) => {
                    c.api.ra.voiceSel = v;
                  });
                }}
              />
              <p className="ra-note" id="raNote" hidden />
              <div id="raLangSug" hidden />
            </div>
          </div>
          <ScriveningsButton className="tool-btn" collapse={3} />
          <button type="button" className="tool-btn" id="btnZen" data-tip="tips.zen" aria-label={t('tips.zen')} onClick={() => envRun((c) => c.api.setZenMode(true))}>
            <Icon name="Leaf" />
            <span>{t('top.zen')}</span>
          </button>
        </div>
      </div>

      {pics && ydoc && (
        <PicturesDialog
          ydoc={ydoc}
          onClose={() => {
            setPics(false);
            back();
          }}
        />
      )}
      {img && ydoc && (
        <ImageDialog
          ydoc={ydoc}
          editor={live()}
          onClose={() => {
            setImg(false);
            back();
          }}
          onManage={() => {
            setImg(false);
            setPics(true);
          }}
        />
      )}
      {fn && (
        <FootnoteDialog
          n={fn.n}
          onCancel={() => {
            back();
            setFn(null);
          }}
          onDone={(note) => {
            const ed = live();
            withClosure((c) => {
              if (ed) {
                applyTextEdit(ed, footnoteEdit(c, editorText(ed), fn.n, note));
                ed.view.focus();
              }
              setFn(null);
            });
          }}
        />
      )}
      {lnk && (
        <LinkDialog
          words={lnk.words}
          onCancel={() => {
            back();
            setLnk(null);
          }}
          tryDone={(words, url) => {
            const ed = live();
            const c = closureIfLoaded()?.api;
            if (!c) return false;
            const next = ed ? linkEdit(c, editorText(ed), words, url) : null;
            if (ed && !next) return false; // the address can't be a link: the dialog says so and stays
            if (ed && next) {
              applyTextEdit(ed, next);
              ed.view.focus();
            }
            setLnk(null);
            return true;
          }}
        />
      )}
      {mn && (
        <MarginDialog
          name={mn.name}
          words={mn.words}
          onCancel={() => {
            back();
            setMn(null);
          }}
          tryDone={(name, words) => {
            const ed = live();
            const c = closureIfLoaded()?.api;
            if (!c) return false;
            const next = ed ? marginEdit(c, editorText(ed), name, words) : null;
            if (ed && !next) return false; // no name: the dialog says so and stays
            if (ed && next) {
              applyTextEdit(ed, next);
              ed.view.focus();
            }
            setMn(null);
            return true;
          }}
        />
      )}
      <InsertSignatureDialog
        open={sigOpen}
        onClose={() => {
          setSigOpen(false);
          back();
        }}
        onInsert={(blockText) => {
          const ed = live();
          if (!ed) return;
          withClosure((c) => {
            const cur = editorText(ed);
            const area = textArea(cur.text, cur.start, cur.end);
            const padBefore = area.selectionStart > 0 && area.value[area.selectionStart - 1] !== '\n' ? '\n\n' : '';
            const padAfter = area.selectionEnd < area.value.length && area.value[area.selectionEnd] !== '\n' ? '\n\n' : '\n';
            c.insertAtCursor(area, padBefore + blockText + padAfter);
            applyTextEdit(ed, { text: area.value, start: area.selectionStart, end: area.selectionEnd });
            ed.view.focus();
          });
        }}
      />
    </>
  );
});

/* ---- the dialogs ---- */

function FootnoteDialog({ n, onCancel, onDone }: { n: number; onCancel: () => void; onDone: (note: string) => void }) {
  const { t } = useLocale();
  const text = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => text.current?.focus({ preventScroll: true }), []);
  const done = () => onDone(text.current?.value ?? '');
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      done();
    }
  };
  return (
    <Dialog open onClose={onCancel} id="modalFootnote" z={66} labelledBy="fnH" modalStyle={{ maxWidth: 440 }}>
      <h2 id="fnH">
        <Icon name="NotebookPen" />
        <span id="fnTitle">{t('fn.titleN', { n })}</span>
      </h2>
      <div className="form-grid" style={{ marginTop: 16 }}>
        <div className="full">
          <textarea className="txt-input" id="fnText" rows={3} placeholder={t('fn.placeholder')} aria-label={t('fn.placeholder')} style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }} ref={text} onKeyDown={onKey} />
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="tb-btn" id="btnCancelFootnote" onClick={onCancel}>
          {t('fn.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnDoFootnote" onClick={done}>
          <Icon name="Check" />
          {t('fn.add')}
        </button>
      </div>
    </Dialog>
  );
}

function LinkDialog({ words, onCancel, tryDone }: { words: string; onCancel: () => void; tryDone: (words: string, url: string) => boolean }) {
  const { t } = useLocale();
  const wordsEl = useRef<HTMLInputElement>(null);
  const urlEl = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState(false);
  useLayoutEffect(() => (words ? urlEl : wordsEl).current?.focus({ preventScroll: true }), [words]);
  const done = () => {
    if (tryDone(wordsEl.current?.value ?? '', urlEl.current?.value ?? '')) return;
    setBad(true);
    urlEl.current?.focus();
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      done();
    }
  };
  return (
    <Dialog open onClose={onCancel} id="modalLink" z={66} labelledBy="lnkH" modalStyle={{ maxWidth: 460 }}>
      <h2 id="lnkH">
        <Icon name="Link" />
        <span>{t('lnk.title')}</span>
      </h2>
      <div className="form-grid" style={{ marginTop: 16 }}>
        <div className="full">
          <label className="field-lab" htmlFor="lnkText">
            {t('lnk.text')}
          </label>
          <input className="txt-input" id="lnkText" type="text" placeholder={t('lnk.textPh')} style={{ width: '100%' }} defaultValue={words} ref={wordsEl} onKeyDown={onKey} />
        </div>
        <div className="full">
          <label className="field-lab" htmlFor="lnkUrl">
            {t('lnk.url')}
          </label>
          <input className="txt-input" id="lnkUrl" type="url" inputMode="url" spellCheck={false} placeholder={t('lnk.urlPh')} style={{ width: '100%' }} defaultValue="" ref={urlEl} onKeyDown={onKey} />
        </div>
        <div className="full">
          <p className={'cover-note' + (bad ? ' is-bad' : '')} id="lnkHint" style={{ margin: 0 }}>
            {t(bad ? 'lnk.bad' : 'lnk.hint')}
          </p>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="tb-btn" id="btnCancelLink" onClick={onCancel}>
          {t('lnk.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnDoLink" onClick={done}>
          <Icon name="Check" />
          {t('lnk.add')}
        </button>
      </div>
    </Dialog>
  );
}

function MarginDialog({ name, words, onCancel, tryDone }: { name: string; words: string; onCancel: () => void; tryDone: (name: string, words: string) => boolean }) {
  const { t } = useLocale();
  const nameEl = useRef<HTMLInputElement>(null);
  const textEl = useRef<HTMLTextAreaElement>(null);
  const [bad, setBad] = useState(false);
  useLayoutEffect(() => {
    if (name) textEl.current?.focus({ preventScroll: true });
    else nameEl.current?.focus({ preventScroll: true });
  }, [name]);
  const done = () => {
    if (tryDone(nameEl.current?.value ?? '', textEl.current?.value ?? '')) return;
    setBad(true);
    nameEl.current?.focus();
  };
  return (
    <Dialog open onClose={onCancel} id="modalMargin" z={66} labelledBy="mnH" modalStyle={{ maxWidth: 460 }}>
      <h2 id="mnH">
        <Icon name="StickyNote" />
        <span>{t('mn.title')}</span>
      </h2>
      <div className="form-grid" style={{ marginTop: 16 }}>
        <div className="full">
          <label className="field-lab" htmlFor="mnName">
            {t('mn.name')}
          </label>
          <input
            className="txt-input"
            id="mnName"
            type="text"
            maxLength={40}
            placeholder={t('mn.namePh')}
            style={{ width: '100%' }}
            defaultValue={name}
            ref={nameEl}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                done();
              }
            }}
          />
        </div>
        <div className="full">
          <label className="field-lab" htmlFor="mnText">
            {t('mn.text')}
          </label>
          <textarea
            className="txt-input"
            id="mnText"
            rows={3}
            placeholder={t('mn.textPh')}
            style={{ width: '100%', resize: 'vertical' }}
            defaultValue={words}
            ref={textEl}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                done();
              }
            }}
          />
        </div>
        <div className="full">
          <p className={'cover-note' + (bad ? ' is-bad' : '')} id="mnHint" style={{ margin: 0 }}>
            {t(bad ? 'mn.bad' : 'mn.hint')}
          </p>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="tb-btn" id="btnCancelMargin" onClick={onCancel}>
          {t('mn.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnDoMargin" onClick={done}>
          <Icon name="Check" />
          {t('mn.add')}
        </button>
      </div>
    </Dialog>
  );
}
