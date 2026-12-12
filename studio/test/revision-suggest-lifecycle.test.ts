import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { BODY_ROOT, bodyDoc, exportBook, importBook, sectionByKey, sectionKeys, toDoc } from '@book/editor/index.js';
import { loadClosure, type Closure } from '../src/closure/index';
import { chopSplit } from '../src/chapters/chop';
import { applyTextEdit, editorText, undoManager } from '../src/editor/insert';
import { footnoteEdit } from '../src/editor/tools';
import { dropPoint } from '@tiptap/pm/transform';
import { backupJson, parseBackup } from '../src/book/backup';
import { exportOf } from '../src/book/store';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { restoreDoc, restoreSection, saveNamed } from '../src/history/history';
import { chapterText, writeChapterText } from '../src/findreplace/book';
import { applyRename, findOccurrences } from '../src/generators/rename';
import { acceptSuggestions, yPlaceOf } from '../src/revision/accept';
import { placedRange, readAnchor } from '../src/revision/anchors';
import { placedSuggestions } from '../src/revision/plugin';
import { listedDetached } from '../src/revision/RevisionBar';
import { stubLayout } from './caret-pair';
import { fixtures } from './fixtures';
import { cleanupChapters, key, mountChapter, tick, type } from './suggest-harness';

/* BEUK:suggest, re-check 3 (2026-12-11): when a suggestion is searched for. The matching rule (unique when recorded,
   unique now) was right; searching on every edit was not: a record that could not be placed was searched for again
   after each edit, so a copy pasted later (or a copy made before its words were rewritten) took it. Now a record's
   life is:
   - it is placed by its own positions while they name its words;
   - it is searched for once, only when it loses them: when this copy of the chapter never held them (a backup opened,
     History restored, a split, merge or duplicate carried it: at its first placing in an editor) or when its words
     are deleted (rewritten here, or its paragraph replaced by another tab: at the change that deleted them);
   - found: its positions are written anew (re-anchored), and it is a positioned record again;
   - not found: `detached: true` is written, and nothing ever un-detaches it (only Reject removes it).
   A copy made afterwards, anywhere, never moves or revives it. */

type Rec = Record<string, unknown>;
let c: Closure;
beforeAll(async () => {
  stubLayout();
  c = await loadClosure();
});
afterEach(cleanupChapters);

const CORE = 'Again and again the old man smiled at the dog and the boy in the yard today';
/** The suggested words stand once; CORE holds more than 24 characters either side of "smiled", so a copy of CORE
 *  anywhere holds them with the same whole context. */
const ONE = ['Opening words of the chapter.', `First time: ${CORE}.`, 'Closing words of the chapter.'].join('\n\n');
const COPY = ` Then: ${CORE}`;

const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
/** The n-th place (0-based) of `word` in the editor, plus k. */
function nth(ed: Editor, word: string, n: number, k = 0): number {
  const hits: number[] = [];
  ed.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (let i = node.text!.indexOf(word); i !== -1; i = node.text!.indexOf(word, i + 1)) hits.push(pos + i);
  });
  if (hits[n] === undefined) throw new Error(`no ${word} #${n}`);
  return hits[n]! + k;
}
type Ch = ReturnType<typeof mountChapter>;
/** A copy of CORE pasted (the editor's own paste) in Write mode right after the n-th `word`. */
async function pasteAfter(ch: Ch, word: string, n: number) {
  ch.setMode('write');
  sel(ch.ed, nth(ch.ed, word, n, word.length));
  // the editor's own paste path (jsdom has no ClipboardEvent: a plain paste event stands in)
  expect(ch.ed.view.pasteText(COPY, new Event('paste') as ClipboardEvent), 'pasted').toBe(true);
  await tick();
}
/** The n-th "smiled" rewritten as "beamed" in Write mode. */
async function rewrite(ch: Ch, n = 0) {
  ch.setMode('write');
  sel(ch.ed, nth(ch.ed, 'smiled', n), nth(ch.ed, 'smiled', n, 6));
  await type(ch.ed, 'beamed');
  await tick();
  await tick();
}
const drawn = (ed: Editor) => [...placedSuggestions(ed.state).values()].map((p) => ed.state.doc.textBetween(p.from, p.to));
// Task 4 (design "Where things live"): a live record's detached state is its anchor entry's (`{detached: true, rev}`,
// written by the writing tab's ride); the spine's `detached` is no longer written (still read for older records)
const flags = (ch: Ch) => ch.raw().map((r) => r.detached === true || (readAnchor(ch.body, String(r.id)) as { detached?: boolean } | undefined)?.detached === true);

/** What the writer sees of a suggestion that lost its words (Task 4 ruling; design "Draw and Accept": "listed in the bar
 *  with its words, unplaced, to copy or reject"): listed with its words ("smiled" out, "XX" in), shown as detached by
 *  the bar and the Split pane (RevisionBar listedDetached: unplaced and detached are one state), never drawn; then
 *  Accept refuses and not one word changes (nothingApplies). */
async function shownDetached(ch: Ch, where = '') {
  ch.setMode('suggest');
  await tick();
  const placed = placedSuggestions(ch.ed.state);
  expect(ch.revisions().map((s) => [s.original, s.proposed, listedDetached(s, placed)]), where).toEqual([['smiled', 'XX', true]]);
  await nothingApplies(ch);
}

/** Nothing drawn and Accept changes nothing (the chapter, a pasted copy included, stays as it is). */
async function nothingApplies(ch: Ch) {
  await tick();
  ch.setMode('suggest');
  await tick();
  expect(drawn(ch.ed), 'drawn').toEqual([]);
  const before = ch.text();
  expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null).accepted).toBe(0);
  await tick();
  expect(ch.text()).toBe(before);
}
/** Drawn on the n-th "smiled" and accepted exactly there (the chapter before it and after it unchanged). */
async function appliesOn(ch: Ch, n: number) {
  await tick();
  ch.setMode('suggest');
  await tick();
  const at = nth(ch.ed, 'smiled', n);
  const placed = [...placedSuggestions(ch.ed.state).values()];
  expect(placed.map((p) => [p.from, ch.ed.state.doc.textBetween(p.from, p.to)]), 'drawn').toEqual([[at, 'smiled']]);
  const before = ch.text();
  expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null)).toEqual({ accepted: 1, detached: 0 });
  await tick();
  let i = -1;
  for (let k = 0; k <= n; k++) i = before.indexOf('smiled', i + 1);
  expect(ch.text()).toBe(before.slice(0, i) + 'XX' + before.slice(i + 6));
}

function bookWith(content: string): Y.Doc {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  const base = { kind: 'body', type: 'chapter', subtitle: '', included: true, scenes: [] };
  f.sections = [
    { ...base, id: 'ch1', title: 'Chapter 1', number: '1', content },
    { ...base, id: 'ch2', title: 'Chapter 2', number: '2', content: 'Another chapter here.' },
  ];
  return importBook(f).ydoc;
}
const keyOf = (ydoc: Y.Doc, id: string) => sectionKeys(ydoc).find((x) => String((sectionByKey(ydoc, x) as unknown as Y.Map<unknown>).get('id')) === id)!;
function mountOn(ydoc: Y.Doc, id: string): Ch {
  const k = keyOf(ydoc, id);
  return mountChapter('', { body: bodyDoc(ydoc, k)!, spine: ydoc, sec: sectionByKey(ydoc, k) as unknown as Y.Map<unknown> });
}
/** A backup the way the studio takes one (store.ts exportOf: the copy that leaves the tab, sealed first), opened. */
const throughBackup = (ydoc: Y.Doc): Y.Doc => importBook(parseBackup(backupJson(exportOf(ydoc)))!).ydoc;
/** A suggestion "XX" for the only "smiled" of ch1, made in an editor on the book's body. */
async function suggested(ydoc: Y.Doc): Promise<Ch> {
  const ch = mountOn(ydoc, 'ch1');
  ch.setMode('suggest');
  sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
  await type(ch.ed, 'XX');
  await tick();
  expect(ch.raw().map((r) => (r.occ as Rec | undefined)?.n)).toEqual([1]);
  return ch;
}
/** Mounted on a copy whose bodies are new (a backup, a restore, a split): its first placing has run. */
async function opened(ydoc: Y.Doc, id = 'ch1'): Promise<Ch> {
  const ch = mountOn(ydoc, id);
  await tick();
  await tick();
  return ch;
}

const recsLen = (s: Rec) => ((s.revisions as unknown[] | undefined) ?? []).length;
/** Its first placing has run in `ch` and found it (Task 4/6: a found record's positions are its anchor entry in the
 *  chapter's body, `place: 'anchors'`; the spine's `from` is no longer written, so reading it proved nothing). */
