// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { TASK_KINDS, TASK_STAGES } from '../src/book/deskJob';

/* The heavy tasks' overlay words (client/index.html BEUK:taskbusy strings, and BEUK:ui-hi-mr): English, and UNSIGNED
   drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 28. DeskBusy.tsx
   draws a task's heading and stage by name ('taskbusy.title.' + kind, 'taskbusy.stage.' + stage). */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('taskbusy.')).sort();

describe('the heavy tasks’ overlay words', () => {
  it('there are 29: a heading for every task kind, a line for every stage, and the overlay’s own; every one is used', () => {
    expect(KEYS.length).toBe(29);
    for (const k of TASK_KINDS) expect(KEYS, 'heading of ' + k).toContain('taskbusy.title.' + k);
    for (const s of TASK_STAGES) expect(KEYS, 'stage ' + s).toContain('taskbusy.stage.' + s);
    const ui = readFileSync(path.join(SRC, 'book', 'DeskBusy.tsx'), 'utf8');
    const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
    for (const k of KEYS) {
      const used = ui.includes(`'${k}'`) || html.includes(`"${k}"`) || (k.startsWith('taskbusy.title.') && ui.includes("'taskbusy.title.' + job.kind")) || (k.startsWith('taskbusy.stage.') && ui.includes("'taskbusy.stage.' + job.stage"));
      expect(used, k).toBe(true);
    }
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
      }
      if (code !== 'en') expect(KEYS.filter((k) => p[k] !== en[k]).length, code + ' has its own text').toBe(KEYS.length);
    }
    expect(holes(en['taskbusy.stage.read']!)).toEqual(['{done}', '{total}']);
  });
  it('docs/strings-pending-signoff.md section 28 lists every key as an UNSIGNED draft, and approves none', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('## 28. Every heavy task on the boat');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
