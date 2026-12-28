import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { acceptSuggestions } from '../src/revision/accept';
import { rejectSectionRevision, rejectSectionRevisions } from '../src/revision/model';
import { cleanupChapters, key, mountChapter, posOf, tick, type, type Chapter } from './suggest-harness';
import { stubLayout } from './caret-pair';

/* BEUK:suggest — Accept, Reject and their Undo (design: "Accept", "Reject"), and two tabs at once ("Concurrency").
   Accept is one real transaction in the editor's undo: Ctrl+Z puts the words back and the suggestions with them, and
   Ctrl+Shift+Z takes both again; Accept all is one such step. Reject and Reject all hand back a restore for the
   toast's Undo. Two Y.Docs that edit the same chapter keep both writers' suggestions; a remote edit near a suggestion
   leaves it where it is; one that removes its words detaches it (never applied blind). */

beforeAll(stubLayout);
afterEach(cleanupChapters);

const TEXT = 'Alpha **bold words** omega and more.\n\nSecond para with words.\n\nThird para ends.';
const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));

async function suggestAt(c: Chapter, word: string, k: number, s: string): Promise<void> {
  sel(c.ed, posOf(c.ed, word, k));
  await type(c.ed, s);
}

describe('Accept and Accept all are one undoable step, words and suggestions together', () => {
  it('Accept, then Ctrl+Z, then Ctrl+Shift+Z', async () => {
    const c = mountChapter(TEXT);
    c.setMode('suggest');
    const before = c.text();
    await suggestAt(c, 'omega', 0, 'new ');
    expect(c.revisions()).toHaveLength(1);
    expect(acceptSuggestions(c.ed, c.spine, c.sec, null)).toEqual({ accepted: 1, detached: 0 });
    const after = c.text();
    expect(after).toBe(before.replace('omega', 'new omega'));
    expect(c.revisions()).toHaveLength(0);
    // in Suggest mode Ctrl+Z is let through for this step (it is the revision's own), and it undoes both
    await key(c.ed, 'z', { ctrl: true });
    expect(c.text()).toBe(before);
    expect(c.revisions().map((r) => r.proposed)).toEqual(['new ']);
    await key(c.ed, 'z', { ctrl: true, shift: true });
    expect(c.text()).toBe(after);
    expect(c.revisions()).toHaveLength(0);
  });

  it('Accept all of three suggestions is one step: one Ctrl+Z puts every word and every suggestion back', async () => {
    const c = mountChapter(TEXT);
    c.setMode('suggest');
    const before = c.text();
    await suggestAt(c, 'omega', 0, 'A');
    await suggestAt(c, 'Second', 0, 'B');
    await suggestAt(c, 'Third', 0, 'C');
    expect(c.revisions()).toHaveLength(3);
    expect(acceptSuggestions(c.ed, c.spine, c.sec, null)).toEqual({ accepted: 3, detached: 0 });
    expect(c.text()).toBe(before.replace('omega', 'Aomega').replace('Second', 'BSecond').replace('Third', 'CThird'));
    await key(c.ed, 'z', { ctrl: true });
    expect(c.text()).toBe(before);
    expect(c.revisions()).toHaveLength(3);
  });

  it('in Suggest mode an undo that is not a revision step is refused, with the word to the writer', async () => {
    const c = mountChapter(TEXT);
    // a Write-mode edit first: it is on the undo stack
    sel(c.ed, posOf(c.ed, 'omega', 0));
    await type(c.ed, 'w');
    const written = c.text();
    c.setMode('suggest');
    const n = c.refusals;
    await key(c.ed, 'z', { ctrl: true });
    expect(c.text()).toBe(written);
    expect(c.refusals).toBe(n + 1);
  });
});