function anchoredIn(ch: Ch, where: string) {
  const r = ch.raw()[0]!;
  expect(r.place, where).toBe('anchors');
  const e = readAnchor(ch.body, String(r.id));
  expect(e !== undefined && !('detached' in e), `${where}: an anchor entry in this copy`).toBe(true);
}

describe('in the session: a copy never takes a suggestion (re-check 3: S1, S1r, S4, S7)', () => {
  it('S1: a copy pasted into the same paragraph, then the original rewritten: detached (written), the copy untouched', async () => {
    const ch = await suggested(bookWith(ONE));
    await pasteAfter(ch, 'today', 0);
    await rewrite(ch, 0);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });

  it('S1r: the original rewritten first (detached), then a copy pasted: never revived onto the copy', async () => {
    const ch = await suggested(bookWith(ONE));
    await rewrite(ch, 0);
    expect(flags(ch)).toEqual([true]);
    await pasteAfter(ch, 'today', 0);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });

  it('S4: another tab pastes a copy into the same paragraph and rewrites the original: detached in both tabs', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    // a second tab: its own copy of the book's docs, kept in step both ways
    const k = keyOf(ydoc, 'ch1');
    const spineB = new Y.Doc();
    Y.applyUpdate(spineB, Y.encodeStateAsUpdate(ydoc));
    const bodyA = bodyDoc(ydoc, k)!;
    const bodyB = new Y.Doc();
    Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
    const link = (x: Y.Doc, y: Y.Doc) =>
      x.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin !== 'remote') Y.applyUpdate(y, u, 'remote');
      });
    link(ydoc, spineB);
    link(spineB, ydoc);
    link(bodyA, bodyB);
    link(bodyB, bodyA);
    const b = mountChapter('', { author: 'dev_b', body: bodyB, spine: spineB, sec: sectionByKey(spineB, k) as unknown as Y.Map<unknown> });
    await tick();
    await pasteAfter(b, 'today', 0);
    await rewrite(b, 0);
    await tick();
    expect(flags(a)).toEqual([true]);
    expect(flags(b)).toEqual([true]);
    await nothingApplies(a);
    await nothingApplies(b);
  });

  it('S7: a widened suggestion, a copy pasted into the same paragraph, the original rewritten: detached, the copy untouched', async () => {
    const ch = mountOn(bookWith(ONE), 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'XX');
    // widened: Backspace at its start takes the space before it into its range (record.ts mergeInto, grown)
    sel(ch.ed, nth(ch.ed, 'smiled', 0));
    await key(ch.ed, 'Backspace');
    await tick();
    expect(ch.raw().map((r) => [r.deleted, (r.occ as Rec | undefined)?.n])).toEqual([[' smiled', 1]]);
    await pasteAfter(ch, 'today', 0);
    await rewrite(ch, 0);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });
});

describe('a copy whose bodies are new: searched once when first placed, never again (re-check 3: S2, S3, S5, S8)', () => {
  it('S2: a copy pasted elsewhere and the original rewritten (detached), then a backup: still detached, the copy untouched', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'chapter', 1);
    await rewrite(ch, 0);
    expect(flags(ch)).toEqual([true]);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });

  it('S3: a backup opened (found and re-anchored once), then a copy pasted elsewhere and the original rewritten: detached', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    const r = back.raw()[0]!;
    expect(r.detached === true).toBe(false);
    anchoredIn(back, 're-anchored');
    await pasteAfter(back, 'chapter', 1);
    await rewrite(back, 0);
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });

  it('a backup opened (re-anchored), then an identical copy pasted elsewhere: it stays on its own words', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    await pasteAfter(back, 'chapter', 1);
    await appliesOn(back, 0);
  });

  it('S5: History restored over a copy pasted elsewhere (two places: detached when first placed), then the original rewritten: still detached', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'chapter', 1);
    cleanupChapters();
    const snap = saveNamed(c, ydoc, 'Before');
    const y3 = new Y.Doc();
    importBook(restoreDoc(c, ydoc, snap.id)!, y3);
    const back = await opened(y3);
    expect(flags(back)).toEqual([true]);
    await rewrite(back, 0);
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });

  it('History: one chapter restored (restoreSection), then a copy pasted elsewhere: on its own words; then the original rewritten: detached', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    const snap = saveNamed(c, ydoc, 'Before');
    expect(restoreSection(c, ydoc, snap.id, 'ch1')).not.toBeNull();
    expect((exportBook(ydoc).sections as Rec[]).map((s) => [s.id, recsLen(s)]), 'the suggestion restored with its chapter').toEqual([['ch1', 1], ['ch2', 0]]);
    const ch = await opened(ydoc);
    anchoredIn(ch, 're-anchored');
    await pasteAfter(ch, 'chapter', 1);
    expect(flags(ch)).toEqual([false]);
    await rewrite(ch, 0);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });

  it('History: one chapter restored, then an identical copy pasted elsewhere: accepted on its own words', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    const snap = saveNamed(c, ydoc, 'Before');
    expect(restoreSection(c, ydoc, snap.id, 'ch1')).not.toBeNull();
    const ch = await opened(ydoc);
    await pasteAfter(ch, 'chapter', 1);
    await appliesOn(ch, 0);
  });

  it('S8: a split carries it (positions cleared; re-anchored when first placed), then a copy pasted elsewhere and the original rewritten: detached', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    const content = String((exportBook(ydoc).sections as Rec[])[0]!.content);
    expect(chopSplit({ c, ydoc, t: (s: string) => s, activeId: 'ch1' }, 'ch1', content.indexOf('Closing words'))).not.toBeNull();
    const ch = await opened(ydoc);
    anchoredIn(ch, 're-anchored');
    // the copy before the original: the original is the second "smiled" now
    await pasteAfter(ch, 'chapter', 0);
    await rewrite(ch, 1);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });
});

/* Two tabs at one loss (design, "What remains": two tabs' overlapping structural edits to one paragraph within one sync
   interval: "Both write corrections, the last writer wins, and the anchor may point at an item the other tab deleted,
   so it is unplaced"). A re-anchors its suggestion's words after a tool edit while B, holding a copy, detaches it: two
   writes to one key of the anchor map, ordered by Yjs's clientIDs. Nothing keeps "detached wins". What holds whichever
   write stands, in both tabs after every message: drawn on its own words or not at all, Accept's gate (placedRange)
   admits only its own words, and Accept refuses unless it is there. Both clientID orders, forced. */
