import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { LINE_BLOCKS, TRACKING_STEPS, canApplyMark, type TrackingStep } from '@book/editor/index.js';
import { getEditorialUi } from '../revision/state';
import { markToBook, toBook } from './bridge';

/* BEUK:tracking (V, 2026-12-10; docs/superpowers/specs/2026-12-10-letter-spacing-design.md) — letter spacing on
   chosen words, the mark `tracking` (Part B's schema; stored as {trk:STEP|WORDS}).

   Typing can never break a span. A span's words are one or more characters with no "{", "}" or line break (1.0's
   inlineTrackRead; a paragraph's and a list item's lines are joined with a space first, so there a line break is a
   character like any other). The guard below runs after every local change: a "{" or "}" that came to carry the
   mark (typed or pasted inside spaced words), or a line break in a block whose lines the page does not join (a
   heading, a quotation's line, a note), loses the mark. That character is then typed as an ordinary one between two
   spans of the same step, so the stored text reads back as the same spans and the same words; nothing else moves.
   Remote (ySync) transactions are another tab's own guarded edits and are left alone. */

export const trackingGuardKey = new PluginKey('beukTrackingGuard');

/** The blocks whose lines 1.0 joins with a space before reading their marks (convert.ts: inlineNodes(…, true)). */
const JOINED = new Set(['paragraph', 'listItem']);

const isRemote = (tr: Transaction): boolean => tr.getMeta(ySyncPluginKey) !== undefined;

/** The ranges of the final document that `trs` inserted into or marked. */
function changedRanges(trs: readonly Transaction[]): [number, number][] {
  let out: [number, number][] = [];
  for (const tr of trs) {
    tr.steps.forEach((step, i) => {
      const map = tr.mapping.maps[i]!;
      out = out.map(([a, b]) => [map.map(a, -1), map.map(b, 1)]);
      let any = false;
      map.forEach((_oa, _ob, na, nb) => { any = true; out.push([na, nb]); });
      // a mark step changes no size: its own range
      const r = step as unknown as { from?: unknown; to?: unknown };
      if (!any && typeof r.from === 'number' && typeof r.to === 'number') out.push([r.from, r.to]);
    });
  }
  return out;
}

/** The characters in [from, to) of `doc` that carry the mark and cannot stay inside a span: [pos, pos + 1) each. */
function strays(doc: PMNode, from: number, to: number): number[] {
  const out: number[] = [];
  const a = Math.max(0, from), b = Math.min(doc.content.size, Math.max(from, to));
  doc.nodesBetween(a, b, (node, pos) => {
    if (!node.isTextblock) return true;
    const joined = JOINED.has(node.type.name);
    node.forEach((kid, off) => {
      if (!kid.isText || !kid.marks.some((m) => m.type.name === 'tracking')) return;
      const t = kid.text!;
      for (let i = 0; i < t.length; i++) {
        const ch = t[i]!;
        if (ch === '{' || ch === '}' || (ch === '\n' && !joined)) out.push(pos + 1 + off + i);
      }
    });
    return false;
  });
  return out;
}

export function trackingGuardPlugin(): Plugin {
  return new Plugin({
    key: trackingGuardKey,
    appendTransaction(trs, _old, state) {
      const type = state.schema.marks.tracking;
      if (!type || !trs.some((t) => t.docChanged || t.steps.length) || trs.some(isRemote)) return null;
      const at = new Set<number>();
      for (const [a, b] of changedRanges(trs)) for (const p of strays(state.doc, a, b)) at.add(p);
      if (!at.size) return null;
      const tr = state.tr;
      for (const p of at) tr.removeMark(p, p + 1, type);
      return tr;
    },
  });
}

/* ---- the controls' one command (the selection bar's Spacing menu and the Kerning popover's "Selected text") ----

   setTracking sets a step on the selected words, or clears it (null), through the editor's own transaction (never
   a rewrite of the chapter's text): it reaches Yjs like any other edit, and the guard above sees it. It is refused, with the reason, when:
   - "suggest": the desk is in Suggest mode. Spacing is a change of form, which Suggest mode never records (its own
     rule: the toast `next.rev.suggestKeepsWords`), so it is not set at all rather than set unrecorded;
   - "text": some selected block could not say the span back (a brace, a line break where the page does not join
     lines, a place canApplyMark refuses), the same proof Bold and Italic use. Nothing changes. */

export type TrackingInfo = {
  /** Words are selected (a caret is not). */
  selected: boolean;
  /** The step every selected character carries, or null (some carry none, or two differ). */
  step: TrackingStep | null;
  /** Some selected character is spaced (so Clear has something to clear). */
  any: boolean;
};

const NONE: TrackingInfo = { selected: false, step: null, any: false };

export function trackingInfo(state: EditorState): TrackingInfo {
  const type = state.schema.marks.tracking;
  const { from, to, empty } = state.selection;
  if (!type || empty || to <= from || !state.doc.textBetween(from, to, ' ').trim()) return NONE;
  let step: string | null | undefined;
  let any = false;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    if (pos + node.nodeSize <= from || pos >= to) return false;
    const m = type.isInSet(node.marks);
    const s = m ? String(m.attrs.step) : null;
    if (m) any = true;
    step = step === undefined ? s : step === s ? step : null;
    return false;
  });
  const known = typeof step === 'string' && (TRACKING_STEPS as readonly string[]).includes(step) ? (step as TrackingStep) : null;
  return { selected: true, step: known, any };
}

/** Whether every textblock the selection touches can carry `step` over its selected words and say it back. */
function canTrack(state: EditorState, step: TrackingStep): boolean {
  const type = state.schema.marks.tracking!;
  const mark = markToBook(type.create({ step }));
  const { from, to } = state.selection;
  let any = false;
  let ok = true;
  state.doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (!ok || !node.isTextblock) return ok;
    const a = Math.max(from, pos + 1) - (pos + 1);
    const b = Math.min(to, pos + 1 + node.content.size) - (pos + 1);
    if (b <= a) return false;
    any = true;
    // a quote line or list item reads back with its whole block, as for Bold and Italic
    const line = parent && LINE_BLOCKS.has(parent.type.name) ? { parent: toBook(parent), index } : undefined;
    if (!node.type.allowsMarkType(type) || !canApplyMark(toBook(node), a, b, mark, line)) ok = false;
    return false;
  });
  return any && ok;
}

export type TrackingRefusal = 'suggest' | 'text';

/** Set `step` on the selected words (null: clear it); false when nothing was set (see above for the refusals). */
export function setTracking(editor: Editor, step: TrackingStep | null, onRefuse: (why: TrackingRefusal) => void): boolean {
  if (editor.isDestroyed) return false;
  const { state, view } = editor;
  const type = state.schema.marks.tracking;
  const info = trackingInfo(state);
  if (!type || !info.selected) return false;
  if (getEditorialUi().mode === 'suggest') {
    onRefuse('suggest');
    return false;
  }
  const { from, to } = state.selection;
  if (step === null) {
    if (!info.any) return false;
    view.dispatch(state.tr.removeMark(from, to, type));
    return true;
  }
  if (info.step === step) return true;
  if (!canTrack(state, step)) {
    onRefuse('text');
    return false;
  }
  view.dispatch(state.tr.removeMark(from, to, type).addMark(from, to, type.create({ step })));
  return true;
}
