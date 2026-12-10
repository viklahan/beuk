import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { posToTextOffset, textOffsetToPos, toText } from '@book/editor/index.js';
import { toBook } from '../editor/bridge';
import { REVISION_PASS_META, resolveAnchor, type AuthorComment, type TextSuggestion } from './model';
import type { WriteMode } from './state';

/* ProseMirror Editorial Revision Plugin:
   - Draws live inline amber highlights for unresolved author comments.
   - Draws live inline strikethroughs + proposed-text widgets for open suggestions.
   - When WriteMode === 'suggest', intercepts typing, Backspace/Delete, Enter, and
     plain-text Paste so edits are captured as non-destructive suggestions instead of
     mutating the underlying chapter prose.
   - Clicks on any decorated highlight/redline focus the matching revision item.

   SUGGEST MODE'S GUARD (fix pass, 2026-12-10): the handlers above catch the usual keys; every other way into the text
   is caught where they all meet, the transaction (filterTransaction). In Suggest mode a transaction that changes the
   document is
   - let through when it is the revision studio's own edit (REVISION_PASS_META: Accept, Accept all, an IME's words
     put back), when it comes from Yjs (ySyncPluginKey: another tab or device, the book arriving; refusing it would
     part the editor from the book), or when the book's text reads the same after it (toText: the editor's own
     normalizing);
   - turned into a suggestion when it changes the words (a cut, a drop, a paste with no plain text, the toolbar's text
     tools through applyTextEdit, anything typed that slipped past handleTextInput): the net change, as the writer's
     words before and after, in 1.0's text offsets, exactly as a typed edit is;
   - refused, with a word to the writer (onRefuse), when the words stay and only their form changes (Bold, Italic, a
     link, a heading, a list, a picture);
   - and while an IME is composing it is let through untouched (blocking mid-composition would break the IME): the
     document as it was when the composition began is kept, and when the composition ends the net change is taken
     back and made a suggestion.
   Undo and redo (Ctrl/Cmd+Z, Ctrl/Cmd+Y, Ctrl/Cmd+Shift+Z) are refused in Suggest mode with the same word: Yjs's
   undo changes the book before the editor sees it, so it cannot be caught as a transaction. */

export type SuggestEvent = {
  start: number;
  end: number;
  proposed: string;
  backspace?: boolean;
};

export type EditorialPluginConfig = {
  mode: WriteMode;
  comments: AuthorComment[];
  revisions: TextSuggestion[];
  activeId: string | null;
  onSuggest?: (ev: SuggestEvent) => void;
  onFocusItem?: (id: string) => void;
  /** Suggest mode refused a change of form, or an undo: tell the writer (a toast in the interface's words). */
  onRefuse?: () => void;
};

/** What a change from `a` to `b` is, to Suggest mode: the same book text, a change of form only, or a change of words
 *  (as a suggestion: 1.0 text offsets in `a`, and the plain words that take their place). */
type Verdict = { kind: 'same' } | { kind: 'form' } | { kind: 'words'; ev: SuggestEvent };

const plainOf = (doc: PMNode): string => doc.textBetween(0, doc.content.size, '\n', '\n');

export function suggestVerdict(a: PMNode, b: PMNode): Verdict {
  if (a.eq(b)) return { kind: 'same' };
  const bookA = toBook(a);
  if (toText(bookA) === toText(toBook(b))) return { kind: 'same' };
  if (plainOf(a) === plainOf(b)) return { kind: 'form' };
  const start = a.content.findDiffStart(b.content);
  const end = a.content.findDiffEnd(b.content);
  if (start == null || end == null) return { kind: 'form' };
  let endA = end.a;
  let endB = end.b;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  return {
    kind: 'words',
    ev: {
      start: posToTextOffset(bookA, start),
      end: posToTextOffset(bookA, Math.max(start, endA)),
      proposed: b.textBetween(start, Math.max(start, endB), '\n', '\n'),
    },
  };
}

const isUndoKey = (e: KeyboardEvent): boolean => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = e.key.toLowerCase();
  return k === 'z' || k === 'y' || e.code === 'KeyZ' || e.code === 'KeyY';
};

const EMPTY_CFG: EditorialPluginConfig = {
  mode: 'write',
  comments: [],
  revisions: [],
  activeId: null,
};

export const editorialPluginKey = new PluginKey<EditorialPluginConfig>('beukEditorialRevision');

/** How many times the notes' highlights were built from scratch (each anchor found again in the chapter's text): the
 *  typing-cost test (revision-deco-cost) reads it. */
export const editorialDecoStats = { builds: 0 };

export function syncEditorialEditor(editor: Editor, cfg: EditorialPluginConfig): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(editorialPluginKey, cfg).setMeta('addToHistory', false));
}

/** The notes' highlights, built from scratch: each open comment's and suggestion's anchor found in the chapter's
 *  text. */
