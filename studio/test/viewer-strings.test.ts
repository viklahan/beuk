// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';

/* The book viewer's words (client/index.html BEUK:bookviewer, and BEUK:ui-hi-mr): English, and UNSIGNED drafts in
   the 14 other interface languages, listed for V in docs/strings-pending-signoff.md. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('bv.')).sort();
/* the same words in every language by nature: a placeholder pattern, or a percentage */
const SAME_OK = new Set(['bv.byline', 'bv.pct']);
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? (f === 'generated' ? [] : files(path.join(dir, f))) : [path.join(dir, f)]));

describe('the book viewer’s words', () => {
  it('there are 27, and the viewer uses every one', () => {
    expect(KEYS.length).toBe(27);
    const src = files(path.join(SRC, 'viewer')).map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const k of KEYS) {
      const used = src.includes("'" + k + "'") || (k.endsWith('Plural') && src.includes("'" + k.slice(0, -6) + "'"));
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
      if (code !== 'en') {
        const own = KEYS.filter((k) => !SAME_OK.has(k) && p[k] !== en[k]);
        expect(own.length, code + ' has its own text for most keys').toBeGreaterThan(KEYS.length - 6);
      }
    }
  });
  it('docs/strings-pending-signoff.md lists every key as a draft, and approves none', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('The book viewer (');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
