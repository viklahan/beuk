import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ySyncPluginKey, type ProsemirrorBinding } from '@tiptap/y-tiptap';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { BODY_ROOT, fragmentText, isBodyKnown, markBodyKnown, toDoc } from '@book/editor/index.js';
import { createChapterEditor } from '../src/editor/createEditor';
import { applyRemoteUpdate } from '../src/editor/rescueCore';
import type { RescueReport } from '../src/editor/rescueEditor';
import { ANCHORS, anchorMap, deleteAnchors, encodeAnchors, readAnchor, resolveAnchors, writeAnchor, type AnchorEntry } from '../src/revision/anchors';
import { yPlaceOf } from '../src/revision/accept';
import { plainBetween, type YPlace } from '../src/revision/suggest';
import { stubLayout } from './caret-pair';
import { cleanupChapters, mountChapter, posOf, tick } from './suggest-harness';

/* BEUK:suggest, anchors ride with the text (plan 2026-12-11, Task 1): a suggestion's anchors live in its chapter's
   body doc, in the Y.Map `suggest-anchors`. The premises the design stands on, checked end to end here: a write made
   inside the binding's _prosemirrorChanged (y-tiptap 3.0.10: the plugin view's update wraps it in
   doc.transact(…, ySyncPluginKey)) reaches another doc in the SAME update as the text (P1, P2); and the map is
   invisible to the keystroke rescue and to isBodyKnown. */

beforeAll(stubLayout);
afterEach(cleanupChapters);

const TEXT = 'Alpha omega and more.\n\nSecond para.';
const binding = (ed: Editor): ProsemirrorBinding => (ySyncPluginKey.getState(ed.state) as { binding: ProsemirrorBinding }).binding;
const rel = (t: Y.XmlText, index: number, assoc: number) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(t, index, assoc)) as Record<string, unknown>;
/** The first XmlText of the body's first block. */
const firstText = (body: Y.Doc): Y.XmlText => (body.getXmlFragment(BODY_ROOT).get(0) as Y.XmlElement).get(0) as Y.XmlText;
const updatesOf = (d: Y.Doc) => {
  const out: { u: Uint8Array; origin: unknown }[] = [];
  d.on('update', (u: Uint8Array, origin: unknown) => void out.push({ u, origin }));
  return out;
};

describe('anchors.atomic: an anchor written inside the binding’s _prosemirrorChanged travels in the text’s own update', () => {
  it('one letter typed: ONE update on the body doc, and that update alone moves both the text and the anchor in tab B', async () => {
    const a = mountChapter(TEXT);
    await tick();
    // the wrap, inline for now (Task 3 builds the real one): the original writes the text, then, in the same call, an
    // anchor derived from the document is written to the body doc (an unchanged document: the same value, nothing written)
    const b = binding(a.ed) as unknown as { _prosemirrorChanged: (doc: unknown, plan?: unknown) => void };
    const original = b._prosemirrorChanged;
    b._prosemirrorChanged = function (this: unknown, doc: { textContent: string }, plan?: unknown) {
      original.call(this, doc, plan);
      const t = firstText(a.body);
      writeAnchor(a.body, 'x', { from: rel(t, 0, 0), to: rel(t, 5, -1), rev: doc.textContent.length });
    } as never;
    // the caret moves (the plugin view's update runs, the document unchanged): the wrap's first call writes the anchor
    // alone; a second caret move writes nothing
    a.ed.commands.setTextSelection(posOf(a.ed, 'omega', 1));
    const setup = updatesOf(a.body);
    a.ed.commands.setTextSelection(posOf(a.ed, 'omega', 0));
    expect(setup.length).toBe(0);
    const revBefore = a.ed.state.doc.textContent.length;
    expect(readAnchor(a.body, 'x')).toMatchObject({ rev: revBefore });
    // tab B holds all of that
    const bodyB = new Y.Doc();
    Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(a.body));
    const textBefore = fragmentText(bodyB.getXmlFragment(BODY_ROOT));
    expect(readAnchor(bodyB, 'x')).toMatchObject({ rev: revBefore });

    const updates = updatesOf(a.body);
    a.ed.view.dispatch(a.ed.state.tr.insertText('Z'));
    await tick();

    expect(updates.length).toBe(1);
    expect(updates[0].origin).toBe(ySyncPluginKey); // P2: the anchor's write joined the binding's transaction
    Y.applyUpdate(bodyB, updates[0].u, 'remote');
    const textAfter = fragmentText(bodyB.getXmlFragment(BODY_ROOT));
    expect(textAfter).not.toBe(textBefore);
    expect(textAfter).toContain('Alpha Zomega');
    expect(readAnchor(bodyB, 'x')).toMatchObject({ rev: revBefore + 1 });
    expect(readAnchor(bodyB, 'x')).toEqual(readAnchor(a.body, 'x'));
  });
});

