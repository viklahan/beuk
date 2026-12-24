import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as Y from 'yjs';
import { initProseMirrorDoc, ySyncPluginKey, type ProsemirrorBinding } from '@tiptap/y-tiptap';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import { applyTextEdit, editorText, undoManager } from '../src/editor/insert';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { BODY_ROOT, attachBody, bodyDoc, bookSchema, fragmentText, importBook, isBodyKnown, markBodyKnown, sectionByKey, sectionKeys, toDoc } from '@book/editor/index.js';
import { loadClosure, type Closure } from '../src/closure/index';
import { chopDelete, chopDuplicate, chopMerge, chopRestore, chopSplit, chopUndo, removedList } from '../src/chapters/chop';
import { restoreSection, saveNamed } from '../src/history/history';
import { exportOf } from '../src/book/store';
import { backupJson, parseBackup } from '../src/book/backup';
import { chapterText, writeChapterText } from '../src/findreplace/book';
import { sealSuggestions } from '../src/revision/seal';
import { fixtures } from './fixtures';
import { createChapterEditor } from '../src/editor/createEditor';
import { applyRemoteUpdate } from '../src/editor/rescueCore';
import type { RescueReport } from '../src/editor/rescueEditor';
import { ANCHORS, anchorMap, anchorsOnly, deleteAnchors, encodeAnchors, placedRange, readAnchor, resolveAnchors, writeAnchor, type AnchorEntry } from '../src/revision/anchors';
import { acceptSuggestions, placeInEditor, revisionStepNext, yPlaceOf } from '../src/revision/accept';
import { UNDO_META } from '../src/revision/ride';
import { placedSuggestions } from '../src/revision/plugin';
import { readRawRevisions, rejectSectionRevisions, writeRawRevisions } from '../src/revision/model';
import { blockRelOf, contextAround, placeSuggestion, plainBetween, relOf, type YPlace } from '../src/revision/suggest';
import { stubLayout } from './caret-pair';
import { setSuggestModeForTests, suggestModeAvailable } from '../src/revision/state';
import { cleanupChapters, mountChapter, posOf, press, tick, type, type Chapter } from './suggest-harness';
import { holeOnly } from './step-writer-harness';
import { setStepWriterForTests } from '../src/editor/stepWriter';

// the first placing's search, counted (Task 4: it runs only for a record flagged `place: 'search'` with no anchor
// entry); every caller gets the real one
vi.mock('../src/revision/suggest', async (orig) => {
  const m = await orig<typeof import('../src/revision/suggest')>();
  return { ...m, placeSuggestion: vi.fn(m.placeSuggestion) };
});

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

/* Task 3: the writing tab rides the anchors with the text. Two tabs on one chapter: two body docs, each applying the
   other's updates one message at a time (the studio's relay posts one message per Yjs update, P3). A record's anchor
   entry is written by the test (encodeAnchors + writeAnchor, as creation will in Task 4); a record is "placed" when
   its entry exists and is not detached (the ledger's ruling for Task 3). After every single message, in both tabs, the
   entry resolves to the suggestion's own words, or to nothing: never to other words. (Drawing and Accept move onto
   the anchors in Task 4, which re-asserts these scenarios through them.) */

type Msg = { label: string; to: Y.Doc; u: Uint8Array };
/** Whether a resolved range stands on the suggestion's own words (its text is checked apart). */
type Own = (doc: PMNode, r: { from: number; to: number }) => boolean;

/** The n-th place (0-based) of `word` in `doc`, plus k. */
function nthIn(doc: PMNode, word: string, n: number, k = 0): number {
  const hits: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (let i = node.text!.indexOf(word); i !== -1; i = node.text!.indexOf(word, i + 1)) hits.push(pos + i);
  });
  if (hits[n] === undefined) throw new Error(`no ${word} #${n}`);
  return hits[n]! + k;
}
const nth = (ed: Editor, word: string, n: number, k = 0) => nthIn(ed.state.doc, word, n, k);

/** `spines`: tab 2's spine is a copy of tab 1's, its section the same one, and the spines are linked through the same
 *  queue (labels "s1>2", "s2>1"): a record written in one tab reaches the other as a message (Accept and its Undo take
 *  and restore records). Otherwise the tabs' spines are apart, and a record is written to each. */
async function twoTabs(text: string, opts: { spines?: boolean } = {}) {
  const t1 = mountChapter(text);
  await tick();
  const body2 = new Y.Doc();
  Y.applyUpdate(body2, Y.encodeStateAsUpdate(t1.body));
  let shared: { spine: Y.Doc; sec: Y.Map<unknown> } | null = null;
  if (opts.spines) {
    const spine = new Y.Doc();
    Y.applyUpdate(spine, Y.encodeStateAsUpdate(t1.spine));
    const key = [...t1.spine.getMap('sections').entries()].find(([, v]) => v === t1.sec)![0];
    shared = { spine, sec: spine.getMap('sections').get(key) as Y.Map<unknown> };
  }
  const t2 = mountChapter('', { body: body2, author: 'dev_b', ...(shared ?? {}) });
  await tick();
  const queue: Msg[] = [];
  const link = (a: Chapter, b: Chapter, label: string) =>
    a.body.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') queue.push({ label, to: b.body, u });
    });
  link(t1, t2, '1>2');
  link(t2, t1, '2>1');
  if (shared) {
    const linkSpine = (a: Chapter, b: Chapter, label: string) =>
      a.spine.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin !== 'remote') queue.push({ label, to: b.spine, u });
      });
    linkSpine(t1, t2, 's1>2');
    linkSpine(t2, t1, 's2>1');
  }
  const sugs: { id: string; words: string[]; own: Own }[] = [];
  const tabs = [
    ['tab 1', t1],
    ['tab 2', t2],
  ] as const;
  /** Where record `id`'s anchors resolve in tab `t` (null: unplaced). */
  const at = (t: Chapter, id: string) => resolveAnchors(placeOf(t.ed), t.ed.state.doc, readAnchor(t.body, id));
  /** Task 4: the gate (placedRange), where the page draws it, and where Accept places it, in tab `t`. */
  const gate = (t: Chapter, id: string) => {
    const r = t.raw().find((x) => x.id === id);
    return r ? placedRange(placeOf(t.ed), t.ed.state.doc, t.body, r) : null;
  };
  const drawn = (t: Chapter, id: string) => {
    const p = placedSuggestions(t.ed.state).get(id);
    return p ? { from: p.from, to: p.to } : null;
  };
  const acceptable = (t: Chapter, id: string) => {
    const r = t.raw().find((x) => x.id === id);
    return r ? placeInEditor(t.ed, r) : null;
  };
  /** Both tabs: every suggestion's anchors on its own words or nowhere; and drawn and acceptable (Task 4) only on its
   *  own words, exactly its deleted text. */
  const check = (when: string) => {
    for (const [name, t] of tabs)
      for (const s of sugs) {
        const doc = t.ed.state.doc;
        const r = at(t, s.id);
        if (r) {
          const where = JSON.stringify(doc.resolve(r.from).parent.textContent);
          expect(s.words, `${when}: ${name}, ${s.id}'s words (in ${where})`).toContain(plainBetween(doc, r.from, r.to));
          expect(s.own(doc, r), `${when}: ${name}, ${s.id} on its own words (in ${where})`).toBe(true);
        }
        for (const [how, p] of [
          ['gate', gate(t, s.id)],
          ['drawn', drawn(t, s.id)],
          ['acceptable', acceptable(t, s.id)],
        ] as const) {
          if (!p) continue;
          const where = JSON.stringify(doc.resolve(p.from).parent.textContent);
          expect(plainBetween(doc, p.from, p.to), `${when}: ${name}, ${s.id} ${how}: its deleted words (in ${where})`).toBe(s.words[0]);
          expect(s.own(doc, p), `${when}: ${name}, ${s.id} ${how} on its own words (in ${where})`).toBe(true);
        }
      }
  };
  let n = 0;
  /** Deliver the queued messages one at a time, both tabs checked after each (a bound catches a loop). `hold`: the
   *  messages it picks stay queued, in order (a spine message held back, Task 7 fix round 1). */
  const drain = async (when: string, hold: (m: Msg) => boolean = () => false) => {
    let k = 0;
    for (let i = queue.findIndex((m) => !hold(m)); i >= 0; i = queue.findIndex((m) => !hold(m))) {
      if (++k > 500) throw new Error('more than 500 messages: a loop');
      const m = queue.splice(i, 1)[0]!;
      Y.applyUpdate(m.to, m.u, 'remote');
      await tick();
      check(`${when}, message #${++n} (${m.label})`);
    }
    return k;
  };
  /** A suggestion over [from, to] of tab `t`'s page: its anchor entry written as creation writes it, then sent; and
   *  (Task 4) its spine record, `rev` 1 and `place: 'anchors'`, in each tab's section (the tabs' spines are not linked
   *  here: the same record is written to each). A deletion: no slice. */
  /** `also`: other texts its own characters may read (a break between them deleted), named by the test. */
  const suggest = async (id: string, t: Chapter, from: number, to: number, own: Own, also: string[] = [], hold?: (m: Msg) => boolean) => {
    const doc = t.ed.state.doc;
    const enc = encodeAnchors(placeOf(t.ed), doc, from, to);
    expect(enc).not.toBeNull();
    writeAnchor(t.body, id, { ...enc!, rev: 1 });
    const deleted = plainBetween(doc, from, to);
    const rec = { id, author: 'dev_a', createdAt: '2026-12-11T10:00:00.000Z', updatedAt: '2026-12-11T10:00:00.000Z', rev: 1, place: 'anchors', slice: null, deleted, context: contextAround(doc, from, to), occ: null, marks: [] };
    for (const c of shared ? [t1] : [t1, t2]) writeRawRevisions(c.spine, c.sec, (list) => [...list, { ...rec }]);
    sugs.push({ id, words: [deleted, ...also], own });
    await drain('setup', hold);
  };
  /** Placed on its words in both tabs (not only "not wrong"): its anchors resolve, and (Task 4) the gate passes, the
   *  page draws it there and Accept places it there. */
  const placedIn = (t: Chapter, id: string, name = t === t1 ? 'tab 1' : 'tab 2') => {
    expect(at(t, id), `${name}: ${id} placed`).not.toBeNull();
    expect(gate(t, id), `${name}: ${id} through the gate`).toEqual(at(t, id));
    expect(drawn(t, id), `${name}: ${id} drawn`).toEqual(at(t, id));
    expect(acceptable(t, id), `${name}: ${id} acceptable`).toEqual(at(t, id));
  };
  const placedInBoth = (id: string) => {
    for (const [name, t] of tabs) placedIn(t, id, name);
    check('placed');
  };
  /** Neither drawn nor acceptable in either tab, and the gate refuses it. */
  const refusedInBoth = (id: string) => {
    for (const [name, t] of tabs) {
      expect(gate(t, id), `${name}: ${id} through the gate`).toBeNull();
      expect(drawn(t, id), `${name}: ${id} drawn`).toBeNull();
      expect(acceptable(t, id), `${name}: ${id} acceptable`).toBeNull();
    }
  };
  return { t1, t2, queue, at, gate, drawn, check, drain, suggest, placedIn, placedInBoth, refusedInBoth };
}

/** ProseMirror's own drop of a dragged selection (prosemirror-view input.ts, a move): the selection deleted and the
 *  slice put at the drop point, mapped through the delete, in one transaction. */
function dragDrop(ed: Editor, a: number, b: number, dropAt: number) {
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
  ed.view.dispatch(tr);
}

// re-checks 8 and 9: two sentences of one paragraph ending alike
const OP = 'A: "Go home now," she said. B: "Stay here tonight," she said.';
const OPT = ['Opening words of the chapter.', OP, 'Closing words of the chapter.'].join('\n\n');
const AL = 'A: "Go home now," she said.';
const pStart = (ed: Editor) => ed.state.doc.child(0).nodeSize + 1;
/** The end of the second block's text (the paragraph as it stands: a letter typed in it moves its end). */
const pEnd = (ed: Editor) => pStart(ed) + ed.state.doc.child(1).content.size;
/** The A line dragged to the paragraph's end: it passes the B line (re-check 8's Critical, mvA). */
const dragA = (ed: Editor) => {
  const s = pStart(ed);
  dragDrop(ed, s, s + AL.length, pEnd(ed));
};
/** The B line (with its leading space, to the paragraph's end) dragged to the paragraph's start (mvB). */
const dragB = (ed: Editor) => dragDrop(ed, nth(ed, ' B:', 0), pEnd(ed), pStart(ed));
/** The sentence a position stands in: the last "A:" or "B:" before it in its paragraph. */
function sentenceAt(doc: PMNode, pos: number): 'A' | 'B' | '?' {
  const $p = doc.resolve(pos);
  const t = $p.parent.textBetween(0, $p.parentOffset, undefined, '\uFFFC');
  const a = t.lastIndexOf('A:');
  const b = t.lastIndexOf('B:');
  return a < 0 && b < 0 ? '?' : b > a ? 'B' : 'A';
}
const onB: Own = (doc, r) => sentenceAt(doc, r.from) === 'B';
/** Find & Replace's writer (findreplace/book.ts writeChapterText): the chapter written whole, straight into Yjs. */
const findReplace = (c: Chapter, from: string, to: string) => c.body.transact(() => ypPmToFrag(toDoc(fragmentText(c.frag).replace(from, to)), c.frag));

