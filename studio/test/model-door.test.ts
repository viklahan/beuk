import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as Y from 'yjs';
import { bodyFragment, importBook, observeMetaKeys, sectionKeys, setMetaValue, getMetaValue } from '@book/editor/index.js';
import { watchBook } from '../src/book/store';

/* Agora Part 0B, Task 7: the studio reads a chapter's body and watches the book on model v3 (a spine Y.Doc plus one
   body Y.Doc per chapter). These guards read the studio's sources (dedupe.test.ts's style): nothing reaches a body or
   the book the old way again. Each allowlist is exact: an entry no longer hit is a red too, so a list never outgrows
   what it names. The behaviour behind each guard is in the component tests (model-door-ui.test.tsx). */

const ROOT = path.join(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');

/** Every .ts / .tsx under studio/src, generated/ (build output) left out; paths as `studio/src/...`. */
function sources(dir = SRC, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) {
      if (e !== 'generated') sources(p, out);
    } else if (/\.(ts|tsx)$/.test(e) && !e.endsWith('.d.ts')) out.push(p);
  }
  return out;
}
const rel = (p: string) => 'studio/' + path.relative(ROOT, p).split(path.sep).join('/');

/** `file:line: text` for each line of studio/src matching `re`, outside the files `skip` names. */
function hits(re: RegExp, skip: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const f of sources()) {
    const name = rel(f);
    if (skip.includes(name)) continue;
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (re.test(line)) out.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  return out;
}
/** A hit without its line number (an allowlist names the file and the line's text, so an edit above it moves nothing). */
const noLine = (h: string): string => h.replace(/:\d+: /, ': ');
/** How many times `re` (global) matches in each file of studio/src, files with none left out. */
function counts(re: RegExp, skip: readonly string[] = []): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of sources()) {
    const name = rel(f);
    if (skip.includes(name)) continue;
    const n = (readFileSync(f, 'utf8').match(re) ?? []).length;
    if (n) out[name] = n;
  }
  return out;
}

