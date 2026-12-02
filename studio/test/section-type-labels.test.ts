// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { KNOWN } from '@book/schema.js';
import meta from '../src/generated/strings-meta.json';

/* Every section type has a name in every interface language (V on prod, 2026-12-01, a30b4a7, "The House of Mirrors":
   the Frontispiece's "Section type" box read "import.type.frontispiece"). The name of a type is the key
   "import.type.<type>": the Section type box (StructureUi SecTypeControl, 1.0's renderSecTypeControl), Add a page, the
   outline's row names (outlineRows) and the import report all ask for it, and a missing key is shown as the key itself.
   UI_STRINGS had 19 such keys and no "import.type.frontispiece", though the import makes frontispieces (Word, EPUB,
   PDF) and the book format lists the type.

   The types are the book format's own list (src/book/schema.ts KNOWN.sectionTypes) and every type 1.0's page names a
   section by ({ kind: "...", type: "..." }, [kind, type] pairs, its FRONT and BACK lists, RETYPE_GROUPS and
   MATTER_LIBRARY); the second must sit inside the first, so a new type cannot arrive without this guard seeing it. */

const ROOT = path.join(import.meta.dirname, '..', '..');
const HTML = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
const pack = (code: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'src', 'generated', 'packs', code + '.json'), 'utf8')) as Record<string, string>;
const en = pack('en');

/** every section type client/index.html names, outside its self-checks' made-up books */
function pageTypes(): string[] {
  const out = new Set<string>();
  for (const m of HTML.matchAll(/kind:\s*"(?:front|body|back)",\s*type:\s*"([a-z0-9-]+)"/g)) out.add(m[1]!);
  // a [kind, type] pair; ["front", "back"] is a list of kinds, not a pair
  for (const m of HTML.matchAll(/\[\s*"(?:front|body|back)",\s*"([a-z0-9-]+)"\s*\]/g)) if (!['front', 'body', 'back'].includes(m[1]!)) out.add(m[1]!);
  const block = (name: string) => {
    const at = HTML.indexOf('const ' + name + ' = [');
    expect(at, name).toBeGreaterThan(0);
    return HTML.slice(at, HTML.indexOf('];', at));
  };
  for (const name of ['FRONT', 'BACK']) for (const m of block(name).matchAll(/type:\s*"([a-z0-9-]+)"/g)) out.add(m[1]!);
  for (const name of ['RETYPE_GROUPS', 'MATTER_LIBRARY']) for (const m of block(name).matchAll(/"([a-z0-9-]+)"/g)) if (!['front', 'body', 'back'].includes(m[1]!)) out.add(m[1]!);
  return [...out].sort();
}

describe('every section type has a name in every interface language', () => {
  it('the types 1.0 names are all in the book format\'s list', () => {
    const page = pageTypes();
    expect(page.length).toBeGreaterThanOrEqual(19);
    expect(page.filter((t) => !(KNOWN.sectionTypes as readonly string[]).includes(t))).toEqual([]);
  });

  it('import.type.<type> is set, as text, for every type in every pack', () => {
    const missing: string[] = [];
    for (const code of meta.order) {
      const p = pack(code);
      for (const type of KNOWN.sectionTypes) {
        const v = p['import.type.' + type];
        if (typeof v !== 'string' || !v.trim() || v === 'import.type.' + type) missing.push(code + ' import.type.' + type);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the frontispiece\'s name: English "Frontispiece"; each other language a text of its own, listed in docs/strings-pending-signoff.md section 30 as an UNSIGNED draft', () => {
    expect(en['import.type.frontispiece']).toBe('Frontispiece');
    for (const code of meta.order) if (code !== 'en') expect(pack(code)['import.type.frontispiece'], code).not.toBe(en['import.type.frontispiece']);
    const doc = readFileSync(path.join(ROOT, 'docs', 'strings-pending-signoff.md'), 'utf8');
    const at = doc.indexOf('## 30. A frontispiece\'s type has a name');
    expect(at).toBeGreaterThan(0);
    const sec = doc.slice(at);
    expect(sec).toContain('UNSIGNED');
    expect(sec).toContain('not approved');
    expect(sec).toContain('### `import.type.frontispiece`');
    for (const code of meta.order) if (code !== 'en') expect(sec, code).toContain('`' + pack(code)['import.type.frontispiece'] + '`');
    expect(sec.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});
