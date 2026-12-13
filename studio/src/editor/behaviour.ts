import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode, MarkType } from '@tiptap/pm/model';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { LINE_BLOCKS, canApplyMark, normalizeBlock } from '@book/editor/index.js';
import { markToBook, toBook, toEditor } from './bridge';
import { poemPlugin, poemState } from './poem';
import { trackingGuardPlugin } from './tracking';
import { editorialDecorationsPlugin, editorialRevisionPlugin, suggestDecorationsPlugin } from '../revision/plugin';
import { anchorRidePlugin } from '../revision/ride';
import { stepWriterPlugin } from './stepWriter';

/* How the book's text behaves in the editor (Part B's contract):

   - Enter inserts "\n" into the text: a line break is a character, never a
     node (Part B rulings 1 and 2). Two of them make a blank line, which
     splits the block once it is normalised. One alone is a new line of the
     same paragraph in the editor and a space on the page, as it always was
     (a paragraph may be typed on several lines).
   - BEUK:breaksshown — Shift-Enter in a paragraph is a line break the
     writer MAKES: it inserts the book's mark of one, a backslash straight
     before the "\n" (Markdown's own spelling; still characters, never a
     node). Every surface sets that as a line break and shows no backslash
     (client/index.html, BEUK:breaksshown). The editor draws the backslash
     at no width (.ms-brmark, shell.css: in the text, never shown), and
     treats the mark and its new line as one: Backspace straight after it
     or between its two characters, and Delete straight before it, remove
     both together; the arrow keys step over both in one press (the left
     and right keys by the line's direction). In any other block
     (a heading, a list's item, a quotation's line, a note) Shift-Enter is
     the plain "\n" it was: the page reads no mark there, and would show
     the backslash. BEUK:poemmode — and so it is in a chapter that is a poem
     (poem.ts): every new line of a poem is a line on the page already, so
     no mark is written there either. Tab and Shift-Tab in a poem indent
     the caret's line (or every line the selection touches) by four spaces,
     or take up to four spaces (or one tab) away from its start: the
     writer's own characters, as typed spaces are. In prose Tab is not
     taken (it moves the focus, as it always did).
   - Normalising: Part B's normalizeBlock(parent, index) runs, in
     appendTransaction, on the blocks local edits touched, so the page always
     shows the form the text reads back as. It skips remote (ySync)
     transactions, and it NEVER touches the block that holds the selection
     while the writer is in it (trailing spaces, a half-typed "*" or blank
     line would jump): that block is normalised when the selection leaves it,
     and when the chapter closes (flushNormalize).
   - Bold and italic (strong, em) are toggled with canApplyMark: a mark the
     text cannot say back (an asterisk inside, a lone star next to it) is
     refused, and the editor's onRefuse shows a plain toast. */

export const normalizeKey = new PluginKey<{ dirty: number[] }>('beukNormalize');

const isRemote = (tr: Transaction): boolean => tr.getMeta(ySyncPluginKey) !== undefined;
const isLevel = (n: PMNode): boolean => n.type.name === 'doc' || n.type.name === 'container';

/** The start of the block (a child of the doc or of a container, never a container itself) at or around `p`. */
export function blockStartAt(doc: PMNode, p: number): number | null {
  const $p = doc.resolve(Math.max(0, Math.min(p, doc.content.size)));
  for (let d = $p.depth; d >= 1; d--) {
    if (isLevel($p.node(d - 1)) && $p.node(d).type.name !== 'container') return $p.before(d);
  }
  if (isLevel($p.parent)) {
    const after = $p.nodeAfter;
    const before = $p.nodeBefore;
    if (after && after.type.name !== 'container') return $p.pos;
    if (before && before.type.name !== 'container') return $p.pos - before.nodeSize;
    if (after) return blockStartAt(doc, $p.pos + 1); // the first block inside a container
  }
  return null;
}

