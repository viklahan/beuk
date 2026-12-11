import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { acceptedToast, listedDetached } from '../src/revision/RevisionBar';

/* Suggest anchors, Task 4 ruling: unplaced and detached are one state to the writer. Design, "Draw and Accept": a
   suggestion that is not drawn "is listed in the bar with its words, unplaced, to copy or reject". The bar shows an
   unplaced suggestion exactly as a detached one (its words, the detached line, Reject; Accept off), never "waiting". */

const t = (k: string) => k;

describe('the bar: an unplaced suggestion is shown as detached, never waiting', () => {
  it('listed as detached when the open editor draws it nowhere; as stored when no editor is open here', () => {
    const s = { id: 'sug_1', detached: false };
    expect(listedDetached(s, new Map([['sug_2', { from: 1, to: 2 }]])), 'not drawn').toBe(true);
    expect(listedDetached(s, new Map([['sug_1', { from: 1, to: 2 }]])), 'drawn').toBe(false);
    expect(listedDetached({ ...s, detached: true }, new Map([['sug_1', { from: 1, to: 2 }]])), 'detached on the spine').toBe(true);
    expect(listedDetached(s, null), 'no editor: as stored').toBe(false);
    expect(listedDetached({ ...s, detached: true }, null)).toBe(true);
  });

  it("Accept's toast: the ones it could not place are told as detached, never as waiting", () => {
    const told: string[] = [];
    const toast = ((m: string) => told.push(m)) as unknown as Parameters<typeof acceptedToast>[0];
    acceptedToast(toast, t as Parameters<typeof acceptedToast>[1], 'en', { accepted: 0, detached: 0, unplaced: 1 });
    expect(told).toEqual(['next.rev.detached']);
    told.length = 0;
    acceptedToast(toast, t as Parameters<typeof acceptedToast>[1], 'en', { accepted: 1, detached: 1, unplaced: 2 });
    expect(told).toEqual(['next.rev.acceptedToast', 'next.rev.detached']);
  });

  it('neither the bar nor the Split pane shows the waiting line', () => {
    for (const f of ['RevisionBar.tsx', 'SplitReferencePane.tsx']) {
      const src = readFileSync(path.join(__dirname, '../src/revision', f), 'utf8');
      expect(src.includes("'next.rev.waiting'"), f).toBe(false);
    }
  });
});
