// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectHeaderNotApproved } from './signoff-doc';

/* The Workshop's epigraph question and its messages (src/i18n/strings/wsepigraph.json -> client/index.html
   BEUK:wsepigraph): English and UNSIGNED drafts in the 14 other interface languages, listed for V in
   docs/strings-pending-signoff.md section 57. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('wsepi.') || k === 'history.auto.wsepigraph').sort();

describe("the Workshop's epigraph question: its words", () => {
  it('there are 9, and the panel or its question uses every one', () => {
    expect(KEYS.length).toBe(9);
    const src = ['WorkshopPanel.tsx', 'EpigraphDialog.tsx'].map((f) => readFileSync(path.join(SRC, 'workshop', f), 'utf8')).join('\n');
    for (const k of [...KEYS, 'chop.undo', 'chop.undone', 'wsremove.undoChanged', 'wsremove.isNow']) expect(src.includes("'" + k + "'"), k).toBe(true);
    // the snapshot's kind is the key's last part
    expect(src.includes("autoSnapshot(c, ydoc, 'wsepigraph'")).toBe(true);
    for (const k of ['wsepi.replaceAsk', 'wsepi.attached', 'wsepi.replaced', 'wsepi.removed', 'wsepi.already']) expect(holes(en[k]!), k).toEqual(['{chapter}']);
    expect(holes(en['wsepi.becomes']!)).toEqual(['{value}']);
  });
  it('every interface language has them, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k} is its own text`).not.toBe(en[k]);
      }
    }
  });
  it('docs/strings-pending-signoff.md section 57 lists them as UNSIGNED, each draft as the packs carry it, among the sections not approved', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "## 57. The Workshop's epigraph");
    expect(sec).toContain('UNSIGNED drafts.');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, unapproved): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    expectHeaderNotApproved(doc, 57);
  });
});
