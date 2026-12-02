import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import type { EpigraphItem, NameItem } from '../../src/generators/types.js';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { generateDeterministic } from '../src/generators/deterministic';
import { acceptGenerated, setSectionEpigraph } from '../src/generators/model';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { styleRelease } from '../src/style/session';

/* What the Workshop writes into the book reaches the studio's own exports (1.0's builders, run on the export's state:
   exportRun -> exportStateOf -> arriveForExport): a chapter's epigraph sits under its title in the EPUB, Word, Markdown
   and the standalone HTML. And the exports print exactly the manuscript (V's ruling A, 2026-12-01): an accepted name
   changes the text only through a rename the writer confirms, never at export. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
});

function onDesk(): { y: Y.Doc; name: NameItem; ep: EpigraphItem } {
  const y = new Y.Doc();
  importBook(
    {
      version: 1,
      meta: { title: 'The Salt Ledger', author: 'A. Writer', language: 'en' },
      sections: [
        { id: 'sec-ch1', kind: 'body', type: 'chapter', title: 'Elena at the Quay', content: 'Elena studied the tide chart before dawn.' },
        { id: 'sec-ch2', kind: 'body', type: 'chapter', title: 'Second Crossing', content: 'Later, Elena signed the log.' },
      ],
      bible: { entries: [{ id: 'char-elena', type: 'character', name: 'Elena' }] },
    },
    y,
  );
  desk.ydoc = y;
  exportReset();
  const name = generateDeterministic({ kind: 'names', count: 1, language: 'en', nameKind: 'person', gender: 'f', seed: 'exports-1' }).items[0] as NameItem;
  const ep = generateDeterministic({ kind: 'epigraphs', count: 1, language: 'en', seed: 'exports-ep' }).items[0] as EpigraphItem;
  acceptGenerated(y, 'names', name);
  setSectionEpigraph(y, 'sec-ch1', { text: ep.text, attributedTo: ep.attributedTo });
  return { y, name, ep };
}
const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

describe("the Workshop's epigraph in the studio's exports, and the manuscript as it is", () => {
  it('EPUB, Word, Markdown and the standalone HTML carry the epigraph and print the manuscript’s own words', () => {
    const { name, ep } = onDesk();
    expect(name.display).not.toBe('Elena');
    const out = exportRun((cc) => {
      const a = cc.api as unknown as Rec & Record<string, (...x: unknown[]) => unknown>;
      const epub = (a.epubFiles('generic') as EpubFile[]).filter((f) => /\.xhtml$/.test(f.path)).map((f) => String(f.content)).join('\n');
      const docx = (a.buildDocxFiles() as { path: string; content: string }[]).find((f) => f.path === 'word/document.xml')!.content;
      return { epub, docx, md: String(a.buildMarkdown()), html: String(a.buildStandaloneHtml()) };
    });
    expect(out, 'the export ran').toBeTruthy();
    const { epub, docx, md, html } = out!;
    for (const [where, text] of [['epub', epub], ['docx', docx], ['md', md], ['html', html]] as const) {
      expect(text.includes(where === 'md' ? ep.text : xmlEsc(ep.text)), `${where}: the epigraph`).toBe(true);
      // (the chapter's first letters may stand in a drop cap's markup: the rest of the sentence is read)
      expect(text.includes('tide chart before dawn.') && text.includes('the log.'), `${where}: the manuscript's own words`).toBe(true);
      expect(text.includes('Elena at the Quay'), `${where}: the chapter's own title`).toBe(true);
      expect(text.includes(name.display), `${where}: an accepted name is never printed in a character's place`).toBe(false);
    }
    expect(epub).toContain('class="chapter-epigraph');
    expect(html).toContain('class="chapter-epigraph');
  });
});
