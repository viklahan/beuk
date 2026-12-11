import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ySyncPluginKey, type ProsemirrorBinding } from '@tiptap/y-tiptap';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { BODY_ROOT, fragmentText, isBodyKnown, markBodyKnown, toDoc } from '@book/editor/index.js';
import { createChapterEditor } from '../src/editor/createEditor';
import { applyRemoteUpdate } from '../src/editor/rescueCore';
import type { RescueReport } from '../src/editor/rescueEditor';
import { ANCHORS, anchorMap, deleteAnchors, readAnchor, writeAnchor, type AnchorEntry } from '../src/revision/anchors';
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
