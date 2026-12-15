// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';

/* The words of the Pictures screen (V, 2026-12-13; src/i18n/strings/imagelib.json): English, and UNSIGNED drafts in
   the 14 other interface languages, listed for V in docs/strings-pending-signoff.md section 67. */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = ['tool.pictures', 'tool.picturesTitle', 'pics.title', 'pics.sub', 'pics.empty', 'pics.unused', 'pics.sameAs', 'pics.rename', 'pics.renameAria',
  'pics.renameSave', 'pics.renamed', 'pics.already', 'pics.manage', 'pics.close', 'pics.dupName'];
// "{name} ({n})" is the same in most languages: it may equal the English
const MAY_EQUAL = new Set(['pics.dupName']);

describe('the Pictures screen’s words', () => {
  it('English as approved in the design', () => {
    expect(en['tool.pictures']).toBe('Pictures');
    expect(en['pics.already']).toBe('Already in your library: “{name}”');
    expect(en['pics.manage']).toBe('Manage pictures');
    expect(en['pics.dupName']).toBe('{name} ({n})');
  });
  it('the screen’s line says only what is always true: no promise of Undo in any language (final review M11: Undo is a 10-second toast that refuses after any other edit)', () => {
    expect(en['pics.sub']).toBe('Every picture in this book and where each one is used. Removing a picture takes it out of every place it is used.');
    const undo = /undo|deshacer|annuler|rückgängig|annullare|anulad|ongedaan|cofnąć|отменить|geri al|التراجع|पूर्ववत|元に戻|撤销/i;
    for (const code of meta.order) expect(pack(code)['pics.sub'], code).not.toMatch(undo);
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    for (const k of KEYS) expect(typeof en[k] === 'string' && en[k] !== '', k).toBe(true);
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
      }
      if (code !== 'en') expect(KEYS.filter((k) => !MAY_EQUAL.has(k) && p[k] === en[k]), code + ' has its own text').toEqual([]);
    }
  });
  it('docs/strings-pending-signoff.md section 67 lists every key as an UNSIGNED draft, and approves none', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('## 67. The Pictures screen');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('unapproved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