describe('anchors.rescue-ignores-map: an update that changes only suggest-anchors', () => {
  it('through applyRemoteUpdate: the editor’s document is unchanged and the keystroke rescue reports nothing', async () => {
    const body = new Y.Doc();
    const frag = body.getXmlFragment(BODY_ROOT);
    ypPmToFrag(toDoc(TEXT), frag);
    const rescues: RescueReport[] = [];
    const el = document.createElement('div');
    document.body.appendChild(el);
    const ed = createChapterEditor({ element: el, fragment: frag, dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => undefined, onRescueResult: (r) => rescues.push(r) });
    try {
      await tick();
      const other = new Y.Doc();
      Y.applyUpdate(other, Y.encodeStateAsUpdate(body));
      const sent = updatesOf(other);
      const t = firstText(other);
      writeAnchor(other, 'x', { from: rel(t, 6, 0), to: rel(t, 10, -1), rev: 1 });
      expect(sent.length).toBe(1);
      const before = JSON.stringify(ed.state.doc.toJSON());
      applyRemoteUpdate(body, sent[0].u, 'remote');
      await tick();
      expect(readAnchor(body, 'x')).toEqual(readAnchor(other, 'x')); // it did land
      expect(JSON.stringify(ed.state.doc.toJSON())).toBe(before);
      expect(rescues).toEqual([]);
    } finally {
      ed.destroy();
    }
  });
});

describe('anchors.body-known-ignores-map: a body holding only an anchor write', () => {
  it('is not known when it was not, and stays known when it was', () => {
    const unknown = new Y.Doc();
    expect(isBodyKnown(unknown)).toBe(false);
    writeAnchor(unknown, 'x', { detached: true, rev: 1 });
    expect(isBodyKnown(unknown)).toBe(false);

    // another tab's anchor update arriving before the body's text (the tab relay sends one doc's updates per message)
    const src = new Y.Doc();
    const sent = updatesOf(src);
    writeAnchor(src, 'x', { detached: true, rev: 2 });
    const arriving = new Y.Doc();
    Y.applyUpdate(arriving, sent[0].u, 'remote');
    expect(readAnchor(arriving, 'x')).toEqual({ detached: true, rev: 2 });
    expect(isBodyKnown(arriving)).toBe(false);

    const known = new Y.Doc();
    markBodyKnown(known);
    writeAnchor(known, 'x', { detached: true, rev: 1 });
    expect(isBodyKnown(known)).toBe(true);
  });
});

describe('the store', () => {
  it('writeAnchor writes only a value that differs; inside an open transaction it joins it (one update, its origin)', () => {
    const d = new Y.Doc();
    const ups = updatesOf(d);
    const e: AnchorEntry = { from: { item: { client: 1, clock: 2 }, assoc: 0 }, to: { item: { client: 1, clock: 5 }, assoc: -1 }, rev: 1 };
    writeAnchor(d, 'x', e);
    writeAnchor(d, 'x', structuredClone(e));
    writeAnchor(d, 'x', { to: { assoc: -1, item: { clock: 5, client: 1 } }, rev: 1, from: { assoc: 0, item: { clock: 2, client: 1 } } }); // same, other key order
    expect(ups.length).toBe(1);
    const ORIGIN = Symbol('outer');
    d.transact(() => {
      d.getMap('other').set('k', 1);
      writeAnchor(d, 'x', { ...e, rev: 2 });
      writeAnchor(d, 'y', { detached: true, rev: 1 });
    }, ORIGIN);
    expect(ups.length).toBe(2);
    expect(ups[1].origin).toBe(ORIGIN);
    expect(readAnchor(d, 'x')).toMatchObject({ rev: 2 });
    expect(anchorMap(d)).toBe(d.getMap(ANCHORS));
    expect(ANCHORS).toBe('suggest-anchors');
  });

  it('deleteAnchors removes the ids given, in one update, and nothing when none is there', () => {
    const d = new Y.Doc();
    writeAnchor(d, 'a', { detached: true, rev: 1 });
    writeAnchor(d, 'b', { detached: true, rev: 1 });
    writeAnchor(d, 'c', { detached: true, rev: 1 });
    const ups = updatesOf(d);
    deleteAnchors(d, ['a', 'c', 'missing']);
    expect(ups.length).toBe(1);
    expect([...anchorMap(d).keys()]).toEqual(['b']);
    deleteAnchors(d, ['missing']);
    expect(ups.length).toBe(1);
  });
});

