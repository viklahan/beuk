import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bodyDoc, bodyFragment, fragmentText, importBook, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { applyPlan, ReplaceError, undoApplied, type Applied, type Plan } from '../src/findreplace/book';
import { appendToSection, WorkshopWriteError } from '../src/generators/model';
import { removeInsert, TakeBackError, undoTakeBack, type TakeBack } from '../src/generators/placements';
import { applyRename, RenameError, undoRename, type RenameRecord, type Search } from '../src/generators/rename';
import { resetEditorialUi, setSuggestModeForTests, setWriteMode, suggestModeActive } from '../src/revision/state';
import { fixtures } from './fixtures';

/* Review I1 (BEUK:suggest, step 3): every writer of a chapter's words that does not go through the editor — the
   book-wide Replace and its Undo, the Workshop's insert, take-back and rename and their Undos — refuses in Suggest
   mode, before it reads or writes anything: the chapter's body doc does not move by one Yjs change. (What goes
   through the editor becomes a suggestion there: revision-suggest-equivalence.) In Write mode each writes as before. */

type Rec = Record<string, unknown>;

function book(): { y: Y.Doc; key: string; id: string; stamp: () => string; text: () => string } {
  const y = new Y.Doc();
  importBook(structuredClone(fixtures('real').find((f) => f.name === 'real/salt-road-standalone')!.book) as Rec, y);
  const key = sectionKeys(y).find((k) => {
    const f = bodyFragment(y, k);
    return !!f && fragmentText(f).length > 40;
  })!;
  const id = String((sectionByKey(y, key) as Y.Map<unknown>).get('id'));
  return {
    y,
    key,
    id,
    stamp: () => Buffer.from(Y.encodeStateVector(bodyDoc(y, key)!)).toString('hex'),
    text: () => fragmentText(bodyFragment(y, key)!),
  };
}

beforeEach(() => {
  setSuggestModeForTests(true);
  resetEditorialUi();
});
afterEach(() => {
  setSuggestModeForTests(null);
  resetEditorialUi();
});

const code = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe('Suggest mode: the writers outside the editor refuse, and the chapter does not move', () => {
  it('suggestModeActive follows the mode (and the switch)', () => {
    expect(suggestModeActive()).toBe(false);
    setWriteMode('suggest');
    expect(suggestModeActive()).toBe(true);
    setSuggestModeForTests(false);
    expect(suggestModeActive()).toBe(false);
  });

  it('each writer throws its own "suggest" refusal, and not one Yjs change reaches the chapter', () => {
    const b = book();
    setWriteMode('suggest');
    const stamp = b.stamp();
    const plan = { chapters: [], notArrived: [] } as unknown as Plan;
    const applied = { ydoc: b.y, changes: [{ key: b.key, title: 't', before: 'x', after: b.text(), n: 1 }], snapId: null, done: false } as Applied;
    const tb = { kind: 'insert', ydoc: b.y, list: 'frames', itemId: 'i', sectionId: b.id, before: 'x', after: b.text(), placementsBefore: [], placementsAfter: [] } as unknown as TakeBack;
    const search = { terms: ['a'], occurrences: [], texts: new Map(), notArrived: [] } as Search;
    const rr = { changes: [{ key: b.key, field: 'content', before: 'x', after: b.text() }] } as unknown as RenameRecord;
    const seen = {
      applyPlan: code(() => applyPlan(null as never, b.y, plan, new Set(), false)),
      undoApplied: code(() => undoApplied(null as never, applied)),
      appendToSection: code(() => appendToSection(b.y, b.id, 'NEW BLOCK')),
      removeInsert: code(() => removeInsert(b.y, 'frames', 'i', b.id, 'x')),
      undoTakeBack: code(() => undoTakeBack(tb)),
      applyRename: code(() => applyRename(b.y, search, new Set(), 'Zed', null)),
      undoRename: code(() => undoRename(b.y, rr)),
    };
    expect(seen).toEqual({
      applyPlan: 'suggest',
      undoApplied: 'suggest',
      appendToSection: 'suggest',
      removeInsert: 'suggest',
      undoTakeBack: 'suggest',
      applyRename: 'suggest',
      undoRename: 'suggest',
    });
    expect(b.stamp()).toBe(stamp);
    // the errors are the writers' own kinds, so each dialog's table says it
    expect(() => applyPlan(null as never, b.y, plan, new Set(), false)).toThrow(ReplaceError);
    expect(() => appendToSection(b.y, b.id, 'x')).toThrow(WorkshopWriteError);
    expect(() => removeInsert(b.y, 'frames', 'i', b.id, 'x')).toThrow(TakeBackError);
    expect(() => applyRename(b.y, search, new Set(), 'Zed', null)).toThrow(RenameError);
  });

  it('in Write mode the same writers write as before (the control: the refusal above is the mode, not the call)', () => {
    const b = book();
    const stamp = b.stamp();
    appendToSection(b.y, b.id, 'NEW BLOCK');
    expect(b.text().endsWith('NEW BLOCK')).toBe(true);
    expect(b.stamp()).not.toBe(stamp);
  });
});
