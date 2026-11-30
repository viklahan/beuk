// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../src/generated/strings-meta.json';

/* The import overlay's words (client/index.html BEUK:importbusy strings, and BEUK:ui-hi-mr): English, and UNSIGNED drafts
   in the 14 other interface languages, listed for V in docs/strings-pending-signoff.md. 1.0's own code uses them
   (handleImportFile's overlay and its markup), so each key is looked for in client/index.html. */
const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = path.join(import.meta.dirname, '..', 'src');
const pack = (code: string) => JSON.parse(readFileSync(path.join(SRC, 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
const en = pack('en');
const KEYS = Object.keys(en).filter((k) => k.startsWith('impbusy.')).sort();
const STAGES = ['wait', 'open', 'load', 'read', 'convert', 'build', 'save'];

describe('the import overlay’s words', () => {
  it('there are 13, and 1.0’s import uses every one', () => {
    expect(KEYS.length).toBe(13);
    const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
    const block = html.slice(html.indexOf('/* ==== BEUK:importbusy ==== one import at a time'), html.indexOf('/* ==== /BEUK:importbusy ==== */', html.indexOf('/* ==== BEUK:importbusy ==== one import at a time')));
    const markup = html.slice(html.indexOf('<!-- ==== BEUK:importbusy ==== '), html.indexOf('<!-- ==== /BEUK:importbusy ==== -->'));
    const reader = html.slice(html.indexOf('async function readImportFile(file, opts)'), html.indexOf('/* A zip is a folder: its manuscripts'));
    // the studio's own stage: the reader's library loading (src/import/import.ts, before 1.0's reader runs)
    const wire = readFileSync(path.join(SRC, 'import', 'import.ts'), 'utf8');
    expect(block.length * markup.length * reader.length).toBeGreaterThan(0);
    for (const k of KEYS) {
      const stage = k.slice('impbusy.'.length);
      // a stage's words are drawn by name (t("impbusy." + stage)): its name is one the import steps through
      const stepped = STAGES.includes(stage) && (block.includes('step("' + stage + '"') || reader.includes('step("' + stage + '"') || wire.includes("progress('" + stage + "')"));
      const used = block.includes('"' + k + '"') || markup.includes('"' + k + '"') || stepped;
      expect(used, k).toBe(true);
    }
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(en[k]!));
      }
      if (code !== 'en') expect(KEYS.filter((k) => p[k] !== en[k]).length, code + ' has its own text').toBe(KEYS.length);
    }
    // a count, never an {n}: 1.0 would look for a Plural twin of an {n} key
    expect(holes(en['impbusy.pages']!)).toEqual(['{done}', '{total}']);
  });
  it('docs/strings-pending-signoff.md lists every key as an UNSIGNED draft, and approves none', () => {
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf("The import's overlay: one import at a time");
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('not approved');
    for (const k of KEYS) expect(sec, k).toContain('### `' + k + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
