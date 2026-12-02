// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';
import { docSection } from './signoff-doc';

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
  it('docs/strings-pending-signoff.md section 35 lists them, UNSIGNED, with each draft as the packs carry it', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    const sec = docSection(doc, "## 35. The Workshop's way back");
    expect(sec).toContain('UNSIGNED');
    expect(sec).not.toContain('SIGNED OFF');
    for (const k of KEYS) {
      expect(sec, k).toContain('### `' + k + '`');
      expect(sec).toContain(`- **en** (source, Claude's): ${en[k]}`);
      for (const code of meta.order) if (code !== 'en') expect(sec, `${code} ${k}`).toContain(': `' + pack(code)[k] + '`');
    }
    // the two header lines count this section among the unsigned ones (35, or later as sections are added after it)
    const head = doc.slice(0, doc.indexOf('## Signed off'));
    const upTo = (m: RegExpMatchArray | null) => Number(m?.[1] ?? 0);
    expect(upTo(head.match(/\*\*Sections 1 to 13 and 25 to (\d+) are not approved\.\*\*/))).toBeGreaterThanOrEqual(35);
    expect(upTo(head.match(/Sections 25 to (\d+) are not: V's sign-off covers 14 to 24 only\./))).toBeGreaterThanOrEqual(35);
  });
});
