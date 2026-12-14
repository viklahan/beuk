import { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import { escKey, fragmentText, observeMetaKeys, posToTextOffset, textOffsetToPos } from '@book/editor/index.js';
import { toBook } from './bridge';
import { editorText } from './insert';
import { useLocale } from '../i18n/LocaleProvider';
import { useToast } from '../shell/Toasts';
import { clearActiveEditor, setActiveEditor } from './active';
import { flushNormalize, markActive, toggleBookMark } from './behaviour';
import { createChapterEditor, type EditorPictures } from './createEditor';
import { imageById, pictureSrc } from '../pictures/pictures';
import type { RescueReport } from './rescueEditor';
import { rescueNotice } from './rescueNotice';
import { EditorToolbar } from './EditorToolbar';
import { FindBar } from '../findreplace/FindBar';
import { tbLayoutInit } from './toolbarLayout';
import { EditorMeta } from './EditorMeta';
import { GenEditor } from './GenEditor';
import { closureIfLoaded, loadClosure } from '../closure/index';
import { SceneBar } from '../pictures/SceneBar';
import { SectionImages } from '../pictures/SectionImages';
import { StarterBar } from './StarterBar';
import { PoemStrip, usePoem } from './PoemMode';
import { IndentRuler } from './IndentRuler';
import { useDeskSpacing } from './deskSpacing';
import { useKerningState } from './KerningControl';
import { setEditorPoem } from './poem';
import { setEditorNoteLabel } from './writerNote';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { noteWriting } from '../goals/goals';
import { afterLocalEdit, LangBar, leaveSection, WordBar } from '../environment/EditorEnv';
import { useSpine } from '../book/hooks';
import { attachSceneCardRemap } from './sceneCardRemap';
import { attachTypewriterScroll, bookResumeId, saveBookPlace, takePendingResume, useTypewriter } from './deskComfort';
import { readRawRevisions, useSectionEditorial, writeRawRevisions } from '../revision/model';
import { suggestionAuthor } from '../revision/suggest';
import { syncEditorialEditor } from '../revision/plugin';
import { RevisionBar } from '../revision/RevisionBar';
import { focusEditorialItem, useEditorialUi } from '../revision/state';
import { SelectionToolbar } from './SelectionToolbar';
import { setTracking, trackingInfo, type TrackingInfo } from './tracking';
import { refusalKey } from './trackingUi';
import type { TrackingStep } from '@book/editor/index.js';
import type { ToolKind } from './tools';
import { sectionKeys } from '@book/editor/index.js';
import { getActiveAgoraController } from '../agora/AgoraHost';
import { updateEditorAgoraPresence } from '../agora/presence';
import { isAgoraEditorReadOnly, useAgoraState } from '../agora/state';
import { Icon } from '../shell/Icon';
import { fmtNum } from '../history/HistoryDialog';
import { bookLang, frontisHiddenWords } from '../structure/frontisNotice';
import type { Closure } from '../closure/index';

/* The open chapter: 1.0's insert toolbar (#insertToolbar, EditorToolbar:
   Bold and Italic as the editor's marks, every other button 1.0's own text
   edit) above the page, and the editor on the chapter's fragment. Choosing
   another section unmounts this (the Desk keys it by section), which first
   normalises whatever is still pending, the block under the cursor
   included, then destroys the editor. */

type Props = {
  fragment: Y.XmlFragment;
  dir: 'ltr' | 'rtl';
  lang: string;
  label: string;
  section: number;
  /** The open section's `type`, read when a tool asks (1.0's AUTO_TYPES refuse some). */
  sectionType?: () => unknown;
  /** Every section's text, in book order, read when the margin dialog opens. */
  sectionTexts?: () => string[];
  /** The section's own Y map (wave 2b: its plate, backdrop and scene pictures). */
  sectionMap?: Y.Map<unknown> | null;
};

export function ChapterEditor({ fragment, dir, lang, label, section, sectionType = () => undefined, sectionTexts = () => [], sectionMap = null }: Props) {
  const { t } = useLocale();
  const toast = useToast();
  const host = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  // the toolbar's own tool runner, shared with the floating selection toolbar (the same dialogs and edits)
  const toolbarActionRef = useRef<((kind: ToolKind) => void) | null>(null);
  // 1.0's toolbar layout: whole groups on even rows, labels folding to icons when they would need more than two
  useEffect(() => (bar.current ? tbLayoutInit(bar.current) : undefined), []);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [marks, setMarks] = useState({ strong: false, em: false });
  const [trk, setTrk] = useState<TrackingInfo>({ selected: false, step: null, any: false }); // BEUK:tracking
  const refuse = useRef(() => undefined as void);
  refuse.current = () => toast(t('next.markRefused'), 'Info');
  // the keystroke rescue's report (one per remote change that touched this writer's own letters): letters that could
  // not be put back are told once, quietly, with the exact count (V's ruling); nothing lost, nothing said
  const lost = useRef((_r: RescueReport) => undefined as void);
  lost.current = (r) => {
    const m = rescueNotice(r, t);
    if (m) toast(m, 'Info');
  };
  // the book's spine (BookProvider's), never the fragment's doc: that is the chapter's body doc (model v3)
  const ydoc = useSpine();
  const pictures = useBookPictures(ydoc, t);
  const showArea = useShowArea(fragment, sectionMap);
  const ag = useAgoraState();
  const agoraReadOnly = Boolean(
    ag.blockingRemoval ||
      ag.sync.state === 'removed' ||
      (ag.activeBook &&
        (ag.activeBook.readOnly ||
          ag.activeBook.role === 'viewer' ||
          ag.activeBook.role === 'reviewer')),
  );
  const canEdit = showArea && !agoraReadOnly;
  const showAreaRef = useRef(canEdit);
  showAreaRef.current = canEdit;
  const activeChapterKey = ydoc ? sectionKeys(ydoc)[section] ?? null : null;
  /* BEUK:poemmode — the chapter's Poem Mode, as its section stores it. The page takes a class for the layout (the
     stylesheet does the rest: the paragraph's new lines are already lines here), and the editor is told, so that
     Shift-Enter writes a plain new line and an empty poem shows its starter lines (poem.ts). */
  const poem = usePoem(sectionMap);
  const spacing = useDeskSpacing();
  const typewriter = useTypewriter();
  const { kerning, toolbarOn: spacingOn } = useKerningState(ydoc);
  /* The Editorial Revision Studio (src/revision): the section's comments and suggestions (its own Y map's `comments`
     and `revisions`, never the chapter's text), drawn on the page, and Suggest mode's typing captured as suggestions */
  const { comments, revisions } = useSectionEditorial(sectionMap);
  const revUi = useEditorialUi();
  const ghost = poem.on ? [t('poem.ghost1'), t('poem.ghost2'), t('poem.ghost3')].join('\n') : '';
  useEffect(() => {
    if (editor) setEditorPoem(editor, { on: poem.on, ghost });
  }, [editor, poem.on, ghost]);
  // BEUK:writernote — a "::: note" block is drawn as a note, under a label in the writer's language (writerNote.ts)
  const noteLabel = t('ws.note.label');
  useEffect(() => {
    if (editor) setEditorNoteLabel(editor, noteLabel);
  }, [editor, noteLabel]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // BEUK:poemmode — Suggest mode rests in a poem (its typing is plain writing there; the writer's choice is kept for prose)
    syncEditorialEditor(editor, {
      mode: poem.on ? 'write' : revUi.mode,
      comments,
      revisions,
      activeId: revUi.activeId,
      onFocusItem: (id) => focusEditorialItem(id),
      onRefuse: () => toast(t('next.rev.suggestKeepsWords'), 'Info'),
      // Suggest mode's records: the section's own (revision/record.ts), never the chapter's text
      store: ydoc && sectionMap ? suggestStore(ydoc, sectionMap) : null,
    });
  }, [editor, revUi.mode, poem.on, comments, revisions, revUi.activeId, ydoc, sectionMap, t]);
  // BEUK:poemmode — the toolbar's groups change with Poem Mode: its layout (tbLayoutInit) re-measures on a resize
  useEffect(() => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('resize'));
  }, [poem.on]);

  useEffect(() => {
    if (!host.current) return;
    const ed = createChapterEditor({ element: host.current, fragment, dir, lang, label, onRefuse: () => refuse.current(), onRescueResult: (r) => lost.current(r), pictures });
    // the pressed state changes rarely: re-render only when it does, never on every keystroke
    const sync = () => {
      const next = { strong: markActive(ed.state, 'strong'), em: markActive(ed.state, 'em') };
      setMarks((m) => (m.strong === next.strong && m.em === next.em ? m : next));
      // BEUK:tracking — and the selection's letter spacing (the bar's Spacing menu), as rarely
      const k = trackingInfo(ed.state);
      setTrk((c) => (c.selected === k.selected && c.step === k.step && c.any === k.any ? c : k));
    };
    ed.on('selectionUpdate', sync);
    ed.on('transaction', ({ transaction }) => {
      if (transaction.storedMarksSet || transaction.docChanged) sync();
      // wave 3a: 1.0's editor input handler — a local edit of the page is writing activity (the streak, the shelf's
      // heartbeat); a change arriving from Yjs (another tab, an undo of a remote change) is not
      if (transaction.docChanged && transaction.getMeta(ySyncPluginKey) === undefined) {
        noteWriting();
        afterLocalEdit();
      }
    });
    const detachSceneCardRemap = attachSceneCardRemap(ed, sectionMap);
    const detachTypewriter = attachTypewriterScroll(ed, host.current);
    // BEUK:deskcomfort — restore saved caret position for this book/section if pending
    const secId = sectionMap && typeof sectionMap.get('id') === 'string' ? (sectionMap.get('id') as string) : null;
    const bId = bookResumeId(ydoc);
    const resumeOff = takePendingResume(bId, secId);
    if (resumeOff !== null) {
      const bookDoc = toBook(ed.state.doc);
      const maxLen = editorText(ed).text.length;
      const clamped = Math.max(0, Math.min(resumeOff, maxLen));
      const pos = Math.min(ed.state.doc.content.size, textOffsetToPos(bookDoc, clamped));
      ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, pos)).scrollIntoView());
    }
    // BEUK:deskcomfort — record section & caret offset per book (debounced, skipping untouched sample)
    let placeTimer: ReturnType<typeof setTimeout> | null = null;
    const recordPlaceNow = () => {
      if (ed.isDestroyed || !secId) return;
      const curBookId = bookResumeId(ydoc);
      const off = posToTextOffset(toBook(ed.state.doc), ed.state.selection.head);
      saveBookPlace(curBookId, secId, off, ydoc);
      const ctrl = getActiveAgoraController();
      if (ctrl && activeChapterKey) {
        const anchorOff = posToTextOffset(toBook(ed.state.doc), ed.state.selection.anchor);
        ctrl.setLocalPresence(activeChapterKey, off, anchorOff);
      }
    };
    const schedulePlace = () => {
      if (placeTimer) clearTimeout(placeTimer);
      placeTimer = setTimeout(() => {
        placeTimer = null;
        recordPlaceNow();
      }, 250);
    };
    const editor = ed; // the TipTap editor's own events (not a Y.Doc's: model-door G3)
    editor.on('selectionUpdate', schedulePlace);
    editor.on('update', schedulePlace);
    // Warm closure in background so scene-card remaps work on the very first break edit. Only a warm-up: a refusal
    // (offline, a failed fetch) is left to the uses that load it again and say so (CI on #229 saw it go unhandled).
    loadClosure().catch(() => undefined);
    setEditor(ed);
    setActiveEditor(ed, section, sectionMap);
    ed.setEditable(showAreaRef.current);
    (host.current as HTMLDivElement & { beukEditor?: Editor }).beukEditor = ed; // e2e and latency probes reach it here
    // and the section's text with the selection as text offsets (wave 2a e2e: the toolbar against 1.0's own page)
    (host.current as HTMLDivElement & { beukText?: unknown }).beukText = {
      read: () => editorText(ed),
      select: (s: number, e: number) => {
        const d = toBook(ed.state.doc);
        ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, textOffsetToPos(d, s), textOffsetToPos(d, e))));
        return editorText(ed);
      },
    };
    return () => {
      // 1.0's selectSection: reading stops and the dictation session leaves NOW, into this section, before it goes
      if (placeTimer) clearTimeout(placeTimer);
      recordPlaceNow();
      editor.off('selectionUpdate', schedulePlace);
      editor.off('update', schedulePlace);
      detachTypewriter();
      detachSceneCardRemap();
      leaveSection();
      clearActiveEditor(ed);
      flushNormalize(ed);
      ed.destroy();
      setEditor(null);
    };
    // label/dir/lang changes remount through the Desk's key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fragment]);

  // 1.0's syncEditor: a generated page hides the manuscript editor (area.disabled, display none; the insert toolbar and
  // the word bar with it), except a copyright page that brought its own words.
  // Agora Part 1: viewers, paused/lapsed members, and removed members are strictly read-only.
  useEffect(() => {
    const editableNow = showArea && !agoraReadOnly && !isAgoraEditorReadOnly();
    if (editor && editor.isEditable !== editableNow) editor.setEditable(editableNow);
    if (bar.current) bar.current.style.display = editableNow ? '' : 'none';
  }, [editor, showArea, agoraReadOnly]);

  // Agora Part 1: update remote co-author carets and faint non-locking paragraph tint.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    updateEditorAgoraPresence(editor, activeChapterKey, ag.activeBook ? ag.peers : []);
  }, [editor, activeChapterKey, ag.activeBook, ag.peers]);

  // BEUK:tracking — letter spacing on the selected words: a step, or null to clear; a refusal is a toast
  const space = (step: TrackingStep | null) => {
    if (!editor) return;
    setTracking(editor, step, (why) => toast(t(refusalKey(why)), 'Info'));
  };

  const press = (name: 'strong' | 'em') => {
    if (!editor) return;
    toggleBookMark(editor, name, () => refuse.current());
    editor.commands.focus();
  };

  // 1.0's centre column: #editorMeta (the chapter heading block and its art rows), #insertToolbar, #sceneBar, #starterBar, the page, #sectionImages
  return (
    <>
      {ydoc && sectionMap && <EditorMeta ydoc={ydoc} section={sectionMap} />}
      <EditorToolbar ref={bar} actionRef={toolbarActionRef} editor={editor} marks={marks} onMark={press} sectionType={sectionType} sectionTexts={sectionTexts} ydoc={ydoc} sectionMap={sectionMap} poem={poem} />
      {/* BEUK:findreplace — the find bar, above the page (src/findreplace/FindBar.tsx) */}
      <FindBar editor={editor} ydoc={ydoc} sectionMap={sectionMap} sectionType={sectionType} />
      {showArea && (!poem.on || comments.length > 0 || revisions.length > 0) && <RevisionBar ydoc={ydoc} sectionMap={sectionMap} editor={editor} comments={comments} revisions={revisions} />}
      {ydoc && sectionMap && showArea && <PoemStrip ydoc={ydoc} section={sectionMap} poem={poem} editor={editor} dir={dir} />}
      {ydoc && sectionMap && <SceneBar editor={editor} ydoc={ydoc} sectionId={sectionMap.get('id')} sectionType={sectionType} />}
      <LangBar />
      <WordBar sectionId={sectionMap ? sectionMap.get('id') : undefined} hidden={!showArea} />
      {ydoc && sectionMap && <StarterBar editor={editor} ydoc={ydoc} section={sectionMap} />}
      {ydoc && sectionMap && <GenEditor ydoc={ydoc} section={sectionMap} />}
      {ydoc && sectionMap && <FrontisNote ydoc={ydoc} fragment={fragment} sectionMap={sectionMap} />}
      {/* BEUK:indentruler — the book's first-line indent, over the page (and the page told what to draw) */}
      <IndentRuler page={host} editor={editor} dir={dir} section={sectionMap} shown={showArea && !poem.on} />
      {/* BEUK:deskspacing / BEUK:deskcomfort — line spacing & typewriter scroll (device-only) */}
      <div className={'ms-page ms-editing' + (poem.on ? ' ms-poem ms-poem-' + poem.align + (poem.gap !== 'normal' ? ' ms-poem-gap-' + poem.gap : '') + (poem.bg ? ' ms-poem-bg ms-poem-bg-' + poem.bg : '') : '')} id="manuscript" dir={dir} lang={lang} data-section={section} data-desk-spacing={spacing === 'standard' ? undefined : spacing} data-typewriter={typewriter ? 'on' : undefined} data-kerning={kerning === 'off' ? 'off' : undefined} data-suggest-mode={revUi.mode === 'suggest' && !poem.on ? 'on' : undefined} ref={host} style={showArea ? undefined : { display: 'none' }} />
      <SelectionToolbar editor={editor} host={host} marks={marks} onMark={press} onTool={(k) => toolbarActionRef.current?.(k)} shown={showArea} tracking={trk} onTracking={spacingOn || trk.any ? space : undefined} poemOn={poem.on} />
      {ydoc && <SectionImages editor={editor} ydoc={ydoc} sectionType={sectionType} />}
    </>
  );
}

