import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { ySyncPluginKey } from '@tiptap/y-tiptap';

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