/* Task 2: anchors encoded on the suggestion's own characters (design, "Where things live"): `from` assoc ≥ 0 on its
   first character, `to` assoc < 0 on its last, a pure insertion point assoc ≥ 0 on the character after it, and, with
   no character after (a paragraph's or the chapter's end), its last character, assoc < 0 (fix round 2: fail closed
   when the paragraph is split; see encode.end). A textblock position in no Y.XmlText (an empty
   paragraph) is encoded on the paragraph's own Y.XmlElement children the same way, and a position between blocks
   (beside a picture or a scene break: blocks in Beuk's schema) on its parent's children (fix round 2). Resolved with Beuk's deleted-item
   check (P7): an anchor on a deleted character, or in a deleted paragraph, is unplaced, never the gap.
   Typed letters are Z, never a letter of the words beside them: the binding writes a paragraph as a start/end text
   diff, and a typed letter equal to its neighbour would be written as that neighbour's item (the design's root). */

const THREE = 'Alpha omega here.\n\nSecond para now.\n\nThird one ends.';
const BLOCKS = 'Alpha omega here.\n\n![a](img:p1)\n\nSecond para now.\n\n***\n\nThird one ends.';
const placeOf = (ed: Editor): YPlace => yPlaceOf(ed.state)!;
const typeAt = async (ed: Editor, pos: number, s: string) => {
  for (const ch of s) {
    ed.view.dispatch(ed.state.tr.insertText(ch, pos));
    await tick();
  }
};
const resolveIn = (ed: Editor, e: { from: Record<string, unknown>; to: Record<string, unknown> } | null) =>
  resolveAnchors(placeOf(ed), ed.state.doc, e ? { ...e, rev: 1 } : undefined);
/** An empty paragraph put in after the first block, through the editor (so the binding writes it), with the selection
 *  in it: the normalising plugin removes an empty paragraph the writer is not in (behaviour.ts), so outside an empty
 *  chapter that is the only place one stands. Returns its inside. */
const addEmpty = async (ed: Editor): Promise<number> => {
  const at = ed.state.doc.child(0).nodeSize;
  const tr = ed.state.tr.insert(at, ed.schema.nodes.paragraph.create());
  ed.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)));
  await tick();
  expect(ed.state.doc.child(1).type.name).toBe('paragraph');
  expect(ed.state.doc.child(1).content.size).toBe(0);
  return at + 1;
};