/** BEUK:frontishidden — above a frontispiece's editor, while its text holds words the frontispiece does not draw (it
 *  draws only its picture): how many, and that they stay in the book. Re-read 200 ms after the text changes, and when
 *  the section's own keys do (its type); nothing is written. */
function FrontisNote({ ydoc, fragment, sectionMap }: { ydoc: Y.Doc; fragment: Y.XmlFragment; sectionMap: Y.Map<unknown> }) {
  const { t, lang } = useLocale();
  const [c, setC] = useState<Closure | null>(() => closureIfLoaded());
  useEffect(() => {
    if (c) return;
    let alive = true;
    void loadClosure().then((cc) => alive && setC(cc));
    return () => {
      alive = false;
    };
  }, [c]);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!c) return;
    const read = () => {
      const type = String(sectionMap.get(escKey('type')) ?? 'chapter');
      setN(type === 'frontispiece' ? frontisHiddenWords(c, fragmentText(fragment), bookLang(ydoc)) : 0);
    };
    read();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(read, 200);
    };
    // any change to the section's own keys (its type among them) re-reads: cheap, and no keysChanged walk (model-door G4)
    fragment.observeDeep(later);
    sectionMap.observe(read);
    return () => {
      if (timer) clearTimeout(timer);
      fragment.unobserveDeep(later);
      sectionMap.unobserve(read);
    };
  }, [c, ydoc, fragment, sectionMap]);
  if (!n) return null;
  return (
    <p className="ms-note" role="note" id="frontisHiddenNote">
      <Icon name="Info" />
      <span>{t('frontis.hidden', { n: fmtNum(n, lang), count: n })}</span>
    </p>
  );
}