describe('two tabs at one loss: the last writer wins, never other words', () => {
  /** Every range drawn, and every range Accept's gate admits, in `ch`: "smiled" in its own sentence, never the copy. */
  function ownOrNothing(ch: Ch, where: string): number {
    const ed = ch.ed;
    const place = yPlaceOf(ed.state);
    const gated = place ? ch.raw().map((r) => placedRange(place, ed.state.doc, ch.body, r)).filter((x): x is { from: number; to: number } => !!x) : [];
    const ranges = [...placedSuggestions(ed.state).values(), ...gated];
    for (const p of ranges) {
      const $f = ed.state.doc.resolve(p.from);
      expect(ed.state.doc.textBetween(p.from, p.to), where).toBe('smiled');
      expect($f.parent.textContent.slice(0, $f.parentOffset), where).toMatch(/[Ff]irst time: Again and again the old man $/);
    }
    return gated.length;
  }
  it.each([
    ['above', 1],
    ['below', -1],
  ] as const)("one tab re-anchors while the other (holding a copy) detaches, B's clientIDs %s A's: own words or nothing", async (_o, dir) => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const k = keyOf(ydoc, 'ch1');
    const bodyA = bodyDoc(ydoc, k)!;
    const spineB = new Y.Doc();
    const bodyB = new Y.Doc();
    // B's clientIDs forced next to A's (before B writes anything), above or below: Yjs orders the two concurrent writes
    // to one map key by clientID, so each order makes the other write stand
    spineB.clientID = ydoc.clientID + dir;
    bodyB.clientID = bodyA.clientID + dir;
    for (const [d, id] of [[ydoc, spineB.clientID], [bodyA, bodyB.clientID]] as const) expect(Y.decodeStateVector(Y.encodeStateVector(d)).has(id), 'a fresh clientID').toBe(false);
    Y.applyUpdate(spineB, Y.encodeStateAsUpdate(ydoc));
    Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
    // the two tabs' link, held while each handles the loss on its own; then delivered one message at a time
    let held = false;
    const queue: [Y.Doc, Uint8Array][] = [];
    const link = (x: Y.Doc, y: Y.Doc) =>
      x.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === 'remote') return;
        if (held) queue.push([y, u]);
        else Y.applyUpdate(y, u, 'remote');
      });
    link(ydoc, spineB);
    link(spineB, ydoc);
    link(bodyA, bodyB);
    link(bodyB, bodyA);
    const b = mountChapter('', { author: 'dev_b', body: bodyB, spine: spineB, sec: sectionByKey(spineB, k) as unknown as Y.Map<unknown> });
    await tick();
    expect(flags(b)).toEqual([false]);
    held = true;
    // B: a copy of the words elsewhere, then a tool rewrites the suggested words themselves: B detaches
    await pasteAfter(b, 'chapter', 1);
    applyTextEdit(b.ed, { text: editorText(b.ed).text.replace('smiled', 'beamed'), start: 0, end: 0 });
    await tick();
    await tick();
    expect(flags(b), 'B detached').toEqual([true]);
    ownOrNothing(b, 'B before meeting');
    // A: the same paragraph replaced by a tool, no copy: one place, so A re-anchors
    a.setMode('write');
    const before = JSON.stringify(readAnchor(a.body, String(a.raw()[0]!.id)));
    applyTextEdit(a.ed, { text: editorText(a.ed).text.replace('First time:', 'The first time:'), start: 0, end: 0 });
    await tick();
    await tick();
    expect(flags(a), 'A re-anchored, not detached').toEqual([false]);
    expect(JSON.stringify(readAnchor(a.body, String(a.raw()[0]!.id))), 'A wrote new positions').not.toBe(before);
    expect(ownOrNothing(a, 'A before meeting'), 'A placed on its own words').toBe(1);
    // they meet, one message at a time, both tabs checked after each
    held = false;
    let n = 0;
    while (queue.length) {
      const [d, u] = queue.shift()!;
      Y.applyUpdate(d, u, 'remote');
      n++;
      await tick();
      await tick();
      ownOrNothing(a, `A after message ${n}`);
      ownOrNothing(b, `B after message ${n}`);
    }
    expect(a.raw()).toEqual(b.raw());
    expect(readAnchor(a.body, String(a.raw()[0]!.id))).toEqual(readAnchor(b.body, String(b.raw()[0]!.id)));
    // which write stands is the clientID order's (observed 2026-12-11): B above A, B's {detached}; B below, A's
    // re-anchor, drawn in both tabs on A's own sentence (ownOrNothing checked it after every message)
    const entry = readAnchor(a.body, String(a.raw()[0]!.id))!;
    expect('detached' in entry, `B ${_o} A: whose write stands`).toBe(dir === 1);
    expect(drawn(a.ed), 'A draws').toEqual(dir === 1 ? [] : ['smiled']);
    expect(drawn(b.ed), 'B draws').toEqual(dir === 1 ? [] : ['smiled']);
    // Accept, in each tab: refused (not one word changed) unless placed on its own words; there, on them alone
    for (const ch of [a, b]) {
      ch.setMode('suggest');
      await tick();
      const placed = ownOrNothing(ch, 'before Accept');
      const was = ch.text();
      const res = acceptSuggestions(ch.ed, ch.spine, ch.sec, null);
      await tick();
      if (!placed) {
        expect(res.accepted).toBe(0);
        expect(ch.text()).toBe(was);
      } else {
        expect(res.accepted).toBe(1);
        expect(ch.text()).toContain(`Then: ${CORE}`);
        expect(ch.text()).toMatch(/[Ff]irst time: Again and again the old man XX at/);
      }
    }
  });
});

/* Re-check 4, Minor 1: Backspace at a paragraph's start joins it to the one before. Yjs then holds its words as new
   items in the paragraph before (the binding deletes the joined paragraph and appends its text), so the record's
   positions name a deleted paragraph. The tab that joined knows where the words went (the editor's own mapping of an
   untouched range): it writes their new positions. No search runs: a copy in the joined paragraph never takes it. */
async function tabB(ydoc: Y.Doc): Promise<Ch> {
  const k = keyOf(ydoc, 'ch1');
  const bodyA = bodyDoc(ydoc, k)!;
  const spineB = new Y.Doc();
  Y.applyUpdate(spineB, Y.encodeStateAsUpdate(ydoc));
  const bodyB = new Y.Doc();
  Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
  const link = (x: Y.Doc, y: Y.Doc) =>
    x.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') Y.applyUpdate(y, u, 'remote');
    });
  link(ydoc, spineB);
  link(spineB, ydoc);
  link(bodyA, bodyB);
  link(bodyB, bodyA);
  const b = mountChapter('', { author: 'dev_b', body: bodyB, spine: spineB, sec: sectionByKey(spineB, k) as unknown as Y.Map<unknown> });
  await tick();
  return b;
}
/** Backspace at the start of the paragraph holding the n-th "First" (Write mode): joined to the one before. */
async function join(ch: Ch) {
  ch.setMode('write');
  sel(ch.ed, nth(ch.ed, 'First', 0));
  await key(ch.ed, 'Backspace');
  await tick();
  await tick();
  expect(ch.text()).toMatch(/[.]First time:/);
}
const paraEnd = (ed: Editor, word: string) => ed.state.doc.resolve(nth(ed, word, 0)).end();

describe('a paragraph joined to the one before (re-check 4, Minor 1)', () => {
  it('its suggestion stays on its own words: drawn there and accepted there, as Write mode would', async () => {
    const ch = await suggested(bookWith(ONE));
    await join(ch);
    expect(flags(ch)).toEqual([false]);
    await appliesOn(ch, 0);
  });

  it('the joined paragraph holds an identical copy: the suggestion stays on its own words, the copy untouched', async () => {
    const ch = await suggested(bookWith(ONE));
    await pasteAfter(ch, 'chapter', 0); // into the paragraph it joins: the copy is the first "smiled"
    await join(ch);
    expect(flags(ch)).toEqual([false]);
    await appliesOn(ch, 1);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });

  it('adversarial: one keystroke deletes its words and joins the paragraphs, a copy in the joined one: detached', async () => {
    const ch = await suggested(bookWith(ONE));
    await pasteAfter(ch, 'chapter', 0);
    ch.setMode('write');
    sel(ch.ed, paraEnd(ch.ed, 'Opening'), nth(ch.ed, 'smiled', 1, 6));
    await type(ch.ed, 'x');
    await tick();
    await tick();
    expect(ch.text()).toContain('x at the dog');
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });

  it('adversarial, in another tab: the same keystroke there: detached in both, the copy untouched', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const b = await tabB(ydoc);
    await pasteAfter(b, 'chapter', 0);
    b.setMode('write');
    sel(b.ed, paraEnd(b.ed, 'Opening'), nth(b.ed, 'smiled', 1, 6));
    await type(b.ed, 'x');
    await tick();
    await tick();
    expect(flags(a)).toEqual([true]);
    expect(flags(b)).toEqual([true]);
    await nothingApplies(a);
    expect(a.text()).toContain(`Then: ${CORE}`);
  });

  it('the join undone: on its own words again; redone: still', async () => {
    const ch = await suggested(bookWith(ONE));
    await join(ch);
    ch.ed.commands.undo();
    await tick();
    await tick();
    expect(ch.text()).not.toMatch(/[.]First/);
    expect(flags(ch)).toEqual([false]);
    ch.setMode('suggest');
    await tick();
    expect(drawn(ch.ed)).toEqual(['smiled']);
    ch.setMode('write');
    ch.ed.commands.redo();
    await tick();
    await tick();
    expect(ch.text()).toMatch(/[.]First time:/);
    expect(flags(ch)).toEqual([false]);
    await appliesOn(ch, 0);
  });

  it('joined in another tab: on its own words in both tabs', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const b = await tabB(ydoc);
    await join(b);
    await tick();
    expect(flags(a)).toEqual([false]);
    expect(flags(b)).toEqual([false]);
    expect(a.text()).toMatch(/[.]First time:/);
    await appliesOn(a, 0);
    expect(b.text()).toBe(a.text());
  });

  it('joined, then a backup: on its own words in the copy', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await join(ch);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    expect(flags(back)).toEqual([false]);
    await appliesOn(back, 0);
  });
});

describe('a pending insertion where two paragraphs meet (re-check 4)', () => {
  // re-check 8: the join leaves the insertion's point itself (it deletes the break before it), so this editor's own
  // mapping follows it, and Accept puts the words where typing them there before the join would have
  it('typed at the very start of a paragraph, then that paragraph joined to the one before: followed, accepted where Write mode puts it', async () => {
    const ch = mountOn(bookWith(ONE), 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'First', 0));
    await type(ch.ed, 'YY');
    await tick();
    expect(ch.raw().map((r) => r.deleted)).toEqual(['']);
    await join(ch);
    expect(flags(ch)).toEqual([false]);
    ch.setMode('suggest');
    await tick();
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(ch.text()).toContain('Opening words of the chapter.YYFirst time:');
  });
});

