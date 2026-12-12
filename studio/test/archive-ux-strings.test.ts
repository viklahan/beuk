// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectHeaderNotApproved } from './signoff-doc';

/* The shelf and the archive on a large account (src/i18n/strings/archiveux.json -> client/index.html BEUK:archiveux,
   from Gemini's drop of 2026-12-11): English and UNSIGNED drafts in the 14 other interface languages, listed for V in
   docs/strings-pending-signoff.md section 59. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('arc.') || ['shelf.count', 'shelf.searchPh', 'shelf.searchAria', 'shelf.noMatch'].includes(k)).sort();

describe('the shelf and the archive on a large account: their words', () => {
  it('there are 25; the page names every one but the two …Plural twins, which t() reaches through their singular', () => {
    expect(KEYS.length).toBe(25);
    const page = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    for (const k of KEYS) {
      if (k.endsWith('Plural')) expect(KEYS, k).toContain(k.slice(0, -'Plural'.length));
      else expect(page.includes('t("' + k + '"'), k).toBe(true);
    }
    // one file is "1 file": the singular and its twin take the same {n}
    expect(holes(en['arc.summaryOneBook']!)).toEqual(['{n}', '{size}']);
    expect(holes(en['arc.groupMeta']!)).toEqual(['{n}', '{size}']);
    expect(en['arc.summaryOneBook']).toBe('{n} file · {size}');
    expect(en['arc.summaryOneBookPlural']).toBe('{n} files · {size}');
  });
  it('every interface language has them, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
      }
    }
  });
  it('docs/strings-pending-signoff.md section 59 lists them as UNSIGNED, each draft as the packs carry it, among the sections not approved', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 59. The shelf and the archive');
    expect(sec).toContain('UNSIGNED drafts.');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, unapproved): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    expectHeaderNotApproved(doc, 59);
  });
});