function buildEditorialDecorations(doc: PMNode, cfg: EditorialPluginConfig): DecorationSet {
  const openComments = cfg.comments.filter((c) => !c.resolved);
  if (openComments.length === 0 && cfg.revisions.length === 0) return DecorationSet.empty;
  editorialDecoStats.builds += 1;

  const bookDoc = toBook(doc);
  const text = toText(bookDoc);
  const maxPos = doc.content.size;
  const decos: Decoration[] = [];

  const clampPos = (p: number) => Math.max(0, Math.min(maxPos, p));

  for (const c of openComments) {
    const res = resolveAnchor(text, c.anchor);
    if (res.detached || res.end <= res.start) continue;
    const from = clampPos(textOffsetToPos(bookDoc, res.start));
    const to = clampPos(textOffsetToPos(bookDoc, res.end));
    if (to <= from) continue;
    const active = cfg.activeId === c.id;
    decos.push(
      Decoration.inline(from, to, {
        class: 'ms-rev-comment' + (active ? ' is-active' : ''),
        'data-rev-comment': c.id,
        'data-tip': 'next.rev.clickComment',
      }),
    );
  }

  for (const r of cfg.revisions) {
    const res = resolveAnchor(text, r.anchor);
    if (res.detached) continue;
    const from = clampPos(textOffsetToPos(bookDoc, res.start));
    const to = clampPos(textOffsetToPos(bookDoc, res.end));
    const active = cfg.activeId === r.id;

    if (res.end > res.start && to > from) {
      decos.push(
        Decoration.inline(from, to, {
          class: 'ms-rev-del' + (active ? ' is-active' : ''),
          'data-rev-sug': r.id,
          'data-tip': 'next.rev.clickSuggestion',
        }),
      );
    }

    if (r.proposed.length > 0) {
      const widgetPos = Math.max(from, to);
      const id = r.id;
      const proposedText = r.proposed;
      decos.push(
        Decoration.widget(
          widgetPos,
          () => {
            const span = document.createElement('span');
            span.className = 'ms-rev-ins' + (active ? ' is-active' : '');
            span.setAttribute('data-rev-sug', id);
            span.setAttribute('data-tip', 'next.rev.clickSuggestion');
            span.setAttribute('role', 'button');
            span.setAttribute('tabindex', '-1');
            span.textContent = proposedText;
            return span;
          },
          { side: 1, key: `sug:${r.id}:${r.proposed.length}:${active ? 1 : 0}` },
        ),
      );
    }
  }

  return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
}