describe('ride.rc8-sentence-drag: the A line dragged past the suggested B line (re-check 8)', () => {
  it('one message carries the text and the correction; neither tab ever resolves it on the A line, also after a remote edit, tab 1’s own undo and Find & Replace', async () => {
    const w = await twoTabs(OPT);
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    dragA(w.t1.ed);
    await tick();
    expect(w.t1.ed.state.doc.child(1).textContent).toContain('said.A: "Go home now," she said.');
    expect(w.queue.map((m) => m.label)).toEqual(['1>2']); // the text and its anchors: one update (P1–P3)
    w.check('the drag, tab 1');
    await w.drain('the drag');
    expect(w.t2.ed.state.doc.child(1).textContent).toBe(w.t1.ed.state.doc.child(1).textContent);
    w.placedInBoth('s');
    // a later remote edit: tab 2 types in the closing paragraph
    // (with that keystroke, tab 2's normalising rewrites the dragged paragraph whole, its leading space into `pre`: one
    // transaction of whole-block steps, appended to one that is not, so the ride follows it transaction by transaction)
    await typeAt(w.t2.ed, nth(w.t2.ed, 'Closing', 0), 'Z');
    expect(w.t2.ed.state.doc.child(1).attrs.pre).toBeTruthy();
    await w.drain('remote edit');
    w.placedInBoth('s');
    // tab 1's own undo (of a letter typed elsewhere: re-check 8's H6)
    undoManager(w.t1.ed)?.stopCapturing();
    await typeAt(w.t1.ed, nth(w.t1.ed, 'Opening', 0), 'Q');
    undoManager(w.t1.ed)?.stopCapturing();
    await w.drain('typed');
    w.t1.ed.commands.undo();
    await tick();
    expect(w.t1.ed.state.doc.child(0).textContent).toBe('Opening words of the chapter.');
    w.check('undo, tab 1');
    await w.drain('undo');
    w.placedInBoth('s');
    // book-wide Find & Replace changes another word of the chapter (H7)
    findReplace(w.t1, 'Closing', 'Final');
    await tick();
    w.check('Find & Replace, tab 1');
    await w.drain('Find & Replace');
    expect(fragmentText(w.t2.frag)).toContain('Final');
    w.placedInBoth('s');
    // Find & Replace in the suggestion's own paragraph, its words left alone (the A line, after it since the drag)
    findReplace(w.t1, 'Go home', 'Go back home');
    await tick();
    w.check('Find & Replace in its paragraph, tab 1');
    await w.drain('Find & Replace in its paragraph');
    expect(w.t2.ed.state.doc.child(1).textContent).toContain('A: "Go back home now," she said.');
    w.placedInBoth('s');
    // Find & Replace rewriting its own words: never followed (a change from Yjs: the ride writes nothing), unplaced
    findReplace(w.t1, 'tonight," she said', 'tonight," she whispered');
    await tick();
    w.check('Find & Replace of its words, tab 1');
    await w.drain('Find & Replace of its words');
    expect(w.t2.ed.state.doc.child(1).textContent).toContain('B: "Stay here tonight," she whispered.A: "Go back home now," she said.');
    for (const t of [w.t1, w.t2]) expect(w.at(t, 's')).toBeNull();
    w.refusedInBoth('s'); // Task 4: neither drawn nor acceptable anywhere
  });
});

/** For a test whose premise is the drift itself (dragA moves the suggestion's anchors onto the A line's words): run it
 *  on y-tiptap's diff path, the step writer off whatever the default. With the writer on, the drag keeps the B line's
 *  items under its words, the anchors stay right and the ride writes nothing (OBSERVED 2026-12-11, BEUK_STEP_WRITER=1:
 *  ride.dark's entry unchanged after the drag and placed on its own words in both tabs; undo.caret's drag item carries
 *  no entry). */
const onDiffPath = () => {
  const was = setStepWriterForTests(false);
  onTestFinished(() => void setStepWriterForTests(was));
};

/* Property two-tab seed 954479277, shrunk: the suggestion's entry made in tab 1 has not reached tab 2 when tab 2 drags
   the A line past the suggested B line. Tab 2's ride re-points only the entries it holds; the binding keeps the
   paragraph's common end ("she said."), whose items, the entry's, now read the A line's words; tab 1 rides no change
   from Yjs. */
describe('ride.concurrent-entry: tab 2 drags before the entry made in tab 1 reaches it (property seed 954479277)', () => {
  const run = async () => {
    const w = await twoTabs(OPT);
    const held = (m: Msg) => m.label === '1>2';
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB, [], held);
    expect(readAnchor(w.t2.body, 's'), 'tab 2 has no entry yet').toBeUndefined();
    dragA(w.t2.ed);
    await tick();
    expect(w.t2.ed.state.doc.child(1).textContent).toContain('said.A: "Go home now," she said.');
    w.check('the drag, tab 2');
    await w.drain('the drag, tab 2’s message first', held);
    await w.drain('the entry released');
    expect(w.t2.ed.state.doc.child(1).textContent).toBe(w.t1.ed.state.doc.child(1).textContent);
  };
  // y-tiptap's diff path (the step writer off, whatever the default): observed 2026-12-11, "the drag, tab 2’s message
  // first, message #1 (2>1): tab 1, s on its own words (in " B: \"Stay here tonight,\" she said.A: \"Go home now,\" she
  // said."): expected false to be true"
  it.fails('after every message, neither tab draws or accepts it on the A line (y-tiptap\'s diff path, the step writer off)', async () => {
    // only a check failing on tab 2's drag message counts (a failure in setup's drain, labelled "setup, …", does not;
    // nor one setting the flag: it is set inside holeOnly)
    await holeOnly(/^the drag, tab 2’s message first, message #\d+ \(2>1\): tab [12], s('s words| on its own words| gate| drawn| acceptable)/, async () => {
      const was = setStepWriterForTests(false);
      try {
        await run();
      } finally {
        setStepWriterForTests(was);
      }
    });
  });
  it('step writer on: after every message, neither tab draws or accepts it on the A line', async () => {
    const was = setStepWriterForTests(true);
    try {
      await run();
    } finally {
      setStepWriterForTests(was);
    }
  });
});

describe('ride.rc7: a paragraph moved past a similar one (re-check 7)', () => {
  const DIAL = ['Opening words of the chapter.', '"Go home now," she said.', '"Stay here tonight," she said.', 'Closing words of the chapter.'].join('\n\n');
  /** The second paragraph dragged (from the end of the first) and dropped at the end of the third. */
  const drag = (ed: Editor) => {
    const d = ed.state.doc;
    const e0 = d.child(0).nodeSize - 1;
    const e1 = d.child(0).nodeSize + d.child(1).nodeSize - 1;
    dragDrop(ed, e0, e1, e1 + d.child(2).nodeSize);
  };
  /** One transaction: the second paragraph deleted and put back after the third. */
  const move = (ed: Editor) => {
    const d = ed.state.doc;
    const s1 = d.child(0).nodeSize;
    const node = d.child(1);
    const e1 = s1 + node.nodeSize;
    const e2 = e1 + d.child(2).nodeSize;
    const tr = ed.state.tr.delete(s1, e1);
    tr.insert(tr.mapping.map(e2), node.copy(node.content));
    ed.view.dispatch(tr);
  };
  /** A tool (applyTextEdit) swaps the two lines. */
  const swap = (ed: Editor) => {
    const p = editorText(ed).text.split('\n\n');
    applyTextEdit(ed, { text: [p[0], p[2], p[1], ...p.slice(3)].join('\n\n'), start: 0, end: 0 });
  };
  const inLine = (s: string): Own => (doc, r) => doc.resolve(r.from).parent.textContent.includes(s) && doc.resolve(r.to).parent.textContent.includes(s);
  for (const [name, edit] of [
    ['ride.rc7-paragraph-drag', drag],
    ['ride.rc7-one-tr-move', move],
    ['ride.rc7-tool-swap', swap],
  ] as const)
    for (const [n, line] of [
      [0, 'Go home'],
      [1, 'Stay here'],
    ] as const)
      it(`${name}: the suggestion on the “${line}” line’s “said”: detached or on its own words, never on the other line`, async () => {
        const w = await twoTabs(DIAL);
        await w.suggest('s', w.t1, nth(w.t1.ed, 'said', n), nth(w.t1.ed, 'said', n, 4), inLine(line));
        edit(w.t1.ed);
        await tick();
        expect(w.t1.ed.state.doc.child(1).textContent).toBe('"Stay here tonight," she said.');
        w.check(`${name}, tab 1`);
        await w.drain(name);
        expect(fragmentText(w.t2.frag)).toBe(fragmentText(w.t1.frag));
      });
});

describe('ride.rc9-no-pause: tab 1 types inside the old context, tab 2 drags a sentence at once (re-check 9)', () => {
  for (const [what, drag, kept] of [
    ['the A line to the end', dragA, true],
    ['the B line to the start', dragB, false],
  ] as const)
    it(`${what}: never on the other sentence, with no wait and no timer`, async () => {
      const w = await twoTabs(OPT);
      await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
      // every timer set meanwhile, by where it was set: none from the suggest code (src/revision) — the covenant
      // marks' 200 ms dot refresh runs on any edit and is not one
      const real = globalThis.setTimeout;
      const fromRevision: string[] = [];
      const timers = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
        const stack = new Error().stack ?? '';
        if (/src[\\/]revision[\\/]/.test(stack)) fromRevision.push(`${ms} ms: ${stack.split('\n').slice(2, 4).join(' | ')}`);
        return real(fn, ms);
      }) as never);
      try {
        // one letter 5 characters before the word: inside the 24 characters the old context held
        await typeAt(w.t1.ed, nth(w.t1.ed, 'tonight,', 0, 8), 'k');
        await w.drain('typed');
        expect(w.t2.ed.state.doc.child(1).textContent).toContain('tonight,k');
        drag(w.t2.ed); // at once: no pause
        await tick();
        // either drag leaves the same text; only the editor's mapping knows which sentence moved
        expect(w.t2.ed.state.doc.child(1).textContent).toBe(' B: "Stay here tonight,k" she said.A: "Go home now," she said.');
        w.check('the drag, tab 2');
        await w.drain('the drag');
        expect(fragmentText(w.t1.frag)).toBe(fragmentText(w.t2.frag));
        if (kept) w.placedInBoth('s');
        expect(fromRevision).toEqual([]);
      } finally {
        timers.mockRestore();
      }
    });
});

describe('ride.rc9-no-loop: two tabs each holding a copy of the words (re-check 9)', () => {
  it('both rewrite the paragraph with a tool at once and meet: quiet, and 50 exchanges write nothing to a spine or a body', async () => {
    const CORE = 'the old man smiled at the dog and the boy';
    const w = await twoTabs(['Opening words of the chapter.', `First: ${CORE}. Again: ${CORE}.`, 'Closing words of the chapter.'].join('\n\n'));
    /** The first copy: no "smiled" before it in its paragraph. */
    const first: Own = (doc, r) => {
      const $p = doc.resolve(r.from);
      return !$p.parent.textBetween(0, $p.parentOffset, undefined, '\uFFFC').includes('smiled');
    };
    await w.suggest('s', w.t1, nth(w.t1.ed, 'smiled', 0), nth(w.t1.ed, 'smiled', 0, 6), first);
    // both tabs edit before either hears of the other
    applyTextEdit(w.t1.ed, { text: editorText(w.t1.ed).text.replace('First:', 'Firstly:'), start: 0, end: 0 });
    applyTextEdit(w.t2.ed, { text: editorText(w.t2.ed).text.replace('Again:', 'Once more:'), start: 0, end: 0 });
    await tick();
    w.check('both edited');
    await w.drain('meet');
    expect(fragmentText(w.t1.frag)).toBe(fragmentText(w.t2.frag));
    const counts = { body: 0, spine: 0 };
    for (const t of [w.t1, w.t2]) {
      t.body.on('update', () => void counts.body++);
      t.spine.on('update', () => void counts.spine++);
    }
    for (let i = 0; i < 50; i++) {
      for (const t of [w.t1, w.t2]) {
        t.ed.commands.setTextSelection(nth(t.ed, i % 2 ? 'Opening' : 'Closing', 0, 3));
        t.setMode('write'); // the editorial config told again, as the studio does after a change
      }
      await tick();
      await w.drain('exchange');
    }
    expect(counts).toEqual({ body: 0, spine: 0 });
  });
});

describe('ride.growth: typing right beside a suggestion writes no anchor', () => {
  it('1,000 keystrokes, 500 each side, and 200 at a point at a paragraph’s end: 0 writes; then a split before it: 1', async () => {
    const a = mountChapter(THREE);
    await tick();
    const from = posOf(a.ed, 'omega');
    writeAnchor(a.body, 's', { ...encodeAnchors(placeOf(a.ed), a.ed.state.doc, from, from + 5)!, rev: 1 });
    const end = posOf(a.ed, 'now.', 4);
    writeAnchor(a.body, 'p', { ...encodeAnchors(placeOf(a.ed), a.ed.state.doc, end, end)!, rev: 1 });
    let writes = 0;
    anchorMap(a.body).observe((e, tr) => {
      if (tr.local) writes += e.keysChanged.size;
    });
    const key = async (pos: number, i: number) => {
      a.ed.view.dispatch(a.ed.state.tr.insertText('Z', pos));
      if (i % 50 === 49) await tick();
    };
    for (let i = 0; i < 500; i++) await key(posOf(a.ed, 'omega'), i); // at its first letter: lands before it
    for (let i = 0; i < 500; i++) await key(posOf(a.ed, 'omega', 5), i); // right after its last: lands after it
    const pEnd = () => a.ed.state.doc.child(0).nodeSize + a.ed.state.doc.child(1).nodeSize - 1;
    for (let i = 0; i < 200; i++) await key(pEnd(), i); // exactly at the point (the accepted exception: after it)
    await tick();
    expect(a.ed.state.doc.child(0).textContent).toBe(`Alpha ${'Z'.repeat(500)}omega${'Z'.repeat(500)} here.`);
    expect(writes).toBe(0);
    const at = (id: string) => resolveAnchors(placeOf(a.ed), a.ed.state.doc, readAnchor(a.body, id));
    expect(at('s')).toEqual({ from: posOf(a.ed, 'omega'), to: posOf(a.ed, 'omega', 5) });
    expect(at('p')).toEqual({ from: posOf(a.ed, 'now.', 4), to: posOf(a.ed, 'now.', 4) });
    // the control: a counted write is possible here. A split before it gives its words new Yjs items (y-tiptap keeps
    // the paragraph's text for the first half), which only the ride re-points: one write, in that one update
    a.ed.view.dispatch(a.ed.state.tr.split(posOf(a.ed, 'Alpha', 6)));
    await tick();
    expect(a.ed.state.doc.childCount).toBe(4);
    expect(writes).toBe(1);
    expect(at('s')).toEqual({ from: posOf(a.ed, 'omega'), to: posOf(a.ed, 'omega', 5) });
  }, 60_000);
});

