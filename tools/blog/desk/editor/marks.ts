/* The block toolbar's inline marks (tools/blogeditor.spec, slice 2): bold, italic, link, inline code, superscript.
   Bold and italic each have two stored forms in the posts (<b> 78 and <strong> 46, <i> 72 and <em> 17, counted
   2026-12-07). Turning one on writes the first form, strong or em; turning it off takes away either, so an article's
   own <b> and <i> are shown as on and can be taken off, and are never rewritten while they stay. */
import type { MarkType, Node as PMNode } from 'prosemirror-model';
import { toggleMark } from 'prosemirror-commands';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { schema } from './schema.js';

const M = schema.marks;
export const BOLD = [M.strong, M.b];
export const ITALIC = [M.em, M.i];
export const CODE = [M.code];
export const SUP = [M.sup];

/** Whether the selection (or, at a cursor, the marks typing would take) has any of these marks. */
export function active(state: EditorState, types: MarkType[]): boolean {
  const { from, to, empty, $from } = state.selection;
  if (empty) return types.some((t) => !!t.isInSet(state.storedMarks ?? $from.marks()));
  return types.some((t) => state.doc.rangeHasMark(from, to, t));
}

/** On: the first form. Off: every form. */
export function toggleOf(types: MarkType[]): Command {
  return (state, dispatch) => {
    if (!active(state, types)) return toggleMark(types[0])(state, dispatch);
    if (dispatch) {
      const { from, to, empty } = state.selection;
      const tr = state.tr;
      for (const t of types) {
        if (empty) tr.removeStoredMark(t);
        else tr.removeMark(from, to, t);
      }
      dispatch(tr);
    }
    return true;
  };
}

/** The link at the cursor (in it, or right after it) or under the selection's start: its extent and address. */
export function linkRange(state: EditorState): { from: number; to: number; href: string } | null {
  const $p = state.selection.$from;
  const kids: { node: PMNode; start: number }[] = [];
  $p.parent.forEach((n, off) => kids.push({ node: n, start: $p.start() + off }));
  const linked = (k: { node: PMNode } | undefined) => (k ? M.link.isInSet(k.node.marks) : undefined);
  let i = $p.index();
  if (!linked(kids[i])) i -= 1;
  const mark = linked(kids[i]);
  if (!mark) return null;
  let a = i;
  let b = i;
  while (a > 0 && mark.isInSet(kids[a - 1].node.marks)) a -= 1;
  while (b < kids.length - 1 && mark.isInSet(kids[b + 1].node.marks)) b += 1;
  return { from: kids[a].start, to: kids[b].start + kids[b].node.nodeSize, href: mark.attrs.href as string };
}

/** The selection without the spaces at its ends (a double-click in Chrome on Windows takes the space after the
 *  word; no published link starts or ends with one), or null when it holds nothing else. */
function wordsOnly(state: EditorState, from: number, to: number): { from: number; to: number } | null {
  // one document position at a time: a block's edge reads as '' and stops the walk, so positions never drift
  const space = (at: number) => /^\s$/.test(state.doc.textBetween(at, at + 1));
  while (from < to && space(from)) from += 1;
  while (to > from && space(to - 1)) to -= 1;
  return from < to ? { from, to } : null;
}

/** The link set on the selected words, or on the whole link the cursor is at; '' takes it away. */
export function setLink(state: EditorState, href: string): Transaction | string {
  const want = href.trim();
  if (want && !/^(?:https?:\/\/\S+|\/(?!\/)\S*)$/.test(want)) {
    return 'A link starts with https:// (or http://), or is a page of beuk.studio starting with /.';
  }
  const sel = state.selection;
  const range = sel.empty ? linkRange(state) : wordsOnly(state, sel.from, sel.to);
  if (!range) return want ? 'Select the words to link first.' : 'There is no link here.';
  const tr = state.tr.removeMark(range.from, range.to, M.link);
  if (want) tr.addMark(range.from, range.to, M.link.create({ href: want }));
  return tr;
}