/** The blocks a local transaction touched, as block starts in its final document. */
function touched(tr: Transaction): number[] {
  const out: number[] = [];
  const doc = tr.doc;
  tr.mapping.maps.forEach((map, i) => {
    const rest = tr.mapping.slice(i + 1);
    map.forEach((_os, _oe, ns, ne) => {
      const a = Math.max(0, rest.map(ns, -1));
      const b = Math.min(doc.content.size, rest.map(ne, 1));
      for (const p of [a, b]) {
        const s = blockStartAt(doc, p);
        if (s !== null) out.push(s);
      }
      if (b > a) {
        doc.nodesBetween(a, b, (node, pos, parent) => {
          if (parent && isLevel(parent) && node.type.name !== 'container') {
            out.push(pos);
            return false;
          }
          return true;
        });
      }
    });
  });
  return out;
}

/** The start of the textblock holding the selection's head (the block the writer is in), or null. */
function heldStart(state: EditorState): number | null {
  const $h = state.selection.$head;
  if (!$h.parent.isTextblock || $h.depth < 1) return null;
  return blockStartAt(state.doc, $h.before($h.depth));
}

type Fix = { start: number; end: number; blocks: PMNode[] };

/** normalizeBlock for the block starting at `s`, as a document range, trimmed of the unchanged blocks at its edges. */
function fixAt(doc: PMNode, s: number, depth = 0): Fix | null {
  const $s = doc.resolve(s);
  if (!isLevel($s.parent) || depth > 4) return null;
  const parent = toBook($s.parent); // Part B compares bookSchema nodes (bridge.ts)
  const f = normalizeBlock(parent, $s.index());
  if (f === null) return null;
  if (f === 'up') return $s.depth >= 1 ? fixAt(doc, $s.before(), depth + 1) : null;
  let { from, to } = f;
  const blocks = f.blocks.slice();
  while (from < to && blocks.length && blocks[0]!.eq(parent.child(from))) {
    from++;
    blocks.shift();
  }
  while (from < to && blocks.length && blocks[blocks.length - 1]!.eq(parent.child(to - 1))) {
    to--;
    blocks.pop();
  }
  if (from === to && blocks.length === 0) return null;
  let start = $s.start();
  for (let i = 0; i < from; i++) start += parent.child(i).nodeSize;
  let end = start;
  for (let i = from; i < to; i++) end += parent.child(i).nodeSize;
  return { start, end, blocks: blocks.map((b) => toEditor(b, doc.type.schema)) };
}

const sameList = (a: number[], b: number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The chapter's text after its last block (that block's `post`: the trailing whitespace the normaliser keeps out of
 *  it), when local transactions removed that block's start: a join into the block before (Backspace at its start,
 *  Delete at the end of the one before) or a deletion that took it from inside the block before. ProseMirror keeps the
 *  surviving block's attrs, so the post went with the removed block and the chapter lost characters no selection held
 *  (property run seed 2515359937, case 293: Write mode stored "… ngcj" where the same edits accepted from Suggest
 *  mode, joined before the normaliser ran, stored "… ngcj "). A deletion from inside an earlier block to the end of
 *  the last block's words carries it too, as deleting only the last words keeps it (V, 2026-12-12: "keep the
 *  trailing space in both cases"). Only a deletion that also removed the chapter's first block (Select All and
 *  Delete: the whole chapter replaced) takes the trailing whitespace with the words, as it always did (59379661
 *  stored "" for Select All + Delete). Returns the post for the block that ends the chapter now, or null. Top level
 *  only: a container's last child keeps ProseMirror's behaviour. */
/** The position after the chapter's last character: the end of its last block's last textblock (inside a quote or a
 *  list, the last line's end, not the block's). Null when the last block ends in no textblock (a scene break, a
 *  picture). */
function wordsEnd(doc: PMNode): number | null {
  const last = doc.lastChild;
  if (!last) return null;
  let node = last;
  let end = doc.content.size - last.nodeSize;
  while (!node.isTextblock) {
    if (node.isLeaf || !node.lastChild) return null;
    end += node.nodeSize - 1 - node.lastChild.nodeSize;
    node = node.lastChild;
  }
  return end + node.nodeSize - 1;
}

