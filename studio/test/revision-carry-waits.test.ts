import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bodyDoc, bodyFragment, importBook, sectionKeys, toDoc } from '@book/editor/index.js';
import type { Node as PMNode } from '@tiptap/pm/model';
import { contextAround, occOf, plainBetween, plainIndex, type Placed } from '../src/revision/suggest';
import { copiedSuggestions, mergeSuggestions, splitSuggestions, type ChapterBody } from '../src/revision/carry';
import { stubLayout } from './caret-pair';
import { fixtures } from './fixtures';

/* ENGINEERING.md, "Must fix before Suggest is switched on": `carry`'s placedIn searched a record still waiting for the
   text it was flagged against (`bodyAt`, revision/anchors.ts) in a body that does not hold that text yet, so a split,
   merge or duplicate carried it by the old words (a misplacement where the passage and its context stand twice) or
   lost it there. The editor never places such a record (record.ts, the bodyCaughtUp gate), and a copy leaves it
   detached (seal.ts); carry now does the same: never searched, detached, its words kept. */

type Rec = Record<string, unknown>;
beforeAll(() => stubLayout());

const ONE = 'The harbour lay still before dawn.';
const TWO = 'Clara lit the lantern by the door.';
const TEXT = `${ONE}\n\n${TWO}`;

function chapter(text: string): { body: Y.Doc; cb: ChapterBody } {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = [{ id: 'sec-1', kind: 'body', type: 'chapter', title: 'One', number: '1', content: text }];
  const { ydoc } = importBook(f);
  const key = sectionKeys(ydoc)[0]!;
  const body = bodyDoc(ydoc, key)!;
  return { body, cb: { ydoc: body, fragment: bodyFragment(ydoc, key)! } };
}

/** A new-form record flagged for its first placing on "lantern"; `waits` stamps it with a point its body has not reached. */
function rec(body: Y.Doc, waits: boolean, text: string): Rec {
  // its context as the editor reads it there (24 characters either side, across blocks)
  const doc = toDoc(text) as unknown as PMNode;
  let from = -1;
  doc.descendants((n, pos) => {
    if (from < 0 && n.isText && n.text!.includes('lantern')) from = pos + n.text!.indexOf('lantern');
  });
  expect(plainBetween(doc, from, from + 7)).toBe('lantern');
  const context = contextAround(doc, from, from + 7);
  const occ = occOf(doc, { deleted: 'lantern', context }, { from, to: from + 7, rescued: false } as Placed, plainIndex(doc));
  expect(occ, 'its words stand once there').toEqual({ n: 1 });
  return {
    id: 'sug-wait', kind: 'replace', place: 'search', createdAt: '2026-12-16T00:00:00.000Z',
    slice: { content: [{ type: 'text', text: 'lamp' }] }, deleted: 'lantern', context, occ,
    ...(waits ? { bodyAt: { client: body.clientID, clock: Y.getState(body.store, body.clientID) + 1 } } : {}),
  };
}

const outcome = (r: Rec | undefined) => (r ? (r.detached === true ? 'detached' : `carried:${String(r.place)}`) : 'gone');

describe('carry never searches a record still waiting for its text', () => {
  for (const waits of [false, true]) {
    const want = waits ? 'detached' : 'carried:search';
    it(`split (${waits ? 'waiting' : 'not waiting'}): ${want}`, () => {
      const { body, cb } = chapter(TEXT);
      const r = rec(body, waits, TEXT);
      const { a, b } = splitSuggestions(TEXT, ONE.length + 2, ONE, TWO, [r], cb);
      const out = [...a, ...b].find((x) => x.id === 'sug-wait');
      expect(outcome(out)).toBe(want);
      expect(out!.deleted, 'its words kept').toBe('lantern');
    });
    it(`merge (${waits ? 'waiting' : 'not waiting'}): ${want}`, () => {
      const { body, cb } = chapter(TWO);
      const { b } = mergeSuggestions(ONE, TWO, TEXT, [], [rec(body, waits, TWO)], null, cb);
      expect(outcome(b[0])).toBe(want);
    });
    it(`duplicate (${waits ? 'waiting' : 'not waiting'}): ${want}`, () => {
      const { body, cb } = chapter(TEXT);
      const out = (copiedSuggestions([rec(body, waits, TEXT)], TEXT, cb) as Rec[])[0];
      expect(outcome(out)).toBe(want);
    });
  }
});