describe('Reject and Reject all hand back their Undo', () => {
  it('Reject one: gone, and its restore puts it back as it was', async () => {
    const c = mountChapter(TEXT);
    c.setMode('suggest');
    await suggestAt(c, 'omega', 0, 'A');
    await suggestAt(c, 'Third', 0, 'C');
    const raw = c.raw();
    const restore = rejectSectionRevision(c.spine, c.sec, String(raw[0]!.id));
    expect(restore).toBeTruthy();
    expect(c.revisions()).toHaveLength(1);
    expect(restore!()).toBe(true);
    expect(c.raw()).toEqual(raw);
  });

  it('Reject all: every one gone, the words untouched; its restore puts every one back', async () => {
    const c = mountChapter(TEXT);
    c.setMode('suggest');
    const before = c.text();
    await suggestAt(c, 'omega', 0, 'A');
    await suggestAt(c, 'Third', 0, 'C');
    const raw = c.raw();
    const r = rejectSectionRevisions(c.spine, c.sec);
    expect(r.n).toBe(2);
    expect(c.revisions()).toHaveLength(0);
    expect(c.text()).toBe(before);
    expect(r.restore()).toBe(true);
    expect(c.raw()).toEqual(raw);
  });
});

/** Two tabs on one chapter: their body docs and spines exchange updates (or hold them while "offline"). */
function twoTabs(text: string) {
  const a = mountChapter(text, { author: 'dev_a' });
  const bodyB = new Y.Doc();
  Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(a.body));
  const spineB = new Y.Doc();
  Y.applyUpdate(spineB, Y.encodeStateAsUpdate(a.spine));
  const keyA = [...a.spine.getMap('sections').keys()][0]!;
  const secB = spineB.getMap('sections').get(keyA) as Y.Map<unknown>;
  const b = mountChapter(text, { author: 'dev_b', body: bodyB, spine: spineB, sec: secB });
  let online = true;
  const held: [Y.Doc, Uint8Array][] = [];
  const link = (x: Y.Doc, y: Y.Doc) =>
    x.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      if (online) Y.applyUpdate(y, u, 'remote');
      else held.push([y, u]);
    });
  link(a.body, bodyB);
  link(bodyB, a.body);
  link(a.spine, spineB);
  link(spineB, a.spine);
  return {
    a,
    b,
    offline: () => void (online = false),
    online: () => {
      online = true;
      for (const [d, u] of held.splice(0)) Y.applyUpdate(d, u, 'remote');
    },
  };
}

