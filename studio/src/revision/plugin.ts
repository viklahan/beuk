import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { DOMSerializer, Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { textOffsetToPos, toText } from '@book/editor/index.js';
import { toBook } from '../editor/bridge';
import { anchorMap, readAnchor } from './anchors';
import { REVISION_PASS_META, resolveAnchor, type AuthorComment, type TextSuggestion } from './model';
import { revisionStepNext, yPlaceOf } from './accept';
import { contextsOwed, oweContexts, placedEdit, recordEdits, resolveRecords, shrinkLast, type LastSuggestion, type SuggestStore } from './record';
import { followByText, wholeBlocks } from './follow';
import { changesWords, diffEdit, editsOf, type Edit } from './suggest';
import type { WriteMode } from './state';

/* The Editorial Revision plugins.

   Comments: amber highlights, built from the comments' anchors (1.0 text offsets) when the comments change or the
   chapter arrives from Yjs, mapped through every other edit.

   Suggest mode (BEUK:suggest, design 2026-12-11, approach B): a transaction that would change the chapter is stopped
   before it is dispatched (filterTransaction) and what it would have done is recorded as suggestions (record.ts):
   - its replace steps, each as an edit of the document as it stands (a drag-move: a deletion and an insertion), or its
     net change as one edit; each checked to give exactly what the transaction gives;
   - let through: the revision studio's own edits (REVISION_PASS_META: Accept, and putting back what an IME wrote),
     what Yjs brings (ySyncPluginKey: another tab, an undo, the book arriving), a transaction appended to one that was
     let through or that changed nothing (the editor's own normalising when the caret leaves a block), and a change
     that leaves the book's text as it was;
   - refused with a word to the writer (onRefuse): a change of form only (Bold, Italic, a link, a heading, a list), and
     undo or redo, unless the step they would undo is an Accept (accept.ts);
   - an IME composes in the view, undisturbed, kept out of the undo; when it ends, this editor's own composing is
     undone in Yjs (endComposition: never another tab's words) and its net change recorded as one suggestion.
   Suggestions are drawn by their own plugin: placed from their records when the records change (one by one: only
   the record that changed is placed again) or when the chapter arrives from Yjs (all, since Yjs replaces whole blocks),
   and mapped through every other edit that does not touch them; one a local edit touches is placed again from Yjs on
   the next turn, as Accept places it (never a mapped guess). An insertion is a widget showing its words with their marks, drawn before the
   caret; clicking it never takes focus. A deletion is struck. */

export type EditorialPluginConfig = {
  mode: WriteMode;
  comments: AuthorComment[];
  revisions: TextSuggestion[];
  activeId: string | null;
  /** Where Suggest mode writes (null: Suggest mode records nothing: the editor is not on a section). */
  store?: SuggestStore | null;
  onFocusItem?: (id: string) => void;
  /** Suggest mode refused a change of form, or an undo: tell the writer (a toast in the interface's words). */
  onRefuse?: () => void;
};

const isUndoKey = (e: KeyboardEvent): 'undo' | 'redo' | null => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === 'y' || e.code === 'KeyY') return 'redo';
  if (k === 'z' || e.code === 'KeyZ') return e.shiftKey ? 'redo' : 'undo';
  return null;
};

const EMPTY_CFG: EditorialPluginConfig = {
  mode: 'write',
  comments: [],
  revisions: [],
  activeId: null,
};

export const editorialPluginKey = new PluginKey<EditorialPluginConfig>('beukEditorialRevision');

/** How many times the comments' highlights were built from scratch: the typing-cost test (revision-deco-cost) reads it. */
export const editorialDecoStats = { builds: 0 };
/** Suggestions placed: `full` counts the times every one was placed again (the chapter from Yjs, the mode), `one` the
 *  single records placed again because that record changed (revision-suggest-cost reads it). */
export const suggestDecoStats = { full: 0, one: 0 };
/** BEUK:suggest, re-check 8: the pause in typing after which a tab writes the new context of the suggestions whose
 *  words its own editor followed (typing nearby). Until then the other tabs wait for it (pending); this one draws them. */
export const SUGGEST_CONTEXT_PAUSE_MS = 300;

export function syncEditorialEditor(editor: Editor, cfg: EditorialPluginConfig): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(editorialPluginKey, cfg).setMeta('addToHistory', false));
}

/* ---- Recording ---- */

const passed = (tr: Transaction): boolean => !!tr.getMeta(REVISION_PASS_META) || tr.getMeta(ySyncPluginKey) !== undefined;

