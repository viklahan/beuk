import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { bodyDoc, exportBook, importBook, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { loadClosure, type Closure } from '../src/closure/index';
import { chopSplit } from '../src/chapters/chop';
import { applyTextEdit, editorText } from '../src/editor/insert';
import { backupJson, parseBackup } from '../src/book/backup';
import { restoreDoc, restoreSection, saveNamed } from '../src/history/history';
import { acceptSuggestions } from '../src/revision/accept';
import { placedSuggestions } from '../src/revision/plugin';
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
const flags = (ch: Ch) => ch.raw().map((r) => r.detached === true);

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
const throughBackup = (ydoc: Y.Doc): Y.Doc => importBook(parseBackup(backupJson(exportBook(ydoc)))!).ydoc;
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
    expect(r.from, 're-anchored: positions in this copy').not.toBeNull();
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
    expect(ch.raw()[0]!.from, 're-anchored').not.toBeNull();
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
    expect(ch.raw()[0]!.from, 're-anchored').not.toBeNull();
    // the copy before the original: the original is the second "smiled" now
    await pasteAfter(ch, 'chapter', 0);
    await rewrite(ch, 1);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });
});

describe('two tabs at one loss: detached wins', () => {
  it('one tab re-anchors while the other (holding a copy) detaches: detached in both once they meet', async () => {
    const ydoc = bookWith(ONE);
    const a = await suggested(ydoc);
    const k = keyOf(ydoc, 'ch1');
    const bodyA = bodyDoc(ydoc, k)!;
    const spineB = new Y.Doc();
    Y.applyUpdate(spineB, Y.encodeStateAsUpdate(ydoc));
    const bodyB = new Y.Doc();
    Y.applyUpdate(bodyB, Y.encodeStateAsUpdate(bodyA));
    // the two tabs' link, held while each handles the loss on its own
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
    // B: a copy of the words elsewhere, then its paragraph replaced by a tool: two places, so B detaches
    await pasteAfter(b, 'chapter', 1);
    applyTextEdit(b.ed, { text: editorText(b.ed).text.replace('First time:', 'The first time:'), start: 0, end: 0 });
    await tick();
    await tick();
    expect(flags(b), 'B detached').toEqual([true]);
    // A: the same paragraph replaced by a tool, no copy: one place, so A re-anchors
    a.setMode('write');
    const fromBefore = JSON.stringify(a.raw()[0]!.from);
    applyTextEdit(a.ed, { text: editorText(a.ed).text.replace('First time:', 'The first time:'), start: 0, end: 0 });
    await tick();
    await tick();
    expect(flags(a), 'A re-anchored, not detached').toEqual([false]);
    expect(JSON.stringify(a.raw()[0]!.from), 'A wrote new positions').not.toBe(fromBefore);
    // they meet
    held = false;
    for (const [d, u] of queue.splice(0)) Y.applyUpdate(d, u, 'remote');
    await tick();
    await tick();
    expect(flags(a), 'A after meeting').toEqual([true]);
    expect(flags(b), 'B after meeting').toEqual([true]);
    expect(a.raw()).toEqual(b.raw());
    await nothingApplies(a);
    await nothingApplies(b);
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
  it('typed at the very start of a paragraph, then that paragraph joined to the one before: detached (fail closed)', async () => {
    const ch = mountOn(bookWith(ONE), 'ch1');
    ch.setMode('suggest');
    sel(ch.ed, nth(ch.ed, 'First', 0));
    await type(ch.ed, 'YY');
    await tick();
    expect(ch.raw().map((r) => r.deleted)).toEqual(['']);
    await join(ch);
    expect(flags(ch)).toEqual([true]);
    await nothingApplies(ch);
  });
});

describe('a record without occ (a shape no build writes now)', () => {
  it('opened from a backup: detached when first placed, never searched for', async () => {
    const ydoc = bookWith(ONE);
    await suggested(ydoc);
    cleanupChapters();
    const book = exportBook(ydoc) as Rec & { sections: Rec[] };
    for (const s of book.sections) for (const r of (s.revisions as Rec[] | undefined) ?? []) delete r.occ;
    const back = await opened(importBook(parseBackup(backupJson(book))!).ydoc);
    expect(back.raw().map((r) => r.occ ?? null)).toEqual([null]);
    expect(flags(back)).toEqual([true]);
    await nothingApplies(back);
  });
});