function lostPost(trs: readonly Transaction[], old: EditorState): string | null {
  const last = old.doc.lastChild;
  const post = last?.attrs.post;
  if (!last || typeof post !== 'string' || post === '') return null;
  let start = old.doc.content.size - last.nodeSize;
  // after the block's last character (its last textblock's opening token, when that is empty): Backspace at a
  // one-line quote's start deletes the closing tokens and keeps the words. A block that ends in no textblock carries
  // nothing.
  let end = wordsEnd(old.doc);
  if (end === null) return null;
  let joined = false;
  let wordsGone = false;
  let first = 0; // before the chapter's first block
  let firstGone = false;
  for (const t of trs) {
    if (!t.docChanged) continue;
    const s = t.mapping.mapResult(start, 1); // assoc 1: whether the block's opening token was removed
    const e = t.mapping.mapResult(end, -1); // assoc -1: whether its last character was removed
    const f = t.mapping.mapResult(first, 1); // assoc 1: whether the chapter's first block's opening token was removed
    if (e.deleted) wordsGone = true;
    if (s.deleted) joined = true;
    if (f.deleted) firstGone = true;
    start = s.pos;
    end = e.pos;
    first = f.pos;
  }
  if (!joined) return null;
  const now = trs[trs.length - 1]!.doc;
  // a change that leaves no words at all carries nothing: the chapter is empty, as Select All and Delete leaves it
  if (now.textContent === '') return null;
  if (!wordsGone) return post;
  // the last words were deleted too: carried only by a deletion to their end (nothing written after where they
  // ended: a toolbar rewrite that puts new blocks there has its own last block), and not by Select All and Delete
  return !firstGone && end === wordsEnd(now) ? post : null;
}

export function normalizePlugin(): Plugin {
  let view: EditorView | null = null;
  return new Plugin<{ dirty: number[] }>({
    key: normalizeKey,
    view: (v) => {
      view = v;
      return { destroy: () => void (view = null) };
    },
    state: {
      init: () => ({ dirty: [] }),
      apply(tr, value) {
        const meta = tr.getMeta(normalizeKey) as { dirty?: number[] } | undefined;
        if (meta?.dirty) return { dirty: meta.dirty };
        if (!tr.docChanged) return value;
        const mapped = value.dirty.map((p) => tr.mapping.map(p, 1));
        const add = isRemote(tr) ? [] : touched(tr);
        return { dirty: [...new Set([...mapped, ...add])].sort((x, y) => x - y) };
      },
    },
    appendTransaction(trs, old, state) {
      if (trs.some(isRemote)) return null;
      const dirty = normalizeKey.getState(state)?.dirty ?? [];
      const tr = state.tr;
      // a join that removed the chapter's last block hands its post to the block that ends the chapter now (before the
      // normaliser reads that block: childText writes the last child's post; its own post, if any, was never written)
      // not during an IME composition (prosemirror-view 1.42.6 readDOMChange sets "composition" on the changes it
      // reads while composing, dist/index.js:5277-5278): that edit keeps ProseMirror's own behaviour
      const composing = !!view?.composing || trs.some((t) => t.getMeta('composition') !== undefined);
      const post = composing ? null : lostPost(trs, old);
      const end = tr.doc.lastChild;
      if (post !== null && end && end.attrs.post !== post) tr.setNodeMarkup(tr.doc.content.size - end.nodeSize, undefined, { ...end.attrs, post });
      if (!dirty.length) return tr.docChanged ? tr : null;
      const flush = trs.some((t) => (t.getMeta(normalizeKey) as { flush?: boolean } | undefined)?.flush);
      let held = flush ? null : heldStart(state);
      let pending = dirty.slice().sort((x, y) => y - x); // last first
      const keep: number[] = [];
      for (let guard = 0; pending.length && guard < 10_000; guard++) {
        const s = blockStartAt(tr.doc, pending.shift()!);
        if (s === null) continue;
        if (s === held) {
          keep.push(s);
          continue;
        }
        const fix = fixAt(tr.doc, s);
        if (!fix) continue;
        if (held !== null && held >= fix.start && held < fix.end) {
          keep.push(s);
          continue;
        }
        tr.replaceWith(fix.start, fix.end, fix.blocks);
        const map = tr.mapping.maps[tr.mapping.maps.length - 1]!;
        pending = pending.map((p) => map.map(p, 1));
        for (let i = 0; i < keep.length; i++) keep[i] = map.map(keep[i]!, 1);
        if (held !== null) held = map.map(held, 1);
      }
      const rest = [...new Set(keep)].sort((x, y) => x - y);
      if (!tr.docChanged && sameList(rest, dirty)) return null;
      tr.setMeta(normalizeKey, { dirty: rest });
      return tr;
    },
  });
}