describe('encode.round-trip: every range over three paragraphs resolves to itself', () => {
  it('each (from, to), ends inside paragraphs and between blocks, a range across a paragraph break included', async () => {
    // an empty paragraph (fix round 1), a picture and a scene break (blocks in Beuk's schema: beside them is between
    // blocks, encoded on the body fragment's children, fix round 2)
    const a = mountChapter(BLOCKS);
    await tick();
    const empty = await addEmpty(a.ed);
    const doc = a.ed.state.doc;
    expect(doc.child(2).type.name).toBe('image');
    expect(doc.child(4).type.name).toBe('sceneBreak');
    const place = placeOf(a.ed);
    const between = (p: number) => !doc.resolve(p).parent.isTextblock;
    let pairs = 0;
    let across = 0;
    let emptyPairs = 0;
    let betweenPairs = 0;
    for (let from = 0; from <= doc.content.size; from++) {
      for (let to = from; to <= doc.content.size; to++) {
        const enc = encodeAnchors(place, doc, from, to);
        expect(enc, `${from}..${to}`).not.toBeNull();
        expect(resolveAnchors(place, doc, enc ? { ...enc, rev: 1 } : undefined), `${from}..${to}`).toEqual({ from, to });
        pairs++;
        if (from === empty || to === empty) emptyPairs++;
        if (between(from) || between(to)) betweenPairs++;
        if (doc.resolve(from).index(0) !== doc.resolve(to).index(0)) across++;
      }
    }
    expect(pairs).toBeGreaterThan(1000);
    expect(across).toBeGreaterThan(0);
    expect(emptyPairs).toBeGreaterThan(0);
    expect(betweenPairs).toBeGreaterThan(0);
    // out of the document, or reversed: null
    expect(encodeAnchors(place, doc, -1, 3)).toBeNull();
    expect(encodeAnchors(place, doc, 3, doc.content.size + 1)).toBeNull();
    expect(encodeAnchors(place, doc, 5, 3)).toBeNull();
    // across a paragraph break, `from` and `to` sit in different Y.XmlText types; the whole text between them comes back
    const from = posOf(a.ed, 'para');
    const to = posOf(a.ed, 'Third', 5);
    const enc = encodeAnchors(place, doc, from, to)!;
    expect(enc.from).not.toEqual(enc.to);
    const r = resolveIn(a.ed, enc)!;
    expect(plainBetween(doc, r.from, r.to)).toBe('para now.\n￼\nThird'); // across the scene break too
    // and across the empty paragraph and the picture
    const wide = resolveIn(a.ed, encodeAnchors(place, doc, posOf(a.ed, 'omega'), posOf(a.ed, 'Second', 6)))!;
    expect(plainBetween(doc, wide.from, wide.to)).toBe('omega here.\n\n￼\nSecond');
  });
});

describe('encode.typing-outside-left: letters typed at `from` stay outside the range', () => {
  it('ten letters at the boundary, then ten one character further out: the range still covers exactly “omega”', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'omega');
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, from + 5)!;
    expect(enc.from).toMatchObject({ assoc: 0 });
    expect(enc.to).toMatchObject({ assoc: -1 });
    await typeAt(a.ed, from, 'ZZZZZZZZZZ');
    expect(a.ed.state.doc.textContent).toContain('Alpha ZZZZZZZZZZomega');
    let r = resolveIn(a.ed, enc)!;
    expect(r).toEqual({ from: posOf(a.ed, 'omega'), to: posOf(a.ed, 'omega') + 5 });
    expect(plainBetween(a.ed.state.doc, r.from, r.to)).toBe('omega');
    await typeAt(a.ed, posOf(a.ed, 'Alpha', 5), 'ZZZZZZZZZZ');
    expect(a.ed.state.doc.textContent).toContain('AlphaZZZZZZZZZZ ZZZZZZZZZZomega');
    r = resolveIn(a.ed, enc)!;
    expect(r).toEqual({ from: posOf(a.ed, 'omega'), to: posOf(a.ed, 'omega') + 5 });
  });
});

describe('encode.typing-outside-right: letters typed at `to` stay outside the range', () => {
  it('ten letters at the boundary, then ten one character further out: the range still covers exactly “omega”', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'omega');
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, from + 5)!;
    await typeAt(a.ed, from + 5, 'ZZZZZZZZZZ');
    expect(a.ed.state.doc.textContent).toContain('omegaZZZZZZZZZZ here');
    let r = resolveIn(a.ed, enc)!;
    expect(r).toEqual({ from: posOf(a.ed, 'omega'), to: posOf(a.ed, 'omega') + 5 });
    expect(plainBetween(a.ed.state.doc, r.from, r.to)).toBe('omega');
    await typeAt(a.ed, posOf(a.ed, 'here'), 'ZZZZZZZZZZ');
    expect(a.ed.state.doc.textContent).toContain('omegaZZZZZZZZZZ ZZZZZZZZZZhere');
    r = resolveIn(a.ed, enc)!;
    expect(r).toEqual({ from: posOf(a.ed, 'omega'), to: posOf(a.ed, 'omega') + 5 });
  });
});