export function editorialRevisionPlugin(): Plugin<EditorialPluginConfig> {
  let view: EditorView | null = null;
  /** The document as it was when an IME composition began in Suggest mode (null when none is open). */
  let composeBase: PMNode | null = null;
  /** The suggestion this editor made or grew last (record.ts merges into it), mapped through local edits. */
  let last: LastSuggestion | null = null;
  const later = (fn: () => void) => queueMicrotask(fn);

  /** Write `edits` of `doc` as suggestions; the caret and the focused item follow on the next turn. */
  const record = (state: EditorState, edits: Edit[], backward: boolean): boolean => {
    const cfg = editorialPluginKey.getState(state);
    const place = yPlaceOf(state);
    if (!cfg?.store || !place) return false;
    const res = recordEdits(state.doc, state.schema, place, cfg.store, edits, last, backward);
    if (!res) return false;
    const doc = state.doc;
    if (composeBase) composedIds.add(res.id);
    last = { id: res.id, ...placedNow(state, res.id, cfg.store) };
    const { onFocusItem } = cfg;
    later(() => {
      const v = view;
      if (!v || v.isDestroyed || v.state.doc !== doc) return;
      const at = Math.max(0, Math.min(res.caret, v.state.doc.content.size));
      v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at))).setMeta('addToHistory', false).scrollIntoView());
      onFocusItem?.(res.id);
    });
    return true;
  };

  /** This tab's own composing as Yjs holds it (review fix pass C2): an undo manager over the chapter's body that tracks
   *  only the binding's writes of this editor's own transactions (origin ySyncPluginKey), never another tab's or
   *  device's (they arrive with their provider's origin). Made when a composition starts, before the binding writes its
   *  first interim words (the binding writes in its view update, after the filter). */
  let composeUndo: Y.UndoManager | null = null;
  /** Suggestions made while an IME composed (a tool's edit meanwhile): their context was read with the interim letters
   *  in it, which the composition's end takes back (this editor's own undo of its own letters only). This tab vouches
   *  for them, and writes their context anew (re-check 8, record.ts oweContexts). */
  let composedIds = new Set<string>();
  const dropComposeUndo = () => {
    composeUndo?.destroy();
    composeUndo = null;
  };

  /** The composition is over: take back what this writer's composing wrote, and record its net change.
   *  BEUK:suggest, review fix pass C2: never by diffing the page back to how it was (that also took back what another
   *  tab typed meanwhile, on every tab). Its own Yjs writes are undone (Yjs removes only the items it made, and puts
   *  back only what it deleted; another tab's words, even inside the composed ones, stay). The suggestion is then the
   *  composed change alone: recorded only when it is apart from everything another tab changed meanwhile; touching or
   *  around it, nothing is recorded (the writer's composed words are not there; refused, as any edit Suggest cannot
   *  record). Without Yjs (no other writers) it is put back by its diff, as before. */
  const endComposition = () => {
    const v = view;
    const base = composeBase;
    if (!v || !base || v.composing || v.isDestroyed) return;
    composeBase = null;
    const um = composeUndo;
    composeUndo = null;
    const cfg = editorialPluginKey.getState(v.state);
    const made = composedIds;
    composedIds = new Set();
    const madePlace = yPlaceOf(v.state);
    if (made.size && madePlace && cfg?.store) oweContexts(madePlace, cfg.store, made);
    const cur = v.state.doc;
    if (um) {
      try {
        while (um.undoStack.length) um.undo(); // the binding puts each undo on the page (its own transaction)
      } finally {
        um.destroy();
      }
    } else {
      const back = diffEdit(cur, base);
      if (!back) return;
      const tr = v.state.tr.replace(back.from, back.to, back.slice);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(back.from, tr.doc.content.size))));
      v.dispatch(tr.setMeta(REVISION_PASS_META, true).setMeta('addToHistory', false));
    }
    if (!cfg || cfg.mode !== 'suggest') return;
    const st = v.state;
    const e = diffEdit(st.doc, cur);
    if (!e) return;
    // what changed meanwhile that was not this composing (another tab's words), in the page as it is now
    const other = st.doc === base || st.doc.eq(base) ? null : diffEdit(base, st.doc);
    if (other) {
      const oFrom = other.from;
      const oTo = other.from + other.slice.size;
      if (!(e.to < oFrom || e.from > oTo)) {
        cfg.onRefuse?.();
        return;
      }
    }
    if (!changesWords(st.doc, cur)) {
      cfg.onRefuse?.();
      return;
    }
    const at = Math.max(0, Math.min(e.from, st.doc.content.size));
    v.dispatch(st.tr.setSelection(TextSelection.near(st.doc.resolve(at))).setMeta('addToHistory', false));
    record(v.state, [e], false);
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
          dropComposeUndo();
          last = null;
        },
      };
    },
    filterTransaction(tr, state) {
      if (!tr.docChanged) return true;
      const cfg = editorialPluginKey.getState(state);
      if (!cfg || cfg.mode !== 'suggest' || !cfg.store) return true;
      if (passed(tr)) return true;
      // a plugin's appended transaction (the normalising of a block, the spacing guard) is filtered against the state
      // its root made, before ProseMirror marks it "appendedTransaction": it follows a root this filter let through
      // (an Accept, Yjs, a caret move, a flush), and is the editor's own consequence of it, as in Write mode
      if (view && state !== view.state) return true;
      // the IME's own changes carry the "composition" meta (ProseMirror sets it on every change it reads while
      // composing); anything else that changes the words meanwhile (a tool, dictation) is recorded as below, never
      // let through to the words (re-review: it reached Yjs and was folded into the composition)
      if (tr.getMeta('composition') !== undefined || (view?.composing && !changesWords(state.doc, tr.doc))) {
        if (!composeBase) {
          composeBase = state.doc;
          dropComposeUndo();
          const place = yPlaceOf(state);
          // only the composing itself, which the filter keeps out of the undo (addToHistory false; y-tiptap copies it onto
          // its Yjs transaction): an Accept or a tool's edit meanwhile is never taken back with it (re-review)
          if (place)
            composeUndo = new Y.UndoManager(place.fragment, {
              trackedOrigins: new Set([ySyncPluginKey]),
              captureTimeout: Number.MAX_SAFE_INTEGER,
              captureTransaction: (t) => t.meta.get('addToHistory') === false,
            });
        }
        tr.setMeta('addToHistory', false); // the IME's interim words never enter the undo
        return true;
      }
      if (!changesWords(state.doc, tr.doc)) {
        // the same book text (the editor's own tidying) passes; a change of form is refused
        if (toText(toBook(state.doc)) === toText(toBook(tr.doc))) return true;
        if (cfg.onRefuse) later(cfg.onRefuse);
        return false;
      }
      const edits = editsOf(state.doc, tr);
      const sel = state.selection;
      const backward = !!edits && edits.length === 1 && edits[0]!.slice.size === 0 && sel.empty && sel.head === edits[0]!.to;
      if (!edits || !record(state, edits, backward)) {
        if (cfg.onRefuse) later(cfg.onRefuse);
      }
      return false;
    },
    state: {
      init: () => EMPTY_CFG,
      apply(tr, prev) {
        const meta = tr.getMeta(editorialPluginKey) as EditorialPluginConfig | undefined;
        if (tr.docChanged && last) {
          // Yjs replaces whole blocks: a mapped position there is a guess, so the next edit starts its own suggestion
          if (tr.getMeta(ySyncPluginKey) !== undefined) last = null;
          else {
            const f = tr.mapping.mapResult(last.from, -1);
            const t = tr.mapping.mapResult(last.to, 1);
            last = f.deleted || t.deleted ? null : { id: last.id, from: f.pos, to: t.pos };
          }
        }
        if (meta && meta.mode !== 'suggest') last = null;
        return meta ?? prev;
      },
    },
    props: {
      handleDOMEvents: {
        compositionend: () => {
          // ProseMirror reads the composition's last change a moment after the event (its compose-end flush)
          if (composeBase) setTimeout(endComposition, 40);
          return false;
        },
        keydown: (v, event) => {
          const cfg = editorialPluginKey.getState(v.state);
          if (!cfg || cfg.mode !== 'suggest' || !cfg.store) return false;
          const undo = isUndoKey(event);
          if (undo) {
            // an Accept's own step is the writer's to take back; anything else would change the words
            if (revisionStepNext({ state: v.state }, undo)) return false;
            event.preventDefault();
            cfg.onRefuse?.();
            return true;
          }
          if (event.key !== 'Backspace' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
          const sel = v.state.selection;
          const place = yPlaceOf(v.state);
          if (!sel.empty || !place) return false;
          const res = shrinkLast(v.state.doc, v.state.schema, place, cfg.store, last, sel.head);
          if (!res) return false;
          event.preventDefault();
          last = res.caret === sel.head ? { id: res.id, ...placedNow(v.state, res.id, cfg.store) } : null;
          if (last && last.from === -1) last = null;
          return true;
        },
      },
    },
  });
}