/** Normalise every pending block, the one holding the selection included (the chapter is closing). */
export function flushNormalize(editor: Editor): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(normalizeKey, { flush: true }));
}

/** The pending block starts (for tests). */
export const pendingBlocks = (state: EditorState): number[] => normalizeKey.getState(state)?.dirty ?? [];

/** em/strong over the selection: removed when the whole selection has it, else added where every touched block can say it back. */
export function toggleBookMark(editor: Editor, name: 'em' | 'strong', onRefuse: () => void): boolean {
  const { state, view } = editor;
  const type: MarkType | undefined = state.schema.marks[name];
  if (!type) return false;
  const { from, to, empty, $from } = state.selection;
  if (empty) {
    if (!$from.parent.type.allowsMarkType(type)) {
      onRefuse();
      return false;
    }
    const has = !!type.isInSet(state.storedMarks ?? $from.marks());
    view.dispatch(has ? state.tr.removeStoredMark(type) : state.tr.addStoredMark(type.create()));
    return true;
  }
  let all = true;
  let any = false;
  let ok = true;
  state.doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (!node.isTextblock) return true;
    if (!node.type.allowsMarkType(type)) return false;
    const a = Math.max(from, pos + 1) - (pos + 1);
    const b = Math.min(to, pos + 1 + node.content.size) - (pos + 1);
    if (b <= a) return false;
    any = true;
    let covered = true;
    node.nodesBetween(a, b, (child) => {
      if (child.isText && !type.isInSet(child.marks)) covered = false;
      return true;
    });
    if (!covered) all = false;
    // a quote line or list item reads back with its whole block (wave 2a)
    const line = parent && LINE_BLOCKS.has(parent.type.name) ? { parent: toBook(parent), index } : undefined;
    if (!canApplyMark(toBook(node), a, b, markToBook(type.create()), line)) ok = false;
    return false;
  });
  if (!any) {
    onRefuse();
    return false;
  }
  if (all) {
    view.dispatch(state.tr.removeMark(from, to, type));
    return true;
  }
  if (!ok) {
    onRefuse();
    return false;
  }
  view.dispatch(state.tr.addMark(from, to, type.create()));
  return true;
}

/** Whether the selection (or the stored marks at the cursor) carries the mark: the toolbar's pressed state. */
export function markActive(state: EditorState, name: 'em' | 'strong'): boolean {
  const type = state.schema.marks[name];
  if (!type) return false;
  const { from, to, empty, $from } = state.selection;
  if (empty) return !!type.isInSet(state.storedMarks ?? $from.marks());
  return state.doc.rangeHasMark(from, to, type);
}

export type BehaviourOptions = { onRefuse: () => void };

/* BEUK:breaksshown — the book's mark of a line break the writer made: a backslash straight before the newline. */
export const LINE_BREAK = '\\\n';
export const breakMarkKey = new PluginKey<DecorationSet>('beukBreakMarks');

/** Each mark's backslash in a paragraph, as an inline decoration (the document itself is not touched). */
function breakMarks(doc: PMNode): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'quote') { // a quotation's line that another follows: a backslash at its end is the mark
      node.forEach((line, off, i) => {
        const end = pos + 2 + off + line.content.size;
        if (i < node.childCount - 1 && line.textContent.endsWith('\\')) out.push(Decoration.inline(end - 1, end, { class: 'ms-brmark' }));
      });
      return false;
    }
    if (node.type.name !== 'paragraph') return isLevel(node);
    const text = node.textContent; // a paragraph holds text only, so an offset in it is a position
    for (let at = text.indexOf(LINE_BREAK); at !== -1; at = text.indexOf(LINE_BREAK, at + LINE_BREAK.length)) {
      out.push(Decoration.inline(pos + 1 + at, pos + 2 + at, { class: 'ms-brmark' }));
    }
    return false;
  });
  return out.length ? DecorationSet.create(doc, out) : DecorationSet.empty;
}

