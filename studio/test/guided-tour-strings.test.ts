// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { IMPORT_TRACK_STOPS, LOGIN_TRACK_STOPS } from '../src/tour/tracks';
import { docSection, expectHeaderNotApproved } from './signoff-doc';

/* The guided tour's words (src/i18n/strings/guidedtour.json, 2026-12-12): 92 new `next.tour.*` keys, Gemini's English
   and UNSIGNED drafts in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 63
   (numbered after main's last; it may renumber when another open PR lands first). */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const packs = new Map<string, Record<string, string>>();
const pack = (code: string): Record<string, string> => {
  if (!packs.has(code)) packs.set(code, JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>);
  return packs.get(code)!;
};
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const source = JSON.parse(readFileSync(path.join(ROOT, 'src', 'i18n', 'strings', 'guidedtour.json'), 'utf8')) as { strings: Record<string, Record<string, string>> };
const KEYS = Object.keys(source.strings.en!);
const en = pack('en');

describe("the guided tour's words", () => {
  it('every key a stop names is one of them, and the packs carry the source as written', () => {
    const named = [...LOGIN_TRACK_STOPS, ...IMPORT_TRACK_STOPS].flatMap((s) => [s.titleKey, s.bodyKey, s.tipKey]);
    for (const k of named) expect(KEYS, k).toContain(k);
    for (const code of meta.order) for (const k of KEYS) expect(pack(code)[k], `${code} ${k}`).toBe(source.strings[code]![k]);
  });
  it('every interface language has all 92, as text of its own, with the English placeholders', () => {
    expect(KEYS.length).toBe(92);
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it('docs/strings-pending-signoff.md section 63 lists them as UNSIGNED, each draft as the packs carry it, among the sections not approved', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 63. The guided tour');
    expect(sec).toContain('UNSIGNED drafts.');
    expect(sec).toContain('are not all true');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, unapproved): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    expectHeaderNotApproved(doc, 63);
  });
});