describe('encode.insertion-point: a point is encoded on the character after it', () => {
  it('both ends assoc ≥ 0 on that character; letters typed at the point leave it after them', async () => {
    const a = mountChapter(THREE);
    await tick();
    const at = posOf(a.ed, 'omega');
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, at, at)!;
    expect(enc.from).toEqual(enc.to);
    expect(enc.from).toMatchObject({ assoc: 0 });
    await typeAt(a.ed, at, 'ZZZZZZZZZZ');
    expect(resolveIn(a.ed, enc)).toEqual({ from: at + 10, to: at + 10 });
    expect(a.ed.state.doc.textBetween(at, at + 10)).toBe('ZZZZZZZZZZ');
  });
});

/* Fix round 2 (the coordinator's ruling, reversing round 1): a place with no character after it, a paragraph's or the
   chapter's end, is anchored on the LAST character, assoc < 0. Fail closed: a split of its paragraph keeps the original
   Y.XmlText for the first half (y-tiptap 3.0.10), so a type-end anchor would resolve to the split point; on the last
   character it is unplaced instead. The accepted exception to "letters typed at a point land before it": letters typed
   exactly at such an end land AFTER the point, and a range starting there takes them in. The writing tab's ride
   (Task 3) re-points it; any other tab finds the words no longer equal and draws nothing. */
describe.each([
  // [what, the end, a place before it in its paragraph, where its paragraph is split]
  ['a paragraph’s end', (ed: Editor) => posOf(ed, 'here.', 5), (ed: Editor) => posOf(ed, 'here.'), (ed: Editor) => posOf(ed, 'omega')],
  ['the chapter’s end (Review Focus 1)', (ed: Editor) => ed.state.doc.content.size - 1, (ed: Editor) => posOf(ed, 'one'), (ed: Editor) => posOf(ed, 'one')],
] as const)('encode.end: a point at %s, with no character after it', (_what, endOf, beforeOf, splitOf) => {
  it('is on the last character, assoc < 0; letters typed before it leave it at the end', async () => {
    const a = mountChapter(THREE);
    await tick();
    const end = endOf(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, end, end)!;
    expect(enc.from).toMatchObject({ assoc: -1 });
    expect(enc.from).toHaveProperty('item'); // the last character, not the text's end
    expect(enc.from).toEqual(enc.to);
    expect(resolveIn(a.ed, enc)).toEqual({ from: end, to: end });
    await typeAt(a.ed, beforeOf(a.ed), 'ZZZZZ');
    expect(resolveIn(a.ed, enc)).toEqual({ from: end + 5, to: end + 5 });
    const $e = a.ed.state.doc.resolve(end + 5);
    expect($e.parentOffset).toBe($e.parent.content.size);
  });

  it('letters typed exactly at it land AFTER it (the accepted exception; the ride re-points it)', async () => {
    const a = mountChapter(THREE);
    await tick();
    const end = endOf(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, end, end)!;
    await typeAt(a.ed, end, 'ZZZZZ');
    expect(a.ed.state.doc.textBetween(end, end + 5)).toBe('ZZZZZ');
    expect(resolveIn(a.ed, enc)).toEqual({ from: end, to: end });
  });

  it('its last character deleted: unplaced (null), not moved', async () => {
    const a = mountChapter(THREE);
    await tick();
    const end = endOf(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, end, end)!;
    a.ed.view.dispatch(a.ed.state.tr.delete(end - 1, end));
    await tick();
    expect(a.ed.state.doc.textBetween(end - 4, end - 1)).not.toContain('.');
    expect(resolveIn(a.ed, enc)).toBeNull();
  });

  it('its paragraph split before it: unplaced (null), never the split point', async () => {
    const a = mountChapter(THREE);
    await tick();
    const end = endOf(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, end, end)!;
    const at = splitOf(a.ed);
    const blocks = a.ed.state.doc.childCount;
    a.ed.view.dispatch(a.ed.state.tr.split(at));
    await tick();
    expect(a.ed.state.doc.childCount).toBe(blocks + 1);
    expect(resolveIn(a.ed, enc)).toBeNull();
  });
});