describe('ride: a range starting at a paragraph’s end (the accepted exception)', () => {
  it('a letter typed at that end: the writing tab rewrites the entry in the same update; it resolves to the original words in both tabs', async () => {
    const w = await twoTabs(THREE);
    await w.suggest('r', w.t1, posOf(w.t1.ed, 'here.', 5), posOf(w.t1.ed, 'Second', 6), () => true);
    for (let i = 0; i < 3; i++) {
      const was = readAnchor(w.t1.body, 'r');
      w.t1.ed.view.dispatch(w.t1.ed.state.tr.insertText('Z', w.t1.ed.state.doc.child(0).nodeSize - 1));
      await tick();
      expect(w.queue).toHaveLength(1); // the letter and the rewrite: one update
      expect(readAnchor(w.t1.body, 'r')).not.toEqual(was);
      w.check('typed at the end, tab 1');
      await w.drain('typed at the end');
      w.placedInBoth('r');
    }
    expect(w.t2.ed.state.doc.child(0).textContent).toBe('Alpha omega here.ZZZ');
  });
});

describe('ride.ime: an IME composing next to and over a suggestion (Review Focus 5)', () => {
  /** A composition in tab 1 of six interim updates at `at` (the first replacing `over` characters), then its end. */
  async function compose(w: Awaited<ReturnType<typeof twoTabs>>, at: number, over: number, writes: { n: number }) {
    let composing = true;
    Object.defineProperty(w.t1.ed.view, 'composing', { get: () => composing, configurable: true }); // as caret-keeper.test.ts
    let len = over;
    for (const s of ['k', 'ka', 'kan', 'kanj', 'kanji', '漢']) {
      w.t1.ed.view.dispatch(w.t1.ed.state.tr.insertText(s, at, at + len).setMeta('composition', 1));
      len = s.length;
      await tick();
      await w.drain('interim');
    }
    expect(writes.n, 'anchor writes during the composition').toBe(0);
    composing = false;
    w.t1.ed.view.dispatch(w.t1.ed.state.tr.insertText('漢字', at, at + len));
    await tick();
    w.check('the end, tab 1');
    await w.drain('the end');
    delete (w.t1.ed.view as unknown as Record<string, unknown>).composing;
  }
  const counted = (body: Y.Doc) => {
    const writes = { n: 0 };
    anchorMap(body).observe((e, tr) => {
      if (tr.local) writes.n += e.keysChanged.size;
    });
    return writes;
  };

  it('next to it (at its first letter): no write during or after; on its words in both tabs', async () => {
    const w = await twoTabs(THREE);
    await w.suggest('s', w.t1, posOf(w.t1.ed, 'omega'), posOf(w.t1.ed, 'omega', 5), () => true);
    const writes = counted(w.t1.body);
    await compose(w, posOf(w.t1.ed, 'omega'), 0, writes);
    expect(w.t1.ed.state.doc.child(0).textContent).toBe('Alpha 漢字omega here.');
    expect(writes.n).toBe(0);
    w.placedInBoth('s');
  });

  it('over its words: no write during; detached at its end, in one write, in both tabs', async () => {
    const w = await twoTabs(THREE);
    await w.suggest('s', w.t1, posOf(w.t1.ed, 'omega'), posOf(w.t1.ed, 'omega', 5), () => true);
    const writes = counted(w.t1.body);
    await compose(w, posOf(w.t1.ed, 'omega'), 5, writes);
    expect(w.t1.ed.state.doc.child(0).textContent).toBe('Alpha 漢字 here.');
    expect(writes.n).toBe(1);
    for (const t of [w.t1, w.t2]) expect(readAnchor(t.body, 's')).toEqual({ detached: true, rev: 1 });
  });
});

/* Fix round 1 (review of Task 3). The ride ships dark: it is installed on every chapter editor (createChapterEditor,
   which ChapterEditor uses), whatever Suggest mode's switch says, so a tab of this build keeps any record's anchors
   right while an older build's tab, which has no ride, is the documented residue. */
describe('ride.dark: installed on every chapter editor, Suggest mode held back or not', () => {
  it('with Suggest mode turned off, a drift is re-pointed in the same update as the text', async () => {
    onDiffPath();
    setSuggestModeForTests(false);
    onTestFinished(() => setSuggestModeForTests(null));
    expect(suggestModeAvailable()).toBe(false);
    const w = await twoTabs(OPT);
    // the binding instance's own write is wrapped (an own property over y-tiptap's method)
    expect(Object.hasOwn(binding(w.t1.ed), '_prosemirrorChanged')).toBe(true);
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    const was = readAnchor(w.t1.body, 's');
    dragA(w.t1.ed);
    await tick();
    expect(w.queue).toHaveLength(1); // the text and the re-pointed anchors: one update
    expect(readAnchor(w.t1.body, 's')).not.toEqual(was);
    await w.drain('the drag');
    w.placedInBoth('s');
  });
});

/* The ride fails safe (review, 2026-12-12): its work before the binding's write reads every entry of the anchor map. An
   entry that is not an entry at all (a bad write, a future build's shape) must never stop the writer's keystrokes
   reaching Yjs: the ride logs once and the binding writes as it would without it. */
describe('ride.fail-safe: a malformed entry in the anchor map', () => {
  it('typing still reaches Yjs, and the ride says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    const c = mountChapter('One two.\n\nThree four.');
    await tick();
    anchorMap(c.body).set('bad', 'not an entry' as unknown as AnchorEntry);
    c.ed.commands.setTextSelection(1 + 'One'.length);
    await type(c.ed, 'xy');
    expect(fragmentText(c.frag)).toBe('Onexy two.\n\nThree four.');
    expect(c.ed.state.doc.textBetween(0, c.ed.state.doc.content.size, '|')).toBe('Onexy two.|Three four.');
    const ours = warn.mock.calls.filter((a) => String(a[0]).includes('suggest anchors'));
    expect(ours).toHaveLength(1);
  });
});

/* Review Focus 1, with the ride: a point at the chapter's end (anchored on the last character, assoc < 0). The tab
   that makes the edit re-points it; without the ride a split or the last character deleted leaves it unplaced
   (encode.end above). */
describe('ride.chapter-end: a point at the chapter’s end', () => {
  const atEnd: Own = (doc, r) => r.from === r.to && r.from === doc.content.size - 1;
  const setup = async () => {
    const w = await twoTabs(THREE);
    const end = w.t1.ed.state.doc.content.size - 1;
    await w.suggest('p', w.t1, end, end, atEnd);
    let writes = 0;
    anchorMap(w.t1.body).observe((e, tr) => {
      if (tr.local) writes += e.keysChanged.size;
    });
    return { w, writes: () => writes };
  };

  it('letters typed before it: nothing written; still at the end in both tabs', async () => {
    const { w, writes } = await setup();
    await typeAt(w.t1.ed, posOf(w.t1.ed, 'one'), 'ZZZZZ');
    await w.drain('typed');
    expect(w.t2.ed.state.doc.child(2).textContent).toBe('Third ZZZZZone ends.');
    expect(writes()).toBe(0);
    w.placedInBoth('p');
  });

  it('its paragraph split before it: detached in that update (fail closed), in both tabs', async () => {
    // the split leaves "Third " | "one ends."; the normalising appended to it moves the space into the new paragraph's
    // `pre`, rewriting both blocks whole in one step, which followByText never follows (two blocks changed): the
    // point's place is deleted by that transaction's own mapping, so it is detached, never moved
    const { w, writes } = await setup();
    w.t1.ed.view.dispatch(w.t1.ed.state.tr.split(posOf(w.t1.ed, 'one')));
    await tick();
    expect(w.queue).toHaveLength(1);
    expect(w.t1.ed.state.doc.child(3).attrs.pre).toBe(' \n\n');
    w.check('the split, tab 1');
    await w.drain('the split');
    expect(w.t2.ed.state.doc.childCount).toBe(4);
    expect(w.t2.ed.state.doc.child(3).textContent).toBe('one ends.');
    expect(writes()).toBe(1);
    for (const t of [w.t1, w.t2]) expect(readAnchor(t.body, 'p')).toEqual({ detached: true, rev: 1 });
  });

  it('its last character deleted: re-pointed in that update; at the new end in both tabs', async () => {
    const { w, writes } = await setup();
    const end = w.t1.ed.state.doc.content.size - 1;
    w.t1.ed.view.dispatch(w.t1.ed.state.tr.delete(end - 1, end));
    await tick();
    expect(w.queue).toHaveLength(1);
    w.check('the delete, tab 1');
    await w.drain('the delete');
    expect(w.t2.ed.state.doc.child(2).textContent).toBe('Third one ends');
    expect(writes()).toBe(1);
    w.placedInBoth('p');
  });
});

/* Review Focus 2, with the ride: a range across two paragraphs, and Backspace at the second one's start joins them
   (the break inside the range is deleted; its first and last characters stand). The ride keeps it on its own
   characters, which now read without the break; Task 4's words-equal check refuses to draw or accept them. */
describe('ride.join: Backspace joins the two paragraphs a range spans', () => {
  it('on its own characters (the break between them gone) in both tabs, never other words; never drawn or accepted there', async () => {
    const w = await twoTabs(THREE);
    const own: Own = (doc, r) => r.from === nthIn(doc, 'omega', 0) && r.to === nthIn(doc, 'Second', 0, 6);
    await w.suggest('r', w.t1, posOf(w.t1.ed, 'omega'), posOf(w.t1.ed, 'Second', 6), own, ['omega here.Second']);
    expect(w.at(w.t1, 'r')).not.toBeNull();
    w.placedInBoth('r'); // the control: before the join, drawn and acceptable in both tabs
    const at = w.t1.ed.state.doc.child(0).nodeSize + 1;
    w.t1.ed.view.dispatch(w.t1.ed.state.tr.setSelection(TextSelection.create(w.t1.ed.state.doc, at)));
    press(w.t1.ed, 'Backspace');
    await tick();
    expect(w.t1.ed.state.doc.child(0).textContent).toBe('Alpha omega here.Second para now.');
    w.check('the join, tab 1');
    await w.drain('the join');
    for (const t of [w.t1, w.t2]) {
      const r = w.at(t, 'r')!;
      expect(r).not.toBeNull();
      expect(plainBetween(t.ed.state.doc, r.from, r.to)).toBe('omega here.Second');
    }
    // Task 4 (carried pin): its words now read "omega here.Second", not its deleted "omega here.\nSecond"
    w.refusedInBoth('r');
  });
});

/* ---- Task 4: records carry `rev` and `place`; the page draws, and Accept takes, a suggestion only through its anchors
   and its own words (anchors.ts placedRange: the entry there, not detached, its `rev` the record's, resolving, and
   the text between its anchors exactly its deleted words). The first placing's search runs only for a record flagged
   `place: 'search'` (or written before `place` was: an older build's) that has no anchor entry. ---- */

const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
const searches = () => vi.mocked(placeSuggestion).mock.calls.length;
const drawnIn = (c: Chapter, id: string) => {
  const p = placedSuggestions(c.ed.state).get(id);
  return p ? { from: p.from, to: p.to } : null;
};
const recIn = (c: Chapter, id: string) => c.raw().find((x) => x.id === id) ?? null;
const acceptableIn = (c: Chapter, id: string) => {
  const r = recIn(c, id);
  return r ? placeInEditor(c.ed, r) : null;
};
const gateIn = (c: Chapter, id: string) => {
  const r = recIn(c, id);
  return r ? placedRange(placeOf(c.ed), c.ed.state.doc, c.body, r) : null;
};

/** Two tabs on one book: the chapter's body docs AND the spines linked, each doc's updates queued apart, so a test
 *  delivers the spine's and the body's messages in the order it picks. */
async function twoBooks(text: string) {
  const t1 = mountChapter(text);
  await tick();
  const body2 = new Y.Doc();
  Y.applyUpdate(body2, Y.encodeStateAsUpdate(t1.body));
  const spine2 = new Y.Doc();
  Y.applyUpdate(spine2, Y.encodeStateAsUpdate(t1.spine));
  const key = [...t1.spine.getMap('sections').keys()][0]!;
  const t2 = mountChapter('', { body: body2, spine: spine2, sec: spine2.getMap('sections').get(key) as Y.Map<unknown>, author: 'dev_b' });
  await tick();
  type M = { kind: 'body' | 'spine'; to: Y.Doc; u: Uint8Array };
  const queue: M[] = [];
  const link = (a: Y.Doc, b: Y.Doc, kind: M['kind']) =>
    a.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') queue.push({ kind, to: b, u });
    });
  link(t1.body, t2.body, 'body');
  link(t2.body, t1.body, 'body');
  link(t1.spine, t2.spine, 'spine');
  link(t2.spine, t1.spine, 'spine');
  /** Deliver the queued messages `pick` takes (all by default), one at a time, in order; the others stay queued. */
  const deliver = async (pick: (m: M) => boolean = () => true) => {
    let n = 0;
    for (let i = 0; i < queue.length; ) {
      if (++n > 500) throw new Error('more than 500 messages: a loop');
      const m = queue[i]!;
      if (!pick(m)) {
        i++;
        continue;
      }
      queue.splice(i, 1);
      Y.applyUpdate(m.to, m.u, 'remote');
      await tick();
    }
  };
  return { t1, t2, queue, deliver };
}

/** A suggestion made in Suggest mode in `c`: `s` typed at [from, to]. Returns its id. */
async function suggestIn(c: Chapter, from: number, to: number, s: string): Promise<string> {
  c.setMode('suggest');
  sel(c.ed, from, to);
  await type(c.ed, s);
  await tick();
  const r = c.raw();
  return String(r[r.length - 1]!.id);
}

describe('create: the spine record carries rev 1 and place "anchors", and its anchors go into the body', () => {
  it('no spine from, to or detached; the anchor entry is on its words with rev 1; drawn and acceptable there', async () => {
    const c = mountChapter(THREE);
    await tick();
    const id = await suggestIn(c, posOf(c.ed, 'omega'), posOf(c.ed, 'omega', 5), 'X');
    const r = recIn(c, id)!;
    expect(r).toMatchObject({ rev: 1, place: 'anchors', deleted: 'omega' });
    for (const f of ['from', 'to', 'detached']) expect(r, f).not.toHaveProperty(f);
    expect(readAnchor(c.body, id)).toMatchObject({ rev: 1 });
    const at = { from: posOf(c.ed, 'omega'), to: posOf(c.ed, 'omega', 5) };
    expect(resolveAnchors(placeOf(c.ed), c.ed.state.doc, readAnchor(c.body, id))).toEqual(at);
    expect(gateIn(c, id)).toEqual(at);
    expect(drawnIn(c, id)).toEqual(at);
    expect(acceptableIn(c, id)).toEqual(at);
  });
});

