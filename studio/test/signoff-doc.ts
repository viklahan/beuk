/* Helpers for the tests that read docs/strings-pending-signoff.md. Sections 14 to 24 are V's BLANKET sign-off (not a
   per-string read): 2026-11-30 for 14 to 18, 2026-12-01 for 19 to 24. Each such section's heading is followed by a
   "Status: SIGNED OFF" line that says so; these helpers read exactly one section, not the rest of the document. */
import { expect } from 'vitest';

/** One section: from the heading that contains `marker` up to the next `## ` heading (or the end). */
export function docSection(doc: string, marker: string): string {
  const at = doc.indexOf(marker);
  expect(at, `section "${marker}" is in the doc`).toBeGreaterThan(0);
  const start = doc.lastIndexOf('\n## ', at) + 1;
  const next = doc.indexOf('\n## ', start + 3);
  return doc.slice(start, next === -1 ? undefined : next);
}

/** The section records V's blanket sign-off on `date`, says it is not a per-string read, and says the drafts are
 *  Claude's and not reviewed by a native speaker. It must not claim anyone read each string or reviewed it natively. */
export function expectBlanketSignoff(sec: string, date: string): void {
  const status = sec.split('\n').find((l) => l.startsWith('> **Status:')) ?? '';
  expect(status, 'a Status line under the heading').not.toBe('');
  expect(status).toContain('SIGNED OFF');
  expect(status).toContain('Blanket sign-off by V, ' + date);
  expect(status).toContain('not a per-string read');
  expect(status).toContain('no native speaker reviewed');
  expect(sec.split('\n')[0], 'the heading carries the date too').toContain('signed off (blanket, ' + date + ')');
  expect(status.toLowerCase()).not.toMatch(/\bread each\b|\breviewed by a native\b|\bnative-speaker reviewed\b/);
}
