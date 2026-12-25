// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectBlanketSignoff, expectHeaderSignedOff, expectHeaderNotApproved } from './signoff-doc';
import { PROMPT_SUGGESTIONS } from '../../src/generators/types.js';

/* The Workshop's words (client/index.html BEUK:generators strings, and BEUK:ui-hi-mr): English, and UNSIGNED drafts in the
   14 other interface languages (Gemini's for the keys that came with its build, Claude's for the rest), listed for V in
   docs/strings-pending-signoff.md section 32. One string source: no side table in the studio. */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const en = pack('en');
const HISTORY = ['history.auto.wsrename', 'history.auto.wsremove'];
const KEYS = [...Object.keys(en).filter((k) => k.startsWith('ws.')), ...HISTORY].sort();
// 184: 183 + ws.note.label (2026-12-11, fix/brief-note-kind: the editor's label on a `::: note` block, the writer's own,
// never in the book). It is UNSIGNED, listed in its own section 56 of docs/strings-pending-signoff.md, not in section 32,
// whose sign-off (V, 2026-12-02) covers the 183 keys before it.
const N = 184;
const UNSIGNED_SINCE = ['ws.note.label'];
const SIGNED_32 = KEYS.filter((k) => !UNSIGNED_SINCE.includes(k));
// Reworded after V's sign-off (BEUK:nineindic, 2026-12-25: 45 is no longer all the book languages). Section 32 keeps the words V
// signed; section 86 must list the new ones, each marked UNSIGNED, until V signs them.
const REWORDED_SINCE = ['ws.tip.language'];

describe("the Workshop's words", () => {
  it(`there are ${N}, and the panel or the tab uses every one`, () => {
    expect(KEYS.length).toBe(N);
    // ws.note.label is the editor's (ChapterEditor.tsx sets the note's label)
    const code = ['workshop/WorkshopPanel.tsx', 'workshop/RenameDialog.tsx', 'shell/Shell.tsx', 'editor/ChapterEditor.tsx'].map((f) => readFileSync(path.join(SRC, f), 'utf8')).join('\n');
    // the option lists are built from a prefix and their values (t(`ws.nameKind.${v}`)); every other key is written out
    const prefixed = /^ws\.(nameKind|gender|titleStyle|chapterStyle|frameKind|promptKind|imageUse|imageMedium)\.(.+)$/;
    for (const k of KEYS) {
      if (HISTORY.includes(k)) expect(code.includes(`'${k.slice('history.auto.'.length)}'`), k).toBe(true);
      else if (prefixed.test(k)) {
        const [, p, v] = k.match(prefixed)!;
        expect(code.includes(`'ws.${p}'`) && code.includes(`'${v}'`), k).toBe(true);
      } else if (/^ws\.preset\./.test(k)) {
        // the story presets' words: presetKey(id, label | genre | premise), one set per PROMPT_SUGGESTIONS entry
        const m = k.match(/^ws\.preset\.(.+)\.(label|genre|premise)$/);
        expect(m && PROMPT_SUGGESTIONS.some((p) => p.id === m[1]) && code.includes('presetKey('), k).toBe(true);
      } else expect(code.includes(`'${k}'`), k).toBe(true);
    }
  });
  it('every interface language has every key, as text of its own', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
    }
  });
  it('no studio side table of Workshop strings is left', () => {
    expect(() => readFileSync(path.join(SRC, 'workshop', 'strings.ts'))).toThrow();
  });
  it("docs/strings-pending-signoff.md section 32 lists every key with each draft as the packs carry it, and records V's blanket sign-off (2026-12-02)", () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 32. The Workshop');
    expectBlanketSignoff(sec, '2026-12-02');
    expectHeaderSignedOff(doc, 32, '2026-12-02');
    // one part per key ("### `key`" up to the next), its lines indexed once (127 keys x 15 languages)
    const parts = new Map<string, Set<string>>();
    for (const part of sec.split('\n### ').slice(1)) {
      const m = part.match(/^`([^`]+)`/);
      if (m) parts.set(m[1]!, new Set(part.split('\n')));
    }
    const packs = Object.fromEntries(meta.order.map((code) => [code, pack(code)]));
    expect(SIGNED_32.length).toBe(183);
    const again = docSection(doc, '## 86. Nine Indian book languages');
    const reworded = (k: string) => (again.split('\n### ').find((x) => x.startsWith('`' + k + '`')) ?? '').split('\n');
    for (const k of UNSIGNED_SINCE) expect(parts.has(k), `${k} is not among the keys V signed in section 32`).toBe(false);
    for (const k of SIGNED_32) {
      const lines = parts.get(k);
      expect(lines, k).toBeDefined();
      const en0 = [`- **en** (source, Gemini's): ${en[k]}`, `- **en** (source, Claude's): ${en[k]}`];
      if (!REWORDED_SINCE.includes(k)) expect(en0.some((l) => lines!.has(l)), `${k} en`).toBe(true);
      for (const code of meta.order) {
        if (code === 'en') continue;
        if (REWORDED_SINCE.includes(k) && reworded(k).some((l) => l.startsWith(`- **${code}** `))) continue; // (checked below)
        const want = '`' + packs[code]![k] + '`';
        expect([...lines!].some((l) => l.startsWith(`- **${code}** `) && l.endsWith(': ' + want)), `${code} ${k}`).toBe(true);
      }
    }
    for (const k of REWORDED_SINCE) {
      const now = reworded(k);
      expect(now, `${k} en in section 86`).toContain(`- **en** (source): ${en[k]}`);
      const drafts = now.filter((l) => /^- \*\*(?!en\*\*)/.test(l));
      expect(drafts.length, k).toBeGreaterThan(0);
      for (const l of drafts) {
        const code = /^- \*\*([\w-]+)\*\*/.exec(l)![1]!;
        expect(l.includes(' *(UNSIGNED)*: ') && l.endsWith(': `' + packs[code]![k] + '`'), `${code} ${k} in section 86`).toBe(true);
      }
    }
    // the sign-off covers the keys as they stand: Gemini's Portuguese drafts are still Brazilian, each still marked for a
    // European rewrite, and the Status line says the sign-off does not change that
    const gemini = [...parts.values()].filter((l) => [...l].some((x) => x.startsWith("- **en** (source, Gemini's): ")));
    expect(gemini.length).toBe(107);
    for (const l of gemini) expect([...l].some((x) => x.startsWith('- **pt** Português (Brazilian: needs a European rewrite): '))).toBe(true);
    const status = sec.split('\n').find((l) => l.startsWith('> **Status:'))!;
    expect(status).toContain("Gemini's 107 Portuguese drafts are still Brazilian and still need a European rewrite");
    expect(doc).toContain('**Still to do in section 32:**');
  }, 30_000);
  it('ws.note.label (2026-12-11) is UNSIGNED: listed in its own section 56 with each draft as the packs carry it, and 56 is among the sections not approved', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 56. A note in the chapter shows as a note');
    expect(sec).toContain('UNSIGNED drafts.');
    expect(sec).not.toContain('SIGNED OFF');
    for (const k of UNSIGNED_SINCE) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, unapproved): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    expectHeaderNotApproved(doc, 56);
  });
});