describe('encode.end: a range starting at a paragraph’s end', () => {
  it('letters typed at that end are taken into it, so its words no longer match (the ride corrects it, Task 3)', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'here.', 5);
    const to = posOf(a.ed, 'Second', 6);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, to)!;
    expect(plainBetween(a.ed.state.doc, from, to)).toBe('\nSecond');
    await typeAt(a.ed, from, 'ZZZZZ');
    const r = resolveIn(a.ed, enc)!;
    expect(r).toEqual({ from, to: to + 5 });
    expect(plainBetween(a.ed.state.doc, r.from, r.to)).toBe('ZZZZZ\nSecond');
  });

  it('its paragraph split before that end: unplaced (null), never from the split point', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'here.', 5);
    const to = posOf(a.ed, 'Second', 6);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, to)!;
    a.ed.view.dispatch(a.ed.state.tr.split(posOf(a.ed, 'omega')));
    await tick();
    expect(a.ed.state.doc.childCount).toBe(4);
    expect(resolveIn(a.ed, enc)).toBeNull();
  });
});

describe('encode.empty-paragraph (fix round 1): a point in a paragraph with no text is placed', () => {
  it('round-trips, and survives letters typed elsewhere', async () => {
    const a = mountChapter(THREE);
    await tick();
    const at = await addEmpty(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, at, at)!;
    expect(enc).not.toBeNull();
    expect(resolveIn(a.ed, enc)).toEqual({ from: at, to: at });
    await typeAt(a.ed, posOf(a.ed, 'omega'), 'ZZZZZ');
    expect(resolveIn(a.ed, enc)).toEqual({ from: at + 5, to: at + 5 });
    expect(a.ed.state.doc.resolve(at + 5).parent.content.size).toBe(0);
  });

  it('letters typed into the empty paragraph land before the point', async () => {
    const a = mountChapter(THREE);
    await tick();
    const at = await addEmpty(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, at, at)!;
    await typeAt(a.ed, at, 'ZZZZZ');
    expect(a.ed.state.doc.child(1).textContent).toBe('ZZZZZ');
    expect(resolveIn(a.ed, enc)).toEqual({ from: at + 5, to: at + 5 });
  });

  it('the empty chapter (one empty paragraph): the point round-trips; letters typed into it land before it', async () => {
    const a = mountChapter('');
    await tick();
    expect(a.ed.state.doc.childCount).toBe(1);
    expect(a.ed.state.doc.child(0).content.size).toBe(0);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, 1, 1)!;
    expect(enc).not.toBeNull();
    expect(resolveIn(a.ed, enc)).toEqual({ from: 1, to: 1 });
    await typeAt(a.ed, 1, 'ZZZZZ');
    expect(a.ed.state.doc.textContent).toBe('ZZZZZ');
    expect(resolveIn(a.ed, enc)).toEqual({ from: 6, to: 6 });
  });

  it('the empty paragraph deleted: null', async () => {
    const a = mountChapter(THREE);
    await tick();
    const at = await addEmpty(a.ed);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, at, at)!;
    expect(resolveIn(a.ed, enc)).toEqual({ from: at, to: at });
    a.ed.view.dispatch(a.ed.state.tr.delete(at - 1, at + 1));
    await tick();
    expect(a.ed.state.doc.childCount).toBe(3);
    expect(resolveIn(a.ed, enc)).toBeNull();
  });
});

/** The first top-level block named `name`: its range, from just before it to just after it. */
const blockRange = (ed: Editor, name: string): { from: number; to: number } => {
  let out: { from: number; to: number } | null = null;
  ed.state.doc.forEach((n, off) => {
    if (!out && n.type.name === name) out = { from: off, to: off + n.nodeSize };
  });
  if (!out) throw new Error(`no ${name}`);
  return out;
};
const para = (ed: Editor, text: string) => ed.schema.nodes.paragraph.create(null, ed.schema.text(text));