describe('two tabs at once', () => {
  it('add / add: both writers keep their suggestion, each with its author', async () => {
    const t = twoTabs(TEXT);
    t.a.setMode('suggest');
    t.b.setMode('suggest');
    t.offline();
    await suggestAt(t.a, 'omega', 0, 'A');
    await suggestAt(t.b, 'Third', 0, 'B');
    t.online();
    await tick();
    for (const c of [t.a, t.b]) expect(c.revisions().map((r) => `${r.author}:${r.proposed}`).sort()).toEqual(['dev_a:A', 'dev_b:B']);
  });

  it('a remote edit before the suggestion leaves it where it is: Accept gives the right words', async () => {
    const t = twoTabs(TEXT);
    t.a.setMode('suggest');
    sel(t.a.ed, posOf(t.a.ed, 'omega', 0), posOf(t.a.ed, 'omega', 5));
    await type(t.a.ed, 'X');
    expect(t.a.revisions()[0]).toMatchObject({ kind: 'replace', original: 'omega', proposed: 'X' });
    // B, in Write mode, adds words earlier in the same paragraph
    sel(t.b.ed, posOf(t.b.ed, 'Alpha', 5));
    await type(t.b.ed, ' early');
    await tick();
    expect(t.a.text()).toContain('Alpha early **bold words** omega');
    // anchors ride with the text (Task 4): B's edit leaves the suggestion's anchors on its own words (B's ride writes
    // nothing for words its edit did not touch), so A accepts at once, through its anchors and its own words; no
    // context to wait for (re-check 8's pending rule is replaced by the anchors)
    expect(acceptSuggestions(t.a.ed, t.a.spine, t.a.sec, null)).toEqual({ accepted: 1, detached: 0 });
    expect(t.a.text()).toContain('Alpha early **bold words** X and more.');
    await tick();
    expect(t.b.text()).toBe(t.a.text());
  });

  it('a remote edit that removes the suggested words detaches it: Accept applies nothing', async () => {
    const t = twoTabs(TEXT);
    t.a.setMode('suggest');
    sel(t.a.ed, posOf(t.a.ed, 'omega', 0), posOf(t.a.ed, 'omega', 5));
    await type(t.a.ed, 'X');
    // B deletes the very words A suggested replacing
    sel(t.b.ed, posOf(t.b.ed, 'omega', 0), posOf(t.b.ed, 'omega', 6));
    await key(t.b.ed, 'Backspace');
    await tick();
    const now = t.a.text();
    expect(now).not.toContain('omega');
    expect(acceptSuggestions(t.a.ed, t.a.spine, t.a.sec, null)).toEqual({ accepted: 0, detached: 1 });
    expect(t.a.text()).toBe(now);
    expect(t.a.revisions()).toHaveLength(1);
  });

  it('Accept on one tab while the other Rejects the same suggestion offline: the words are accepted once, the suggestion is gone on both', async () => {
    const t = twoTabs(TEXT);
    t.a.setMode('suggest');
    t.b.setMode('suggest');
    await suggestAt(t.a, 'omega', 0, 'A');
    await tick();
    expect(t.b.revisions()).toHaveLength(1);
    const id = t.b.revisions()[0]!.id;
    t.offline();
    acceptSuggestions(t.a.ed, t.a.spine, t.a.sec, null);
    rejectSectionRevision(t.b.spine, t.b.sec, id);
    t.online();
    await tick();
    for (const c of [t.a, t.b]) {
      expect(c.text()).toBe(TEXT.replace('omega', 'Aomega'));
      expect(c.revisions()).toHaveLength(0);
    }
  });
});

/* Property run seed 2515359937, case 293: Write mode stored "… left. ngcj", Accept "… left. ngcj ". The last
   paragraph's trailing space is kept in its `post` once the normaliser has tidied it (the property's Write side tidies
   it before the join: its text() flushes). A join (Backspace at the paragraph's start) kept the first paragraph's
   attrs and dropped the joined one's `post`, so Write mode lost the space; in Suggest mode the space was not in the
   document yet at the join, and Accept kept it. The join now carries the last block's `post` to the block that ends
   the chapter after it, in Write mode and so before Accept alike. */
describe("the chapter's trailing whitespace survives a join (property seed 2515359937, case 293)", () => {
  const T = 'Was a **old**.\n\nGrey we smiled was the **light** a left.';
  const JOINED = 'Was a **old**.Grey we smiled was the **light** acou left. ngcj ';

  it('Write mode: a join keeps the last paragraph\'s trailing space after the normaliser tidied it', async () => {
    const w = mountChapter(T);
    sel(w.ed, 49);
    await type(w.ed, ' ngcj ');
    expect(w.text()).toBe(T + ' ngcj '); // tidied: the space is the paragraph's post now
    sel(w.ed, 13);
    await key(w.ed, 'Backspace');
    await tick();
    expect(w.text()).toBe('Was a **old**.Grey we smiled was the **light** a left. ngcj ');
  });

  it('the case itself: Accept after the join gives what Write mode gives', async () => {
    const w = mountChapter(T);
    sel(w.ed, 49);
    await type(w.ed, ' ngcj  ');
    sel(w.ed, 43);
    await type(w.ed, 'cou');
    sel(w.ed, 59); // the end of " ngcj  ", moved on by "cou"
    await key(w.ed, 'Backspace');
    await tick();
    expect(w.text()).toBe(T.replace(' a left.', ' acou left. ngcj '));
    sel(w.ed, 13);
    await key(w.ed, 'Backspace');
    await tick();
    await tick();
    const want = w.text();
    expect(want).toBe(JOINED);

    const s = mountChapter(T);
    s.setMode('suggest');
    sel(s.ed, 49);
    await type(s.ed, ' ngcj  ');
    sel(s.ed, 43);
    await type(s.ed, 'cou');
    sel(s.ed, 49); // the words do not move in Suggest mode
    await key(s.ed, 'Backspace');
    await tick();
    expect(s.text()).toBe(T);
    s.setMode('write');
    sel(s.ed, 13);
    await key(s.ed, 'Backspace');
    await tick();
    await tick();
    expect(acceptSuggestions(s.ed, s.spine, s.sec, null)).toEqual({ accepted: 2, detached: 0 });
    await tick();
    expect(s.text()).toBe(want);
    expect(s.ed.state.doc.toJSON()).toEqual(w.ed.state.doc.toJSON());
  });
});

