import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { exportBook, importBook } from '../../src/book/editor/index';
import type { EpigraphItem, NameItem } from '../../src/generators/types.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { desk } from '../src/environment/page';
import { arriveForExport, exportReset, exportRun } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { generateDeterministic } from '../src/generators/deterministic';
import { acceptGenerated, setSectionEpigraph } from '../src/generators/model';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { styleRelease } from '../src/style/session';
import { installStandIns } from './across-fixture';

/* Review defect 1 (2026-12-01): the export-time name substitution replaced each section with a copy, so
   contentBlocksToHtml's `state.sections.indexOf(section)` came back -1 and every chapter's footnotes took the ids of
   the first ("s0-…"). The substitution is gone (V's ruling A); this holds the ids: in a book that uses the Workshop
   (an accepted name, an epigraph), each chapter's notes keep ids of their own in the standalone HTML, the EPUB and print. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;
beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  pc = await loadPrint();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});

function workshopBook(): Y.Doc {
  const y = new Y.Doc();
  importBook(
    {
      version: 1,
      meta: { title: 'Two Tides', author: 'A. Writer', language: 'en' },
      sections: [
        { id: 'sec-a', kind: 'body', type: 'chapter', title: 'One', content: 'Alpha opens.[^1] Alpha goes on.[^2]\n\n[^1]: Alpha note one.\n\n[^2]: Alpha note two.' },
        { id: 'sec-b', kind: 'body', type: 'chapter', title: 'Two', content: 'Bravo opens.[^1] Bravo goes on.[^2]\n\n[^1]: Bravo note one.\n\n[^2]: Bravo note two.' },
      ],
      bible: { entries: [{ id: 'char-a', type: 'character', name: 'Alpha' }] },
    },
    y,
  );
  const name = generateDeterministic({ kind: 'names', count: 1, language: 'en', nameKind: 'person', seed: 'notes-1' }).items[0] as NameItem;
  const ep = generateDeterministic({ kind: 'epigraphs', count: 1, language: 'en', seed: 'notes-ep' }).items[0] as EpigraphItem;
  acceptGenerated(y, 'names', name);
  setSectionEpigraph(y, 'sec-b', { text: ep.text, attributedTo: ep.attributedTo });
  return y;
}
/** Every id="…" in an HTML or XHTML text, and the ones that stand more than once. */
const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
const repeated = (list: string[]) => [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];

describe("footnote ids stay each chapter's own in a book that uses the Workshop", () => {
  it('the standalone HTML and every EPUB page: no id stands twice, and each chapter has its own note ids', () => {
    const y = workshopBook();
    desk.ydoc = y;
    exportReset();
    const out = exportRun((cc) => {
      const a = cc.api as unknown as Record<string, (...x: unknown[]) => unknown>;
      return { html: String(a.buildStandaloneHtml()), epub: (a.epubFiles('generic') as EpubFile[]).filter((f) => /\.xhtml$/.test(f.path)).map((f) => String(f.content)) };
    })!;
    expect(out).toBeTruthy();
    const all = ids(out.html);
    expect(repeated(all)).toEqual([]);
    const notes = all.filter((x) => /fn|note/i.test(x));
    expect(notes.filter((x) => x.startsWith('s0-')).length).toBeGreaterThan(0);
    expect(notes.some((x) => !x.startsWith('s0-'))).toBe(true);
    for (const page of out.epub) expect(repeated(ids(page))).toEqual([]);
  });

  it('print: no id stands twice', () => {
    const y = workshopBook();
    const book = exportBook(y) as unknown as Rec;
    const st = arriveForExport(c, structuredClone(book)) as unknown as Rec;
    exportSafe(c, st as never, book);
    pc.setState(st);
    const html = String(pc.vars.buildPrintHtml());
    expect(html).toContain('Bravo note two.');
    expect(repeated(ids(html))).toEqual([]);
  });
});
