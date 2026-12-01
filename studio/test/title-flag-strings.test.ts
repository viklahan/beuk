// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';

/* The words of BEUK:titleflag (client/index.html TITLEFLAG_STRINGS, and BEUK:ui-hi-mr): English, and UNSIGNED drafts in
   the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 25. */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = ['epub.titleNone', 'epub.titlePlaceholder', 'store.c.title.name', 'store.c.title.ok', 'store.c.title.none', 'store.c.title.placeholder', 'store.c.title.fix', 'store.ebk.n.title'];

describe('the title flag’s words', () => {
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    for (const k of KEYS) expect(typeof en[k] === 'string' && en[k] !== '', k).toBe(true);
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
      }
      if (code !== 'en') expect(KEYS.filter((k) => p[k] === en[k]), code + ' has its own text').toEqual([]);
    }
  });
  it('docs/strings-pending-signoff.md section 25 lists every key as an UNSIGNED draft, and approves none', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('## 25. A blank or placeholder title is flagged');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