describe.each([
  ['image', 'a picture'],
  ['sceneBreak', 'a scene break'],
])('encode.between-blocks (fix round 2): a range covering a whole %s block', (name) => {
  it('round-trips, on the body fragment’s children: `from` assoc ≥ 0 on the block, `to` assoc < 0 on it', async () => {
    const a = mountChapter(BLOCKS);
    await tick();
    const b = blockRange(a.ed, name);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, b.from, b.to)!;
    expect(enc).not.toBeNull();
    expect(enc.from).toMatchObject({ assoc: 0 });
    expect(enc.to).toMatchObject({ assoc: -1 });
    expect(enc.from.item).toEqual(enc.to.item); // both on the block's own item
    expect(resolveIn(a.ed, enc)).toEqual(b);
    expect(plainBetween(a.ed.state.doc, b.from, b.to)).toBe('\uFFFC');
  });

  it('letters typed in the paragraphs before and after it leave the range on the block alone', async () => {
    const a = mountChapter(BLOCKS);
    await tick();
    const b = blockRange(a.ed, name);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, b.from, b.to)!;
    await typeAt(a.ed, b.from - 1, 'ZZZZZ'); // the end of the paragraph before
    await typeAt(a.ed, b.to + 5 + 1, 'ZZZZZ'); // the start of the paragraph after
    const now = blockRange(a.ed, name);
    expect(now).toEqual({ from: b.from + 5, to: b.to + 5 });
    expect(a.ed.state.doc.nodeAt(now.to)!.textContent.startsWith('ZZZZZ')).toBe(true);
    expect(resolveIn(a.ed, enc)).toEqual(now);
  });

  it('the block deleted: null', async () => {
    const a = mountChapter(BLOCKS);
    await tick();
    const b = blockRange(a.ed, name);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, b.from, b.to)!;
    expect(resolveIn(a.ed, enc)).toEqual(b);
    a.ed.view.dispatch(a.ed.state.tr.delete(b.from, b.to));
    await tick();
    expect(() => blockRange(a.ed, name)).toThrow();
    expect(resolveIn(a.ed, enc)).toBeNull();
  });

  it('a block put in right before it lands before the range (`from` stays on the block, assoc ≥ 0)', async () => {
    const a = mountChapter(BLOCKS);
    await tick();
    const b = blockRange(a.ed, name);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, b.from, b.to)!;
    const p = para(a.ed, 'New block');
    a.ed.view.dispatch(a.ed.state.tr.insert(b.from, p));
    await tick();
    expect(a.ed.state.doc.nodeAt(b.from)!.textContent).toBe('New block');
    expect(resolveIn(a.ed, enc)).toEqual({ from: b.from + p.nodeSize, to: b.to + p.nodeSize });
    expect(blockRange(a.ed, name)).toEqual({ from: b.from + p.nodeSize, to: b.to + p.nodeSize });
  });

  it('a block put in right after it lands after the range (`to` stays on the block, assoc < 0)', async () => {
    const a = mountChapter(BLOCKS);
    await tick();
    const b = blockRange(a.ed, name);
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, b.from, b.to)!;
    a.ed.view.dispatch(a.ed.state.tr.insert(b.to, para(a.ed, 'New block')));
    await tick();
    expect(a.ed.state.doc.nodeAt(b.to)!.textContent).toBe('New block');
    expect(resolveIn(a.ed, enc)).toEqual(b);
  });
});

describe('resolve.deleted-item: an anchor on a deleted character is unplaced (P7)', () => {
  it('the anchored first character deleted: null, not the gap', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'omega');
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, from + 5)!;
    expect(resolveIn(a.ed, enc)).toEqual({ from, to: from + 5 });
    a.ed.view.dispatch(a.ed.state.tr.delete(from, from + 1));
    await tick();
    expect(a.ed.state.doc.textContent).toContain('Alpha mega here.');
    expect(resolveIn(a.ed, enc)).toBeNull();
  });

  it('no entry, a detached entry, and ends that resolve out of order: null', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'omega');
    const enc = encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, from + 5)!;
    expect(resolveAnchors(placeOf(a.ed), a.ed.state.doc, undefined)).toBeNull();
    expect(resolveAnchors(placeOf(a.ed), a.ed.state.doc, { detached: true, rev: 1 })).toBeNull();
    expect(resolveAnchors(placeOf(a.ed), a.ed.state.doc, { from: enc.to, to: enc.from, rev: 1 })).toBeNull();
  });
});
