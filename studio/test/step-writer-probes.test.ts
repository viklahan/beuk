import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanupChapters, mountChapter, posOf, tick } from './suggest-harness';
import { stubLayout } from './caret-pair';
import { dragDrop, holeOnly, identityOf } from './step-writer-harness';
import { setStepWriterForTests } from '../src/editor/stepWriter';

/* Step writer, phase 0 (plan 2026-12-11 fork-binding-text-steps, Task 1): the hole, made visible before anything is
   built. y-tiptap 3.0.10 writes a text-only transaction as a start/end diff of the paragraph, so a character typed or
   kept can end up on an item that stood under other, identical words. Each probe edits one chapter and compares every
   character's Yjs item id before and after, through the edit's own mapping (step-writer-harness.ts). The property: a
   character that survives keeps its own item on its own place; a loss is allowed, a misplacement never. */

beforeAll(stubLayout);
afterEach(cleanupChapters);

describe('step-writer probes: identity through an edit', () => {
  const typedDuplicate = async () => {
    const c = mountChapter('C said. D');
    await tick();
    const at = posOf(c.ed, 'said');
    const r = await identityOf(c.ed, c.frag, () => c.ed.view.dispatch(c.ed.state.tr.insertText('said. ', at)));
    expect(c.ed.state.doc.textContent).toBe('C said. said. D');
    expect(r.dispatches).toEqual([['text']]);
    return r;
  };

  // y-tiptap's diff path (the step writer off, whatever the default): it writes the typed "said. " after the old one
  // (observed 2026-12-11: s@3 own 9, a@4 own 10, i@5 own 11, d@6 own 12, .@7 own 13, " "@8 own 14)
  it.fails('probe.typed-duplicate: "said. " typed just before "said." in "C said. D" (y-tiptap\'s diff path, the step writer off)', async () => {
    // the flag set inside holeOnly: an error there is not the hole, so it turns the pin red
    await holeOnly(/own (\d+|deleted)'.*to deeply equal \[\]/s, async () => {
      const was = setStepWriterForTests(false);
      try {
        const r = await typedDuplicate();
        expect(r.misplaced).toEqual([]); // the property
      } finally {
        setStepWriterForTests(was);
      }
    });
  });

  it('probe.typed-duplicate, step writer on: every old character keeps its own item on its own place', async () => {
    const was = setStepWriterForTests(true);
    try {
      const r = await typedDuplicate();
      expect(r.misplaced).toEqual([]); // the property
      expect(r.lost).toBe(0);
    } finally {
      setStepWriterForTests(was);
    }
  });

  // Phase 0 run (2026-12-11): the LEAD did not reproduce as a misplacement for this input; the mixed dispatch lost
  // identity instead (every character after the "{" got a fresh item), which the property allows. The accounting is
  // pinned as observed, so a change either way (more kept, or a misplacement) is seen.
  it('probe.mixed-tracking: "{" typed inside spaced words: the guard appends a removeMark in the same dispatch', async () => {
    const c = mountChapter('She {trk:wide|said it} and she said it.');
    await tick();
    const total = c.ed.state.doc.textContent.length;
    const r = await identityOf(c.ed, c.frag, () => c.ed.view.dispatch(c.ed.state.tr.insertText('{', posOf(c.ed, 'said', 2))));
    expect(r.dispatches.some((g) => g.includes('text') && g.includes('structural')), 'a mixed dispatch').toBe(true);
    expect(r.kept + r.lost + r.deleted + r.misplaced.length, 'every old character counted once').toBe(total);
    expect(r.misplaced).toEqual([]); // a loss is allowed here, a misplacement never
    expect({ total, kept: r.kept, lost: r.lost, deleted: r.deleted, fresh: r.fresh }, 'as observed 2026-12-11').toEqual({ total: 28, kept: 6, lost: 22, deleted: 0, fresh: 23 });
  });

  // A precondition-and-accounting probe, not evidence against misplacement: in this input every character is lost or
  // deleted (nothing is kept), so `misplaced == []` says little. What it establishes: the drop and the normaliser's
  // rewrite of the paragraph it left come in one mixed dispatch, and the identity accounting as observed 2026-12-11
  // (the LEAD did not reproduce as a misplacement here).
  it('probe.mixed-normalise (precondition and accounting): the A line dragged into the next paragraph; the normaliser rewrites the one it left in the same dispatch', async () => {
    const P1 = 'A: "Go home now," she said. B: "Stay here," she said.';
    const P2 = 'C: "Wait," she said. D: "Go home now," she said.';
    const c = mountChapter([P1, P2].join('\n\n'));
    await tick();
    const s = 1,
      aEnd = s + 'A: "Go home now," she said.'.length;
    const p2 = c.ed.state.doc.child(0).nodeSize + 1;
    const total = c.ed.state.doc.textContent.length;
    // the drop selects the dropped words, as ProseMirror's does: the caret leaves the A line's paragraph in the drop's
    // own transaction, so the normaliser (which holds the block the caret is in) rewrites it in the same dispatch
    const r = await identityOf(c.ed, c.frag, () => dragDrop(c.ed, s, aEnd, p2, { selectDropped: true }));
    expect(c.ed.state.doc.child(0).attrs.pre, 'the normaliser moved the leading space').toBeTruthy();
    expect(r.dispatches.some((g) => g.includes('text') && g.includes('structural')), 'a mixed dispatch').toBe(true);
    expect(r.kept + r.lost + r.deleted + r.misplaced.length, 'every old character counted once').toBe(total);
    expect(r.misplaced).toEqual([]);
    expect({ total, kept: r.kept, lost: r.lost, deleted: r.deleted, fresh: r.fresh }, 'as observed 2026-12-11').toEqual({ total: 101, kept: 0, lost: 48, deleted: 53, fresh: 100 });
  });
});