/* Task 7 fix round 1 (review): an anchor entry can outlive its record (Reject, then the toast's Undo puts back a clone
   with the same rev and place 'anchors') or precede it (the body's message before the spine's). The ride re-points every
   entry, record or not: an entry left on the items of the B line's "she said." reads the A line's after the A line is
   dragged past it (the binding keeps the common end), and the record coming back would pass the gate there. */
describe('ride.no-record: an entry without its record in this tab is ridden too (Task 7 fix round 1)', () => {
  it('Reject, the A line dragged past the suggested B line, then the Undo from the toast: never drawn or acceptable on the A line; on its own words', async () => {
    const w = await twoTabs(OPT, { spines: true });
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    w.placedInBoth('s');
    const back = rejectSectionRevisions(w.t1.spine, w.t1.sec);
    expect(back.n).toBe(1);
    await tick();
    await w.drain('the reject');
    w.refusedInBoth('s');
    dragA(w.t1.ed);
    await tick();
    expect(w.t1.ed.state.doc.child(1).textContent).toContain('said.A: "Go home now," she said.');
    w.check('the drag, tab 1');
    await w.drain('the drag');
    expect(back.restore()).toBe(true);
    await tick();
    w.check('the undo, tab 1');
    await w.drain('the undo');
    w.placedInBoth('s');
  });

  it('two tabs, the spine held: tab 2 has the entry, not the record, and drags the A line; released, after every message never on the A line; on its own words', async () => {
    const w = await twoTabs(OPT, { spines: true });
    const spine = (m: Msg) => m.label.startsWith('s');
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB, [], spine);
    expect(readAnchor(w.t2.body, 's')).toMatchObject({ rev: 1 });
    expect(readRawRevisions(w.t2.sec).map((r) => r.id)).toEqual([]);
    expect(w.queue.map((m) => m.label)).toEqual(['s1>2']);
    dragA(w.t2.ed);
    await tick();
    expect(w.t2.ed.state.doc.child(1).textContent).toContain('said.A: "Go home now," she said.');
    w.check('the drag, tab 2');
    await w.drain('the drag, the spine released');
    expect(readRawRevisions(w.t2.sec).map((r) => r.id)).toEqual(['s']);
    w.placedInBoth('s');
  });
});