describe('a record without occ (a shape no build writes now)', () => {
  it('opened from a backup: detached when first placed, never searched for', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    // the copy the studio takes (store.ts exportOf, sealed on the copy: Task 6; exportBook alone carries the records
    // with `place: 'anchors'` and none of their anchors), its records then stripped of `occ`
    const book = exportOf(ydoc) as Rec & { sections: Rec[] };
    for (const s of book.sections) for (const r of (s.revisions as Rec[] | undefined) ?? []) delete r.occ;
    const back = await opened(importBook(parseBackup(backupJson(book))!).ydoc);
    expect(back.raw().map((r) => r.occ ?? null)).toEqual([null]);
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });
});

/* Re-check 5 (Important, a regression from ba984946): writers that change a chapter's body straight in Yjs (book-wide
   Find & Replace, Rename, placements, the toolbar's undo of a closed chapter) are not the editor's own edit, so the
   open editor left the loss undecided, and a copy taken then (a backup, a History snapshot) searched for it and took
   an identical copy. Two rules: words deleted inside a paragraph still there are detached by any tab at once (never a
   search); and every copy that leaves the doc is sealed first (a held record that does not stand on its own words is
   written detached; only positions a copy never held keep the search). */
const keyCh1 = (ydoc: Y.Doc) => keyOf(ydoc, 'ch1');
/** Find & Replace's writer (findreplace/book.ts): the n-th "smiled" of ch1 written as "beamed", straight into Yjs. */
function frRewrite(ydoc: Y.Doc, n = 0) {
  const k = keyCh1(ydoc);
  const t = chapterText(ydoc, k)!;
  let i = -1;
  for (let j = 0; j <= n; j++) i = t.indexOf('smiled', i + 1);
  writeChapterText(ydoc, k, t.slice(0, i) + 'beamed' + t.slice(i + 6));
}
async function settle() {
  await tick();
  await tick();
}

describe('a writer outside the editor rewrites the suggested words (re-check 5: N1)', () => {
  it('N1: a copy pasted elsewhere, then Find & Replace rewrites the original: detached in the tab at once, and in a backup', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'chapter', 1);
    frRewrite(ydoc, 0);
    await settle();
    await shownDetached(ch, 'in the tab');
    expect(ch.text()).toContain(`Then: ${CORE}`);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    await shownDetached(back, 'in a backup');
    expect(back.text()).toContain(`Then: ${CORE}`);
  });

  it('N1p: a copy pasted into the SAME paragraph, then Find & Replace rewrites the original (the paragraph written anew): detached, the copy untouched', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'today', 0);
    frRewrite(ydoc, 0);
    await settle();
    await shownDetached(ch, 'in the tab');
    expect(ch.text()).toContain(`Then: ${CORE}`);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    await shownDetached(back, 'in a backup');
    expect(back.text()).toContain(`Then: ${CORE}`);
  });

  it('N1p, opened afresh: the same rewrite made while the chapter was closed: detached when first placed, never searched', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'today', 0);
    cleanupChapters();
    frRewrite(ydoc, 0);
    const again = await opened(ydoc);
    await shownDetached(again);
    expect(again.text()).toContain(`Then: ${CORE}`);
  });

  it('N1h: the same, then History saves and restores the chapter: detached', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'chapter', 1);
    frRewrite(ydoc, 0);
    await settle();
    cleanupChapters();
    const snap = saveNamed(c, ydoc, 'After');
    expect(restoreSection(c, ydoc, snap.id, 'ch1')).not.toBeNull();
    const back = await opened(ydoc);
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });

  it('N1s: Find & Replace first, the copy pasted afterwards, then a backup: detached', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    frRewrite(ydoc, 0);
    await settle();
    await pasteAfter(ch, 'chapter', 1);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });

  it('Rename rewrites the original (a copy elsewhere): detached in the tab and in a backup', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await pasteAfter(ch, 'chapter', 1);
    ch.setMode('write');
    const found = findOccurrences(ydoc, ['smiled']);
    const first = found.occurrences.filter((o) => o.field === 'content' && o.sectionId === 'ch1').sort((x, y) => x.start - y.start)[0]!;
    applyRename(ydoc, found, new Set([first.id]), 'beamed', null);
    await settle();
    await shownDetached(ch, 'in the tab');
    expect(ch.text()).toContain(`Then: ${CORE}`);
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    await shownDetached(back, 'in a backup');
    expect(back.text()).toContain(`Then: ${CORE}`);
  });

  // Task 7: the join is followed by the ride (its anchors re-pointed in the join's own update), not by a `was` stack;
  // and Find & Replace writes Yjs straight (no editor, no ride), so in the tab the record is unplaced, which the writer
  // sees as detached (Task 4 ruling, N-class), and the backup's seal detaches it
  it('a followed record (joined) rewritten by Find & Replace: unplaced in the tab (shown as detached), detached in a backup', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await join(ch);
    expect(drawn(ch.ed), 'followed by the ride').toEqual(['smiled']);
    await pasteAfter(ch, 'chapter', 1);
    frRewrite(ydoc, 0);
    await settle();
    await shownDetached(ch, 'in the tab');
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });

  /** Another tab with no editor on this chapter writes its body straight into Yjs (as findreplace/book.ts
   *  writeChapterText does: prosemirrorToYXmlFragment), kept in step both ways with this tab's body. */
  function otherTabWrites(ydoc: Y.Doc, edit: (text: string) => string) {
    const k = keyCh1(ydoc);
    const bodyA = bodyDoc(ydoc, k)!;
    const bodyB = new Y.Doc();
    Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
    const link = (x: Y.Doc, y: Y.Doc) =>
      x.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin !== 'remote') Y.applyUpdate(y, u, 'remote');
      });
    link(bodyA, bodyB);
    link(bodyB, bodyA);
    const name = [...bodyA.share.keys()].find((n) => bodyA.share.get(n) instanceof Y.XmlFragment)!;
    const t = chapterText(ydoc, k)!;
    bodyB.transact(() => prosemirrorToYXmlFragment(toDoc(edit(t)) as never, bodyB.getXmlFragment(name)));
  }

  it('N2: another tab (no editor open there) rewrites it with Find & Replace, a copy elsewhere: detached here at once', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    await pasteAfter(a, 'chapter', 1);
    otherTabWrites(ydoc, (t) => t.replace('smiled', 'beamed'));
    await settle();
    expect(a.text()).toContain('beamed');
    await shownDetached(a);
    expect(a.text()).toContain(`Then: ${CORE}`);
  });

  // Task 6 (design "The seal moves onto the copy"; re-check 9): the seal reads this doc and writes only the copy, so
  // the live record is left as it was (this used to expect it written detached here); the copy holds it detached
  it('sealed: another tab (no editor there) removes its paragraph, a copy elsewhere: left to that tab here; a backup holds it detached, the live record unchanged', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    await pasteAfter(a, 'chapter', 1);
    otherTabWrites(ydoc, (t) => t.split('\n\n').filter((p) => !p.startsWith('First time:')).join('\n\n'));
    await settle();
    expect(a.text()).not.toContain('First time:');
    expect(flags(a), 'not decided here: another tab made the loss').toEqual([false]);
    expect(drawn(a.ed), 'not drawn meanwhile').toEqual([]);
    const live = JSON.stringify([a.raw(), readAnchor(a.body, String(a.raw()[0]!.id))]);
    const back = await opened(throughBackup(ydoc));
    expect(JSON.stringify([a.raw(), readAnchor(a.body, String(a.raw()[0]!.id))]), 'the live record unchanged by the copy').toBe(live);
    expect(flags(a), 'not sealed here').toEqual([false]);
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
    expect(back.text()).toContain(`Then: ${CORE}`);
  });
});

/** A second tab whose link to the first holds the notes (the spine) while the chapter's words flow. */
async function tabHeldNotes(ydoc: Y.Doc) {
  const k = keyOf(ydoc, 'ch1');
  const bodyA = bodyDoc(ydoc, k)!;
  const spineB = new Y.Doc();
  Y.applyUpdate(spineB, Y.encodeStateAsUpdate(ydoc));
  const bodyB = new Y.Doc();
  Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
  const st = { held: false, queue: [] as [Y.Doc, Uint8Array][] };
  const link = (x: Y.Doc, y: Y.Doc, holdable: boolean) =>
    x.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      if (holdable && st.held) st.queue.push([y, u]);
      else Y.applyUpdate(y, u, 'remote');
    });
  link(ydoc, spineB, true);
  link(spineB, ydoc, true);
  link(bodyA, bodyB, false);
  link(bodyB, bodyA, false);
  const b = mountChapter('', { author: 'dev_b', body: bodyB, spine: spineB, sec: sectionByKey(spineB, k) as unknown as Y.Map<unknown> });
  await tick();
  const release = async () => {
    st.held = false;
    for (const [d, u] of st.queue.splice(0)) Y.applyUpdate(d, u, 'remote');
    await settle();
  };
  return { b, st, release };
}