/** The book's pictures for the editor's picture markers (V on prod, 2026-12-01: a frontispiece's marker with no alt
 *  text drew the picture's id). One object for the editor's life: it reads the spine as it stands when asked, and
 *  tells the markers to redraw when the book's images change, when the spine arrives, and when the language does
 *  (the words for a picture the library does not have). */
function useBookPictures(ydoc: Y.Doc | null, t: ReturnType<typeof useLocale>['t']): EditorPictures {
  const spine = useRef(ydoc);
  spine.current = ydoc;
  const said = useRef(t);
  said.current = t;
  const subs = useRef(new Set<() => void>());
  const fire = () => subs.current.forEach((fn) => fn());
  useEffect(() => {
    if (!ydoc) return;
    fire();
    return observeMetaKeys(ydoc, (keys) => {
      if (keys.has('images')) fire();
    });
  }, [ydoc]);
  useEffect(fire, [t]);
  const pictures = useRef<EditorPictures>({
    src: (id) => {
      const y = spine.current;
      const im = y ? imageById(y, id) : null;
      return im ? pictureSrc(im) : null;
    },
    missing: () => said.current('scene.missing'),
    subscribe: (fn) => {
      subs.current.add(fn);
      return () => {
        subs.current.delete(fn);
      };
    },
  });
  return pictures.current;
}

