// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectHeaderNotApproved } from './signoff-doc';

/* BEUK:frontishidden's words (src/i18n/strings/frontishidden.json): the retype into a frontispiece asks, and its editor
   says, how many words a frontispiece will not draw. 5 keys, English and UNSIGNED drafts in the 14 other interface
   languages, listed for V in docs/strings-pending-signoff.md section 62 (numbered after main's last when #127 was
   brought up to main; it may renumber when another open PR lands first). */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = ['frontis.retypeTitle', 'frontis.hidden', 'frontis.hiddenPlural', 'frontis.retypeYes', 'frontis.cancel'];

describe("the frontispiece's hidden-words notice", () => {
  it('every interface language has the 5, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
      }
    }
  });
  it('docs/strings-pending-signoff.md section 62 lists them as UNSIGNED, each draft as the packs carry it, among the sections not approved', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, '## 62. A frontispiece shows only its picture');
    expect(sec).toContain('UNSIGNED drafts.');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, unapproved): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    expectHeaderNotApproved(doc, 62);
  });
});
