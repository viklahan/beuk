// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';

/* The desk overlay's words (client/index.html BEUK:deskbusy strings, and BEUK:ui-hi-mr): English, and UNSIGNED drafts in
   the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 19. The studio's own code
   uses them (src/book/DeskBusy.tsx draws a stage by name: 'deskbusy.' + stage). */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('deskbusy.')).sort();
/** The stages of src/book/deskJob.ts DeskStage. */
const STAGES = ['fetch', 'pictures', 'device', 'move', 'chapters', 'read', 'save', 'draw'];

describe('the desk overlay’s words', () => {
  it('there are 16, and the studio uses every one', () => {
    expect(KEYS.length).toBe(16);
    const code = ['book/DeskBusy.tsx', 'book/BookProvider.tsx', 'book/deskJob.ts'].map((f) => readFileSync(path.join(SRC, f), 'utf8')).join('\n');
    const job = readFileSync(path.join(SRC, 'book', 'deskJob.ts'), 'utf8');
    for (const s of STAGES) expect(job, s).toContain(`'${s}'`);
    for (const k of KEYS) {
      const stage = k.slice('deskbusy.'.length);
      const used = code.includes(`'${k}'`) || (STAGES.includes(stage) && code.includes("'deskbusy.' + job.stage"));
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
    // counts, never an {n}: 1.0 would look for a Plural twin of an {n} key
    for (const k of ['deskbusy.pictures', 'deskbusy.chapters', 'deskbusy.save']) expect(holes(en[k]!)).toEqual(['{done}', '{total}']);
  });
  it('docs/strings-pending-signoff.md section 19 lists every key as an UNSIGNED draft, and approves none', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('## 19. Bringing a book to the desk');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
