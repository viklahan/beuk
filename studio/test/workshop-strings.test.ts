// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection } from './signoff-doc';

/* The Workshop's words (client/index.html BEUK:generators strings, and BEUK:ui-hi-mr): English, and UNSIGNED drafts in the
   14 other interface languages (Gemini's for the keys that came with its build, Claude's for the rest), listed for V in
   docs/strings-pending-signoff.md section 29. One string source: no side table in the studio. */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const en = pack('en');
const KEYS = [...Object.keys(en).filter((k) => k.startsWith('ws.')), 'history.auto.wsbind'].sort();
const N = 127;

describe("the Workshop's words", () => {
  it(`there are ${N}, and the panel or the tab uses every one`, () => {
    expect(KEYS.length).toBe(N);
    const code = readFileSync(path.join(SRC, 'workshop', 'WorkshopPanel.tsx'), 'utf8') + readFileSync(path.join(SRC, 'shell', 'Shell.tsx'), 'utf8');
    // the option lists are built from a prefix and their values (t(`ws.nameKind.${v}`)); every other key is written out
    const prefixed = /^ws\.(nameKind|gender|titleStyle|chapterStyle|frameKind|promptKind|imageUse|imageMedium)\.(.+)$/;
    for (const k of KEYS) {
      if (k === 'history.auto.wsbind') expect(code.includes("'wsbind'"), k).toBe(true);
      else if (prefixed.test(k)) {
        const [, p, v] = k.match(prefixed)!;
        expect(code.includes(`'ws.${p}'`) && code.includes(`'${v}'`), k).toBe(true);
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
  it('docs/strings-pending-signoff.md section 29 lists every key with each draft as the packs carry it, UNSIGNED', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 29. The Workshop');
    expect(sec).toContain('UNSIGNED');
    expect(sec).not.toContain('SIGNED OFF');
    for (const k of KEYS) {
      const at = sec.indexOf('### `' + k + '`');
      expect(at, k).toBeGreaterThan(0);
      const next = sec.indexOf('\n### ', at + 4);
      const part = sec.slice(at, next === -1 ? undefined : next);
      expect(part).toMatch(new RegExp("- \\*\\*en\\*\\* \\(source, (Gemini|Claude)'s\\): " + en[k]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      for (const code of meta.order) if (code !== 'en') expect(part, `${code} ${k}`).toMatch(new RegExp('- \\*\\*' + code + '\\*\\* [^\\n]*: `' + pack(code)[k]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '`'));
    }
  });
});