/* Task 6 (design "The seal moves onto the copy"): this used to expect the History seal to detach the live record (it
   could not tell the join from a loss). The seal now reads the live doc and writes only the snapshot, and B's
   correction of the anchors came in the join's own update (the ride), so A holds the record on its own words. */
describe('a copy taken while another tab joins (re-check 5)', () => {
  it('a History snapshot in A after B joined, before B\'s spine arrives: the live record unchanged and on its own words in both; the snapshot holds it placed', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const { b, st, release } = await tabHeldNotes(ydoc);
    st.held = true;
    await join(b);
    expect(flags(b), 'B followed').toEqual([false]);
    expect(a.text(), 'A has the join').toMatch(/[.]First time:/);
    const id = String(a.raw()[0]!.id);
    const live = JSON.stringify([a.raw(), readAnchor(a.body, id)]);
    const snap = saveNamed(c, ydoc, 'Mid-join');
    expect(JSON.stringify([a.raw(), readAnchor(a.body, id)]), 'the snapshot changed nothing live').toBe(live);
    const kept = ((snap.doc.sections as Rec[]).find((s) => s.id === 'ch1')!.revisions as Rec[])[0]!;
    expect([kept.id, kept.place, kept.detached === true], 'the snapshot holds it placed').toEqual([id, 'search', false]);
    await release();
    expect(flags(a)).toEqual([false]);
    expect(flags(b)).toEqual([false]);
    await appliesOn(a, 0);
  });
});

const FOUR = ['Opening words of the chapter.', 'Second paragraph here.', `First time: ${CORE}.`, 'Closing words of the chapter.'].join('\n\n');
describe('undo after more than one join (re-check 5: J3, J4)', () => {
  async function twoJoins(ch: Ch) {
    ch.setMode('write');
    sel(ch.ed, nth(ch.ed, 'First', 0));
    await key(ch.ed, 'Backspace');
    await settle();
    sel(ch.ed, nth(ch.ed, 'Second', 0));
    await key(ch.ed, 'Backspace');
    await settle();
    expect(ch.text()).toMatch(/chapter[.]Second paragraph here[.]First time:/);
  }
  it('J3: two joins, one undo, another undo, two redos: on its own words throughout', async () => {
    const ch = await suggested(bookWith(FOUR));
    await twoJoins(ch);
    for (const step of ['undo', 'undo', 'redo', 'redo'] as const) {
      ch.ed.commands[step]();
      await settle();
      expect(flags(ch), step).toEqual([false]);
      ch.setMode('suggest');
      await tick();
      expect(drawn(ch.ed), step).toEqual(['smiled']);
      ch.setMode('write');
    }
    await appliesOn(ch, 0);
  });

  it('J4: two joins, undone, then the chapter opened again: on its own words, accepted there', async () => {
    const ydoc = bookWith(FOUR);
    const ch = await suggested(ydoc);
    await twoJoins(ch);
    ch.ed.commands.undo();
    await settle();
    ch.ed.commands.undo();
    await settle();
    cleanupChapters();
    const again = await opened(ydoc);
    expect(flags(again)).toEqual([false]);
    await appliesOn(again, 0);
  });

  it('X4: B joins and A follows; B undoes and A follows back: on its own words in A', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const b = await tabB(ydoc);
    await join(b);
    b.ed.commands.undo();
    await settle();
    expect(a.text()).not.toMatch(/[.]First/);
    expect(flags(a)).toEqual([false]);
    expect(flags(b)).toEqual([false]);
    await appliesOn(a, 0);
  });
});

/* Re-check 6 (Important): residue 2 reached by an ordinary tool. applyTextEdit (the Find bar's Replace, the toolbar,
   snippets, the starter bar...) replaces every changed paragraph whole, so the record's positions name a replaced
   block. The block search found a copy pasted into that paragraph. Now no search runs inside a session: the tab
   whose tool replaced the paragraph follows the suggestion by the exact difference between the old and the new
   paragraph (their common start and end), or detaches it when it touches what changed. Since Task 7 that is the
   anchor ride (ride.ts, follow.ts followByText), in the tool's own update: other tabs only read the anchors. */
/** The Find bar's single Replace (FindBar.tsx replaceOne): the n-th `word` of the chapter's text as `to`. */
async function toolReplace(ch: Ch, word: string, n: number, to: string) {
  ch.setMode('write');
  const text = editorText(ch.ed).text;
  let i = -1;
  for (let j = 0; j <= n; j++) i = text.indexOf(word, i + 1);
  expect(i, `${word} #${n}`).toBeGreaterThanOrEqual(0);
  const at = i + to.length;
  applyTextEdit(ch.ed, { text: text.slice(0, i) + to + text.slice(i + word.length), start: at, end: at });
  await settle();
}
/** A tool's edit of the chapter's whole text (applyTextEdit), from `edit`. */
async function toolEdit(ch: Ch, edit: (text: string) => string) {
  ch.setMode('write');
  const next = edit(editorText(ch.ed).text);
  applyTextEdit(ch.ed, { text: next, start: 0, end: 0 });
  await settle();
}

describe('a tool replaces the paragraph (re-check 6: R2)', () => {
  it('R2a: a copy pasted into the same paragraph, the Find bar replaces the original: detached, the copy untouched', async () => {
    const ch = await suggested(bookWith(ONE));
    await pasteAfter(ch, 'today', 0);
    await toolReplace(ch, 'smiled', 0, 'beamed');
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });

  it('R2a, the other way: the Find bar replaces the COPY\'s word: the suggestion follows its own words, accepted there', async () => {
    const ch = await suggested(bookWith(ONE));
    await pasteAfter(ch, 'today', 0);
    await toolReplace(ch, 'smiled', 1, 'beamed');
    expect(flags(ch)).toEqual([false]);
    await appliesOn(ch, 0);
  });

  it('R2b: the same in another tab: detached in both, the copy untouched', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const b = await tabB(ydoc);
    await pasteAfter(b, 'today', 0);
    await toolReplace(b, 'smiled', 0, 'beamed');
    await settle();
    expect(flags(a)).toEqual([true]);
    expect(flags(b)).toEqual([true]);
    await nothingApplies(a);
    expect(a.text()).toContain(`Then: ${CORE}`);
  });

  it('R2b, the other way: another tab replaces the copy\'s word: followed there, and on its own words here', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const b = await tabB(ydoc);
    await pasteAfter(b, 'today', 0);
    await toolReplace(b, 'smiled', 1, 'beamed');
    await settle();
    expect(flags(a)).toEqual([false]);
    expect(flags(b)).toEqual([false]);
    await appliesOn(a, 0);
  });

  it('R2c: the Find bar replaces a word 18 characters away (inside its context), no copy: stays, accepted on its words', async () => {
    const ch = await suggested(bookWith(ONE));
    await toolReplace(ch, 'boy', 0, 'girl');
    // followed by the paragraph's unchanged start (the ride's followByText): its anchors stay on its own words
    expect(flags(ch)).toEqual([false]);
    await appliesOn(ch, 0);
  });

  // Task 7: no context is written in session (the owed refresh and its pause are gone: the anchors place it); the
  // copy's seal reads its context where it stands now (seal.ts), so the backup's first placing finds it there
  it('R2c, then a backup: found in the copy by its new context, accepted on its words', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    await toolReplace(ch, 'boy', 0, 'girl');
    expect(flags(ch)).toEqual([false]);
    expect(String((ch.raw()[0]!.context as Rec).after), 'the live record: its context as recorded').toContain('boy');
    cleanupChapters();
    const back = await opened(throughBackup(ydoc));
    expect(flags(back)).toEqual([false]);
    await appliesOn(back, 0);
  });

  it('the same edit typed by hand, then the chapter closed and a backup: found in the copy, accepted on its words', async () => {
    const ydoc = bookWith(ONE);
    const ch = await suggested(ydoc);
    ch.setMode('write');
    sel(ch.ed, nth(ch.ed, 'boy', 0), nth(ch.ed, 'boy', 0, 3));
    await type(ch.ed, 'girl');
    await tick();
    await tick();
    expect(flags(ch)).toEqual([false]);
    cleanupChapters();
    // Task 7: nothing written when the chapter closes (no owed context); the backup's seal reads it where it stands
    expect(String((ch.raw()[0]!.context as Rec).after), 'the live record: its context as recorded').toContain('boy');
    const back = await opened(throughBackup(ydoc));
    expect(flags(back)).toEqual([false]);
    await appliesOn(back, 0);
  });

  it('R2d: a tool inserts at the paragraph\'s start, a copy in the same paragraph: stays, accepted on its words', async () => {
    const ch = await suggested(bookWith(ONE));
    await pasteAfter(ch, 'today', 0);
    await toolEdit(ch, (t) => t.replace('First time:', '(snippet) First time:'));
    expect(flags(ch)).toEqual([false]);
    await appliesOn(ch, 0);
    expect(ch.text()).toContain(`Then: ${CORE}`);
  });

  // re-check 7: followed only when exactly one paragraph changed; this edit changes two, and the one step that
  // replaces them replaces the suggestion's paragraph between them too (fail closed, a loss of use)
  it('one tool edit over three paragraphs (the first and last changed): detached (two paragraphs changed)', async () => {
    const ch = await suggested(bookWith(ONE));
    await toolEdit(ch, (t) => t.replace('Opening words', 'Starting words').replace('Closing words', 'Ending words'));
    expect(ch.text()).toContain('Starting words');
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });

  it('the toolbar footnote in a paragraph above it: detached (the definition adds a paragraph; known, fail closed)', async () => {
    const ch = await suggested(bookWith(ONE));
    ch.setMode('write');
    const cur = editorText(ch.ed);
    const at = cur.text.indexOf('Opening words') + 'Opening'.length;
    applyTextEdit(ch.ed, footnoteEdit(c.api as never, { text: cur.text, start: at, end: at }, 1, 'A note.'));
    await settle();
    expect(ch.text()).toContain('[^1]');
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });
});

