import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Mapping, dropPoint, type Step, type StepMap } from '@tiptap/pm/transform';
import { tick } from './suggest-harness';

/* The step writer's test harness (plan 2026-12-11 fork-binding-text-steps, Task 1; used by Tasks 2–5). It answers one
   question about an edit: did every character that survived it keep its own Yjs item, on its own place? A character's
   identity is its item id ("client:clock"); its own place after the edit is where ProseMirror's mapping puts it. An id
   found anywhere else is a misplacement (the y-tiptap diff writer's hole: an item left under other, identical words). */

/** PM position of a character (the position just before it) → its Yjs item id, "client:clock". */
export type CharIds = Map<number, string>;

/** Every character of every textblock with its Yjs item id. PM blocks and the Y tree are walked in parallel, child by
 *  child (y-prosemirror keeps the same child indices). In a textblock, its Y element's children are walked in order: an
 *  XmlText's non-deleted items (only a ContentString's characters carry an id here; another countable item only moves
 *  the offset), an XmlElement child (an inline node) one position. A character Yjs and ProseMirror disagree on throws:
 *  the harness never reports on a pair it could not line up. */
export function charIds(doc: PMNode, frag: Y.XmlFragment): CharIds {
  const out: CharIds = new Map();
  const block = (node: PMNode, y: Y.XmlElement | Y.XmlFragment, contentStart: number) => {
    if (node.isTextblock) {
      let off = 0;
      for (let i = 0; i < y.length; i++) {
        const yc = y.get(i);
        if (yc instanceof Y.XmlText) {
          for (let it = (yc as unknown as { _start: Y.Item | null })._start; it; it = it.right) {
            if (it.deleted || !it.countable) continue;
            if (it.content instanceof Y.ContentString) {
              const str = (it.content as unknown as { str: string }).str;
              for (let k = 0; k < str.length; k++) {
                const p = contentStart + off + k;
                const pm = node.textBetween(off + k, off + k + 1, undefined, '￼');
                if (pm !== str[k]) throw new Error(`charIds: at ${p} ProseMirror has ${JSON.stringify(pm)}, Yjs ${JSON.stringify(str[k])}`);
                out.set(p, `${it.id.client}:${it.id.clock + k}`);
              }
            }
            off += it.length;
          }
        } else {
          off += 1;
        }
      }
      if (off !== node.content.size) throw new Error(`charIds: a textblock of ${node.content.size} in ProseMirror, ${off} in Yjs`);
      return;
    }
    let pos = contentStart;
    node.forEach((child, _o, i) => {
      const yc = y.get(i);
      if (!(yc instanceof Y.XmlElement)) throw new Error(`charIds: block ${i} at ${pos} has no Y element`);
      block(child, yc, pos + 1);
      pos += child.nodeSize;
    });
  };
  block(doc, frag, 0);
  return out;
}

/** `deleted`: old characters the mapping deletes whose id is gone, as it should be. Every old character is counted
 *  once: kept + lost + deleted + misplaced.length = the characters before the edit. */
export type Identity = { kept: number; lost: number; deleted: number; fresh: number; misplaced: string[] };

/** For each old character at `p`: mapped with `mapResult(p, 1)`. Not deleted: its own place is `.pos`; its id there is
 *  `kept`, elsewhere `misplaced`, nowhere `lost`. Deleted: its id found anywhere is `misplaced`. `fresh`: after
 *  positions whose id is not an old one. A misplaced entry is id-free: `${char}@${foundAt} own ${ownAt | 'deleted'}`. */
export function identityBetween(before: CharIds, after: CharIds, mapping: Mapping, charBefore: (pos: number) => string): Identity {
  const where = new Map<string, number>();
  for (const [p, id] of after) where.set(id, p);
  const old = new Set(before.values());
  const r: Identity = { kept: 0, lost: 0, deleted: 0, fresh: 0, misplaced: [] };
  for (const p of [...before.keys()].sort((a, b) => a - b)) {
    const id = before.get(p)!;
    const m = mapping.mapResult(p, 1);
    const found = where.get(id);
    if (!m.deletedAfter) {
      if (after.get(m.pos) === id) r.kept++;
      else if (found !== undefined) r.misplaced.push(`${charBefore(p)}@${found} own ${m.pos}`);
      else r.lost++;
    } else if (found !== undefined) {
      r.misplaced.push(`${charBefore(p)}@${found} own deleted`);
    } else {
      r.deleted++;
    }
  }
  for (const id of after.values()) if (!old.has(id)) r.fresh++;
  return r;
}

export type Kind = 'text' | 'structural';

/** y-tiptap 3.0.10's isTextReplacement (src/lib/utils/positions/migrations/mapPositionMigration.ts:9-22), transcribed:
 *  the tests' own oracle of which path upstream sends a step down. `doc`: the document the step applies to. */
export function ytiptapKind(step: Step, doc: PMNode): Kind {
  const json = step.toJSON() as { stepType: string; from: number; to: number; slice?: { content: { type: string }[]; openStart?: number; openEnd?: number } };
  const slice = json.slice ?? { content: [] };
  if (json.stepType !== 'replace' || (slice.openStart ?? 0) > 0 || (slice.openEnd ?? 0) > 0) return 'structural';
  const from = doc.resolve(json.from);
  const to = doc.resolve(json.to);
  const textOnly = slice.content.every((node) => node.type === 'text');
  return textOnly && from.parent.isTextblock && from.sameParent(to) ? 'text' : 'structural';
}