export function breakMarkPlugin(): Plugin {
  return new Plugin<DecorationSet>({
    key: breakMarkKey,
    state: {
      init: (_config, state) => breakMarks(state.doc),
      apply: (tr, set) => (tr.docChanged ? breakMarks(tr.doc) : set),
    },
    props: { decorations: (state) => breakMarkKey.getState(state) },
  });
}

/** Enter as "\n", Shift-Enter as a marked line break in a paragraph, Mod-b / Mod-i through toggleBookMark, and the normalising plugin. */
export const BookBehaviour = Extension.create<BehaviourOptions>({
  name: 'beukBehaviour',
  priority: 1100,
  addOptions: () => ({ onRefuse: () => undefined }),
  addKeyboardShortcuts() {
    const newline = (): boolean => {
      const { state, view } = this.editor;
      const { empty, $from } = state.selection;
      if (!$from.parent.isTextblock) return false;
      /* BEUK:breaksshown — Enter straight after a mark ends the paragraph there: the mark's backslash goes (left
         as the paragraph's last character it would be no mark, and the page would show it), and the two newlines
         that part the paragraphs stand */
      const at = $from.parentOffset;
      if (empty && $from.parent.type.name === 'paragraph' && at >= LINE_BREAK.length && $from.parent.textBetween(at - LINE_BREAK.length, at) === LINE_BREAK) {
        view.dispatch(state.tr.insertText('\n\n', $from.pos - LINE_BREAK.length, $from.pos).scrollIntoView());
        return true;
      }
      view.dispatch(state.tr.insertText('\n').scrollIntoView());
      return true;
    };
    const lineBreak = (): boolean => {
      const { state, view } = this.editor;
      const parent = state.selection.$from.parent;
      if (!parent.isTextblock) return false;
      // BEUK:poemmode: in a poem a new line is kept as it is; the mark is for prose
      view.dispatch(state.tr.insertText(parent.type.name === 'paragraph' && !poemState(state).on ? LINE_BREAK : '\n').scrollIntoView());
      return true;
    };
    /* straight after a mark, or between its backslash and its new line: the mark and its new line go together (one
       alone would leave a backslash on the page) */
    const unbreak = (): boolean => {
      const { state, view } = this.editor;
      const { empty, $from } = state.selection;
      const at = $from.parentOffset;
      if (!empty || $from.parent.type.name !== 'paragraph') return false;
      if (at >= LINE_BREAK.length && $from.parent.textBetween(at - LINE_BREAK.length, at) === LINE_BREAK) {
        view.dispatch(state.tr.delete($from.pos - LINE_BREAK.length, $from.pos).scrollIntoView());
        return true;
      }
      if (at >= 1 && at < $from.parent.content.size && $from.parent.textBetween(at - 1, at + 1) === LINE_BREAK) {
        view.dispatch(state.tr.delete($from.pos - 1, $from.pos + 1).scrollIntoView());
        return true;
      }
      return false;
    };
    /* straight before a mark (or between its two characters): Delete removes the mark and its new line together */
    const deleteBreakForward = (): boolean => {
      const { state, view } = this.editor;
      const { empty, $from } = state.selection;
      const at = $from.parentOffset;
      if (!empty || $from.parent.type.name !== 'paragraph') return false;
      if (at + LINE_BREAK.length <= $from.parent.content.size && $from.parent.textBetween(at, at + LINE_BREAK.length) === LINE_BREAK) {
        view.dispatch(state.tr.delete($from.pos, $from.pos + LINE_BREAK.length).scrollIntoView());
        return true;
      }
      if (at >= 1 && at < $from.parent.content.size && $from.parent.textBetween(at - 1, at + 1) === LINE_BREAK) {
        view.dispatch(state.tr.delete($from.pos - 1, $from.pos + 1).scrollIntoView());
        return true;
      }
      return false;
    };
    /* the caret steps over a mark and its new line in one press: back to before the backslash, or on to after the
       new line (an empty selection only; a Shift-extended selection moves as the browser moves it) */
    const stepOverBreak = (forward: boolean): boolean => {
      const { state, view } = this.editor;
      const { empty, $from } = state.selection;
      const at = $from.parentOffset;
      if (!empty || $from.parent.type.name !== 'paragraph') return false;
      const size = $from.parent.content.size;
      let to: number | null = null;
      if (forward) {
        if (at + LINE_BREAK.length <= size && $from.parent.textBetween(at, at + LINE_BREAK.length) === LINE_BREAK) to = $from.pos + LINE_BREAK.length;
      } else if (at >= LINE_BREAK.length && $from.parent.textBetween(at - LINE_BREAK.length, at) === LINE_BREAK) to = $from.pos - LINE_BREAK.length;
      if (to === null) return false;
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, to)).scrollIntoView());
      return true;
    };
    /* the left and right keys by the line's direction: in a right-to-left paragraph the left key goes forward */
    const rtlAtCaret = (): boolean => {
      const { view, state } = this.editor;
      try {
        const dom = view.domAtPos(state.selection.from).node;
        const el = (dom.nodeType === 1 ? dom : dom.parentNode) as Element | null;
        return !!el && typeof getComputedStyle === 'function' && getComputedStyle(el).direction === 'rtl';
      } catch {
        return false;
      }
    };
    /* BEUK:poemmode — Tab and Shift-Tab in a poem: four spaces put at the start of each line the selection touches, or
       up to four spaces (or one tab) taken away from it; in prose Tab is not taken */
    const POEM_INDENT = '    ';
    const poemIndent = (outdent: boolean): boolean => {
      const { state, view } = this.editor;
      if (!poemState(state).on) return false;
      const { from, to, $from } = state.selection;
      if (!$from.parent.isTextblock) return false;
      const tr = state.tr;
      const edits: { at: number; remove: number; insert: string }[] = [];
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true;
        const blockStart = pos + 1;
        const text = node.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.min(text.length, to - blockStart);
        let lineStart = text.lastIndexOf('\n', Math.max(0, relFrom - 1)) + 1;
        if (relFrom === 0) lineStart = 0;
        while (lineStart <= relTo) {
          if (outdent) {
            let rm = 0;
            if (text[lineStart] === '\t') rm = 1;
            else {
              while (rm < POEM_INDENT.length && text[lineStart + rm] === ' ') rm += 1;
            }
            if (rm > 0) edits.push({ at: blockStart + lineStart, remove: rm, insert: '' });
          } else {
            edits.push({ at: blockStart + lineStart, remove: 0, insert: POEM_INDENT });
          }
          const nextNl = text.indexOf('\n', lineStart);
          if (nextNl === -1 || nextNl >= relTo) break;
          lineStart = nextNl + 1;
        }
        return false;
      });
      if (!edits.length) return true;
      for (let i = edits.length - 1; i >= 0; i--) {
        const e = edits[i]!;
        if (e.remove > 0) tr.delete(e.at, e.at + e.remove);
        if (e.insert) tr.insertText(e.insert, e.at);
      }
      view.dispatch(tr.scrollIntoView());
      return true;
    };
    return {
      Enter: newline,
      'Shift-Enter': lineBreak,
      Backspace: unbreak,
      Delete: deleteBreakForward,
      ArrowLeft: () => stepOverBreak(rtlAtCaret()),
      ArrowRight: () => stepOverBreak(!rtlAtCaret()),
      Tab: () => poemIndent(false),
      'Shift-Tab': () => poemIndent(true),
      'Mod-b': () => toggleBookMark(this.editor, 'strong', this.options.onRefuse) || true,
      'Mod-i': () => toggleBookMark(this.editor, 'em', this.options.onRefuse) || true,
    };
  },
  addProseMirrorPlugins: () => [normalizePlugin(), breakMarkPlugin(), poemPlugin(), trackingGuardPlugin(), editorialRevisionPlugin(), editorialDecorationsPlugin(), suggestDecorationsPlugin(), anchorRidePlugin(), stepWriterPlugin()],
});