describe('arrive: half-arrived records are never drawn and never searched', () => {
  it('arrive.spine-only: listed, never drawn, never searched; drawn once its anchors arrive', async () => {
    const w = await twoBooks(THREE);
    const id = await suggestIn(w.t1, posOf(w.t1.ed, 'omega'), posOf(w.t1.ed, 'omega'), 'n');
    expect(drawnIn(w.t1, id)).not.toBeNull();
    vi.mocked(placeSuggestion).mockClear();
    await w.deliver((m) => m.kind === 'spine');
    expect(readAnchor(w.t2.body, id)).toBeUndefined();
    // listed (the bar lists the section's suggestions: readSectionRevisions), as a suggestion of this build
    expect(w.t2.revisions().map((r) => [r.id, r.legacy, r.detached])).toEqual([[id, false, false]]);
    expect(drawnIn(w.t2, id)).toBeNull();
    expect(acceptableIn(w.t2, id)).toBeNull();
    w.t2.setMode('write'); // the editorial config told again: still nothing
    await tick();
    expect(drawnIn(w.t2, id)).toBeNull();
    expect(searches()).toBe(0);
    expect(recIn(w.t2, id)).not.toHaveProperty('detached');
    // the body's message: drawn where tab 1 draws it, still never searched
    await w.deliver();
    expect(drawnIn(w.t2, id)).toEqual(drawnIn(w.t1, id));
    expect(searches()).toBe(0);
  });

  it('arrive.anchors-only: the anchor entry is here, nothing is drawn; drawn once the record arrives', async () => {
    const w = await twoBooks(THREE);
    const id = await suggestIn(w.t1, posOf(w.t1.ed, 'omega'), posOf(w.t1.ed, 'omega'), 'n');
    vi.mocked(placeSuggestion).mockClear();
    await w.deliver((m) => m.kind === 'body');
    expect(readAnchor(w.t2.body, id)).toMatchObject({ rev: 1 });
    expect(w.t2.revisions()).toEqual([]);
    expect(placedSuggestions(w.t2.ed.state).size).toBe(0);
    await w.deliver();
    expect(drawnIn(w.t2, id)).toEqual(drawnIn(w.t1, id));
    expect(searches()).toBe(0);
  });

  it('arrive.future-items: anchors naming words not here yet are never drawn and never searched; drawn when the words arrive', async () => {
    const w = await twoBooks(THREE);
    // a third writer's words (another device), reaching tab 1 only
    const body3 = new Y.Doc();
    Y.applyUpdate(body3, Y.encodeStateAsUpdate(w.t1.body));
    const from3: Uint8Array[] = [];
    body3.on('update', (u: Uint8Array) => void from3.push(u));
    ((body3.getXmlFragment(BODY_ROOT).get(2) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'Brand fresh words. ');
    for (const u of from3) Y.applyUpdate(w.t1.body, u, 'remote');
    await tick();
    expect(w.t1.ed.state.doc.child(2).textContent).toBe('Brand fresh words. Third one ends.');
    const id = await suggestIn(w.t1, posOf(w.t1.ed, 'fresh'), posOf(w.t1.ed, 'fresh', 5), 'X');
    expect(drawnIn(w.t1, id)).not.toBeNull();
    vi.mocked(placeSuggestion).mockClear();
    await w.deliver();
    expect(w.t2.ed.state.doc.child(2).textContent).toBe('Third one ends.');
    expect(readAnchor(w.t2.body, id)).toMatchObject({ rev: 1 });
    expect(w.t2.revisions().map((r) => r.id)).toEqual([id]);
    expect(drawnIn(w.t2, id)).toBeNull();
    expect(acceptableIn(w.t2, id)).toBeNull();
    expect(searches()).toBe(0);
    expect(recIn(w.t2, id)).not.toHaveProperty('detached');
    expect(readAnchor(w.t2.body, id)).not.toHaveProperty('detached');
    // the third writer's words arrive
    for (const u of from3) Y.applyUpdate(w.t2.body, u, 'remote');
    await tick();
    await w.deliver();
    const p = drawnIn(w.t2, id)!;
    expect(plainBetween(w.t2.ed.state.doc, p.from, p.to)).toBe('fresh');
    expect(searches()).toBe(0);
  });

  it('arrive.rev-mismatch: the spine ahead after a grow: not drawn, Accept refuses; once the body arrives, both work', async () => {
    const w = await twoBooks(THREE);
    const id = await suggestIn(w.t1, posOf(w.t1.ed, 'omega'), posOf(w.t1.ed, 'omega'), 'n');
    await w.deliver();
    expect(drawnIn(w.t2, id)).toEqual(drawnIn(w.t1, id));
    // typing on grows it (its words "ne"): rev 2 on both halves
    await type(w.t1.ed, 'e');
    await tick();
    expect(w.t1.revisions().map((r) => r.proposed)).toEqual(['ne']);
    expect(recIn(w.t1, id)).toMatchObject({ rev: 2 });
    expect(readAnchor(w.t1.body, id)).toMatchObject({ rev: 2 });
    expect(drawnIn(w.t1, id)).not.toBeNull();
    await w.deliver((m) => m.kind === 'spine');
    expect(recIn(w.t2, id)).toMatchObject({ rev: 2 });
    expect(readAnchor(w.t2.body, id)).toMatchObject({ rev: 1 });
    expect(gateIn(w.t2, id)).toBeNull();
    expect(drawnIn(w.t2, id)).toBeNull();
    const before = w.t2.text();
    expect(acceptSuggestions(w.t2.ed, w.t2.spine, w.t2.sec, [id])).toMatchObject({ accepted: 0 });
    expect(w.t2.text()).toBe(before);
    await w.deliver();
    expect(drawnIn(w.t2, id)).toEqual(drawnIn(w.t1, id));
    expect(acceptSuggestions(w.t2.ed, w.t2.spine, w.t2.sec, [id])).toMatchObject({ accepted: 1, detached: 0 });
    expect(w.t2.text()).toBe(before.replace('omega', 'neomega'));
  });
});

/* Review Focus 3: a record an older build wrote (72b505f3: spine from/to, blocks, no `place`, no `rev`, no anchor
   entry) reads as `place: 'search'`: placed once by the unique rule (its words with their whole context, recorded once
   and standing once), then anchored; never drawn from its spine positions. */
describe('older-build.record: placed once by the unique rule, then anchored', () => {
  const P = 'In the quiet harbour town the sailors slept under fog while boats rocked gently all night.';
  /** The record as 72b505f3 wrote it, its spine positions on the `n`-th "slept". */
  const oldRecord = (c: Chapter, n: number) => {
    const place = placeOf(c.ed);
    const doc = c.ed.state.doc;
    const from = nth(c.ed, 'slept', n);
    const to = from + 5;
    return {
      id: 'sug_old1',
      author: 'dev_old',
      createdAt: '2026-12-11T09:00:00.000Z',
      updatedAt: '2026-12-11T09:00:00.000Z',
      from: relOf(place, from),
      to: relOf(place, to),
      blocks: [blockRelOf(place, doc, from), blockRelOf(place, doc, to)],
      slice: { content: [{ type: 'text', text: 'dozed' }], openStart: 0, openEnd: 0 },
      deleted: 'slept',
      context: contextAround(doc, from, to),
      occ: { n: 1 },
      marks: [],
    };
  };

  it('its words once in the chapter: one search, then its anchor entry and place "anchors"; drawn there, never searched again', async () => {
    const c = mountChapter(['Opening words.', P, 'Closing words.'].join('\n\n'));
    await tick();
    vi.mocked(placeSuggestion).mockClear();
    const r = oldRecord(c, 0);
    writeRawRevisions(c.spine, c.sec, (list) => [...list, r]);
    await tick();
    await tick();
    expect(searches()).toBe(1);
    const at = { from: nth(c.ed, 'slept', 0), to: nth(c.ed, 'slept', 0, 5) };
    expect(readAnchor(c.body, r.id)).toMatchObject({ rev: 1 });
    expect(resolveAnchors(placeOf(c.ed), c.ed.state.doc, readAnchor(c.body, r.id))).toEqual(at);
    expect(recIn(c, r.id)).toMatchObject({ place: 'anchors', rev: 1 });
    expect(drawnIn(c, r.id)).toEqual(at);
    expect(acceptableIn(c, r.id)).toEqual(at);
    // told again, typed elsewhere, Accept asked: never searched again
    c.setMode('write');
    await tick();
    sel(c.ed, posOf(c.ed, 'Closing'));
    await type(c.ed, 'Z');
    await tick();
    expect(searches()).toBe(1);
    expect(acceptSuggestions(c.ed, c.spine, c.sec, [r.id])).toMatchObject({ accepted: 1 });
    expect(c.text()).toContain('the sailors dozed under fog');
    expect(searches()).toBe(1);
  });

  it('a second copy of its words and context: detached, never a guess, never drawn from its spine positions', async () => {
    const c = mountChapter(['Opening words.', P, P, 'Closing words.'].join('\n\n'));
    await tick();
    vi.mocked(placeSuggestion).mockClear();
    // its spine positions on the second copy (an older build's drift could leave them on either)
    const r = oldRecord(c, 1);
    writeRawRevisions(c.spine, c.sec, (list) => [...list, r]);
    await tick();
    await tick();
    expect(searches()).toBe(1);
    expect(readAnchor(c.body, r.id)).toEqual({ detached: true, rev: 1 });
    expect(recIn(c, r.id)).toMatchObject({ place: 'anchors', rev: 1 });
    expect(drawnIn(c, r.id)).toBeNull();
    expect(acceptableIn(c, r.id)).toBeNull();
    const before = c.text();
    expect(acceptSuggestions(c.ed, c.spine, c.sec, [r.id])).toMatchObject({ accepted: 0 });
    expect(c.text()).toBe(before);
    expect(searches()).toBe(1);
  });
});

describe('accept.words-guard: anchors that resolve onto other text', () => {
  it('Accept returns accepted 0 and leaves the page as it was; nothing is drawn', async () => {
    const c = mountChapter(THREE);
    await tick();
    const id = await suggestIn(c, posOf(c.ed, 'omega'), posOf(c.ed, 'omega', 5), 'X');
    expect(drawnIn(c, id)).not.toBeNull();
    // its anchor entry put onto "Secon" (the same rev): it resolves, onto words that are not its own
    const enc = encodeAnchors(placeOf(c.ed), c.ed.state.doc, posOf(c.ed, 'Second'), posOf(c.ed, 'Second', 5))!;
    writeAnchor(c.body, id, { ...enc, rev: 1 });
    expect(resolveAnchors(placeOf(c.ed), c.ed.state.doc, readAnchor(c.body, id))).not.toBeNull();
    c.setMode('write');
    await tick();
    expect(gateIn(c, id)).toBeNull();
    expect(drawnIn(c, id)).toBeNull();
    const before = c.text();
    const doc = c.ed.state.doc;
    expect(acceptSuggestions(c.ed, c.spine, c.sec, [id])).toMatchObject({ accepted: 0 });
    expect(c.ed.state.doc).toBe(doc);
    expect(c.text()).toBe(before);
    expect(c.revisions().map((r) => r.id)).toEqual([id]);
  });
});

/* The ledger's carried pins: a tab WITHOUT the ride (an older build's tab; here the ride taken off the binding: the
   ride is an own property over y-tiptap's method) lets the binding's own text difference move a range onto other
   text. The gate refuses it: never drawn or accepted on words other than its own. */
const noRide = (ed: Editor) => {
  delete (binding(ed) as unknown as Record<string, unknown>)._prosemirrorChanged;
  expect(Object.hasOwn(binding(ed), '_prosemirrorChanged')).toBe(false);
};
/** A record over [from, to] of `c`'s page, as creation writes it: its anchor entry and its spine record, rev 1. */
async function recordAt(c: Chapter, id: string, from: number, to: number): Promise<void> {
  const doc = c.ed.state.doc;
  writeAnchor(c.body, id, { ...encodeAnchors(placeOf(c.ed), doc, from, to)!, rev: 1 });
  const rec = { id, author: 'dev_a', createdAt: '2026-12-11T10:00:00.000Z', updatedAt: '2026-12-11T10:00:00.000Z', rev: 1, place: 'anchors', slice: null, deleted: plainBetween(doc, from, to), context: contextAround(doc, from, to), occ: null, marks: [] };
  writeRawRevisions(c.spine, c.sec, (list) => [...list, rec]);
  await tick();
}

describe('the gate without the ride (carried pins)', () => {
  it('the neighbour letter: an "o" typed right before "omega" is taken into the range by the binding’s diff: refused; with the ride, drawn on "omega"', async () => {
    for (const ride of [false, true]) {
      const c = mountChapter(THREE);
      await tick();
      if (!ride) noRide(c.ed);
      await recordAt(c, 's', posOf(c.ed, 'omega'), posOf(c.ed, 'omega', 5));
      expect(drawnIn(c, 's')).not.toBeNull();
      sel(c.ed, posOf(c.ed, 'omega'));
      await type(c.ed, 'o');
      await tick();
      expect(c.ed.state.doc.child(0).textContent).toBe('Alpha oomega here.');
      const r = resolveAnchors(placeOf(c.ed), c.ed.state.doc, readAnchor(c.body, 's'))!;
      if (!ride) {
        expect(plainBetween(c.ed.state.doc, r.from, r.to), 'without the ride').toBe('oomega'); // the diff's limit
        expect(gateIn(c, 's')).toBeNull();
        expect(drawnIn(c, 's')).toBeNull();
        expect(acceptableIn(c, 's')).toBeNull();
      } else {
        const at = { from: posOf(c.ed, 'omega'), to: posOf(c.ed, 'omega', 5) };
        expect(gateIn(c, 's'), 'with the ride').toEqual(at);
        expect(drawnIn(c, 's')).toEqual(at);
        expect(acceptableIn(c, 's')).toEqual(at);
      }
      c.destroy();
    }
  });

  it('the paragraph-end exception: a letter typed exactly at the end a range starts at is taken in: refused', async () => {
    const c = mountChapter(THREE);
    await tick();
    noRide(c.ed);
    const from = posOf(c.ed, 'here.', 5);
    await recordAt(c, 'r', from, posOf(c.ed, 'Second', 6));
    expect(recIn(c, 'r')).toMatchObject({ deleted: '\nSecond' });
    expect(drawnIn(c, 'r')).not.toBeNull();
    c.ed.view.dispatch(c.ed.state.tr.insertText('Z', from));
    await tick();
    const r = resolveAnchors(placeOf(c.ed), c.ed.state.doc, readAnchor(c.body, 'r'))!;
    expect(plainBetween(c.ed.state.doc, r.from, r.to)).toBe('Z\nSecond');
    expect(gateIn(c, 'r')).toBeNull();
    expect(drawnIn(c, 'r')).toBeNull();
    expect(acceptableIn(c, 'r')).toBeNull();
  });
});

/* ---- Task 5: undo and redo re-point a suggestion's anchors onto the words they bring back (design "Undo and redo
   [call]", P4, P5). The writing tab's ride re-points an anchor onto the items a change wrote; an undo deletes those and
   brings back the old words as new items (Yjs `redone`, local only, never encoded). Each undo stack item of this tab
   carries the anchors as they were before its change; when it is popped the tab resolves them (following `redone`)
   and, when they hold the suggestion's own words, writes them again on the items now there, in the undo's own update.
   (Not the update after it, as the design's P5 allowed: in that window the drag's redo left the anchors on items the
   binding had kept for the A line's identical "she said.", so tab 2 drew the suggestion on the A line for one
   message. Observed in this file's two-tab undo.drag before the write moved into the undo's transaction.) ---- */

describe('undo: undo and redo put a suggestion back on the words they bring back (Task 5)', () => {
  const ops: [string, (ed: Editor) => void][] = [
    ['undo.drag', (ed) => dragA(ed)],
    [
      'undo.split',
      // ProseMirror's split of the paragraph (splitBlock's step; the studio's Enter writes a new line inside it, and
      // a second one is split by the normalising when the caret leaves: a whole-block replace)
      (ed) => ed.view.dispatch(ed.state.tr.split(nth(ed, ' B:', 0))),
    ],
    [
      'undo.join',
      (ed) => {
        sel(ed, pStart(ed));
        press(ed, 'Backspace');
      },
    ],
  ];
  const docText = (ed: Editor) => ed.state.doc.textBetween(0, ed.state.doc.content.size, '\n');
  const step = (ed: Editor, s: 'undo' | 'redo') => expect(ed.commands[s](), s).toBe(true);
  /** Two tabs on OPT, a suggestion on the B line's "said", placed in both; then `op` in tab 1, its own undo step. */
  async function changed(op: (ed: Editor) => void) {
    const w = await twoTabs(OPT);
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    w.placedInBoth('s');
    const before = { text: docText(w.t1.ed), at: w.at(w.t1, 's') };
    // the caret is in the paragraph before the change, so a redo leaves it there (y-tiptap's own caret, kept past the
    // suggestions' redraw since 2026-12-22: revision-suggest-undo-caret.test.ts). With the caret elsewhere the redone
    // paragraph is normalised at once, as in any chapter: the case below
    sel(w.t1.ed, pStart(w.t1.ed));
    undoManager(w.t1.ed)?.stopCapturing();
    op(w.t1.ed);
    await tick();
    undoManager(w.t1.ed)?.stopCapturing();
    const after = { text: docText(w.t1.ed), at: w.at(w.t1, 's') };
    expect(after.text, 'the change made').not.toBe(before.text);
    w.placedIn(w.t1, 's'); // the ride: on its words after the change (Task 3)
    return { w, before, after };
  }

  it.each(ops)('%s, single-tab: after undo drawn on its words; after redo where the redo put them (twice)', async (_n, op) => {
    const { w, before, after } = await changed(op);
    const t = w.t1;
    for (const round of [1, 2]) {
      step(t.ed, 'undo');
      await tick();
      expect(docText(t.ed), `undo ${round}: the text`).toBe(before.text);
      w.placedIn(t, 's');
      expect(w.at(t, 's'), `undo ${round}: where`).toEqual(before.at);
      step(t.ed, 'redo');
      await tick();
      expect(docText(t.ed), `redo ${round}: the text`).toBe(after.text);
      w.placedIn(t, 's');
      expect(w.at(t, 's'), `redo ${round}: where`).toEqual(after.at);
    }
  });

  it.each(ops)('%s, two tabs: tab 2 on its own words or nothing after every message; drawn on them after the last', async (_n, op) => {
    const { w } = await changed(op);
    const kinds: string[] = [];
    w.t2.body.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.origin === 'remote') kinds.push(anchorsOnly(tr) ? 'anchors' : 'text');
    });
    w.check('the change, tab 1');
    await w.drain('the change');
    w.placedInBoth('s');
    for (const s of ['undo', 'redo', 'undo', 'redo'] as const) {
      kinds.length = 0;
      step(w.t1.ed, s);
      await tick();
      w.check(`${s}, tab 1`);
      // the undo's (redo's) own update carries the anchors: tab 2 draws it on its words from that message on
      const first = w.queue.shift()!;
      expect(first.label).toBe('1>2');
      Y.applyUpdate(first.to, first.u, 'remote');
      await tick();
      w.check(`${s}, its own message`);
      w.placedIn(w.t2, 's');
      await w.drain(s);
      expect(docText(w.t2.ed), `${s}: the same text in both tabs`).toBe(docText(w.t1.ed));
      // one message: the text and the anchors together (no anchors-only message after it)
      expect(kinds, `${s}: the messages tab 2 got`).toEqual(['text']);
      w.placedInBoth('s');
    }
  });

  it('undo.drag with the caret in another paragraph before it: the redone paragraph is normalised (its leading space goes), and the suggestion stays on its own words in both tabs', async () => {
    const w = await twoTabs(OPT);
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    sel(w.t1.ed, 1);
    undoManager(w.t1.ed)?.stopCapturing();
    dragA(w.t1.ed);
    await tick();
    undoManager(w.t1.ed)?.stopCapturing();
    const dragged = docText(w.t1.ed);
    await w.drain('the change');
    for (const s of ['undo', 'redo'] as const) {
      step(w.t1.ed, s);
      await tick();
      w.check(`${s}, tab 1`);
      await w.drain(s);
      w.placedInBoth('s');
    }
    expect(docText(w.t1.ed)).toBe(dragged.replace('\n B:', '\nB:'));
    expect(docText(w.t2.ed)).toBe(docText(w.t1.ed));
  });

  /* Task 7, found by property.two-tab-drag (seed 1473296979): the B line itself dragged to the start. The binding keeps
     the paragraph's common end ('," she said.'), so the items of B's "said" stay where they were and now read the A
     line's "said"; the ride detaches the suggestion (its words moved, the mapping deleted them). The undo puts the B
     line back on those items and re-points the anchors there (its own words). The redo moves the B line again: the
     items stay under the A line's "said", so the entry the redo item carries (detached, as it stood before the undo)
     must be written back, never left on items that now read other words. */
  it('undo.drag-own, single tab and the other tab: the suggested line itself dragged, undone, redone: never on the A line', async () => {
    const w = await twoTabs(OPT);
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    sel(w.t1.ed, pStart(w.t1.ed)); // (as `changed` above)
    undoManager(w.t1.ed)?.stopCapturing();
    dragB(w.t1.ed);
    await tick();
    undoManager(w.t1.ed)?.stopCapturing();
    w.check('the drag, tab 1');
    expect(readAnchor(w.t1.body, 's')).toEqual({ detached: true, rev: 1 });
    await w.drain('the drag');
    for (const s of ['undo', 'redo', 'undo', 'redo'] as const) {
      step(w.t1.ed, s);
      await tick();
      w.check(`${s}, tab 1`);
      await w.drain(s);
      expect(docText(w.t2.ed), `${s}: the same text in both tabs`).toBe(docText(w.t1.ed));
      if (s === 'undo') w.placedInBoth('s');
      else w.refusedInBoth('s');
    }
  });

  /* Final review I1: the redo of undo.drag-own after a Reject. The redo item carries the entry as it stood before the
     undo (detached by the drag's ride); with the record gone (Reject leaves the entry) the redo used to skip the id, so
     the entry stayed on the items the binding kept, which the redo puts under the A line's identical "said"; the
     toast's Undo brings the record back at the same rev, the words check passes, and it was drawn and acceptable on
     the A line. A stored detached entry is written back detached, record or not. */
  it.each([
    ['single tab', false],
    ['two tabs', true],
  ] as const)('undo.drag-own after a Reject, %s: drag, undo, Reject, redo, the toast’s Undo: never drawn or acceptable on the A line', async (_n, deliverEach) => {
    const w = await twoTabs(OPT, { spines: true });
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    w.placedInBoth('s');
    const um = undoManager(w.t1.ed)!;
    const after = async (when: string) => {
      await tick();
      w.check(`${when}, tab 1`);
      if (deliverEach) await w.drain(when);
    };
    um.stopCapturing();
    dragB(w.t1.ed);
    um.stopCapturing();
    await after('the drag');
    expect(readAnchor(w.t1.body, 's'), 'the drag detached it').toEqual({ detached: true, rev: 1 });
    step(w.t1.ed, 'undo');
    await after('the undo');
    w.placedIn(w.t1, 's');
    const back = rejectSectionRevisions(w.t1.spine, w.t1.sec);
    expect(back.n).toBe(1);
    await after('the reject');
    expect(readAnchor(w.t1.body, 's'), 'Reject leaves the entry').toMatchObject({ rev: 1 });
    step(w.t1.ed, 'redo');
    await after('the redo');
    expect(w.t1.ed.state.doc.child(1).textContent, 'the B line at the start again').toMatch(/^ ?B:/);
    expect(readAnchor(w.t1.body, 's'), 'the redo writes the stored detached entry back').toEqual({ detached: true, rev: 1 });
    expect(back.restore()).toBe(true);
    await after('the toast’s undo');
    await w.drain('the rest');
    expect(docText(w.t2.ed), 'the same text in both tabs').toBe(docText(w.t1.ed));
    w.refusedInBoth('s');
  });

  /* The rule for a stored PLACED entry whose record is not here (Rejected) when an undo or redo pops it: written again
     only where both its anchors' characters are ones the pop brought back (`redone`), else detached. Each op, its
     undo and redo with a Reject in between, then the toast's Undo: after every step and every message, both tabs on
     its own words or nothing. */
  const noRecordOps: [string, (ed: Editor) => void][] = [...ops, ['undo.drag-own', (ed) => dragB(ed)]];
  const orders: [string, readonly ('op' | 'undo' | 'redo' | 'reject')[]][] = [
    ['op, Reject, undo, redo, undo', ['op', 'reject', 'undo', 'redo', 'undo']],
    ['op, undo, Reject, redo, undo', ['op', 'undo', 'reject', 'redo', 'undo']],
  ];
  for (const [order, seq] of orders)
    it.each(noRecordOps)(`no-record, %s: ${order}, then the toast’s Undo: on its own words or nothing after every message`, async (_n, op) => {
      const w = await twoTabs(OPT, { spines: true });
      await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
      w.placedInBoth('s');
      const um = undoManager(w.t1.ed)!;
      let back: { n: number; restore: () => boolean } | null = null;
      for (const s of seq) {
        if (s === 'op') {
          um.stopCapturing();
          op(w.t1.ed);
          um.stopCapturing();
        } else if (s === 'reject') back = rejectSectionRevisions(w.t1.spine, w.t1.sec);
        else step(w.t1.ed, s);
        await tick();
        w.check(`${s}, tab 1`);
        await w.drain(s);
      }
      expect(back?.n).toBe(1);
      expect(back!.restore()).toBe(true);
      await tick();
      w.check('the toast’s undo, tab 1');
      await w.drain('the toast’s undo');
      expect(docText(w.t2.ed), 'the same text in both tabs').toBe(docText(w.t1.ed));
      // where its record is back, it is placed on its own words or refused in both tabs alike
      expect(w.gate(w.t2, 's') !== null, 'the same verdict in both tabs').toBe(w.gate(w.t1, 's') !== null);
    });

  // the ride's undo wrapper runs an undo whose item carries anchor entries inside one transaction, where the pop (and
  // y-tiptap's hand-over of the item's saved caret) comes before the page shows the undo; without entries the call is
  // left bare. The wrapper puts the caret back as the bare call places it. Compared with the same chapter holding a
  // suggestion elsewhere (in the closing paragraph, which no step here touches: its item carries no entry, the call is
  // bare, and the suggestions' plugin does the same work). Not with a chapter holding none: there the drag's first redo
  // puts the caret at 1, with a suggestion anywhere at 32, at 81466a02 too (before this wrapper; observed with a probe,
  // task-5-report.md): the suggestions' plugin's own placing transaction clears the caret y-tiptap's pop left over.
  const caretOps: [string, (ed: Editor) => void][] = [
    ['drag', (ed) => dragA(ed)],
    [
      'split',
      (ed) => {
        const at = nth(ed, ' B:', 0);
        sel(ed, at);
        ed.view.dispatch(ed.state.tr.split(at));
      },
    ],
    [
      'join',
      (ed) => {
        sel(ed, pStart(ed));
        press(ed, 'Backspace');
      },
    ],
  ];
  it.each(caretOps)('undo.caret, %s: undo and redo put the caret where the bare call puts it (a suggestion elsewhere)', async (_n, op) => {
    if (_n === 'drag') onDiffPath(); // the item must carry an entry: the drag must move the anchors
    const w = await twoTabs(OPT);
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    const plain = mountChapter(OPT);
    await tick();
    await recordAt(plain, 'c', nth(plain.ed, 'Closing', 0), nth(plain.ed, 'Closing', 0, 7));
    await tick();
    const start = docText(w.t1.ed);
    const runs: { text: string; caret: [string, number, number][] }[] = [];
    for (const [ed, withSuggestion] of [
      [w.t1.ed, true],
      [plain.ed, false],
    ] as const) {
      expect(docText(ed), 'the same chapter').toBe(start);
      const um = undoManager(ed) as unknown as { stopCapturing: () => void; undoStack: { meta: Map<unknown, unknown> }[] };
      um.stopCapturing();
      op(ed);
      await tick();
      um.stopCapturing();
      const carried = (um.undoStack.at(-1)?.meta.get(UNDO_META) as Map<string, unknown> | undefined)?.size ?? 0;
      expect(carried > 0, withSuggestion ? 'the item carries the entry (wrapped)' : 'no entry (bare)').toBe(withSuggestion);
      if (!withSuggestion) expect(drawnIn(plain, 'c'), 'the other suggestion drawn').not.toBeNull();
      const caret: [string, number, number][] = [];
      for (const s of ['undo', 'redo', 'undo', 'redo'] as const) {
        step(ed, s);
        await tick();
        caret.push([s, ed.state.selection.anchor, ed.state.selection.head]);
      }
      runs.push({ text: docText(ed), caret });
    }
    expect(runs[0], 'wrapped vs bare').toEqual(runs[1]);
  });

  it('accept.undo, two tabs: Accept in tab 1, then its Undo: tab 2 on its own words or nothing after every message; drawn again in both', async () => {
    const w = await twoTabs(OPT, { spines: true });
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    w.placedInBoth('s');
    const before = docText(w.t1.ed);
    expect(acceptSuggestions(w.t1.ed, w.t1.spine, w.t1.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await tick();
    w.check('Accept, tab 1');
    await w.drain('Accept');
    for (const t of [w.t1, w.t2]) {
      expect(t.ed.state.doc.child(1).textContent, 'its words taken out').toBe(OP.slice(0, OP.lastIndexOf('said')) + '.');
      expect(t.raw(), 'the record taken').toEqual([]);
    }
    for (const s of ['undo', 'redo', 'undo'] as const) {
      step(w.t1.ed, s);
      await tick();
      w.check(`Accept's ${s}, tab 1`);
      await w.drain(`Accept's ${s}`);
      expect(docText(w.t2.ed), `${s}: the same text in both tabs`).toBe(docText(w.t1.ed));
      if (s === 'redo') {
        for (const t of [w.t1, w.t2]) expect(t.raw(), 'redo: the record taken again').toEqual([]);
        continue;
      }
      expect(docText(w.t1.ed), `${s}: the words back`).toBe(before);
      w.placedInBoth('s');
    }
  });

  /** The records in a tab's section, by id. */
  const ids = (t: Chapter) => t.raw().map((r) => r.id as string).sort();
  /** Undo / redo in tab 1, tab 2 checked after every message, then the text and the records in both tabs. */
  const walk = async (w: Awaited<ReturnType<typeof twoTabs>>, steps: readonly { s: 'undo' | 'redo'; text: string; recs: string[]; next?: 'undo' | 'redo' }[]) => {
    for (const [i, { s, text, recs, next }] of steps.entries()) {
      const name = `${s} #${i + 1}`;
      if (next) expect(revisionStepNext(w.t1.ed, next), `${name}: an Accept next on ${next}`).toBe(true);
      step(w.t1.ed, s);
      await tick();
      w.check(`${name}, tab 1`);
      await w.drain(name);
      for (const t of [w.t1, w.t2]) {
        expect(docText(t.ed), `${name}: the text`).toBe(text);
        expect(ids(t), `${name}: the records`).toEqual(recs);
      }
      for (const id of recs) w.placedInBoth(id);
    }
  };

  it('accept.undo.after-a-letter, two tabs: Accept, a letter in its own step, then undo, undo, redo, redo: the record back after the second undo, the Accept next on redo, the record taken again after the last redo', async () => {
    const w = await twoTabs(OPT, { spines: true });
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    w.placedInBoth('s');
    const um = undoManager(w.t1.ed)!;
    const before = docText(w.t1.ed);
    um.stopCapturing();
    expect(acceptSuggestions(w.t1.ed, w.t1.spine, w.t1.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await tick();
    w.check('Accept, tab 1');
    await w.drain('Accept');
    um.stopCapturing();
    const accepted = docText(w.t1.ed);
    sel(w.t1.ed, w.t1.ed.state.doc.content.size - 1);
    await type(w.t1.ed, 'Z');
    w.check('the letter, tab 1');
    await w.drain('the letter');
    um.stopCapturing();
    const typed = docText(w.t1.ed);
    expect(typed, 'the letter typed').toBe(accepted + 'Z');
    expect(ids(w.t2), 'the record taken').toEqual([]);
    await walk(w, [
      { s: 'undo', text: accepted, recs: [] },
      { s: 'undo', text: before, recs: ['s'], next: 'undo' },
      { s: 'redo', text: accepted, recs: [], next: 'redo' },
      { s: 'redo', text: typed, recs: [] },
    ]);
  });

  it('accept.undo.two-accepts, two tabs: two Accepts in a row, undone and redone: each record back after its own undo and taken again after its own redo', async () => {
    const w = await twoTabs(OPT, { spines: true });
    await w.suggest('s', w.t1, nth(w.t1.ed, 'said', 1), nth(w.t1.ed, 'said', 1, 4), onB);
    await w.suggest('t', w.t1, nth(w.t1.ed, 'Closing', 0), nth(w.t1.ed, 'Closing', 0, 7), () => true);
    w.placedInBoth('s');
    w.placedInBoth('t');
    const um = undoManager(w.t1.ed)!;
    const before = docText(w.t1.ed);
    const texts: string[] = [];
    for (const id of ['s', 't']) {
      um.stopCapturing();
      expect(acceptSuggestions(w.t1.ed, w.t1.spine, w.t1.sec, [id]), id).toEqual({ accepted: 1, detached: 0 });
      await tick();
      w.check(`Accept ${id}, tab 1`);
      await w.drain(`Accept ${id}`);
      texts.push(docText(w.t1.ed));
    }
    um.stopCapturing();
    expect(ids(w.t2), 'both records taken').toEqual([]);
    await walk(w, [
      { s: 'undo', text: texts[0], recs: ['t'], next: 'undo' },
      { s: 'undo', text: before, recs: ['s', 't'], next: 'undo' },
      { s: 'redo', text: texts[0], recs: ['t'], next: 'redo' },
      { s: 'redo', text: texts[1], recs: [], next: 'redo' },
    ]);
  });

  it.each(ops)('%s, undo.reload: tab 1 rebuilt from its encoded state (no `redone`) after the undo: drawn on its words', async (_n, op) => {
    const { w, before } = await changed(op);
    step(w.t1.ed, 'undo');
    await tick();
    const d = new Y.Doc();
    Y.applyUpdate(d, Y.encodeStateAsUpdate(w.t1.body));
    const t3 = mountChapter('', { body: d });
    writeRawRevisions(t3.spine, t3.sec, () => w.t1.raw().map((r) => ({ ...r })));
    await tick();
    await tick();
    expect(docText(t3.ed)).toBe(before.text);
    w.placedIn(t3, 's', 'tab 1 reloaded');
    expect(onB(t3.ed.state.doc, w.at(t3, 's')!), 'on the B line').toBe(true);
    expect(w.at(t3, 's')).toEqual(before.at);
  });
});

/* Task 6 (design "Carry, History restore, copies"): a split, a join and History's one-chapter restore delete the moved
   or restored records' anchor entries in the body-doc transaction that writes their text, and flag them `place:
   'search'`; every copy is sealed on the COPY (placed: `place: 'search'` with the context and occ read now; unplaced:
   detached), and making it never changes the live book. A record flagged for search is placed once, by the unique
   rule, when its chapter is first opened. */
describe('Task 6: carry, History restore and copies place a moved suggestion once; a copy never changes the live book', () => {
  type Rec = Record<string, unknown>;
  let cl: Closure;
  beforeAll(async () => {
    cl = await loadClosure();
  });
  const CORE6 = 'Again and again the old man smiled at the dog and the boy in the yard today';
  const ONE6 = ['Opening words of the chapter.', `First time: ${CORE6}.`, 'Closing words of the chapter.'].join('\n\n');
  const TWICE6 = ['Opening words of the chapter.', `First time: ${CORE6}.`, `Then: ${CORE6}.`, 'Closing words of the chapter.'].join('\n\n');
  const t = (s: string) => s;
  function book6(sections: [string, string][]): Y.Doc {
    const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
    const base = { kind: 'body', type: 'chapter', subtitle: '', included: true, scenes: [] };
    f.sections = sections.map(([id, content], i) => ({ ...base, id, title: `Chapter ${i + 1}`, number: String(i + 1), content }));
    return importBook(f).ydoc;
  }
  const keyOf6 = (ydoc: Y.Doc, id: string) => sectionKeys(ydoc).find((k) => String((sectionByKey(ydoc, k) as unknown as Y.Map<unknown>).get('id')) === id)!;
  const secOf6 = (ydoc: Y.Doc, id: string) => sectionByKey(ydoc, keyOf6(ydoc, id)) as unknown as Y.Map<unknown>;
  const bodyOf6 = (ydoc: Y.Doc, id: string) => bodyDoc(ydoc, keyOf6(ydoc, id))!;
  const mountOn6 = (ydoc: Y.Doc, id: string) => mountChapter('', { body: bodyOf6(ydoc, id), spine: ydoc, sec: secOf6(ydoc, id) });
  const recOf6 = (ydoc: Y.Doc, secId: string, id: string) => readRawRevisions(secOf6(ydoc, secId)).find((r) => r.id === id) ?? null;
  const sv = (d: Y.Doc) => Buffer.from(Y.encodeStateVector(d)).toString('hex');
  const throughBackup6 = (book: Rec): Y.Doc => importBook(parseBackup(backupJson(book))!).ydoc;
  const copyRecs = (book: Rec, secId: string) => ((book.sections as Rec[]).find((s) => s.id === secId)!.revisions as Rec[] | undefined) ?? [];
  /** A suggestion "XX" on the `n`-th "smiled" of section `secId`, made in an editor on the book's body; the editor is
   *  closed after. Returns its id. */
  async function suggested6(ydoc: Y.Doc, secId = 'ch1', n = 0): Promise<string> {
    const ch = mountOn6(ydoc, secId);
    await tick();
    const id = await suggestIn(ch, nth(ch.ed, 'smiled', n), nth(ch.ed, 'smiled', n, 6), 'XX');
    expect(drawnIn(ch, id), 'placed where it was made').toEqual({ from: nth(ch.ed, 'smiled', n), to: nth(ch.ed, 'smiled', n, 6) });
    cleanupChapters();
    return id;
  }
  /** Each body-doc transaction during `fn` that touched the anchor map: whether it also wrote the chapter's text. */
  function anchorWrites(body: Y.Doc, fn: () => void): { text: boolean }[] {
    const map = body.share.get(ANCHORS);
    const out: { text: boolean }[] = [];
    const on = (tr: Y.Transaction) => {
      let anchors = false;
      let text = false;
      for (const ty of tr.changed.keys()) {
        let x = ty as Y.AbstractType<unknown>;
        while (x._item) x = x._item.parent as Y.AbstractType<unknown>;
        if (map && x === map) anchors = true;
        else text = true;
      }
      if (anchors) out.push({ text });
    };
    body.on('afterTransaction', on);
    try {
      fn();
    } finally {
      body.off('afterTransaction', on);
    }
    return out;
  }
  /** Section `secId` opened in an editor: record `id` placed once by the unique rule (one search, its anchor entry and
   *  `place: 'anchors'`), drawn and acceptable on the `n`-th "smiled", and never searched again (told again, typed
   *  elsewhere); Accept gives the Write-mode text. */
  async function placedOnce(ydoc: Y.Doc, secId: string, id: string, n = 0): Promise<void> {
    vi.mocked(placeSuggestion).mockClear();
    const ch = mountOn6(ydoc, secId);
    await tick();
    await tick();
    const at = { from: nth(ch.ed, 'smiled', n), to: nth(ch.ed, 'smiled', n, 6) };
    expect(searches(), 'one search, at the first placing').toBe(1);
    expect(recIn(ch, id), 'anchored').toMatchObject({ place: 'anchors' });
    expect(resolveAnchors(placeOf(ch.ed), ch.ed.state.doc, readAnchor(ch.body, id))).toEqual(at);
    expect(drawnIn(ch, id)).toEqual(at);
    expect(acceptableIn(ch, id)).toEqual(at);
    ch.setMode('suggest');
    await tick();
    ch.setMode('write');
    sel(ch.ed, posOf(ch.ed, 'words'));
    await type(ch.ed, 'Z');
    await tick();
    expect(searches(), 'never searched again').toBe(1);
    const before = ch.text();
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, [id])).toMatchObject({ accepted: 1 });
    const i = before.split('smiled', n + 1).join('smiled').length;
    expect(ch.text()).toBe(before.slice(0, i) + 'XX' + before.slice(i + 6));
    cleanupChapters();
  }
  /** Section `secId` opened: record `id` is detached, never drawn, Accept refuses and changes nothing. */
  async function detachedOnOpen(ydoc: Y.Doc, secId: string, id: string): Promise<void> {
    const ch = mountOn6(ydoc, secId);
    await tick();
    await tick();
    const r = recIn(ch, id)!;
    const e = readAnchor(ch.body, id) as { detached?: boolean } | undefined;
    expect(r.detached === true || e?.detached === true, 'detached').toBe(true);
    expect(drawnIn(ch, id)).toBeNull();
    expect(acceptableIn(ch, id)).toBeNull();
    const before = ch.text();
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, [id])).toMatchObject({ accepted: 0 });
    expect(ch.text()).toBe(before);
    cleanupChapters();
  }

  it('carry.split-places-once: the kept chapter drops the entry in the text\'s own transaction; flagged for search, placed once on its own words', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const id = await suggested6(ydoc);
    expect(readAnchor(bodyOf6(ydoc, 'ch1'), id), 'an entry before the split').toBeDefined();
    const content = chapterText(ydoc, keyOf6(ydoc, 'ch1'))!;
    let done: ReturnType<typeof chopSplit> = null;
    const writes = anchorWrites(bodyOf6(ydoc, 'ch1'), () => {
      done = chopSplit({ c: cl, ydoc, t, activeId: 'ch1' }, 'ch1', content.indexOf('Closing words'));
    });
    expect(done).not.toBeNull();
    expect(writes, 'the entry deleted in the transaction that writes the text').toEqual([{ text: true }]);
    expect(readAnchor(bodyOf6(ydoc, 'ch1'), id)).toBeUndefined();
    expect(recOf6(ydoc, 'ch1', id)).toMatchObject({ place: 'search' });
    expect(recOf6(ydoc, 'ch1', id)!.detached).not.toBe(true);
    await placedOnce(ydoc, 'ch1', id);
  });

  it('carry.split-places-once, two copies of its words in the part it goes to: detached, never drawn', async () => {
    const ydoc = book6([['ch1', TWICE6], ['ch2', 'Another chapter here.']]);
    const id = await suggested6(ydoc);
    const content = chapterText(ydoc, keyOf6(ydoc, 'ch1'))!;
    expect(chopSplit({ c: cl, ydoc, t, activeId: 'ch1' }, 'ch1', content.indexOf('Closing words'))).not.toBeNull();
    expect(readAnchor(bodyOf6(ydoc, 'ch1'), id)).toBeUndefined();
    await detachedOnOpen(ydoc, 'ch1', id);
  });

  it('carry.join-places-once: the joined chapter drops the entry in the text\'s own transaction; flagged for search, placed once on its own words', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const id = await suggested6(ydoc);
    let done: ReturnType<typeof chopMerge> = null;
    const writes = anchorWrites(bodyOf6(ydoc, 'ch1'), () => {
      done = chopMerge({ c: cl, ydoc, t, activeId: 'ch1' }, 'ch1');
    });
    expect(done).not.toBeNull();
    expect(writes, 'the entry deleted in the transaction that writes the text').toEqual([{ text: true }]);
    expect(readAnchor(bodyOf6(ydoc, 'ch1'), id)).toBeUndefined();
    expect(recOf6(ydoc, 'ch1', id)).toMatchObject({ place: 'search' });
    await placedOnce(ydoc, 'ch1', id);
  });

  it('carry.join-places-once, the chapter joined to it holds a copy of its words: detached, never drawn', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', `Then: ${CORE6}.`]]);
    const id = await suggested6(ydoc);
    expect(chopMerge({ c: cl, ydoc, t, activeId: 'ch1' }, 'ch1')).not.toBeNull();
    await detachedOnOpen(ydoc, 'ch1', id);
  });

  it('restore.section-places-once: the live record untouched by the snapshot; restored flagged for search with no entry; placed once on its own words', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const id = await suggested6(ydoc);
    const live = { rec: JSON.stringify(recOf6(ydoc, 'ch1', id)), entry: JSON.stringify(readAnchor(bodyOf6(ydoc, 'ch1'), id)), body: sv(bodyOf6(ydoc, 'ch1')) };
    const snap = saveNamed(cl, ydoc, 'Before');
    expect({ rec: JSON.stringify(recOf6(ydoc, 'ch1', id)), entry: JSON.stringify(readAnchor(bodyOf6(ydoc, 'ch1'), id)), body: sv(bodyOf6(ydoc, 'ch1')) }, 'the snapshot changed nothing live').toEqual(live);
    expect(restoreSection(cl, ydoc, snap.id, 'ch1')).not.toBeNull();
    expect(recOf6(ydoc, 'ch1', id)).toMatchObject({ place: 'search' });
    expect(readAnchor(bodyOf6(ydoc, 'ch1'), id)).toBeUndefined();
    await placedOnce(ydoc, 'ch1', id);
  });

  it('restore.section-places-once, two copies of its words in the chapter: detached, never drawn', async () => {
    const ydoc = book6([['ch1', TWICE6], ['ch2', 'Another chapter here.']]);
    const id = await suggested6(ydoc);
    const snap = saveNamed(cl, ydoc, 'Before');
    expect(restoreSection(cl, ydoc, snap.id, 'ch1')).not.toBeNull();
    await detachedOnOpen(ydoc, 'ch1', id);
  });

  it('copy.open-places-once: a backup of a book with three placed suggestions, opened: all three drawn on their words, each placed once', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', `Elsewhere: ${CORE6}.`]]);
    const ch = mountOn6(ydoc, 'ch1');
    await tick();
    const ids = [
      await suggestIn(ch, posOf(ch.ed, 'Opening'), posOf(ch.ed, 'Opening', 7), 'Starting'),
      await suggestIn(ch, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6), 'XX'),
      await suggestIn(ch, posOf(ch.ed, 'Closing'), posOf(ch.ed, 'Closing', 7), 'Final'),
    ];
    expect(ids.map((id) => drawnIn(ch, id) !== null)).toEqual([true, true, true]);
    cleanupChapters();
    const live = sv(ydoc) + sv(bodyOf6(ydoc, 'ch1'));
    const book = exportOf(ydoc);
    expect(sv(ydoc) + sv(bodyOf6(ydoc, 'ch1')), 'the copy changed nothing live').toBe(live);
    expect(copyRecs(book, 'ch1').map((r) => [r.place, r.detached === true])).toEqual([['search', false], ['search', false], ['search', false]]);
    const y2 = throughBackup6(book);
    vi.mocked(placeSuggestion).mockClear();
    const back = mountOn6(y2, 'ch1');
    await tick();
    await tick();
    expect(searches(), 'each placed once').toBe(3);
    const want = [
      [posOf(back.ed, 'Opening'), posOf(back.ed, 'Opening', 7)],
      [nth(back.ed, 'smiled', 0), nth(back.ed, 'smiled', 0, 6)],
      [posOf(back.ed, 'Closing'), posOf(back.ed, 'Closing', 7)],
    ].map(([from, to]) => ({ from, to }));
    expect(ids.map((id) => drawnIn(back, id))).toEqual(want);
    expect(ids.map((id) => recIn(back, id)!.place)).toEqual(['anchors', 'anchors', 'anchors']);
    expect(acceptSuggestions(back.ed, back.spine, back.sec, null)).toMatchObject({ accepted: 3 });
    expect(back.text()).toBe(ONE6.replace('Opening', 'Starting').replace('smiled', 'XX').replace('Closing', 'Final'));
    expect(searches(), 'never searched again').toBe(3);
  });

  it('rc9.backup-live-unchanged: a backup while tab 2 is mid-edit near a suggestion: nothing live changes; the copy holds it placed', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const k = keyOf6(ydoc, 'ch1');
    const body1 = bodyOf6(ydoc, 'ch1');
    const t1 = mountOn6(ydoc, 'ch1');
    await tick();
    const id = await suggestIn(t1, nth(t1.ed, 'smiled', 0), nth(t1.ed, 'smiled', 0, 6), 'XX');
    // tab 2: its own copy of the spine and of the chapter's body, linked both ways; tab 2's messages can be held
    const spine2 = new Y.Doc();
    Y.applyUpdate(spine2, Y.encodeStateAsUpdate(ydoc));
    const body2 = new Y.Doc();
    Y.applyUpdate(body2, Y.encodeStateAsUpdate(body1));
    const held: [Y.Doc, Uint8Array][] = [];
    let hold = false;
    const link = (x: Y.Doc, y: Y.Doc, fromTab2: boolean) =>
      x.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === 'remote') return;
        if (fromTab2 && hold) held.push([y, u]);
        else Y.applyUpdate(y, u, 'remote');
      });
    link(ydoc, spine2, false);
    link(spine2, ydoc, true);
    link(body1, body2, false);
    link(body2, body1, true);
    const t2 = mountChapter('', { author: 'dev_b', body: body2, spine: spine2, sec: sectionByKey(spine2, k) as unknown as Y.Map<unknown> });
    await tick();
    // tab 2 types inside its context (delivered), then goes on typing (held: mid-edit)
    sel(t2.ed, nth(t2.ed, 'dog', 0));
    await type(t2.ed, 'old ');
    await tick();
    hold = true;
    sel(t2.ed, nth(t2.ed, 'boy', 0));
    await type(t2.ed, 'little ');
    await tick();
    expect(held.length, 'tab 2 mid-edit').toBeGreaterThan(0);
    const state = () => ({
      spine1: sv(ydoc),
      body1: sv(body1),
      spine2: sv(spine2),
      body2: sv(body2),
      rec: JSON.stringify(recIn(t1, id)),
      entry: JSON.stringify(readAnchor(body1, id)),
    });
    const before = state();
    const book = exportOf(ydoc);
    expect(state(), 'nothing live changed').toEqual(before);
    const [r] = copyRecs(book, 'ch1');
    expect(r).toMatchObject({ id, place: 'search' });
    expect(r!.detached).not.toBe(true);
    expect(String((r!.context as Rec).after), 'its context read now, with tab 2\'s delivered words').toContain('old dog');
    // released: both tabs still on its own words
    hold = false;
    for (const [d, u] of held.splice(0)) Y.applyUpdate(d, u, 'remote');
    await tick();
    for (const ch of [t1, t2]) expect(gateIn(ch, id), ch === t1 ? 'tab 1' : 'tab 2').toEqual({ from: nth(ch.ed, 'smiled', 0), to: nth(ch.ed, 'smiled', 0, 6) });
    cleanupChapters();
    // the copy, opened: on its own words
    await placedOnce(throughBackup6(book), 'ch1', id);
  });

  it('rc9.backup-live-unchanged, an older build\'s record in a closed chapter, its context rewritten: the live record unchanged; the copy left to its own first placing (detached there)', async () => {
    const ydoc = book6([['ch1', 'Another chapter here.'], ['ch2', ONE6]]);
    // the record as 72b505f3 wrote it (spine positions, no place, no anchor entry), on ch2's "smiled"
    const k2 = keyOf6(ydoc, 'ch2');
    const frag = bodyOf6(ydoc, 'ch2').getXmlFragment(BODY_ROOT);
    const init = initProseMirrorDoc(frag as never, bookSchema as never);
    const doc = init.doc as unknown as PMNode;
    const place: YPlace = { ydoc: bodyOf6(ydoc, 'ch2'), fragment: frag, mapping: init.mapping as never };
    const from = nthIn(doc, 'smiled', 0);
    const old = {
      id: 'sug_old6', author: 'dev_old', createdAt: '2026-12-11T09:00:00.000Z', updatedAt: '2026-12-11T09:00:00.000Z',
      from: relOf(place, from), to: relOf(place, from + 6), blocks: [blockRelOf(place, doc, from), blockRelOf(place, doc, from + 6)],
      slice: { content: [{ type: 'text', text: 'XX' }], openStart: 0, openEnd: 0 }, deleted: 'smiled',
      context: contextAround(doc, from, from + 6), occ: { n: 1 }, marks: [],
    };
    writeRawRevisions(ydoc, secOf6(ydoc, 'ch2'), (list) => [...list, old]);
    // a writer outside the editor (Find & Replace) changes a word inside its context; no editor is open
    writeChapterText(ydoc, k2, chapterText(ydoc, k2)!.replace('boy', 'girl'));
    const before = { spine: sv(ydoc), body: sv(bodyOf6(ydoc, 'ch2')), rec: JSON.stringify(recOf6(ydoc, 'ch2', old.id)) };
    const book = exportOf(ydoc);
    expect({ spine: sv(ydoc), body: sv(bodyOf6(ydoc, 'ch2')), rec: JSON.stringify(recOf6(ydoc, 'ch2', old.id)) }, 'nothing live changed').toEqual(before);
    const [r] = copyRecs(book, 'ch2');
    expect(r, 'still flagged for its first placing (no place "anchors"): left exactly as it is, for the copy\'s own').toEqual(recOf6(ydoc, 'ch2', old.id));
    expect(r!.place).toBeUndefined();
    // the copy, opened: its stored context is not there any more, so the first placing detaches it (never a guess)
    await detachedOnOpen(throughBackup6(book), 'ch2', old.id);
  });

  it('sealSuggestions(source, copy): writes only into the copy built from the live doc\'s encoded state; the live doc\'s state vector is unchanged', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const ch = mountOn6(ydoc, 'ch1');
    await tick();
    const placed = await suggestIn(ch, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6), 'XX');
    const lost = await suggestIn(ch, posOf(ch.ed, 'Closing'), posOf(ch.ed, 'Closing', 7), 'Final');
    ch.setMode('write');
    sel(ch.ed, posOf(ch.ed, 'Closing'), posOf(ch.ed, 'Closing', 7));
    await type(ch.ed, 'Ending');
    await tick();
    expect(drawnIn(ch, lost), 'its words rewritten: unplaced').toBeNull();
    cleanupChapters();
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc));
    const live = { spine: sv(ydoc), body: sv(bodyOf6(ydoc, 'ch1')), recs: JSON.stringify(readRawRevisions(secOf6(ydoc, 'ch1'))) };
    expect(sealSuggestions(ydoc, copy)).toBe(2);
    expect({ spine: sv(ydoc), body: sv(bodyOf6(ydoc, 'ch1')), recs: JSON.stringify(readRawRevisions(secOf6(ydoc, 'ch1'))) }).toEqual(live);
    const out = readRawRevisions(sectionByKey(copy, keyOf6(ydoc, 'ch1')) as unknown as Y.Map<unknown>);
    expect(out.find((r) => r.id === placed)).toMatchObject({ place: 'search' });
    expect(out.find((r) => r.id === placed)!.detached).not.toBe(true);
    expect(out.find((r) => r.id === lost)).toMatchObject({ detached: true });
  });

  it('cloud.other-device: the body the shelf sends (exportOf), opened on a second device: anchored once opened, or detached; never "not arrived"', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const ch = mountOn6(ydoc, 'ch1');
    await tick();
    const kept = await suggestIn(ch, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6), 'XX');
    const lost = await suggestIn(ch, posOf(ch.ed, 'Opening'), posOf(ch.ed, 'Opening', 7), 'Starting');
    ch.setMode('write');
    sel(ch.ed, posOf(ch.ed, 'Opening'), posOf(ch.ed, 'Opening', 7));
    await type(ch.ed, 'Leading');
    await tick();
    cleanupChapters();
    const live = sv(ydoc) + sv(bodyOf6(ydoc, 'ch1'));
    // what cloud save reads (cloud.ts deskBook: exportOf), over the wire
    const sent = JSON.parse(JSON.stringify(exportOf(ydoc))) as Rec;
    expect(sv(ydoc) + sv(bodyOf6(ydoc, 'ch1')), 'the save changed nothing live').toBe(live);
    const recs = copyRecs(sent, 'ch1');
    expect(recs.filter((r) => r.place === 'anchors' && r.detached !== true), 'no record waits for anchors that never travel').toEqual([]);
    expect(recs.map((r) => [r.id, r.place === 'search' && r.detached !== true, r.detached === true])).toEqual([[kept, true, false], [lost, false, true]]);
    // the second device
    const y2 = importBook(sent).ydoc;
    await placedOnce(y2, 'ch1', kept);
    await detachedOnOpen(y2, 'ch1', lost);
  });

  /* ---- Fix round 1 ---- */

  const env6 = (ydoc: Y.Doc) => ({ c: cl, ydoc, t, activeId: 'ch1' });
  /** Section `secId` opened: record `id` drawn and acceptable on [from, to] (given by `at` in that editor), with its
   *  anchors; the editor is closed after. */
  async function standsOn(ydoc: Y.Doc, secId: string, id: string, at: (ed: Editor) => { from: number; to: number }): Promise<void> {
    const ch = mountOn6(ydoc, secId);
    await tick();
    await tick();
    const want = at(ch.ed);
    expect(recIn(ch, id), 'anchored').toMatchObject({ place: 'anchors' });
    expect(drawnIn(ch, id)).toEqual(want);
    expect(acceptableIn(ch, id)).toEqual(want);
    cleanupChapters();
  }

  it('I1 recently-removed round trip: deleted, restored (placed there), the restore undone, restored again: placed once on its own words', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const id = await suggested6(ydoc);
    expect(chopDelete(env6(ydoc), 'ch1')).toMatchObject({ activeId: expect.anything() });
    const first = chopRestore(env6(ydoc), 'ch1');
    expect(first).not.toBeNull();
    // opened after the restore: placed there (its anchors written in the restored body)
    await standsOn(ydoc, 'ch1', id, (ed) => ({ from: nth(ed, 'smiled', 0), to: nth(ed, 'smiled', 0, 6) }));
    expect(chopUndo(env6(ydoc), first!.rec, () => true).ok).toBe(true);
    const kept = removedList(ydoc).find((e) => e.section.id === 'ch1')!;
    const r = ((kept.section as Rec).revisions as Rec[]).find((x) => x.id === id)!;
    expect(r, 'Recently removed holds a copy: sealed, never anchors it cannot carry').toMatchObject({ place: 'search' });
    expect(r.detached).not.toBe(true);
    expect(chopRestore(env6(ydoc), 'ch1')).not.toBeNull();
    await placedOnce(ydoc, 'ch1', id);
  });

  /** Tab 2: its own spine and its own copy of section `secId`'s body, linked both ways. What tab 1 sends can be held,
   *  per doc (`spine`, `body`), and released in order. */
  async function tab2Of(ydoc: Y.Doc, secId: string) {
    const k = keyOf6(ydoc, secId);
    const body1 = bodyOf6(ydoc, secId);
    const spine2 = new Y.Doc();
    Y.applyUpdate(spine2, Y.encodeStateAsUpdate(ydoc));
    const body2 = new Y.Doc();
    Y.applyUpdate(body2, Y.encodeStateAsUpdate(body1));
    attachBody(spine2, k, body2);
    const q = { spine: { hold: false, list: [] as Uint8Array[] }, body: { hold: false, list: [] as Uint8Array[] } };
    const link = (x: Y.Doc, y: Y.Doc, held: { hold: boolean; list: Uint8Array[] } | null) =>
      x.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === 'remote') return;
        if (held?.hold) held.list.push(u);
        else Y.applyUpdate(y, u, 'remote');
      });
    link(ydoc, spine2, q.spine);
    link(spine2, ydoc, null);
    link(body1, body2, q.body);
    link(body2, body1, null);
    const ch = mountChapter('', { author: 'dev_b', body: body2, spine: spine2, sec: sectionByKey(spine2, k) as unknown as Y.Map<unknown> });
    await tick();
    const release = async (which: 'spine' | 'body') => {
      q[which].hold = false;
      for (const u of q[which].list.splice(0)) Y.applyUpdate(which === 'spine' ? spine2 : body2, u, 'remote');
      await tick();
      await tick();
    };
    return { ch, spine2, body2, q, release };
  }

  /** Tab 2 (its editor on the chapter) holds record `id` waiting: not detached in the spine or in the body, not drawn,
   *  Accept refuses. */
  function waitsIn(w: Awaited<ReturnType<typeof tab2Of>>, id: string, when: string) {
    const r = recIn(w.ch, id);
    expect(r, `${when}: the record is there`).not.toBeNull();
    expect(r!.detached, `${when}: not detached`).not.toBe(true);
    expect((readAnchor(w.body2, id) as { detached?: boolean } | undefined)?.detached, `${when}: no detached entry`).not.toBe(true);
    expect(drawnIn(w.ch, id), `${when}: not drawn`).toBeNull();
    expect(acceptableIn(w.ch, id), `${when}: Accept refuses`).toBeNull();
  }

  it('I2 join, the spine before the body: tab 2 (on the chapter) waits for the body, then places it once on its words; tab 1 too', async () => {
    const ydoc = book6([['ch1', 'Another chapter here.'], ['ch2', ONE6]]);
    const id = await suggested6(ydoc, 'ch2');
    const w = await tab2Of(ydoc, 'ch1');
    w.q.body.hold = true;
    expect(chopMerge(env6(ydoc), 'ch1')).not.toBeNull();
    await tick();
    await tick();
    expect(w.q.body.list.length, 'the body held').toBeGreaterThan(0);
    waitsIn(w, id, 'the spine arrived alone');
    await w.release('body');
    const at = { from: nth(w.ch.ed, 'smiled', 0), to: nth(w.ch.ed, 'smiled', 0, 6) };
    expect(drawnIn(w.ch, id), 'tab 2, the body arrived').toEqual(at);
    expect(acceptableIn(w.ch, id)).toEqual(at);
    cleanupChapters();
    await standsOn(ydoc, 'ch1', id, (ed) => ({ from: nth(ed, 'smiled', 0), to: nth(ed, 'smiled', 0, 6) }));
  });

  it('I2 join, the body before the spine: tab 2 writes nothing until the spine comes, then places it once on its words', async () => {
    const ydoc = book6([['ch1', 'Another chapter here.'], ['ch2', ONE6]]);
    const id = await suggested6(ydoc, 'ch2');
    const w = await tab2Of(ydoc, 'ch1');
    w.q.spine.hold = true;
    expect(chopMerge(env6(ydoc), 'ch1')).not.toBeNull();
    await tick();
    await tick();
    expect(w.q.spine.list.length, 'the spine held').toBeGreaterThan(0);
    expect(readAnchor(w.body2, id), 'no entry written for it').toBeUndefined();
    await w.release('spine');
    const at = { from: nth(w.ch.ed, 'smiled', 0), to: nth(w.ch.ed, 'smiled', 0, 6) };
    expect(drawnIn(w.ch, id), 'tab 2, the spine arrived').toEqual(at);
    cleanupChapters();
    await standsOn(ydoc, 'ch1', id, (ed) => ({ from: nth(ed, 'smiled', 0), to: nth(ed, 'smiled', 0, 6) }));
  });

  it('I2 a split undone, the spine before the body: tab 2 (on the kept chapter) waits for the body, then places it once on its words', async () => {
    const ydoc = book6([['ch1', ONE6], ['ch2', 'Another chapter here.']]);
    const ch = mountOn6(ydoc, 'ch1');
    await tick();
    const id = await suggestIn(ch, posOf(ch.ed, 'Closing'), posOf(ch.ed, 'Closing', 7), 'Final');
    cleanupChapters();
    const content = chapterText(ydoc, keyOf6(ydoc, 'ch1'))!;
    const w = await tab2Of(ydoc, 'ch1');
    const split = chopSplit(env6(ydoc), 'ch1', content.indexOf('Closing words'));
    expect(split).not.toBeNull();
    await tick();
    expect(recIn(w.ch, id), 'moved out with its words').toBeNull();
    w.q.body.hold = true;
    expect(chopUndo(env6(ydoc), split!.rec, () => true).ok).toBe(true);
    await tick();
    await tick();
    expect(w.q.body.list.length, 'the body held').toBeGreaterThan(0);
    waitsIn(w, id, 'the spine arrived alone');
    await w.release('body');
    const at = { from: posOf(w.ch.ed, 'Closing'), to: posOf(w.ch.ed, 'Closing', 7) };
    expect(drawnIn(w.ch, id), 'tab 2, the body arrived').toEqual(at);
    expect(acceptableIn(w.ch, id)).toEqual(at);
    cleanupChapters();
    await standsOn(ydoc, 'ch1', id, (ed) => ({ from: posOf(ed, 'Closing'), to: posOf(ed, 'Closing', 7) }));
  });

  it('I2 a backup taken in tab 2 while the body is held: the copy never carries a placing the body has not caught up with (detached there)', async () => {
    const ydoc = book6([['ch1', 'Another chapter here.'], ['ch2', ONE6]]);
    const id = await suggested6(ydoc, 'ch2');
    const w = await tab2Of(ydoc, 'ch1');
    w.q.body.hold = true;
    expect(chopMerge(env6(ydoc), 'ch1')).not.toBeNull();
    await tick();
    await tick();
    waitsIn(w, id, 'live in tab 2, before the copy');
    cleanupChapters();
    // tab 2's book: its spine with the chapter's body as tab 2 holds it (the merge's text not here yet)
    const k = keyOf6(w.spine2, 'ch1');
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(w.spine2));
    const live = sv(w.spine2) + sv(w.body2);
    const n = sealSuggestions(w.spine2, copy, [k]);
    expect(sv(w.spine2) + sv(w.body2), 'nothing live changed').toBe(live);
    expect(n).toBe(1);
    const r = readRawRevisions(sectionByKey(copy, k) as unknown as Y.Map<unknown>).find((x) => x.id === id)!;
    expect(r, 'detached in the copy').toMatchObject({ detached: true });
  });

  /* ---- Fix round 2: a record leaving its text leaves that text's stamp behind ---- */

  it('R2 merge of two chapters not open, then the merged one duplicated: the copy\'s suggestion is placed once on its own words', async () => {
    const ydoc = book6([['ch1', 'Another chapter here.'], ['ch2', ONE6], ['ch3', 'A third chapter.']]);
    const id = await suggested6(ydoc, 'ch2');
    // the row menu's merge while ch3 is the open chapter: ch1 is never opened, so its moved-in record keeps waiting
    expect(chopMerge({ c: cl, ydoc, t, activeId: 'ch3' }, 'ch1')).not.toBeNull();
    expect(recOf6(ydoc, 'ch1', id), 'flagged for its first placing, not placed yet').toMatchObject({ place: 'search' });
    const dup = chopDuplicate({ c: cl, ydoc, t, activeId: 'ch3' }, 'ch1');
    expect(dup).not.toBeNull();
    const copyId = String(dup!.activeId);
    const recs = readRawRevisions(secOf6(ydoc, copyId));
    expect(recs).toHaveLength(1);
    expect(recs[0]!.detached, 'the copy\'s record').not.toBe(true);
    await placedOnce(ydoc, copyId, String(recs[0]!.id));
    await placedOnce(ydoc, 'ch1', id);
  });

  it('R2 merge of two chapters not open, then the merged one split so the moved-in suggestion goes to the second part: placed once there', async () => {
    const ydoc = book6([['ch1', 'Another chapter here.'], ['ch2', ONE6], ['ch3', 'A third chapter.']]);
    const id = await suggested6(ydoc, 'ch2');
    expect(chopMerge({ c: cl, ydoc, t, activeId: 'ch3' }, 'ch1')).not.toBeNull();
    expect(recOf6(ydoc, 'ch1', id)).toMatchObject({ place: 'search' });
    const content = chapterText(ydoc, keyOf6(ydoc, 'ch1'))!;
    const split = chopSplit({ c: cl, ydoc, t, activeId: 'ch3' }, 'ch1', content.indexOf('Opening words'));
    expect(split).not.toBeNull();
    const bId = String(split!.activeId);
    expect(bId).not.toBe('ch1');
    expect(recOf6(ydoc, bId, id), 'moved to the second part').not.toBeNull();
    await placedOnce(ydoc, bId, id);
  });
});
