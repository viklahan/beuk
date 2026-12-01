// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection } from './signoff-doc';

/* Copy report and Download report's words (client/index.html BEUK:reportcopy strings, and BEUK:ui-hi-mr): English, and
   UNSIGNED drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 27. */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const HTML = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('rpt.')).sort();

describe("Copy report and Download report's words", () => {
  it('there are 23, and the report code uses every one', () => {
    expect(KEYS.length).toBe(23);
    // the page without the lines that define the keys ("rpt.x": "…"): what is left uses them (t("rpt.x"), data-i18n="rpt.x")
    const code = HTML.split('\n').filter((l) => !/"rpt\.[\w.]+": "/.test(l)).join('\n');
    for (const k of KEYS) expect(code.includes(`"${k}"`), k).toBe(true);
  });
  it('every interface language has every key, as text of its own', () => {
    expect(KEYS.length, 'no keys, nothing to hold to').toBe(23);
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
      if (code !== 'en') expect(KEYS.filter((k) => p[k] !== en[k]), code + ' has its own text').toEqual(KEYS);
    }
  });
  it('docs/strings-pending-signoff.md section 27 lists every key with each draft as the packs carry it, UNSIGNED', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 27. Copy report and Download report');
    expect(sec).toContain('UNSIGNED');
    expect(sec).not.toContain('SIGNED OFF');
    for (const k of KEYS) {
      const at = sec.indexOf('### `' + k + '`');
      expect(at, k).toBeGreaterThan(0);
      const part = sec.slice(at, sec.indexOf('\n### ', at + 4) === -1 ? undefined : sec.indexOf('\n### ', at + 4));
      expect(part).toContain("- **en** (source, Claude's): " + en[k]);
      for (const code of meta.order) if (code !== 'en') expect(part, `${code} ${k}`).toMatch(new RegExp('- \\*\\*' + code + '\\*\\* [^\\n]*: `' + pack(code)[k]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '`'));
    }
  });
});