/* Re-check 7 (Critical, a regression from re-check 6): a paragraph moved past a similar one. follow.ts paired the
   changed paragraphs by order, so the suggestion's paragraph, moved, was paired with the paragraph it passed, and the
   two lines' shared end ("she said.") carried the suggestion onto the other line's words. Now a suggestion is
   followed only when the change is confined to its one paragraph; a move changes two. */
describe('a paragraph moved past a similar one (re-check 7)', () => {
  const DIAL = ['Opening words of the chapter.', '"Go home now," she said.', '"Stay here tonight," she said.', 'Closing words of the chapter.'].join('\n\n');
  const SHARE = ['Opening words of the chapter.', 'She said: come in now, my friend, before the rain.', 'He said: come in now, my friend, before the rain.', 'Closing words of the chapter.'].join('\n\n');
  async function onWord(text: string, word: string): Promise<Ch> {
    const ch = mountOn(bookWith(text), 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, word, 0), nth(ch.ed, word, 0, word.length));
    await type(ch.ed, 'XX');
    await tick();
    expect(ch.raw()).toHaveLength(1);
    return ch;
  }
  /** ProseMirror's own drop of a dragged selection (prosemirror-view input.ts, a move): the selection deleted and the
   *  slice put at the drop point, mapped through the delete, in one transaction. */
  function dragDrop(ch: Ch, a: number, b: number, dropAt: number) {
    const d = ch.ed.state.doc;
    const slice = d.slice(a, b);
    const insertPos = dropPoint(d, dropAt, slice) ?? dropAt;
    const tr = ch.ed.state.tr;
    tr.setSelection(TextSelection.create(d, a, b));
    tr.deleteSelection();
    const pos = tr.mapping.map(insertPos);
    const isNode = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1;
    if (isNode) tr.replaceRangeWith(pos, pos, slice.content.firstChild!);
    else tr.replaceRange(pos, pos, slice);
    ch.ed.view.dispatch(tr);
  }
  /** The second paragraph dragged (from the end of the first) and dropped at the end of the third. */
  function dragSecondBelowThird(ch: Ch) {
    const d = ch.ed.state.doc;
    const e0 = d.child(0).nodeSize - 1;
    const e1 = d.child(0).nodeSize + d.child(1).nodeSize - 1;
    dragDrop(ch, e0, e1, e1 + d.child(2).nodeSize);
  }
  /** One transaction: the second paragraph deleted and put back after the third. */
  function moveSecondBelowThird(ch: Ch) {
    const d = ch.ed.state.doc;
    const s1 = d.child(0).nodeSize;
    const node = d.child(1);
    const e1 = s1 + node.nodeSize;
    const e2 = e1 + d.child(2).nodeSize;
    const tr = ch.ed.state.tr.delete(s1, e1);
    tr.insert(tr.mapping.map(e2), node.copy(node.content));
    ch.ed.view.dispatch(tr);
  }
  const swapped = (t: string) => {
    const p = t.split('\n\n');
    return [p[0], p[2], p[1], ...p.slice(3)].join('\n\n');
  };

  for (const [name, text, word, other] of [
    ['dialogue', DIAL, 'said', '"Stay here tonight," she said.'],
    ['shared sentence', SHARE, 'come', 'He said: come in now, my friend, before the rain.'],
  ] as const) {
    it(`${name}: dragged and dropped below the other line (ProseMirror's drop): detached, the other line untouched`, async () => {
      const ch = await onWord(text, word);
      ch.setMode('write');
      dragSecondBelowThird(ch);
      await settle();
      expect(flags(ch)).toEqual([true]);
      await nothingApplies(ch);
      expect(ch.text()).toContain(other);
    });

    it(`${name}: moved below the other line in one transaction: detached, the other line untouched`, async () => {
      const ch = await onWord(text, word);
      ch.setMode('write');
      moveSecondBelowThird(ch);
      await settle();
      expect(flags(ch)).toEqual([true]);
      await nothingApplies(ch);
      expect(ch.text()).toContain(other);
    });

    it(`${name}: a tool swaps the two lines (applyTextEdit): detached, the other line untouched`, async () => {
      const ch = await onWord(text, word);
      await toolEdit(ch, swapped);
      expect(flags(ch)).toEqual([true]);
      await nothingApplies(ch);
      expect(ch.text()).toContain(other);
    });
  }

  // two lines of one paragraph: one paragraph changes, and the two share their end, so the common end alone would
  // carry the second line's suggestion onto the first line's "said" (follow.ts movedInto, and the drop's own mapping)
  const ONE_PARA = ['Opening words of the chapter.', 'A: "Go home now," she said. B: "Stay here tonight," she said.', 'Closing words of the chapter.'].join('\n\n');
  const B_LINE = ' B: "Stay here tonight," she said.';
  it('two sentences of one paragraph swapped by a tool: detached, the other sentence untouched', async () => {
    const ydoc = bookWith(ONE_PARA);
    const ch = mountOn(ydoc, 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'said', 1), nth(ch.ed, 'said', 1, 4));
    await type(ch.ed, 'XX');
    await tick();
    await toolEdit(ch, (t) => t.replace('A: "Go home now," she said. B: "Stay here tonight," she said.', 'B: "Stay here tonight," she said. A: "Go home now," she said.'));
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain('A: "Go home now," she said.');
  });

  it('the second sentence dragged to the paragraph’s start (an inline drop): detached, the other sentence untouched', async () => {
    const ydoc = bookWith(ONE_PARA);
    const ch = mountOn(ydoc, 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'said', 1), nth(ch.ed, 'said', 1, 4));
    await type(ch.ed, 'XX');
    await tick();
    ch.setMode('write');
    const start = ch.ed.state.doc.child(0).nodeSize + 1;
    const a = nth(ch.ed, ' B:', 0);
    dragDrop(ch, a, a + B_LINE.length, start);
    await settle();
    expect(ch.text()).toContain(`${B_LINE.trimStart()}A:`);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
    expect(ch.text()).toContain('A: "Go home now," she said.');
  });

  it('a tool writes the same word again beside it (which of the two it was cannot be read from the text): detached', async () => {
    // the common start puts the new word after it, the common end before it: the two readings disagree (follow.ts)
    const ch = await suggested(bookWith(ONE));
    await toolEdit(ch, (t) => t.replace('man smiled', 'man smiled smiled'));
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });

  it('a tool edit that splits its paragraph in two (the blocks do not pair): detached (fail closed)', async () => {
    const ch = await suggested(bookWith(ONE));
    await toolEdit(ch, (t) => t.replace('First time: ', 'First time:\n\n'));
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });
});