/** Where the record `id` is in `state` now (from/to -1 when it is not placed). */
function placedNow(state: EditorState, id: string, store: SuggestStore): { from: number; to: number } {
  const place = yPlaceOf(state);
  const r = store.read().find((x) => x.id === id);
  const p = place && r ? placedEdit(state.doc, state.schema, place, r) : null;
  return p ? { from: p.from, to: p.to } : { from: -1, to: -1 };
}

/* ---- Comments ---- */

/** The comments' highlights, built from scratch: each open comment's anchor found in the chapter's text. */
function buildCommentDecorations(doc: PMNode, cfg: EditorialPluginConfig): DecorationSet {
  const openComments = cfg.comments.filter((c) => !c.resolved);
  if (openComments.length === 0) return DecorationSet.empty;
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
  return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
}

const editorialDecoKey = new PluginKey<{ set: DecorationSet; key: string }>('beukEditorialDecorations');

/** What the comment highlights depend on, as a key: rebuilt only when it changes (a suggestion's write is not one). */
const commentsKey = (cfg: EditorialPluginConfig): string =>
  JSON.stringify([cfg.activeId, cfg.comments.filter((c) => !c.resolved).map((c) => [c.id, c.anchor])]);

/** The comments' highlights (re-review I-2, 2026-12-10). Built from scratch only when the comments change (or which one
 *  is focused), or the chapter's content comes from Yjs (y-prosemirror replaces the blocks that changed; mapping a
 *  highlight through a replaced block drops it), and otherwise carried through each edit by ProseMirror's mapping. */
