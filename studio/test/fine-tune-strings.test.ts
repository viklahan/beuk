// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection } from './signoff-doc';

/* The Typography Studio's Fine-tune (client/index.html BEUK:finetune strings, and BEUK:ui-hi-mr): ten keys, English and
   UNSIGNED drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 34. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const en = pack('en');
const KEYS = ['type.fineTune', 'type.titleSize', 'type.titleSizeSmaller', 'type.titleSizeStandard', 'type.titleSizeLarger', 'type.titleSpacing',
  'type.titleSpacingStandard', 'type.titleSpacingOpen', 'type.titleSpacingWide', 'type.titleSpacingHint'];
/** The drafts that are the English word on purpose: "Standard" is what these packs already call it (img.standard). */
const SAME_AS_ENGLISH = new Set(['fr type.titleSizeStandard', 'fr type.titleSpacingStandard', 'de type.titleSizeStandard', 'de type.titleSpacingStandard',
  'it type.titleSizeStandard', 'it type.titleSpacingStandard']);

describe('Fine-tune: its words', () => {
  it('there are 10, the Style tab (2.0) and 1.0\'s markup use every one, and none holds a number or a placeholder', () => {
    expect(Object.keys(en).filter((k) => /^type\.(fineTune|titleS)/.test(k)).sort()).toEqual([...KEYS].sort());
    const tab = readFileSync(path.join(SRC, 'style', 'StyleTab.tsx'), 'utf8');
    const html = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    for (const k of KEYS) {
      expect(tab.includes("t('" + k + "')"), 'StyleTab ' + k).toBe(true);
      expect(html.includes('data-i18n="' + k + '">' + en[k] + '<'), '1.0 markup ' + k).toBe(true);
      expect(en[k], k).not.toMatch(/[\d{}]/);
    }
  });
  it('every interface language has each, as text of its own (but "Standard" where the pack already says Standard)', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(p[k], `${code} ${k}`).not.toMatch(/[\d{}]/);
        if (code === 'en') continue;
        if (SAME_AS_ENGLISH.has(code + ' ' + k)) {
          expect(p[k]).toBe(en[k]);
          expect(p['img.standard']!.startsWith(en[k]!), `${code}: its pack already says ${en[k]}`).toBe(true);
        } else expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it('docs/strings-pending-signoff.md section 34 lists them, UNSIGNED, with each draft as the packs carry it; the header says 25 to 34 or later', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "## 34. Fine-tune: the chapter title's size and spacing");
    expect(sec).toContain('UNSIGNED');
    expect(sec).not.toContain('SIGNED OFF');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    const head = doc.slice(0, doc.indexOf('## Signed off'));
    // 34 or a later section number: the header moves on as later unsigned sections are added after this one
    const upTo = (m: RegExpMatchArray | null) => Number(m?.[1] ?? 0);
    expect(upTo(head.match(/\*\*Sections 1 to 13 and 25 to (\d+) are not approved\.\*\*/))).toBeGreaterThanOrEqual(34);
    expect(upTo(head.match(/Sections 25 to (\d+) are not: V's sign-off covers 14 to 24 only\./))).toBeGreaterThanOrEqual(34);
  });
});
