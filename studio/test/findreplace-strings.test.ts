// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { docSection } from './signoff-doc';

/* Find and Replace and Auto-Format's report (client/index.html BEUK:findreplace, BEUK:autoformatreport, and
   BEUK:ui-hi-mr): English and UNSIGNED drafts in the 14 other interface languages, listed for V in
   docs/strings-pending-signoff.md section 36. The Undo buttons and their messages are chop.undo, chop.undone and
   chop.undoChanged; the preview's bulk buttons and Cancel are the Rename window's: all already signed off. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('fr.') || k.startsWith('af.') || k === 'history.auto.replace').sort();
const read = (f: string) => readFileSync(path.join(SRC, f), 'utf8');
/** Keys the same as English in a language, on purpose: the shortcut-only "{i} / {n}" counter. */
const SAME_OK = new Set(['fr.count']);

describe('Find and Replace and Auto-Format’s report: their words', () => {
  it('there are 68, and the studio uses every one', () => {
    expect(KEYS).toHaveLength(68);
    const src = ['findreplace/FindBar.tsx', 'findreplace/ReplacePreview.tsx', 'editor/EditorToolbar.tsx'].map(read).join('\n');
    for (const k of KEYS) {
      if (k.endsWith('Plural')) continue; // chosen by the count from its one-form key
      expect(src.includes("'" + k + "'"), k).toBe(true);
    }
    for (const k of ['chop.undo', 'chop.undone', 'chop.undoChanged', 'ws.rename.all', 'ws.rename.noneSel', 'ws.rename.cancel']) expect(src.includes("t('" + k + "'"), k).toBe(true);
  });
  it('every interface language has each, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code !== 'en' && !SAME_OK.has(k) && !(code === 'de' && /^af\.done$/.test(k))) {
          // German calls the button "Auto-Format" too, so its message is English's word for word only there
          expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
        }
      }
    }
  });
  it('the counts take each language’s own form (Polish, Russian, Arabic)', () => {
    const tr = (code: string, k: string, n: number) =>
      translate({ packs: { en: en as Pack, [code]: pack(code) as Pack }, pluralForms: meta.pluralForms as PluralForms }, code, k, { n, count: n });
    expect([1, 3, 5, 22].map((n) => tr('pl', 'af.quotes', n))).toEqual(['1 znak cudzysłowu', '3 znaki cudzysłowu', '5 znaków cudzysłowu', '22 znaki cudzysłowu']);
    expect([1, 3, 5, 21].map((n) => tr('ru', 'af.ellipses', n))).toEqual(['1 многоточие', '3 многоточия', '5 многоточий', '21 многоточие']);
    expect([1, 2, 3, 11].map((n) => tr('ar', 'af.dashes', n))).toEqual(['1 شرطة', '2 شرطتان', '3 شرطات', '11 شرطة']);
    expect([1, 2].map((n) => tr('en', 'af.sceneBreaks', n))).toEqual(['1 scene break', '2 scene breaks']);
  });
  it('docs/strings-pending-signoff.md section 36 lists them, UNSIGNED, with each draft as the packs carry it; the header says 25 to 36 or later', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 36. Find and Replace, and Auto-Format says what it did');
    expect(sec).toContain('UNSIGNED');
    expect(sec).not.toContain('SIGNED OFF');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    const head = doc.slice(0, doc.indexOf('## Signed off'));
    const upTo = (re: RegExp) => Number((head.match(re) ?? [])[1] ?? 0);
    expect(upTo(/\*\*Sections 1 to 13 and 25 to (\d+) are not approved\.\*\*/)).toBeGreaterThanOrEqual(36);
    expect(upTo(/Sections 25 to (\d+) are not: V's sign-off covers 14 to 24 only\./)).toBeGreaterThanOrEqual(36);
  });
});
