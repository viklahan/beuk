// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';

/* The indent ruler's words (client/index.html BEUK:indentruler, and BEUK:ui-hi-mr): English, and UNSIGNED drafts in
   the 14 other interface languages, listed for V in docs/strings-pending-signoff.md. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = ['type.indentCustom', ...Object.keys(en).filter((k) => k.startsWith('indentRuler.'))].sort();
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? (f === 'generated' ? [] : files(path.join(dir, f))) : [path.join(dir, f)]));

describe('the indent ruler’s words', () => {
  it('there are 5, and each is used: the ruler’s four in the studio, the custom depth in 1.0’s Style code', () => {
    expect(KEYS).toEqual(['indentRuler.blockNote', 'indentRuler.hint', 'indentRuler.label', 'indentRuler.marker', 'type.indentCustom']);
    const src = files(path.join(SRC, 'editor')).map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const k of KEYS.filter((x) => x.startsWith('indentRuler.'))) expect(src.includes("'" + k + "'"), k).toBe(true);
    const html = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    expect(html).toContain('t("type.indentCustom", { v: indentDepthLabel(v) })');
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it('docs/strings-pending-signoff.md lists every key as a draft, and approves none', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('The indent ruler (');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
