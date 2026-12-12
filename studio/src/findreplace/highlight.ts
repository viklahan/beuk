import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/* BEUK:findreplace — the matches drawn on the writing page while the find bar is open: every match softly marked
   (.fr-hit), the current one strongly (.fr-cur). Decorations only: nothing is written into the chapter. The plugin is
   added to the open editor when the bar needs it and removed when the bar closes. */

const KEY = new PluginKey<DecorationSet>('beukFind');

function plugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: KEY,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, old) {
        const set = tr.getMeta(KEY) as DecorationSet | undefined;
        return set ?? old.map(tr.mapping, tr.doc);
      },
    },
    props: { decorations: (s) => KEY.getState(s) },
  });
}

/** Mark `ranges` on the page (`current`: the index of the selected one, or -1). */
export function showMatches(ed: Editor, ranges: readonly { from: number; to: number }[], current: number): void {
  if (ed.isDestroyed) return;
  if (!KEY.getState(ed.state)) ed.registerPlugin(plugin());
  const size = ed.state.doc.content.size;
  const decos = ranges.flatMap((r, i) => (r.from >= 0 && r.to <= size && r.from < r.to ? [Decoration.inline(r.from, r.to, { class: i === current ? 'fr-hit fr-cur' : 'fr-hit' })] : []));
  ed.view.dispatch(ed.state.tr.setMeta(KEY, DecorationSet.create(ed.state.doc, decos)).setMeta('addToHistory', false));
}

/** Take the marks off the page. */
export function clearMatches(ed: Editor): void {
  if (ed.isDestroyed || !KEY.getState(ed.state)) return;
  ed.unregisterPlugin(KEY);
}