/** 1.0's syncEditor `showArea`: `!isAuto || (s.type === "copyright" && String(s.content || "").trim().length > 0)`,
 *  AUTO_TYPES 1.0's own (lifted). Read when the section opens and again when its type changes (a retype: 1.0 runs
 *  syncEditor after it), never on typing: the page that brought its words keeps its editor while they are edited. */
function useShowArea(fragment: Y.XmlFragment, sectionMap: Y.Map<unknown> | null): boolean {
  const [c, setC] = useState(() => closureIfLoaded());
  useEffect(() => {
    if (c) return;
    let alive = true;
    void loadClosure().then((cc) => alive && setC(cc));
    return () => {
      alive = false;
    };
  }, [c]);
  const typeOf = () => (sectionMap ? String(sectionMap.get(escKey('type')) ?? 'chapter') : 'chapter');
  const [type, setType] = useState(typeOf);
  useEffect(() => {
    if (!sectionMap) return;
    const on = (e: Y.YMapEvent<unknown>) => {
      if (e.keysChanged.has(escKey('type'))) setType(typeOf());
    };
    sectionMap.observe(on);
    return () => sectionMap.unobserve(on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionMap]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const words = useMemo(() => fragmentText(fragment).trim().length > 0, [fragment, type]);
  if (!c || !c.api.AUTO_TYPES.includes(type)) return true;
  return type === 'copyright' && words;
}

/** Where Suggest mode writes this section's suggestions (one store per section map: the same object each render). */
const stores = new WeakMap<Y.Map<unknown>, ReturnType<typeof makeStore>>();
const makeStore = (ydoc: Y.Doc, sectionMap: Y.Map<unknown>) => ({
  author: suggestionAuthor(),
  read: () => readRawRevisions(sectionMap),
  write: (fn: (list: Record<string, unknown>[]) => Record<string, unknown>[]) => writeRawRevisions(ydoc, sectionMap, fn),
});
function suggestStore(ydoc: Y.Doc, sectionMap: Y.Map<unknown>) {
  let s = stores.get(sectionMap);
  if (!s) stores.set(sectionMap, (s = makeStore(ydoc, sectionMap)));
  return s;
}