export function editorialDecorationsPlugin(): Plugin<{ set: DecorationSet; key: string }> {
  return new Plugin({
    key: editorialDecoKey,
    state: {
      init: () => ({ set: DecorationSet.empty, key: '' }),
      apply(tr, prev, old) {
        const cfg = tr.getMeta(editorialPluginKey) as EditorialPluginConfig | undefined;
        if (cfg) {
          const key = commentsKey(cfg);
          if (key === prev.key) return tr.docChanged ? { set: prev.set.map(tr.mapping, tr.doc), key } : prev;
          return { set: buildCommentDecorations(tr.doc, cfg), key };
        }
        if (!tr.docChanged) return prev;
        if (tr.getMeta(ySyncPluginKey) !== undefined) return { set: buildCommentDecorations(tr.doc, editorialPluginKey.getState(old) ?? EMPTY_CFG), key: prev.key };
        return { set: prev.set.map(tr.mapping, tr.doc), key: prev.key };
      },
    },
    props: {
      decorations: (state) => editorialDecoKey.getState(state)?.set,
    },
  });
}

/* ---- Suggestions ---- */

type SugState = {
  set: DecorationSet;
  /** Each drawn suggestion: where it is, and the key of what it was drawn from. */
  placed: Map<string, { from: number; to: number; key: string }>;
  /** Records that could not be placed (detached in the page), by the key of what that was decided from. */
  unplaced: Map<string, string>;
  /** Records a local edit touched: taken off the page until they are placed again from Yjs (the next turn). */
  stale: boolean;
  /** Records an edit in this editor touched and that have not been placed since: if their positions are lost, this
   *  tab made the loss, and decides it (record.ts resolveRecords). A loss from another tab is decided there. */
  lost: ReadonlySet<string>;
  /** Records an edit in this editor touched whose words it can still name: the edit replaced their paragraph whole
   *  (applyTextEdit) and they lie in what it left unchanged (follow.ts). Their place in the page now, carried through
   *  later edits here, until they are placed again; resolveRecords follows them there (re-check 6). Never drawn. */
  follow: ReadonlyMap<string, { from: number; to: number }>;
  /** Records whose words an edit in this editor deleted, by its own mapping, and that it could not follow: detached
   *  on the next turn even when their Yjs positions still read as their words, and never placed meanwhile
   *  (re-check 7). The binding writes a changed paragraph to Yjs by its own difference of the old and new text (a
   *  common start and end), so a sentence moved inside its paragraph by one drop leaves the items of its words
   *  under the same words of the sentence it passed; only the mapping of the edit knows. Cleared by any change
   *  from Yjs (an undo of an Accept brings a record back). */
  cut: ReadonlySet<string>;
};
const without = (lost: ReadonlySet<string>, placed: ReadonlyMap<string, unknown>): ReadonlySet<string> => {
  if (!lost.size) return lost;
  const out = new Set([...lost].filter((id) => !placed.has(id)));
  return out.size === lost.size ? lost : out;
};
const notPlaced = <T,>(follow: ReadonlyMap<string, T>, placed: ReadonlyMap<string, unknown>): ReadonlyMap<string, T> => {
  if (!follow.size || ![...follow.keys()].some((id) => placed.has(id))) return follow;
  return new Map([...follow].filter(([id]) => !placed.has(id)));
};
const NO_FOLLOW: ReadonlyMap<string, { from: number; to: number }> = new Map();
const NO_CUT: ReadonlySet<string> = new Set();
/** The suggestions an edit in this editor touched and that are not placed since (BEUK:suggest; for Accept). */
export function lostSuggestions(state: EditorState): ReadonlySet<string> {
  return sugDecoKey.getState(state)?.lost ?? new Set();
}

const sugDecoKey = new PluginKey<SugState>('beukSuggestDecorations');

/** Where each suggestion is drawn now (the interface's order and Jump; absent: detached). */
export function placedSuggestions(state: EditorState): ReadonlyMap<string, { from: number; to: number }> {
  return sugDecoKey.getState(state)?.placed ?? new Map();
}

/** Where this editor can follow each suggestion's own words: the drawn ones, and the ones an edit here touched but
 *  left in an unchanged part of their paragraph (`follow`). resolveRecords' hints (BEUK:suggest, re-checks 4 and 6). */
/** The suggestions whose words an edit in this editor deleted and could not follow (BEUK:suggest re-check 7; for
 *  Accept): detached, whatever their positions read. */
export function cutSuggestions(state: EditorState): ReadonlySet<string> {
  return sugDecoKey.getState(state)?.cut ?? NO_CUT;
}

export function followedSuggestions(state: EditorState): ReadonlyMap<string, { from: number; to: number }> {
  const s = sugDecoKey.getState(state);
  if (!s) return new Map();
  if (!s.follow.size) return s.placed;
  return new Map<string, { from: number; to: number }>([...s.follow, ...s.placed]);
}

