// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection, expectBlanketSignoff, expectHeaderSignedOff } from './signoff-doc';

/* The Workshop's way back (src/i18n/strings/wsremove.json -> client/index.html BEUK:wsremove, and BEUK:ui-hi-mr): the
   saved card's "Remove from…" and "Restore previous…", their question, their message, and the History snapshot's
   name. English and UNSIGNED drafts in the 14 other interface languages, listed for V in
   docs/strings-pending-signoff.md section 35. Its Undo and "Undone" are chop.undo / chop.undone, already signed off. */
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('wsremove.') || k === 'history.auto.wstakeback').sort();

describe('the Workshop’s way back: its words', () => {
  it('there are 20, and the panel and its question use every one, with chop.undo and chop.undone', () => {
    expect(KEYS.length).toBe(20);
    const src = ['WorkshopPanel.tsx', 'TakeBackDialog.tsx'].map((f) => readFileSync(path.join(SRC, 'workshop', f), 'utf8')).join('\n');
    for (const k of [...KEYS, 'chop.undo', 'chop.undone']) expect(src.includes("'" + k + "'"), k).toBe(true);
    // the snapshot's kind is the key's last part
    expect(src.includes("autoSnapshot(c, ydoc, 'wstakeback'")).toBe(true);
    for (const k of ['wsremove.removeFrom', 'wsremove.changed', 'wsremove.many', 'wsremove.notArrived', 'wsremove.removeAsk', 'wsremove.removed']) expect(holes(en[k]!), k).toEqual(['{chapter}']);
    expect(holes(en['wsremove.undoChanged']!)).toEqual(['{snap}']);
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
  it("docs/strings-pending-signoff.md section 35 lists them with each draft as the packs carry it, and records V's blanket sign-off (2026-12-02)", () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "## 35. The Workshop's way back");
    expectBlanketSignoff(sec, '2026-12-02');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    // the two header lines and the "Signed off" table count this section as signed off, not among those not approved
    expectHeaderSignedOff(doc, 35, '2026-12-02');
  });
});