/* Re-check 6: a suggestion on repeated text (its words and whole context stand twice) is placed only by its own
   positions; a tool's paragraph replace in another tab leaves them to the tab that made it, which follows them by
   the paragraph's exact difference (no search, so the other copy is never read). */
describe('repeated text and a tool replace in another tab (re-check 6)', () => {
  const TWICE = ['Opening words of the chapter.', `First time: ${CORE}.`, `Second time: ${CORE}.`, 'Closing words.'].join('\n\n');
  async function onFirst(ydoc: Y.Doc): Promise<Ch> {
    const ch = mountOn(ydoc, 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'XX');
    await tick();
    expect(ch.raw().map((r) => (r.occ as Rec | undefined)?.n)).toEqual([2]);
    return ch;
  }

  it('another tab replaces a word of its paragraph away from it: followed, accepted on its own copy, the other untouched', async () => {
    const ydoc = bookWith(TWICE);
    const a = await onFirst(ydoc);
    const b = await tabB(ydoc);
    await toolEdit(b, (t) => t.replace('First time:', 'The first time:'));
    await settle();
    expect(flags(a)).toEqual([false]);
    expect(flags(b)).toEqual([false]);
    await appliesOn(a, 0);
    expect(a.text()).toContain(`Second time: ${CORE}.`);
  });

  it('another tab replaces the suggested word itself: detached, the other copy untouched', async () => {
    const ydoc = bookWith(TWICE);
    const a = await onFirst(ydoc);
    const b = await tabB(ydoc);
    await toolReplace(b, 'smiled', 0, 'beamed');
    await settle();
    expect(flags(a)).toEqual([true]);
    expect(flags(b)).toEqual([true]);
    await nothingApplies(a);
    expect(a.text()).toContain(`Second time: ${CORE}.`);
  });
});

/* Re-check 7, M1: marks the suggested words gain or lose after the suggestion was made. Write mode types over them
   with the marks they carry then (ProseMirror's insertText); Accept now does the same (record.ts restyled). */
describe('marks changed on the suggested words after the suggestion (re-check 7, M1)', () => {
  const NL = String.fromCharCode(10);
  const bold = (ch: Ch, on: boolean) => {
    const a = nth(ch.ed, 'smiled', 0);
    const b = nth(ch.ed, 'smiled', 0, 6);
    const m = ch.ed.schema.marks.strong!;
    ch.ed.view.dispatch(on ? ch.ed.state.tr.addMark(a, b, m.create()) : ch.ed.state.tr.removeMark(a, b, m));
  };
  const line = (ch: Ch) => editorText(ch.ed).text.split(NL)[2];
  /** The same chapter in Write mode: the marks changed, then "XX" typed over the word. */
  async function writeMode(text: string, first: boolean | null, then: boolean): Promise<string> {
    const ch = mountOn(bookWith(text), 'ch1');
    ch.setMode('write');
    if (first !== null) bold(ch, first);
    bold(ch, then);
    await settle();
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'XX');
    await settle();
    const out = line(ch);
    cleanupChapters();
    return out;
  }

  it('made bold after the suggestion: Accept writes bold words, as Write mode does', async () => {
    const ch = await suggested(bookWith(ONE));
    ch.setMode('write');
    bold(ch, true);
    await settle();
    expect(flags(ch)).toEqual([false]);
    ch.setMode('suggest');
    await tick();
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await tick();
    const accepted = line(ch);
    cleanupChapters();
    expect(accepted).toContain('**XX**');
    expect(accepted).toBe(await writeMode(ONE, null, true));
  });

  it('a bold word made plain after the suggestion: Accept writes plain words, as Write mode does', async () => {
    const ydoc = bookWith(ONE);
    const ch = mountOn(ydoc, 'ch1');
    ch.setMode('write');
    bold(ch, true);
    await settle();
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'smiled', 0), nth(ch.ed, 'smiled', 0, 6));
    await type(ch.ed, 'XX');
    await tick();
    ch.setMode('write');
    bold(ch, false);
    await settle();
    expect(flags(ch)).toEqual([false]);
    ch.setMode('suggest');
    await tick();
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await tick();
    const accepted = line(ch);
    cleanupChapters();
    expect(accepted).not.toContain('**');
    expect(accepted).toBe(await writeMode(ONE, true, false));
  });
});

/* BEUK:suggest, re-check 8 (2026-12-11), as the anchors answer it (Task 7). The Yjs binding writes a changed paragraph
   as its own start/end difference of the text, so a sentence dragged inside its paragraph can leave a suggestion's Yjs
   items under another sentence's words (the same ending: a dialogue tag). Re-check 8 had every tab compare the
   stored context at the point of use and wait (pending) until the tab that followed the words wrote it anew. Now the
   tab whose editor made the change re-points the anchors in the same update as the text (ride.ts), so another tab
   draws the suggestion on its own words from the message that brings the text, or nowhere; nothing waits, and no
   context is written in session. */