type Tracked = { maps: readonly StepMap[]; groups: readonly (readonly Kind[])[]; fresh: boolean };
let tracks = 0;

/** From now on, every docChanged transaction's step maps (one Mapping over all of them) and its steps' kinds, grouped
 *  by dispatch: a transaction without the `appendedTransaction` meta opens a new group (its own steps and those of the
 *  transactions appended to it, in order); a dispatch that changes nothing makes no group. */
export function trackSteps(ed: Editor): { mapping: () => Mapping; dispatches: () => Kind[][]; stop: () => void } {
  const key = new PluginKey<Tracked>(`stepWriterTrack${tracks++}`);
  ed.registerPlugin(
    new Plugin<Tracked>({
      key,
      state: {
        init: () => ({ maps: [], groups: [], fresh: true }),
        apply: (tr, v) => {
          const fresh = v.fresh || !tr.getMeta('appendedTransaction');
          if (!tr.docChanged) return fresh === v.fresh ? v : { ...v, fresh };
          const kinds = tr.steps.map((s, i) => ytiptapKind(s, tr.docs[i]!));
          const groups = fresh ? [...v.groups, kinds] : [...v.groups.slice(0, -1), [...v.groups[v.groups.length - 1]!, ...kinds]];
          return { maps: [...v.maps, ...tr.mapping.maps], groups, fresh: false };
        },
      },
    }),
  );
  const read = () => {
    const s = key.getState(ed.state);
    if (!s) throw new Error('trackSteps: the plugin is not on the editor (stopped?)');
    return s;
  };
  // Registering a plugin makes ProseMirror rebuild every plugin view, and y-tiptap's sync view re-renders the whole
  // document from Yjs as it starts again (initView, then _forceRerender: one y-sync transaction replacing 0..end,
  // OBSERVED 2026-12-11), synchronously, inside registerPlugin. That is the harness's own doing, not the edit's: "from
  // now on" starts after it.
  const base = { maps: read().maps.length, groups: read().groups.length };
  return {
    mapping: () => new Mapping(read().maps.slice(base.maps)),
    dispatches: () => read().groups.slice(base.groups).map((g) => [...g]),
    stop: () => {
      if (!ed.isDestroyed) ed.unregisterPlugin(key);
    },
  };
}

/** One edit's identity: the characters' ids before, the edit (and the next turn), the ids after, compared through the
 *  edit's own mapping; with the kinds of every dispatch it made. */
export async function identityOf(ed: Editor, frag: Y.XmlFragment, edit: () => void | Promise<void>): Promise<Identity & { dispatches: Kind[][] }> {
  const docBefore = ed.state.doc;
  const before = charIds(docBefore, frag);
  const t = trackSteps(ed);
  try {
    await edit();
    await tick();
    const after = charIds(ed.state.doc, frag);
    const r = identityBetween(before, after, t.mapping(), (p) => docBefore.textBetween(p, p + 1, undefined, '￼'));
    return { ...r, dispatches: t.dispatches() };
  } finally {
    t.stop();
  }
}

/** vitest's it.fails passes on any error. A probe pinned red with it.fails must pass only on the hole it pins:
 *  `holeOnly(re, fn)` rethrows an error whose message matches `re`; any other error (a precondition that no longer
 *  holds, the harness itself) is logged and swallowed, so the body ends without an error and it.fails reports the test
 *  red ("Expect test to fail"): a probe never passes for a reason other than the bug. */
export async function holeOnly(re: RegExp, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (re.test(msg)) throw e;
    console.error(`holeOnly: not the pinned hole, so not counted as its failure: ${msg}`);
  }
}

/** ProseMirror's own drop of a dragged selection (prosemirror-view input.ts, a move): the selection deleted and the
 *  slice put at the drop point, mapped through the delete, in one transaction. A copy of the anchors file's, so the
 *  probes do not import a test file. `selectDropped`: the selection over the dropped words afterwards, as the real
 *  drop leaves it (input.ts handleDrop: tr.setSelection(selectionBetween($pos, end))); the copy, like the anchors
 *  file's, leaves the caret where the dragged words were. */
export function dragDrop(ed: Editor, a: number, b: number, dropAt: number, o: { selectDropped?: boolean } = {}): void {
  const d = ed.state.doc;
  const slice = d.slice(a, b);
  const insertPos = dropPoint(d, dropAt, slice) ?? dropAt;
  const tr = ed.state.tr;
  tr.setSelection(TextSelection.create(d, a, b));
  tr.deleteSelection();
  const pos = tr.mapping.map(insertPos);
  const isNode = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1;
  if (isNode) tr.replaceRangeWith(pos, pos, slice.content.firstChild!);
  else tr.replaceRange(pos, pos, slice);
  if (o.selectDropped) {
    let end = tr.mapping.map(insertPos);
    tr.mapping.maps[tr.mapping.maps.length - 1]!.forEach((_f, _t, _nf, newTo) => (end = newTo));
    tr.setSelection(TextSelection.between(tr.doc.resolve(pos), tr.doc.resolve(end)));
  }
  ed.view.dispatch(tr);
}
