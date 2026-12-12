import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanupChapters, mountChapter, posOf, tick } from './suggest-harness';
import { stubLayout } from './caret-pair';
import { dragDrop, holeOnly, identityOf } from './step-writer-harness';

/* Step writer, phase 0 (plan 2026-12-11 fork-binding-text-steps, Task 1): the hole, made visible before anything is
   built. y-tiptap 3.0.10 writes a text-only transaction as a start/end diff of the paragraph, so a character typed or
   kept can end up on an item that stood under other, identical words. Each probe edits one chapter and compares every
   character's Yjs item id before and after, through the edit's own mapping (step-writer-harness.ts). The property: a
   character that survives keeps its own item on its own place; a loss is allowed, a misplacement never. */

beforeAll(stubLayout);
afterEach(cleanupChapters);

describe('step-writer probes: identity through an edit', () => {
  // red until Task 4 (step writer): y-tiptap's diff path writes the typed "said. " after the old one (observed 2026-12-11:
  // s@3 own 9, a@4 own 10, i@5 own 11, d@6 own 12, .@7 own 13, " "@8 own 14)
  it.fails('probe.typed-duplicate: "said. " typed just before "said." in "C said. D" (y-tiptap\'s diff path: red until Task 4 (step writer))', async () => {
    await holeOnly(/own (\d+|deleted)'.*to deeply equal \[\]/s, async () => {
      const c = mountChapter('C said. D');
      await tick();
      const at = posOf(c.ed, 'said');
      const r = await identityOf(c.ed, c.frag, () => c.ed.view.dispatch(c.ed.state.tr.insertText('said. ', at)));
      expect(c.ed.state.doc.textContent).toBe('C said. said. D');
      expect(r.dispatches).toEqual([['text']]);
      expect(r.misplaced).toEqual([]); // the property
    });
  });

  // Phase 0 run (2026-12-11): the LEAD did not reproduce as a misplacement for this input; the mixed dispatch lost
  // identity instead (kept 6, lost 22: every character after the "{" got a fresh item), which the property allows
  it('probe.mixed-tracking: "{" typed inside spaced words: the guard appends a removeMark in the same dispatch', async () => {
    const c = mountChapter('She {trk:wide|said it} and she said it.');
    await tick();
    const r = await identityOf(c.ed, c.frag, () => c.ed.view.dispatch(c.ed.state.tr.insertText('{', posOf(c.ed, 'said', 2))));
    expect(r.dispatches.some((g) => g.includes('text') && g.includes('structural')), 'a mixed dispatch').toBe(true);
    expect(r.misplaced).toEqual([]); // a loss is allowed here, a misplacement never
  });

  // Phase 0 run (2026-12-11): the LEAD did not reproduce as a misplacement for this input; both paragraphs came out
  // with fresh items (kept 0, lost 48), which the property allows but which leaves nothing kept to misplace
  it('probe.mixed-normalise: the A line dragged into the next paragraph; the normaliser rewrites the one it left in the same dispatch', async () => {
    const P1 = 'A: "Go home now," she said. B: "Stay here," she said.';
    const P2 = 'C: "Wait," she said. D: "Go home now," she said.';
    const c = mountChapter([P1, P2].join('\n\n'));
    await tick();
    const s = 1,
      aEnd = s + 'A: "Go home now," she said.'.length;
    const p2 = c.ed.state.doc.child(0).nodeSize + 1;
    // the drop selects the dropped words, as ProseMirror's does: the caret leaves the A line's paragraph in the drop's
    // own transaction, so the normaliser (which holds the block the caret is in) rewrites it in the same dispatch
    const r = await identityOf(c.ed, c.frag, () => dragDrop(c.ed, s, aEnd, p2, { selectDropped: true }));
    expect(c.ed.state.doc.child(0).attrs.pre, 'the normaliser moved the leading space').toBeTruthy();
    expect(r.dispatches.some((g) => g.includes('text') && g.includes('structural')), 'a mixed dispatch').toBe(true);
    expect(r.misplaced).toEqual([]);
  });
});