/** What a suggestion is drawn from, as a key: its spine record (with `rev` and `place`) and its anchor entry in the
 *  chapter's body (Task 4: drawn only through them, anchors.ts placedRange). */
const recKey = (r: TextSuggestion, active: boolean, body: Y.Doc | null | undefined): string =>
  JSON.stringify([r.from, r.to, r.blocks, r.occ, r.slice, r.deleted, r.context, r.detached, r.rev, r.place, (body && readAnchor(body, r.id)) ?? null, active]);

/** The words of a slice, with their marks, for the insertion widget: each block's inline content, a pilcrow between
 *  blocks (the widget sits inside a line: no block of its own). */
function sliceDom(schema: Schema, r: TextSuggestion, into: HTMLElement): void {
  let s: Slice | null = null;
  try {
    s = r.slice ? Slice.fromJSON(schema, r.slice as never) : null;
  } catch {
    s = null;
  }
  if (!s) {
    into.textContent = r.proposed;
    return;
  }
  const ser = DOMSerializer.fromSchema(schema);
  let blocks = 0;
  const walk = (frag: Fragment) => {
    let run: PMNode[] = [];
    const flush = () => {
      if (run.length) into.appendChild(ser.serializeFragment(Fragment.from(run), { document }));
      run = [];
    };
    frag.forEach((n) => {
      if (n.isInline) {
        run.push(n);
        return;
      }
      flush();
      if (n.isTextblock) {
        if (blocks++ > 0) {
          const p = document.createElement('span');
          p.className = 'ms-rev-pilcrow';
          p.textContent = '¶';
          into.appendChild(p);
        }
        into.appendChild(ser.serializeFragment(n.content, { document }));
      } else if (n.isLeaf) into.appendChild(document.createTextNode('￼'));
      else walk(n.content);
    });
    flush();
  };
  walk(s.content);
}

/** One suggestion's decorations at [from, to]. */
function decosFor(state: { schema: Schema; doc: PMNode }, r: TextSuggestion, from: number, to: number, active: boolean, onFocus: ((id: string) => void) | undefined): Decoration[] {
  const out: Decoration[] = [];
  const spec = { sug: r.id };
  if (to > from) {
    out.push(
      Decoration.inline(
        from,
        to,
        { class: 'ms-rev-del' + (active ? ' is-active' : ''), 'data-rev-sug': r.id, 'data-tip': 'next.rev.clickSuggestion' },
        spec,
      ),
    );
    // a block break taken out (a join) has no text to strike: a struck ¶ shows it
    if (state.doc.resolve(from).parent !== state.doc.resolve(to).parent) {
      out.push(
        Decoration.widget(
          to,
          () => {
            const s = document.createElement('span');
            s.className = 'ms-rev-del ms-rev-pilcrow' + (active ? ' is-active' : '');
            s.setAttribute('data-rev-sug', r.id);
            s.textContent = '¶';
            return s;
          },
          { side: -2, key: `sugj:${r.id}:${active ? 1 : 0}`, ...spec, ignoreSelection: true },
        ),
      );
    }
  }
  if (r.slice) {
    const schema = state.schema;
    out.push(
      Decoration.widget(
        to,
        (view, getPos) => {
          const span = document.createElement('span');
          span.className = 'ms-rev-ins' + (active ? ' is-active' : '');
          span.setAttribute('data-rev-sug', r.id);
          span.setAttribute('data-tip', 'next.rev.clickSuggestion');
          // the words' own direction inside the line, never reordering the writer's words around them
          span.setAttribute('dir', 'auto');
          sliceDom(schema, r, span);
          // the widget-focus fix: a click never takes focus onto the widget (it is not editable); the caret goes just
          // after the words, in the page, and the suggestion is focused in the bar
          span.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const p = getPos();
            if (typeof p === 'number') {
              view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(p))));
            }
            view.focus();
            onFocus?.(r.id);
          });
          return span;
        },
        // drawn before a caret at `to` (side < 0): typing there grows these words, and they read just before the caret
        { side: -1, key: `sug:${r.id}:${r.updatedAt}:${active ? 1 : 0}`, ...spec, ignoreSelection: true, stopEvent: () => true },
      ),
    );
  }
  return out;
}