describe('a record is drawn and accepted only where its words and their whole context stand (re-check 8)', () => {
  const NL = String.fromCharCode(10);
  const OP = 'A: "Go home now," she said. B: "Stay here tonight," she said.';
  const OPT = ['Opening words of the chapter.', OP, 'Closing words of the chapter.'].join(NL + NL);
  const AL = 'A: "Go home now," she said.';
  const BL = ' B: "Stay here tonight," she said.';
  const line = (ch: Ch) => ch.text().split(NL)[2];
  const pStart = (ch: Ch) => ch.ed.state.doc.child(0).nodeSize + 1;
  /** ProseMirror's own drop of a dragged selection (a move): deleted and put at the drop point, one transaction. */
  function dragDrop(ch: Ch, a: number, b: number, dropAt: number) {
    const d = ch.ed.state.doc;
    const slice = d.slice(a, b);
    const tr = ch.ed.state.tr;
    tr.setSelection(TextSelection.create(d, a, b));
    tr.deleteSelection();
    const pos = tr.mapping.map(dropPoint(d, dropAt, slice) ?? dropAt);
    tr.replaceRange(pos, pos, slice);
    ch.ed.view.dispatch(tr);
  }
  /** The A line dragged to the paragraph's end: it passes the B line (the reviewer's Critical, mvA). */
  const dragA = (ch: Ch) => {
    ch.setMode('write');
    const s = pStart(ch);
    dragDrop(ch, s, s + AL.length, s + OP.length);
  };
  /** The B line (with its leading space) dragged to the paragraph's start (the builder's concern 1, mvB). */
  const dragB = (ch: Ch) => {
    ch.setMode('write');
    const b = nth(ch.ed, ' B:', 0);
    dragDrop(ch, b, b + BL.length, pStart(ch));
  };
  const AFTER_A = ' B: "Stay here tonight," she said.A: "Go home now," she said.';
  const ON_B = ' B: "Stay here tonight," she XX.A: "Go home now," she said.';
  /** The B line's "said" drawn, in the paragraph as the normaliser leaves it (its leading space kept apart, in `pre`). */
  const ON_B_DRAWN = 'B: "Stay here tonight," she [said].A: "Go home now," she said.';
  async function onSaid(ydoc: Y.Doc, n: number): Promise<Ch> {
    const ch = mountOn(ydoc, 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'said', n), nth(ch.ed, 'said', n, 4));
    await type(ch.ed, 'XX');
    await tick();
    expect(ch.raw()).toHaveLength(1);
    return ch;
  }
  /** Each drawn suggestion's whole paragraph with the drawn words in brackets. */
  const marked = (ch: Ch) =>
    [...placedSuggestions(ch.ed.state).values()].map((p) => {
      const $p = ch.ed.state.doc.resolve(p.from);
      const d = ch.ed.state.doc;
      return (d.textBetween($p.start(), p.from) + '[' + d.textBetween(p.from, p.to) + ']' + d.textBetween(p.to, $p.end())).trimStart();
    });
  /** A second tab on ch1 whose messages can be held and delivered one by one (labelled), as the studio's channel
   *  posts them: the body's update and the spine's update are two messages. */
  async function heldTab(ydoc: Y.Doc) {
    const k = keyOf(ydoc, 'ch1');
    const bodyA = bodyDoc(ydoc, k)!;
    const spineB = new Y.Doc();
    Y.applyUpdate(spineB, Y.encodeStateAsUpdate(ydoc));
    const bodyB = new Y.Doc();
    Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
    const st = { held: false, queue: [] as [string, Y.Doc, Uint8Array][] };
    const link = (x: Y.Doc, y: Y.Doc, label: string) =>
      x.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin === 'remote') return;
        if (st.held) st.queue.push([label, y, u]);
        else Y.applyUpdate(y, u, 'remote');
      });
    link(ydoc, spineB, 'A>B spine');
    link(spineB, ydoc, 'B>A spine');
    link(bodyA, bodyB, 'A>B body');
    link(bodyB, bodyA, 'B>A body');
    const b = mountChapter('', { author: 'dev_b', body: bodyB, spine: spineB, sec: sectionByKey(spineB, k) as unknown as Y.Map<unknown> });
    await tick();
    /** Deliver the first held message whose label starts with `label` (any, when none given). */
    const one = async (label = '') => {
      const i = st.queue.findIndex((m) => m[0].startsWith(label));
      if (i < 0) return null;
      const [m] = st.queue.splice(i, 1);
      Y.applyUpdate(m![1], m![2], 'remote');
      await settle();
      return m![0];
    };
    const rest = async () => {
      st.held = false;
      for (const [, d, u] of st.queue.splice(0)) Y.applyUpdate(d, u, 'remote');
      await settle();
    };
    /** Deliver every held body message, in order (typing sends one per key). */
    const bodies = async () => {
      let n = 0;
      while (await one('A>B body')) n++;
      return n;
    };
    return { b, st, one, rest, bodies };
  }
  /** Accept in `ch` refused: nothing accepted, not one word of the chapter changed. */
  function refuses(ch: Ch) {
    const before = ch.text();
    expect(acceptSuggestions(ch.ed, ch.spine, ch.sec, null).accepted).toBe(0);
    expect(ch.text()).toBe(before);
  }

  it('the A line dragged past the suggested B line: the other tab never draws or accepts on the A line', async () => {
    const ydoc = bookWith(OPT);
    const a = await onSaid(ydoc, 1);
    const { b, st, one, rest } = await heldTab(ydoc);
    b.setMode('suggest');
    await tick();
    st.held = true;
    dragA(a);
    await settle();
    expect(line(a)).toBe(AFTER_A);
    await settle();
    expect(marked(a)).toEqual([ON_B_DRAWN]);
    // the body alone has arrived in B: it brought the text and the dragging tab's re-pointed anchors in one update
    // (Task 7: no longer "waits" for a context written later), so B draws it on the B line at once, never the A line
    expect(await one('A>B body')).toBe('A>B body');
    expect(line(b)).toBe(AFTER_A);
    expect(marked(b)).toEqual([ON_B_DRAWN]);
    expect(flags(b)).toEqual([false]);
    // and the rest (the spine: nothing for this record, no context written)
    await rest();
    await settle();
    expect(flags(b)).toEqual([false]);
    expect(marked(b)).toEqual([ON_B_DRAWN]);
    expect(acceptSuggestions(b.ed, b.spine, b.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(line(b)).toBe(ON_B);
    expect(line(a)).toBe(ON_B);
  });

  it('the dragging tab, after another tab types elsewhere in the chapter: Accept lands on the B line', async () => {
    const ydoc = bookWith(OPT);
    const a = await onSaid(ydoc, 1);
    const b = await tabB(ydoc);
    dragA(a);
    await settle();
    b.setMode('write');
    sel(b.ed, nth(b.ed, 'Closing', 0));
    await type(b.ed, 'Z');
    await settle();
    a.setMode('suggest');
    await tick();
    expect(marked(a)).toEqual([ON_B_DRAWN]);
    expect(acceptSuggestions(a.ed, a.spine, a.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(line(a)).toBe(ON_B);
  });

  it('the dragging tab alone, after its own undo of a letter typed elsewhere: Accept lands on the B line', async () => {
    const a = await onSaid(bookWith(OPT), 1);
    dragA(a);
    await settle();
    undoManager(a.ed)?.stopCapturing();
    sel(a.ed, nth(a.ed, 'Closing', 0));
    await type(a.ed, 'Z');
    await tick();
    undoManager(a.ed)?.stopCapturing();
    a.ed.commands.undo();
    await settle();
    await settle();
    expect(line(a)).toBe(AFTER_A);
    a.setMode('suggest');
    await tick();
    expect(marked(a)).toEqual([ON_B_DRAWN]);
    expect(acceptSuggestions(a.ed, a.spine, a.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(line(a)).toBe(ON_B);
  });

  it('the dragging tab alone, after Find & Replace changes another word of the chapter: Accept lands on the B line', async () => {
    const ydoc = bookWith(OPT);
    const a = await onSaid(ydoc, 1);
    dragA(a);
    await settle();
    const k = keyCh1(ydoc);
    writeChapterText(ydoc, k, chapterText(ydoc, k)!.replace('Closing', 'Final'));
    await settle();
    await settle();
    a.setMode('suggest');
    await tick();
    expect(marked(a)).toEqual([ON_B_DRAWN]);
    expect(acceptSuggestions(a.ed, a.spine, a.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(line(a)).toBe(ON_B);
  });

  it('the suggested B line dragged to the start: between the body and the detach, the other tab draws nothing and Accept refuses', async () => {
    const ydoc = bookWith(OPT);
    const a = await onSaid(ydoc, 1);
    const { b, st, one, rest } = await heldTab(ydoc);
    b.setMode('suggest');
    await tick();
    st.held = true;
    dragB(a);
    await settle();
    expect(flags(a)).toEqual([true]);
    expect(await one('A>B body')).toBe('A>B body');
    const moved = line(b);
    expect(moved.startsWith(BL)).toBe(true);
    expect(marked(b)).toEqual([]);
    refuses(b);
    await rest();
    expect(flags(b)).toEqual([true]);
    expect(flags(a)).toEqual([true]);
    expect(line(a)).toBe(moved);
  });

  // Task 7: typing beside it moves no anchor and writes nothing (no owed context, no pause): the other tab draws it on
  // its words from the first message on, and its record is never written in session
  it('typing near a suggestion in one tab: drawn there at once, and in the other tab from the body alone; nothing written', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const { b, st, bodies, rest } = await heldTab(ydoc);
    b.setMode('suggest');
    await tick();
    const was = a.raw()[0]!.context;
    st.held = true;
    a.setMode('write');
    sel(a.ed, nth(a.ed, 'dog', 0));
    await type(a.ed, 'big ');
    await settle();
    // in the tab that typed: drawn on its words at once
    expect(drawn(a.ed)).toEqual(['smiled']);
    // in the other tab, with the body alone: drawn on its words
    expect(await bodies()).toBeGreaterThan(0);
    expect(b.text()).toContain('smiled at the big dog');
    expect(drawn(b.ed)).toEqual(['smiled']);
    expect(flags(b)).toEqual([false]);
    // nothing to wait for: the record's context is as it was recorded, and no spine message was held
    expect(a.raw()[0]!.context).toEqual(was);
    expect(st.queue.filter((m) => m[0].includes('spine')), 'no spine write').toEqual([]);
    await rest();
    expect(drawn(b.ed)).toEqual(['smiled']);
    expect(acceptSuggestions(b.ed, b.spine, b.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(a.text()).toContain('old man XX at the big dog');
  });

  it('typing near a suggestion, then Accept at once in the same tab: accepted on its words', async () => {
    const a = await suggested(bookWith(ONE));
    a.setMode('write');
    sel(a.ed, nth(a.ed, 'dog', 0));
    await type(a.ed, 'big ');
    await tick();
    a.setMode('suggest');
    expect(acceptSuggestions(a.ed, a.spine, a.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(a.text()).toContain('old man XX at the big dog');
  });

  // Task 7: a writer with no editor does not move the anchors of words it leaves (y-prosemirror updates the fragment by
  // its difference): the suggestion stays drawn on its own words, never elsewhere, and is accepted there (no longer
  // "waits" for a context nobody writes)
  it('a change written into Yjs by no editor (a server) inside the context: still on its own words, never elsewhere, not detached', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    // the server's copy of the body takes the change and sends it
    const body = bodyDoc(ydoc, keyCh1(ydoc))!;
    const srv = new Y.Doc();
    Y.applyUpdate(srv, Y.encodeStateAsUpdate(body));
    const sv = Y.encodeStateVector(srv);
    srv.transact(() => prosemirrorToYXmlFragment(toDoc(ONE.replace('the dog', 'the cat')), srv.getXmlFragment(BODY_ROOT)));
    Y.applyUpdate(body, Y.encodeStateAsUpdate(srv, sv), 'remote');
    await settle();
    expect(a.text()).toContain('smiled at the cat');
    a.setMode('suggest');
    await tick();
    expect(drawn(a.ed)).toEqual(['smiled']);
    expect(flags(a)).toEqual([false]);
    expect(acceptSuggestions(a.ed, a.spine, a.sec, null)).toEqual({ accepted: 1, detached: 0 });
    await settle();
    expect(a.text()).toContain('old man XX at the cat');
  });
});
