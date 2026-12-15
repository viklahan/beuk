/* Helpers for the tests that read docs/strings-pending-signoff.md. Sections 14 to 24 and 32 to 36 are V's BLANKET
   sign-off (not a per-string read): 2026-11-30 for 14 to 18, 2026-12-01 for 19 to 24, 2026-12-02 for 32 to 36. Each such
   section's heading is followed by a "Status: SIGNED OFF" line that says so; these helpers read exactly one section, not
   the rest of the document (expectHeaderSignedOff reads the header and the "Signed off" table, nothing below them). */
import { expect } from 'vitest';

/** One section: from the heading that contains `marker` up to the next `## ` heading (or the end). */
export function docSection(doc: string, marker: string): string {
  const at = doc.indexOf(marker);
  expect(at, `section "${marker}" is in the doc`).toBeGreaterThan(0);
  const start = doc.lastIndexOf('\n## ', at) + 1;
  const next = doc.indexOf('\n## ', start + 3);
  return doc.slice(start, next === -1 ? undefined : next);
}

/** The section records V's blanket sign-off on `date`, says it is not a per-string read, and says no native speaker
 *  reviewed the drafts (whose they are is the section's own line: Claude's, or in section 32 Gemini's and Claude's).
 *  It must not claim anyone read each string or reviewed it natively. */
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

/** The numbers a list of sections names ("1 to 13 and 25 to 31") as [first, last] pairs; a lone number is its own pair. */
const ranges = (s: string): [number, number][] =>
  [...s.matchAll(/(\d+)(?: to (\d+))?/g)].map((m) => [Number(m[1]), Number(m[2] ?? m[1])]);
const names = (list: string, n: number) => ranges(list).some(([a, b]) => a <= n && n <= b);

/** The header counts section `n` among those that are not approved, and not among the signed-off ones. Read as a range
 *  ("40 to 57"), so a later unapproved section, which moves the range's end, does not turn this red. */
export function expectHeaderNotApproved(doc: string, n: number): void {
  const at = doc.indexOf('\n## Signed off');
  expect(at, 'the doc has a "Signed off" part').toBeGreaterThan(0);
  const head = doc.slice(0, at);
  const notApproved = head.match(/\*\*Sections ([\d a-z,]+) are not approved\.\*\*/)?.[1] ?? '';
  const signed = head.match(/Sections ([\d a-z,]+) are signed off: see "Signed off" below\./)?.[1] ?? '';
  expect(notApproved, 'the header\'s "not approved" list').not.toBe('');
  expect(names(notApproved, n), `the header counts section ${n} as not approved`).toBe(true);
  expect(names(signed, n), `the header does not count section ${n} as signed off`).toBe(false);
}

/** The two header lines (above "## Signed off") count section `n` among the signed-off ones and not among those that
 *  are not approved, and the "Signed off" table has a row for it dated `date`. */
export function expectHeaderSignedOff(doc: string, n: number, date: string): void {
  const at = doc.indexOf('\n## Signed off');
  expect(at, 'the doc has a "Signed off" part').toBeGreaterThan(0);
  const head = doc.slice(0, at);
  const notApproved = head.match(/\*\*Sections ([\d a-z,]+) are not approved\.\*\*/)?.[1] ?? '';
  const signed = head.match(/Sections ([\d a-z,]+) are signed off: see "Signed off" below\./)?.[1] ?? '';
  const covers = head.match(/V's sign-off covers ([\d a-z,]+) only\./)?.[1] ?? '';
  for (const [what, list] of [['not approved', notApproved], ['signed off', signed], ['covers', covers]] as const) {
    expect(list, `the header's "${what}" list`).not.toBe('');
  }
  expect(names(notApproved, n), `the header does not count section ${n} as not approved`).toBe(false);
  expect(names(signed, n), `the header counts section ${n} as signed off`).toBe(true);
  expect(names(covers, n), `the header says V's sign-off covers section ${n}`).toBe(true);
  const next = doc.indexOf('\n## ', at + 1);
  const rows = doc.slice(at, next === -1 ? undefined : next).split('\n').filter((l) => /^\| \d/.test(l));
  const row = rows.find((l) => names(l.split('|')[1] ?? '', n));
  expect(row, `the "Signed off" table has a row for section ${n}`).toBeDefined();
  expect(row!.split('|')[2]?.trim(), `section ${n}'s row is dated ${date}`).toBe(date);
}
