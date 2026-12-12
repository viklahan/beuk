// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectHeaderNotApproved } from './signoff-doc';

/* The spacing controls' words (src/i18n/strings/next-strings.json, 2026-12-12): 3 new keys and 3 changed ones, English
   and UNSIGNED drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 59
   (numbered after main's last; it may renumber when another open PR lands first). */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const NEW = ['next.kerning.btn', 'next.kerning.reset', 'next.kerning.resetTitle'];
const CHANGED = ['next.kerning.title', 'next.kerning.settingToggle', 'next.kerning.settingDesc'];

describe("the spacing controls' words", () => {
  it('English: the toolbar button is Spacing, not Kerning; Reset to default; the box and the tooltip say what they now cover', () => {
    expect(en['next.kerning.btn']).toBe('Spacing');
    expect(en['next.kerning.reset']).toBe('Reset to default');
    expect(en['next.kerning.title']).toBe('Spacing (kerning {state}) — book-wide kerning and chapter-heading spacing');
    expect(en['next.kerning.settingToggle']).toBe('Show the spacing controls on the toolbar and the selection bar');
    expect(en['next.kerning.settingDesc']).toContain('letter-spacing button on the selection bar');
    expect(en['next.kerning.resetTitle']).toContain('Spacing on chosen words stays as it is.');
    expect(en['next.kerning.selBtn']).toBe('Letter spacing'); // the bar button's aria-label stays
    expect(en['type.kerning']).toBe('Kerning'); // the setting's own name (Style tab's Fine-tune, the On/Off group)
  });
  it('every interface language has the 6, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of [...NEW, ...CHANGED]) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it('docs/strings-pending-signoff.md section 59 lists them as UNSIGNED, each draft as the packs carry it, among the sections not approved', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 59. The spacing controls');
    expect(sec).toContain('UNSIGNED drafts.');
    for (const k of [...NEW, ...CHANGED]) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, unapproved): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    expectHeaderNotApproved(doc, 59);
  });
});
