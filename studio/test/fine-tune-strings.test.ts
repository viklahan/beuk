// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectBlanketSignoff, expectHeaderSignedOff } from './signoff-doc';

/* The Typography Studio's Fine-tune (client/index.html BEUK:finetune strings, and BEUK:ui-hi-mr): ten keys, English and
   UNSIGNED drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 34. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const en = pack('en');
const KEYS = ['type.fineTune', 'type.titleSize', 'type.titleSizeSmaller', 'type.titleSizeStandard', 'type.titleSizeLarger', 'type.titleSpacing',
  'type.titleSpacingStandard', 'type.titleSpacingOpen', 'type.titleSpacingWide', 'type.titleSpacingHint'];
/** Added 2026-12-08 (V: Tight, and the book's kerning, over Gemini's "AV" popover): UNSIGNED drafts, section 44. */
const KEYS44 = ['type.titleSpacingTight', 'type.kerning', 'type.kerningOn', 'type.kerningOff', 'type.kerningHint'];
const ALL = [...KEYS, ...KEYS44];
/** The drafts that are the English word on purpose: "Standard" is what these packs already call it (img.standard). */
const SAME_AS_ENGLISH = new Set(['fr type.titleSizeStandard', 'fr type.titleSpacingStandard', 'de type.titleSizeStandard', 'de type.titleSpacingStandard',
  'it type.titleSizeStandard', 'it type.titleSpacingStandard']);

describe('Fine-tune: its words', () => {
  it('there are 15, the Style tab (2.0) and 1.0\'s markup use every one, and none holds a number or a placeholder', () => {
    expect(Object.keys(en).filter((k) => /^type\.(fineTune|titleS|kerning)/.test(k)).sort()).toEqual([...ALL].sort());
    const tab = readFileSync(path.join(SRC, 'style', 'StyleTab.tsx'), 'utf8');
    const html = readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    for (const k of ALL) {
      expect(tab.includes("t('" + k + "')"), 'StyleTab ' + k).toBe(true);
      expect(html.includes('data-i18n="' + k + '">' + en[k] + '<'), '1.0 markup ' + k).toBe(true);
      expect(en[k], k).not.toMatch(/[\d{}]/);
    }
  });
  it('every interface language has each, as text of its own (but "Standard" where the pack already says Standard)', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of ALL) {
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
  it("docs/strings-pending-signoff.md section 34 lists them with each draft as the packs carry it, and records V's blanket sign-off (2026-12-02); the header counts it as signed off", () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "## 34. Fine-tune: the chapter title's size and spacing");
    expectBlanketSignoff(sec, '2026-12-02');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    // the two header lines and the "Signed off" table count this section as signed off, not among those not approved
    expectHeaderSignedOff(doc, 34, '2026-12-02');
  });
  it('docs/strings-pending-signoff.md section 44 lists the five added on 2026-12-08, each draft as the packs carry it, UNSIGNED', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 44. Fine-tune: Tight, and the book\'s kerning');
    expect(sec).toContain('UNSIGNED');
    for (const k of KEYS44) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
  });
});
