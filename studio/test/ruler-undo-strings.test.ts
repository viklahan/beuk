// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectBlanketSignoff, expectHeaderSignedOff } from './signoff-doc';

/* The indent ruler's Undo toast (client/index.html BEUK:rulerundo, and BEUK:ui-hi-mr): one key, English and UNSIGNED
   drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 33. Its button and
   its "Undone" are chop.undo / chop.undone, already signed off. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('rulerUndo.')).sort();

describe('the indent ruler’s Undo toast: its words', () => {
  it('there is 1, and the ruler uses it with chop.undo and chop.undone', () => {
    expect(KEYS).toEqual(['rulerUndo.changed']);
    const src = readFileSync(path.join(SRC, 'editor', 'IndentRuler.tsx'), 'utf8');
    for (const k of [...KEYS, 'chop.undo', 'chop.undone']) expect(src.includes("t('" + k + "'"), k).toBe(true);
    expect(holes(en['rulerUndo.changed']!)).toEqual(['{from}', '{to}']);
  });
  it('every interface language has it, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it("docs/strings-pending-signoff.md section 33 lists it with each draft as the packs carry it, and records V's blanket sign-off (2026-12-02)", () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "## 33. The indent ruler's Undo");
    expectBlanketSignoff(sec, '2026-12-02');
    expectHeaderSignedOff(doc, 33, '2026-12-02');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
  });
});