/** The suggestions' decorations (BEUK:suggest). */
export function suggestDecorationsPlugin(): Plugin<SugState> {
  /** Place every record again (the chapter from Yjs, the plugin's first config). */
  // the Yjs binding is read from the state before the transaction: in the state being built, the ySync plugin's field
  // (a later plugin) is not set yet. It is one object for the editor's life, its mapping already current.
  const full = (state: EditorState, cfg: EditorialPluginConfig, old: EditorState, lost: ReadonlySet<string>, follow: SugState['follow'], cut: ReadonlySet<string>): SugState => {
    suggestDecoStats.full += 1;
    const place = yPlaceOf(state) ?? yPlaceOf(old);
    const decos: Decoration[] = [];
    const placed = new Map<string, { from: number; to: number; key: string }>();
    const unplaced = new Map<string, string>();
    for (const r of cfg.revisions) {
      const active = cfg.activeId === r.id;
      // Task 4: only through its anchors and its own words (record.ts placedEdit: anchors.ts placedRange)
      const p = place && !r.detached ? placedEdit(state.doc, state.schema, place, r as unknown as Record<string, unknown>) : null;
      if (!p) {
        unplaced.set(r.id, recKey(r, active, place?.ydoc));
        continue;
      }
      placed.set(r.id, { from: p.from, to: p.to, key: recKey(r, active, place?.ydoc) });
      decos.push(...decosFor(state, r, p.from, p.to, active, cfg.onFocusItem));
    }
    return { set: decos.length ? DecorationSet.create(state.doc, decos) : DecorationSet.empty, placed, unplaced, stale: false, lost: without(lost, placed), follow: notPlaced(follow, placed), cut };
  };

  /** The ranges `tr` changed, in its new document. */
  const changedRanges = (tr: Transaction): [number, number][] => {
    const out: [number, number][] = [];
    const maps = tr.mapping.maps;
    maps.forEach((sm, i) =>
      sm.forEach((_os, _oe, ns, ne) => {
        let a = ns;
        let b = ne;
        for (let j = i + 1; j < maps.length; j++) {
          a = maps[j]!.map(a, -1);
          b = maps[j]!.map(b, 1);
        }
        out.push([a, b]);
      }),
    );
    return out;
  };

  return new Plugin<SugState>({
    key: sugDecoKey,
    state: {
      init: () => ({ set: DecorationSet.empty, placed: new Map(), unplaced: new Map(), stale: false, lost: new Set<string>(), follow: NO_FOLLOW, cut: NO_CUT }),
      apply(tr, prev, old, state) {
        const cfg = tr.getMeta(editorialPluginKey) as EditorialPluginConfig | undefined;
        let cur = prev;
        if (tr.docChanged) {
          if (tr.getMeta(ySyncPluginKey) !== undefined) {
            const c = editorialPluginKey.getState(state) ?? EMPTY_CFG;
            if (!c.revisions.length && !prev.placed.size) return prev;
            // the chapter as Yjs brought it (another tab, an undo, the book arriving): inside this transaction the
            // binding's map from Yjs to the page is not settled yet, and a suggestion placed here can differ from where
            // Accept places it (re-review R1: drawn nowhere, accepted). All are placed again on the next turn (view
            // update, before the page is painted), by the one function Accept uses.
            // (the words this editor was following are no longer named by its own edit: the binding's map is new)
            return { set: DecorationSet.empty, placed: new Map(), unplaced: new Map(), stale: true, lost: prev.lost, follow: NO_FOLLOW, cut: NO_CUT };
          }
          // a local edit (Write mode, an Accept, a composition): Yjs holds it only after this transaction (the binding
          // writes it in its view update), so a suggestion the edit touched cannot be placed again here. Mapping it
          // would be a guess the page draws and Accept never applies (review m4): it is taken off the page, and placed
          // again from Yjs on the next turn (below, `stale`), the way Accept places it. One the edit did not touch only
          // moves, which is what its positions say too.
          const changed = changedRanges(tr);
          const touched = (f: number, t: number) => changed.some(([a, b]) => a <= t && b >= f);
          let set = prev.set.map(tr.mapping, tr.doc);
          const placed = new Map<string, { from: number; to: number; key: string }>();
          // only the suggestions this edit took off the page are placed again (re-check 3: one not placed is never
          // retried on an edit; it lost its positions, and resolveRecords decides it once, below in the view)
          let stale = prev.stale;
          let lost = prev.lost;
          // re-check 6: a suggestion the edit touched is followed only by the exact difference of its paragraph before
          // and after (follow.ts), never by a search; one it cannot be followed by is decided as lost
          // (re-check 7: only for a transaction of whole-block replaces, as applyTextEdit makes; any other's mapping
          // has already said what became of the words)
          const follow = new Map<string, { from: number; to: number }>();
          let whole: boolean | null = null;
          let cut = prev.cut;
          const carry = (id: string, p: { from: number; to: number }): boolean => {
            const f = tr.mapping.mapResult(p.from, 1);
            const t = tr.mapping.mapResult(p.to, -1);
            const nf = f.pos;
            const nt = Math.max(f.pos, t.pos);
            if (!f.deleted && !t.deleted && !touched(nf, nt)) return true;
            const by = (whole ??= wholeBlocks(tr)) ? followByText(old.doc, tr.doc, p.from, p.to) : null;
            if (by) follow.set(id, by);
            else {
              // its words deleted by this edit (a drop, a cut, a tool's replace it cannot follow): detached, even if
              // the binding's own difference leaves Yjs items reading as its words elsewhere (re-check 7)
              const words = p.to > p.from ? f.deleted || t.deleted : tr.mapping.mapResult(p.from).deletedAcross;
              if (words) {
                if (!cut.has(id)) cut = new Set([...cut, id]);
              } else follow.set(id, { from: nf, to: nt }); // re-check 8: not deleted, only touched: its own words, by this mapping
            }
            if (!lost.has(id)) lost = new Set([...lost, id]);
            return false;
          };
          for (const [id, p] of prev.follow) {
            if (!carry(id, p)) continue;
            const f = tr.mapping.map(p.from, 1);
            follow.set(id, { from: f, to: Math.max(f, tr.mapping.map(p.to, -1)) });
          }
          for (const [id, p] of prev.placed) {
            if (!carry(id, p)) {
              set = set.remove(set.find(undefined, undefined, (spec) => spec.sug === id));
              stale = true;
              continue;
            }
            const nf = tr.mapping.map(p.from, 1);
            placed.set(id, { from: nf, to: Math.max(nf, tr.mapping.map(p.to, -1)), key: p.key });
          }
          cur = { set, placed, unplaced: prev.unplaced, stale, lost, follow: follow.size ? follow : NO_FOLLOW, cut };
        }
        if (tr.getMeta(sugDecoKey) === 'place' && cur.stale) {
          // the next turn after a local edit: every suggestion not drawn is placed again from Yjs (after a change from
          // Yjs, none is drawn: all are placed again, as one full placing)
          const c = editorialPluginKey.getState(state) ?? EMPTY_CFG;
          if (cur.placed.size === 0) return full(state, c, old, cur.lost, cur.follow, cur.cut);
          const place = yPlaceOf(state);
          let set = cur.set;
          const placed = new Map(cur.placed);
          const unplaced = new Map<string, string>();
          for (const r of c.revisions) {
            if (placed.has(r.id)) continue;
            const active = c.activeId === r.id;
            const key = recKey(r, active, place?.ydoc);
            suggestDecoStats.one += 1;
            const p = place && !r.detached ? placedEdit(state.doc, state.schema, place, r as unknown as Record<string, unknown>) : null;
            if (!p) {
              unplaced.set(r.id, key);
              continue;
            }
            placed.set(r.id, { from: p.from, to: p.to, key });
            set = set.add(state.doc, decosFor(state, r, p.from, p.to, active, c.onFocusItem));
          }
          cur = { set, placed, unplaced, stale: false, lost: without(cur.lost, placed), follow: notPlaced(cur.follow, placed), cut: cur.cut };
        }
        // Task 4: another tab's anchor entries arrived (plugin view, below): the records whose entry changed are placed
        // again, as when the records change (the key holds the entry)
        const told = cfg ?? (tr.getMeta(sugDecoKey) === 'anchors' ? editorialPluginKey.getState(state) : undefined);
        if (!told) return cur;
        // the records changed (or which one is focused): place again only the ones that changed
        const ids = new Set(told.revisions.map((r) => r.id));
        let set = cur.set;
        const placed = new Map(cur.placed);
        const drop = (id: string) => {
          set = set.remove(set.find(undefined, undefined, (spec) => spec.sug === id));
          placed.delete(id);
        };
        for (const id of [...placed.keys()]) if (!ids.has(id)) drop(id);
        const unplaced = new Map<string, string>();
        const place = yPlaceOf(state) ?? yPlaceOf(old);
        for (const r of told.revisions) {
          const active = told.activeId === r.id;
          const key = recKey(r, active, place?.ydoc);
          const was = placed.get(r.id);
          if (was && was.key === key) continue;
          // not placeable, and nothing it was decided from has changed: still not (resolveRecords writes its outcome)
          if (!was && cur.unplaced.get(r.id) === key) {
            unplaced.set(r.id, key);
            continue;
          }
          if (was) drop(r.id);
          if (r.detached || !place) {
            unplaced.set(r.id, key);
            continue;
          }
          suggestDecoStats.one += 1;
          const p = placedEdit(state.doc, state.schema, place, r as unknown as Record<string, unknown>);
          if (!p) {
            unplaced.set(r.id, key);
            continue;
          }
          placed.set(r.id, { from: p.from, to: p.to, key });
          set = set.add(state.doc, decosFor(state, r, p.from, p.to, active, told.onFocusItem));
        }
        return { set, placed, unplaced, stale: cur.stale, lost: without(cur.lost, placed), follow: notPlaced(cur.follow, placed), cut: cur.cut };
      },
    },
    view(v0) {
      // BEUK:suggest, re-check 3: a record that lost its positions is decided once (record.ts resolveRecords), when
      // the editor first places it (a backup, a restore, a carry: positions this copy never held) and after the
      // change that deleted its words (here or from another tab), on the next turn, when Yjs and the page agree.
      // Never during a composition (its end is a change, and comes back here). While Suggest is held back the
      // interface hands the editor no suggestions (model.ts useSectionEditorial), so nothing is decided or written.
      // A record this editor has not decided before is decided in full (searched or detached) the first time; after
      // that, a loss is decided here only when this editor's own edit made it (`lost`), and its words, when no edit
      // here touched them, are followed by this editor's own mapping (`placed`: re-check 4, the paragraph join).
      // A change written into this chapter's Yjs body by this tab but not through this editor (book-wide Find &
      // Replace, Rename, a placement, the toolbar's undo of a closed chapter, the editor's own Undo: Yjs marks it
      // `local`, and its origin is not the binding's) was made here: every lost record is decided here (re-check 5).
      // A change from another tab is not local.
      let queued = false;
      let direct = false;
      let watched: Y.Doc | null = null;
      const onTr = (tr: Y.Transaction) => {
        if (tr.local && tr.origin !== ySyncPluginKey) direct = true;
      };
      const watch = (v: EditorView) => {
        const d = yPlaceOf(v.state)?.ydoc ?? null;
        if (d === watched) return;
        watched?.off('afterTransaction', onTr);
        watched = d;
        d?.on('afterTransaction', onTr);
      };
      const resolveSoon = (v: EditorView) => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
          queued = false;
          if (v.isDestroyed || v.composing) return;
          const c = editorialPluginKey.getState(v.state);
          const place = yPlaceOf(v.state);
          if (!c?.store || !place) return;
          const ids = new Set(c.revisions.filter((r) => !r.detached).map((r) => r.id));
          if (!ids.size) return;
          direct = false;
          // Task 4: the first placing only, of records flagged for it with no anchor entry here (record.ts)
          resolveRecords(v.state.doc, v.state.schema, place, c.store, ids);
          // re-check 8: a new context this tab owes is written once typing pauses, not at each key
          if (contextsOwed(place).size) owe(v);
        });
      };
      let timer: ReturnType<typeof setTimeout> | null = null;
      /** Write the contexts this tab owes (resolveRecords: positions unchanged since this tab saw them agree with its
       *  own mapping, its words still there; the context read where they stand now). */
      const pay = (v: EditorView) => {
        timer = null;
        if (v.isDestroyed) return;
        if (v.composing) return owe(v);
        const c = editorialPluginKey.getState(v.state);
        const place = yPlaceOf(v.state);
        if (!c?.store || !place) return;
        const ids = contextsOwed(place);
        if (ids.size) resolveRecords(v.state.doc, v.state.schema, place, c.store, ids);
      };
      const owe = (v: EditorView) => {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => pay(v), SUGGEST_CONTEXT_PAUSE_MS);
      };
      // Task 4: another tab's anchor entries arriving on their own (a record placed there, a grow's body half after its
      // spine half): the records are placed again. This tab's own writes come with its own record or text change.
      let anchorsOf: Y.Doc | null = null;
      let anchorsQueued = false;
      const onAnchors = (_e: unknown, ytr: Y.Transaction) => {
        if (ytr.local || anchorsQueued) return;
        anchorsQueued = true;
        queueMicrotask(() => {
          anchorsQueued = false;
          if (!v0.isDestroyed) v0.dispatch(v0.state.tr.setMeta(sugDecoKey, 'anchors').setMeta('addToHistory', false));
        });
      };
      const watchAnchors = (v: EditorView) => {
        const d = yPlaceOf(v.state)?.ydoc ?? null;
        if (d === anchorsOf) return;
        if (anchorsOf) anchorMap(anchorsOf).unobserve(onAnchors);
        anchorsOf = d;
        if (d) anchorMap(d).observe(onAnchors);
      };
      watch(v0);
      watchAnchors(v0);
      resolveSoon(v0);
      return {
        destroy() {
          watched?.off('afterTransaction', onTr);
          watched = null;
          if (anchorsOf) anchorMap(anchorsOf).unobserve(onAnchors);
          anchorsOf = null;
          if (timer !== null) clearTimeout(timer);
          timer = null;
          // the chapter is closing: what this tab owes is written now (a later mount of it here writes it otherwise)
          try {
            const c = editorialPluginKey.getState(v0.state);
            const place = yPlaceOf(v0.state);
            if (c?.store && place && contextsOwed(place).size) resolveRecords(v0.state.doc, v0.state.schema, place, c.store, contextsOwed(place));
          } catch {
            // the binding is gone already: the owed context stays owed
          }
        },
        update(v, prevState) {
          watch(v);
          watchAnchors(v);
          if (v.state.doc !== prevState.doc || editorialPluginKey.getState(v.state) !== editorialPluginKey.getState(prevState)) resolveSoon(v);
          // a local edit took suggestions off the page: place them again once Yjs holds the edit (the binding's own
          // view update, this same turn), in a transaction of their own
          if (!sugDecoKey.getState(v.state)?.stale) return;
          queueMicrotask(() => {
            if (v.isDestroyed || !sugDecoKey.getState(v.state)?.stale) return;
            v.dispatch(v.state.tr.setMeta(sugDecoKey, 'place').setMeta('addToHistory', false));
          });
        },
      };
    },
    props: {
      decorations: (state) => sugDecoKey.getState(state)?.set,
      handleClick(view, _pos, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg?.onFocusItem) return false;
        const el = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-rev-sug], [data-rev-comment]');
        const id = el?.getAttribute('data-rev-sug') || el?.getAttribute('data-rev-comment');
        if (id) cfg.onFocusItem(id);
        return false;
      },
    },
  });
}
