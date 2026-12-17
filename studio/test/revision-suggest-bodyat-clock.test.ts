import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bodyDoc, importBook, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { exportOf } from '../src/book/store';
import { writeFields } from '../src/chapters/chop';
import { bodyAtOf, bodyCaughtUp } from '../src/revision/anchors';
import { readRawRevisions } from '../src/revision/model';
import { stubLayout } from './caret-pair';
import { fixtures } from './fixtures';

/* ENGINEERING.md, "Must fix before Suggest is switched on": a delete-only body write does not advance the writing doc's
   clock (Yjs counts insertions only; a deletion goes in the delete set). The stamp writeFields puts on a record flagged
   for search (`bodyAt`, revision/anchors.ts) is that clock, so a tab that already held the body from before the write
   read "caught up" before the deletion reached it, and searched the record in the old, longer text. */

type Rec = Record<string, unknown>;
beforeAll(() => stubLayout());

function makeBook(content: string): Rec {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Rec;
  f.sections = [{
    id: 'sec-1', kind: 'body', type: 'chapter', title: 'Chapter 1', subtitle: '', number: '1', content,
    dropCap: true, smallCaps: true, included: true, plateId: null, plateAlt: '', backdropId: null, backdropStrength: 'whisper',
    htLine1: null, htLine2: '', tocHeading: null, scenes: [],
  }];
  return f;
}

/** A new-form suggestion flagged for its first placing, as a split or a merge carries one in. */
const searchRec = (): Rec => ({
  id: 'sug-clock', kind: 'replace', place: 'search', createdAt: '2026-12-16T00:00:00.000Z',
  slice: { content: [{ type: 'text', text: 'lamp' }] }, deleted: 'lantern', context: { before: 'Clara lit the ', after: '.' },
});

describe('a record stamped by a text write waits for that write, whatever the write did', () => {
  for (const [name, after] of [
    ['delete-only (text cut, as the first part of a split)', 'The harbour lay still before dawn.\n\nClara lit the lantern.'],
    ['with an insertion (text grown, as a merge)', 'The harbour lay still before dawn.\n\nClara lit the lantern.\n\nThe ferry came in late.\n\nA bell rang.'],
  ] as const) {
    it(`${name}: a body from before the write is not caught up; the body after it is`, () => {
      const { ydoc } = importBook(makeBook('The harbour lay still before dawn.\n\nClara lit the lantern.\n\nThe ferry came in late.'));
      const key = sectionKeys(ydoc)[0]!;
      const body = bodyDoc(ydoc, key)!;
      // the other tab: it holds the body as it stood before the write
      const other = new Y.Doc();
      Y.applyUpdate(other, Y.encodeStateAsUpdate(body));

      const prev = (exportOf(ydoc).sections as Rec[])[0]!;
      writeFields(ydoc, key, { ...prev, content: after, revisions: [searchRec()] }, prev);

      const rec = readRawRevisions(sectionByKey(ydoc, key) as Y.Map<unknown>).find((r) => r.id === 'sug-clock')!;
      expect(bodyAtOf(rec), 'the record is stamped').not.toBeNull();
      expect(bodyCaughtUp(other, rec), 'a body without the write does not hold the stamp').toBe(false);
      expect(bodyCaughtUp(body, rec), 'the writing body holds it').toBe(true);
      Y.applyUpdate(other, Y.encodeStateAsUpdate(body, Y.encodeStateVector(other)));
      expect(bodyCaughtUp(other, rec), 'the other body, once the write reached it').toBe(true);
    });
  }
});
