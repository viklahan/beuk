import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { cleanupChapters, mountChapter, posOf, tick, type } from './suggest-harness';
import { stubLayout } from './caret-pair';
import { acceptSuggestions } from '../src/revision/accept';
import { applyTextEdit, editorText } from '../src/editor/insert';

/* BEUK:suggest, review fix pass C2 (2026-12-11): an input method's composition in Suggest mode, when it ends, takes
   back only this writer's own composing — never what another tab or device wrote meanwhile — and records only the
   composed words. Two Y.Docs, exchanging updates as two tabs do; the composition is driven as ProseMirror sees one
   (view.composing, the "composition" meta, compositionend). */

beforeAll(stubLayout);
afterEach(cleanupChapters);

const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
function twoTabs(text: string) {
  const a = mountChapter(text, { author: 'dev_a' });
  const bodyB = new Y.Doc();
  Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(a.body));
  const spineB = new Y.Doc();
  Y.applyUpdate(spineB, Y.encodeStateAsUpdate(a.spine));
  const k = [...a.spine.getMap('sections').keys()][0]!;
  const b = mountChapter(text, { author: 'dev_b', body: bodyB, spine: spineB, sec: spineB.getMap('sections').get(k) as Y.Map<unknown> });
  const link = (x: Y.Doc, y: Y.Doc) =>
    x.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') Y.applyUpdate(y, u, 'remote');
    });
  link(a.body, bodyB);
  link(bodyB, a.body);
  link(a.spine, spineB);
  link(spineB, a.spine);
  return { a, b };
}
type ViewIn = { input: { composing: boolean }; dom: HTMLElement };
const composing = (ed: Editor) => ed.view as unknown as ViewIn;
function startComposing(ed: Editor): void {
  const v = composing(ed);
  v.dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '', bubbles: true }));
  v.input.composing = true;
}
/** The IME writes `s` at the caret (its interim text). */
const compose = (ed: Editor, s: string) => ed.view.dispatch(ed.state.tr.insertText(s).setMeta('composition', 1));
async function endComposing(ed: Editor, data: string): Promise<void> {
  const v = composing(ed);
  v.input.composing = false;
  v.dom.dispatchEvent(new CompositionEvent('compositionend', { data, bubbles: true }));
  await new Promise((r) => setTimeout(r, 120));
  await tick();
}

const TEXT = 'Alpha omega and more.\n\nSecond para.';

describe('a composition ends: only this writer’s composing is taken back', () => {
  for (const where of ['before', 'after', 'another paragraph'] as const) {
    it(`another tab types ${where} it meanwhile: its words stay on both tabs, and the suggestion is the composed words alone`, async () => {
      const t = twoTabs(TEXT);
      t.a.setMode('suggest');
      sel(t.a.ed, posOf(t.a.ed, 'omega', 0));
      startComposing(t.a.ed);
      compose(t.a.ed, 'ka');
      // the other tab, in Write mode, types while A composes
      if (where === 'before') sel(t.b.ed, posOf(t.b.ed, 'Alpha', 5));
      else if (where === 'after') sel(t.b.ed, posOf(t.b.ed, 'and', 0));
      else sel(t.b.ed, posOf(t.b.ed, 'Second', 0));
      await type(t.b.ed, 'REMOTE ');
      compose(t.a.ed, 'na');
      await endComposing(t.a.ed, 'kana');
      const want =
        where === 'before'
          ? 'AlphaREMOTE  omega and more.\n\nSecond para.'
          : where === 'after'
            ? 'Alpha omega REMOTE and more.\n\nSecond para.'
            : 'Alpha omega and more.\n\nREMOTE Second para.';
      expect(t.a.text()).toBe(want);
      expect(t.b.text()).toBe(want);
      const recs = t.a.revisions();
      expect(recs.map((r) => [r.kind, r.original, r.proposed])).toEqual([['insert', '', 'kana']]);
    });
  }

  it('another tab types inside the composed words: its words stay on both tabs and are in no suggestion', async () => {
    const t = twoTabs(TEXT);
    t.a.setMode('suggest');
    sel(t.a.ed, posOf(t.a.ed, 'omega', 0));
    startComposing(t.a.ed);
    compose(t.a.ed, 'kana');
    sel(t.b.ed, posOf(t.b.ed, 'kana', 2));
    await type(t.b.ed, 'R');
    await endComposing(t.a.ed, 'kana');
    expect(t.a.text()).toBe('Alpha Romega and more.\n\nSecond para.');
    expect(t.b.text()).toBe('Alpha Romega and more.\n\nSecond para.');
    expect(t.a.revisions().every((r) => !r.proposed.includes('R') && !r.original.includes('R'))).toBe(true);
  });

  it('no one else typing: the composed words are one suggestion, the chapter unchanged on both tabs', async () => {
    const t = twoTabs(TEXT);
    t.a.setMode('suggest');
    sel(t.a.ed, posOf(t.a.ed, 'omega', 0));
    startComposing(t.a.ed);
    compose(t.a.ed, 'k');
    t.a.ed.view.dispatch(t.a.ed.state.tr.insertText('か', t.a.ed.state.selection.from - 1, t.a.ed.state.selection.from).setMeta('composition', 1));
    await endComposing(t.a.ed, 'か');
    expect(t.a.text()).toBe(TEXT);
    expect(t.b.text()).toBe(TEXT);
    expect(t.a.revisions().map((r) => [r.kind, r.proposed])).toEqual([['insert', 'か']]);
  });
});

describe('what else happens during a composition stays itself (re-review, the scoped undo)', () => {
  it('an Accept made while composing stays accepted; the composition is recorded alone', async () => {
    const c = mountChapter(TEXT);
    c.setMode('suggest');
    sel(c.ed, posOf(c.ed, 'Second', 0));
    await type(c.ed, 'ACC ');
    sel(c.ed, posOf(c.ed, 'omega', 0));
    startComposing(c.ed);
    compose(c.ed, 'k');
    expect(acceptSuggestions(c.ed, c.spine, c.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await endComposing(c.ed, 'k');
    expect(c.text()).toBe(TEXT.replace('Second', 'ACC Second'));
    expect(c.revisions().map((r) => [r.kind, r.original, r.proposed])).toEqual([['insert', '', 'k']]);
  });

  it("a tool's edit made while composing is recorded as its own suggestion, never written to the words, never folded in", async () => {
    const c = mountChapter(TEXT);
    c.setMode('suggest');
    sel(c.ed, posOf(c.ed, 'omega', 0));
    startComposing(c.ed);
    compose(c.ed, 'k');
    applyTextEdit(c.ed, { text: editorText(c.ed).text.replace('Second', 'SECOND'), start: 0, end: 0 });
    await endComposing(c.ed, 'k');
    expect(c.text()).toBe(TEXT);
    const recs = c.revisions().map((r) => [r.kind, r.original, r.proposed]);
    expect(recs).toContainEqual(['insert', '', 'k']);
    expect(recs).toContainEqual(['replace', 'econd', 'ECOND']); // the edit's own words (the smallest change)
    expect(recs).toHaveLength(2);
    expect(acceptSuggestions(c.ed, c.spine, c.sec, null)).toEqual({ accepted: 2, detached: 0 });
    expect(c.text()).toBe(TEXT.replace('omega', 'komega').replace('Second', 'SECOND'));
  });
});