describe('the guards: no studio source reaches a body or the book the old way', () => {
  it("no studio source reaches a body through a section map or a fragment's doc", () => {
    // rev 2026-11-28: \bget, not \.get — outlineRows.ts reached the body through a local `get(BODY)`
    // allowlist: positionMigrations.ts (revision 3) — the hold must use the body doc, the doc that holds the fragment
    expect(hits(/\bget\(BODY\)|\.get\('body'\)|fragment\.doc\b|getArray\(SECTIONS\)/, ['studio/src/editor/positionMigrations.ts'])).toEqual([]);
  });

  it('no studio source walks a section map by hand (R10: sectionFields is the one walker)', () => {
    // the v2 body key, the v3 text marker, and the hand-unescaping of a section's stored keys: sections.ts's alone
    expect(hits(/\bBODY\b|['"]~text['"]|startsWith\(\s*['"]~['"]\s*\)/)).toEqual([]);
    expect(
      sources()
        .filter((f) => /import\s*\{[^}]*\bTEXT\b[^}]*\}\s*from\s*['"]@book\//.test(readFileSync(f, 'utf8')))
        .map(rel),
    ).toEqual([]);
    // a section map's own keys / entries / values / forEach: exactly ProseMirror's StepMap.forEach (four arguments: the
    // changed ranges), which these two files call on a step's map — no section map is walked outside sections.ts
    expect(hits(/\b(map|s|sec|section|sectionMap)\.(keys|entries|values|forEach)\(/).map(noLine)).toEqual([
      'studio/src/covenant/marks.ts: map.forEach((_os, _oe, ns, ne) => {',
      'studio/src/editor/behaviour.ts: map.forEach((_os, _oe, ns, ne) => {',
    ]);
  });

  it("no studio source watches a book's Y.Doc by hand: the whole book through onBookUpdate / watchBook", () => {
    // a spine's own 'update' / 'afterTransaction' misses every keystroke (a chapter's text is a body doc). The store
    // relays and persists each doc itself; the caret keeper listens on the doc that holds its editor's fragment (the
    // body doc, revision 3), which is what it must do.
    expect(hits(/\b(?!editor\b)\w+\.on\(\s*['"](update|afterTransaction|beforeTransaction)['"]/, ['studio/src/book/store.ts', 'studio/src/editor/caretKeeper.ts'])).toEqual([]);
  });

  it("no studio source observes the META map's own keys: nested values change below it (observeMetaKeys)", () => {
    // revision 5: a change inside a value (meta.title, an element of images) is a nested map's, never META's keysChanged
    expect(hits(/getMap(<[^>]*>)?\(\s*(META|'meta')\s*\)\.observe\(|\bkeysChanged\b/).map(noLine)).toEqual([
      // a section map's own keys (the section's type, Poem Mode's fields): a section's fields are one JSON value each
      "studio/src/editor/ChapterEditor.tsx: if (e.keysChanged.has(escKey('type'))) setType(typeOf());",
      'studio/src/editor/PoemMode.tsx: if (KEYS.some((k) => e.keysChanged.has(k))) sync();',
    ]);
    const sites = [
      'studio/src/book/BookProvider.tsx',
      'studio/src/book/hooks.ts',
      'studio/src/editor/GenEditor.tsx',
      'studio/src/editor/StarterBar.tsx',
      'studio/src/covenant/CovenantDialog.tsx',
      'studio/src/cover/CoverRow.tsx',
      'studio/src/pictures/ArtRows.tsx',
      'studio/src/pictures/SectionImages.tsx',
      'studio/src/style/StyleTab.tsx',
      'studio/src/chapters/EveryChapter.tsx',
    ];
    for (const s of sites) {
      const text = readFileSync(path.join(ROOT, s.slice('studio/'.length)), 'utf8');
      expect(text, s).toMatch(/observeMetaKeys\(/);
      expect(text, s).not.toMatch(/\b(m|meta)\.observe\(/);
    }
  });

  it('R22: no studio source exports the book with exportBook outside the store, but the exact in-tab readers', () => {
    // A copy of the book that leaves this tab (the shelf's save, a backup, the authorship stamp, the sample's check)
    // goes through OpenBook.export() / exportOf (arrivalGaps: never an empty chapter, never a picture that is only a
    // name). These read 1.0's state of the open book inside this tab; exportBook itself refuses a chapter whose text
    // has not arrived (BookExportError), so none of them reads an empty chapter. `asOpened` exports a scratch doc.
    expect(counts(/\bexportBook\(/g, ['studio/src/book/store.ts'])).toEqual({
      'studio/src/closure/index.ts': 2, // bookState (and its comment)
      'studio/src/cover/cover.ts': 1, // the cover code's serializeBook (in-tab)
      'studio/src/editor/StarterBar.tsx': 2, // the starters' state
      'studio/src/export/state.ts': 2, // the export's state (Task 9's flush ranges)
      'studio/src/import/import.ts': 1, // the import's state
      'studio/src/outline/board.ts': 1, // the board's state
      'studio/src/pictures/imagelib.ts': 1, // the library's state
      'studio/src/sample/sample.ts': 5, // the sample's fingerprint and sweep; asOpened on a scratch doc
      'studio/src/structure/structure.ts': 1, // runOnBook's state
    });
  });
});

const BOOK = () => ({
  meta: { title: 'Door', author: 'A', language: 'en' },
  images: [],
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'One', content: 'First words.' },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'Two', content: 'Second words.' },
  ],
});

describe('watchBook: one subscription for the spine and every body', () => {
  it('typing in a chapter reaches the watcher with the chapter\'s key; a value change with the spine\'s', () => {
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const seen: string[] = [];
    const off = watchBook(y, (k) => seen.push(k));
    const [k1] = sectionKeys(y);
    const frag = bodyFragment(y, k1!)!;
    (frag.get(0) as Y.XmlElement).insert(0, [new Y.XmlText('x')]);
    setMetaValue(y, 'meta', { ...(getMetaValue(y, 'meta') as object), title: 'Door, again' });
    expect(seen).toEqual([k1, '']);
    off();
    (frag.get(0) as Y.XmlElement).insert(0, [new Y.XmlText('y')]);
    expect(seen).toEqual([k1, '']);
  });
});

describe('observeMetaKeys sees what a shallow META observer misses', () => {
  it("a nested change (meta.title, an element inserted into images) names its top-level key", () => {
    const y = new Y.Doc();
    importBook(BOOK(), y);
    const got: string[][] = [];
    const shallow: string[][] = [];
    const off = observeMetaKeys(y, (keys) => got.push([...keys].sort()));
    const m = y.getMap('meta');
    const sh = (e: Y.YMapEvent<unknown>) => shallow.push([...e.keysChanged].map(String));
    m.observe(sh);
    setMetaValue(y, 'meta', { ...(getMetaValue(y, 'meta') as object), title: 'T' });
    setMetaValue(y, 'images', [{ id: 'i1', name: 'p', data: 'data:image/png;base64,iVBORw0KGgo=' }]);
    m.unobserve(sh);
    off();
    expect(got).toEqual([['meta'], ['images']]);
    expect(shallow).toEqual([]); // what every observer this task moved would have missed
  });
});