export function editorialRevisionPlugin(): Plugin<EditorialPluginConfig> {
  let view: EditorView | null = null;
  /** The document as it was when an IME composition began in Suggest mode (null when none is open). */
  let composeBase: PMNode | null = null;
  const later = (fn: () => void) => queueMicrotask(fn);

  /** The composition is over: take back what it wrote, and make it a suggestion. */
  const endComposition = () => {
    const v = view;
    const base = composeBase;
    if (!v || !base || v.composing || v.isDestroyed) return;
    composeBase = null;
    const cfg = editorialPluginKey.getState(v.state);
    const cur = v.state.doc;
    const verdict = suggestVerdict(base, cur);
    if (verdict.kind === 'same') return;
    const start = cur.content.findDiffStart(base.content);
    const end = cur.content.findDiffEnd(base.content);
    if (start != null && end != null) {
      let endCur = end.a;
      let endBase = end.b;
      const overlap = start - Math.min(endCur, endBase);
      if (overlap > 0) {
        endCur += overlap;
        endBase += overlap;
      }
      const tr = v.state.tr.replace(start, Math.max(start, endCur), base.slice(start, Math.max(start, endBase)));
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(start, tr.doc.content.size))));
      v.dispatch(tr.setMeta(REVISION_PASS_META, true));
    }
    if (!cfg || cfg.mode !== 'suggest') return;
    if (verdict.kind === 'words') cfg.onSuggest?.(verdict.ev);
    else cfg.onRefuse?.();
  };

  return new Plugin<EditorialPluginConfig>({
    key: editorialPluginKey,
    view(v) {
      view = v;
      return {
        update(v2) {
          view = v2;
          if (composeBase && !v2.composing) later(endComposition);
        },
        destroy() {
          view = null;
          composeBase = null;
        },
      };
    },
    filterTransaction(tr, state) {
      if (!tr.docChanged) return true;
      const cfg = editorialPluginKey.getState(state);
      if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return true;
      if (tr.getMeta(REVISION_PASS_META) || tr.getMeta(ySyncPluginKey) !== undefined) return true;
      if (tr.getMeta('composition') !== undefined || view?.composing) {
        if (!composeBase) composeBase = state.doc;
        return true;
      }
      const verdict = suggestVerdict(state.doc, tr.doc);
      if (verdict.kind === 'same') return true;
      const { onSuggest, onRefuse } = cfg;
      if (verdict.kind === 'words') later(() => onSuggest(verdict.ev));
      else if (onRefuse) later(onRefuse);
      return false;
    },
    state: {
      init: () => EMPTY_CFG,
      apply(tr, prev) {
        const meta = tr.getMeta(editorialPluginKey) as EditorialPluginConfig | undefined;
        return meta ?? prev;
      },
    },
    props: {
      handleClick(view, _pos, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg?.onFocusItem) return false;
        const target = event.target as HTMLElement | null;
        if (!target) return false;
        const el = target.closest<HTMLElement>('[data-rev-sug], [data-rev-comment]');
        if (!el) return false;
        const id = el.getAttribute('data-rev-sug') || el.getAttribute('data-rev-comment');
        if (id) {
          cfg.onFocusItem(id);
          return false;
        }
        return false;
      },

      handleDOMEvents: {
        compositionend: () => {
          // ProseMirror reads the composition's last change a moment after the event (its compose-end flush)
          if (composeBase) setTimeout(endComposition, 40);
          return false;
        },
        keydown: (v, event) => {
          const cfg = editorialPluginKey.getState(v.state);
          if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest || !isUndoKey(event)) return false;
          event.preventDefault();
          cfg.onRefuse?.();
          return true;
        },
      },

      handleTextInput(view, from, to, text) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return false;
        if (view.composing) return false; // an IME's words: taken whole when the composition ends (the guard above)
        const bookDoc = toBook(view.state.doc);
        const start = posToTextOffset(bookDoc, from);
        const end = posToTextOffset(bookDoc, to);
        cfg.onSuggest({ start, end, proposed: text });
        return true;
      },

      handlePaste(view, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return false;
        const plain = event.clipboardData?.getData('text/plain');
        if (!plain) return false;
        event.preventDefault();
        const bookDoc = toBook(view.state.doc);
        const { from, to } = view.state.selection;
        cfg.onSuggest({
          start: posToTextOffset(bookDoc, from),
          end: posToTextOffset(bookDoc, to),
          proposed: plain.replace(/\r\n?/g, '\n'),
        });
        return true;
      },

      handleKeyDown(view, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return false;
        if (event.ctrlKey || event.metaKey || event.altKey) return false;

        if (event.key === 'Backspace' || event.key === 'Delete') {
          event.preventDefault();
          const bookDoc = toBook(view.state.doc);
          const fullText = toText(bookDoc);
          const { from, to } = view.state.selection;
          let start = posToTextOffset(bookDoc, from);
          let end = posToTextOffset(bookDoc, to);
          if (start === end) {
            // If Backspace hits right after an active insertion suggestion, let model trim proposed text first
            if (event.key === 'Backspace') {
              const hasActiveInsAtCaret = cfg.activeId && cfg.revisions.some((r) => {
                if (r.id !== cfg.activeId || r.proposed.length === 0) return false;
                const res = resolveAnchor(fullText, r.anchor);
                return !res.detached && res.end === start;
              });
              if (hasActiveInsAtCaret) {
                cfg.onSuggest({ start, end, proposed: '', backspace: true });
                return true;
              }
              if (start === 0) return true;
              start = start - 1;
            } else {
              if (end >= fullText.length) return true;
              end = end + 1;
            }
          }
          cfg.onSuggest({ start, end, proposed: '' });
          return true;
        }

        if (event.key === 'Enter') {
          event.preventDefault();
          const bookDoc = toBook(view.state.doc);
          const { from, to } = view.state.selection;
          cfg.onSuggest({
            start: posToTextOffset(bookDoc, from),
            end: posToTextOffset(bookDoc, to),
            proposed: '\n',
          });
          return true;
        }

        return false;
      },
    },
  });
}

const editorialDecoKey = new PluginKey<DecorationSet>('beukEditorialDecorations');

/** The notes' highlights (re-review I-2, 2026-12-10). Built from scratch only when
 *  - the notes change (syncEditorialEditor's config: a note added, answered, resolved, deleted, focused, the mode), or
 *  - the chapter's content comes from Yjs (ySyncPluginKey: the chapter opening, another tab's edit, an undo or redo,
 *    which Yjs makes and y-prosemirror lays into the editor by replacing the blocks that changed; mapping a highlight
 *    through a replaced block drops it, so those are built again);
 *  and otherwise carried through each edit by ProseMirror's mapping, which follows the words as they are typed around
 *  (an edit inside a highlight widens it; one that deletes all its words removes it until the next build). Before, every
 *  keystroke found every open note's anchor again in the whole chapter's text. */
export function editorialDecorationsPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: editorialDecoKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, prev, old) {
        const cfg = tr.getMeta(editorialPluginKey) as EditorialPluginConfig | undefined;
        if (cfg) return buildEditorialDecorations(tr.doc, cfg);
        if (!tr.docChanged) return prev;
        if (tr.getMeta(ySyncPluginKey) !== undefined) return buildEditorialDecorations(tr.doc, editorialPluginKey.getState(old) ?? EMPTY_CFG);
        return prev.map(tr.mapping, tr.doc);
      },
    },
    props: {
      decorations: (state) => editorialDecoKey.getState(state),
    },
  });
}
