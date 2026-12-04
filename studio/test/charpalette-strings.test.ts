// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection } from './signoff-doc';

/* BEUK:charpalette and BEUK:deskspacing (src/i18n/strings/charpalette.json, written into client/index.html by
   `npm run strings`): English and UNSIGNED drafts in the 14 other interface languages, listed for V in
   docs/strings-pending-signoff.md section 37 (the number may change when another branch's section merges first: this
   test finds the section by its title and reads the number from it). Not signed off: the header must count it among
   the sections that are not approved. The Em dash's name in the palette is the signed-off tool.emDashTitle. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('cp.') || k.startsWith('ds.')).sort();
const read = (f: string) => readFileSync(path.join(SRC, f), 'utf8');
/** Keys the same as English in a language, on purpose: the four spaces' short labels (codes drawn in a box, the same
 *  in every language: the name in the language is the tooltip), and the spacing names that are the language's own
 *  word spelled as the English one. */
const LABELS = new Set(['cp.lab.nbsp', 'cp.lab.nnbsp', 'cp.lab.thin', 'cp.lab.hair']);
const SAME_OK: Record<string, string[]> = { fr: ['ds.standard', 'ds.double'], de: ['ds.standard'], it: ['ds.standard'] };

describe('the special characters palette and the desk line spacing: their words', () => {
  it('there are 61, and the studio uses every one', () => {
    expect(KEYS).toHaveLength(61);
    const src = ['editor/specialChars.ts', 'editor/CharPalette.tsx', 'editor/deskSpacing.ts', 'editor/EditorToolbar.tsx'].map(read).join('\n');
    for (const k of KEYS) expect(src.includes("'" + k + "'"), k).toBe(true);
    expect(src).toContain("'tool.emDashTitle'");
  });
  it('every interface language has each, as text of its own, with the English placeholders', () => {
    expect(meta.order).toHaveLength(15);
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code === 'en') continue;
        if (LABELS.has(k)) expect(p[k], `${code} ${k}: the label is the same everywhere`).toBe(en[k]);
        else if (!SAME_OK[code]?.includes(k)) expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it('the spacing tooltip names its shortcut as the toolbar names Bold’s, in every language', () => {
    for (const code of meta.order) expect(pack(code)['ds.title'], code).toContain('Ctrl/Cmd+Shift+2');
    expect(en['ds.title']).toContain('{setting}');
  });
  it('docs/strings-pending-signoff.md lists them in their own section, each draft as the packs carry it, UNSIGNED; the header counts that section as not approved', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8').replace(/\r\n/g, '\n');
    const sec = docSection(doc, ". Special characters and the desk's line spacing (61 keys, 2026-12-02)");
    const n = Number(sec.match(/^## (\d+)\. /)?.[1]);
    expect(n, 'the section has a number').toBeGreaterThanOrEqual(37);
    expect(sec.split('\n')[0]).not.toContain('signed off');
    expect(sec).toContain('UNSIGNED drafts written by Claude by hand: not approved, not read by a native');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    // the header: this section among those not approved, and not among the signed-off ones
    const head = doc.slice(0, doc.indexOf('\n## Signed off'));
    const ranges = (s: string): [number, number][] => [...s.matchAll(/(\d+)(?: to (\d+))?/g)].map((m) => [Number(m[1]), Number(m[2] ?? m[1])]);
    const names = (list: string) => ranges(list).some(([a, b]) => a <= n && n <= b);
    const notApproved = head.match(/\*\*Sections ([\d a-z,]+) are not approved\.\*\*/)?.[1] ?? '';
    const signed = head.match(/Sections ([\d a-z,]+) are signed off: see "Signed off" below\./)?.[1] ?? '';
    const covers = head.match(/V's sign-off covers ([\d a-z,]+) only\./)?.[1] ?? '';
    const notCovered = head.match(/Sections ([\d a-z,]+) are not: V's sign-off covers/)?.[1] ?? '';
    expect(names(notApproved), `the header counts section ${n} as not approved`).toBe(true);
    expect(names(notCovered), `the header says the sign-off does not cover section ${n}`).toBe(true);
    expect(names(signed), `the header does not count section ${n} as signed off`).toBe(false);
    expect(names(covers), `the header does not say V's sign-off covers section ${n}`).toBe(false);
    // and the Last updated line (below the "Signed off" table, above section 1) says it was added: as the latest
    // update, or, once a later section is added, in that line's "Before that:" history (2026-12-03: section 38)
    expect(doc.slice(0, doc.indexOf('\n## 1. '))).toMatch(new RegExp(`(?:Last updated|Before that:) 2026-12-02 \\(section ${n} added: special characters`));
  });
});