/* Property run seed 2270357872, case 42 (CI on main, 2026-12-28), and what is beside it: the spaces at a paragraph
   break are the second paragraph's `pre` once the normaliser has tidied them, and a join dropped them in Write mode.
   Each edit here is made in both modes, tidied, and then the paragraphs are joined. */
describe('the spaces at a paragraph break survive a join (property seed 2270357872, case 42)', () => {
  const T = 'Dog smiled boat.\n\nA salt smiled.\n\nEnd.';
  const B = 'Dog smiled boat.'.length + 3; // the second paragraph's first position
  const join = async (c: ReturnType<typeof mountChapter>, p: number) => {
    sel(c.ed, p);
    await key(c.ed, 'Backspace');
    await tick();
    await tick();
  };
  it('a first word deleted (the case itself), and a space typed at the end of the paragraph before', async () => {
    const edits: [string, (c: ReturnType<typeof mountChapter>) => Promise<void>, string][] = [
      ['A deleted', async (c) => (sel(c.ed, B + 1), key(c.ed, 'Backspace')), 'Dog smiled boat. salt smiled.\n\nEnd.'],
      ['a space typed', async (c) => (sel(c.ed, B - 2), type(c.ed, ' x ')), 'Dog smiled boat. x A salt smiled.\n\nEnd.'],
    ];
    for (const [name, edit, want] of edits) {
      const w = mountChapter(T);
      await edit(w);
      w.text(); // tidied: the space is in `pre` now
      await join(w, w.ed.state.doc.child(0).nodeSize + 1);
      expect(w.text(), `${name}: Write mode`).toBe(want);

      const s = mountChapter(T);
      s.setMode('suggest');
      await edit(s);
      expect(s.text(), name).toBe(T);
      s.setMode('write');
      await join(s, B);
      expect(acceptSuggestions(s.ed, s.spine, s.sec, null), name).toEqual({ accepted: 1, detached: 0 });
      await tick();
      expect(s.text(), `${name}: Accept`).toBe(want);
      expect(s.ed.state.doc.toJSON(), name).toEqual(w.ed.state.doc.toJSON());
    }
  });

  it('the join itself suggested, beside words typed at the end of the paragraph before: Accept all keeps the spaces', async () => {
    const text = 'Dog smiled boat.\n\n  Salt smiled.\n\nEnd.';
    const run = async (c: ReturnType<typeof mountChapter>, moved: number) => {
      sel(c.ed, 5);
      await type(c.ed, 'x');
      await join(c, B + moved);
    };
    const w = mountChapter(text);
    await run(w, 1);
    expect(w.text()).toBe('Dog xsmiled boat.  Salt smiled.\n\nEnd.');
    const s = mountChapter(text);
    s.setMode('suggest');
    await run(s, 0);
    expect(s.text()).toBe(text);
    expect(acceptSuggestions(s.ed, s.spine, s.sec, null)).toEqual({ accepted: 2, detached: 0 });
    await tick();
    expect(s.text()).toBe(w.text());
    expect(s.ed.state.doc.toJSON()).toEqual(w.ed.state.doc.toJSON());
  });
});
