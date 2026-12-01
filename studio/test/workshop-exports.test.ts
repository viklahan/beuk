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
import { acceptGenerated, bindCharacterName, setSectionEpigraph } from '../src/generators/model';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { styleRelease } from '../src/style/session';

/* What the Workshop writes into the book reaches the studio's own exports (1.0's builders, run on the export's state:
   exportRun -> exportStateOf -> arriveForExport): a chapter's epigraph sits under its title, and a name bound to a
   Covenant character is printed in the character's place, in the EPUB, Word, Markdown and the standalone HTML. The
   stored text keeps the character's own name. */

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
  bindCharacterName(y, 'char-elena', name.id);
  setSectionEpigraph(y, 'sec-ch1', { text: ep.text, attributedTo: ep.attributedTo });
  return { y, name, ep };
}
const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

describe("the Workshop's epigraph and bound name in the studio's exports", () => {
  it('EPUB, Word, Markdown and the standalone HTML carry the epigraph and print the bound name', () => {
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
      expect(text.includes(where === 'md' ? name.display : xmlEsc(name.display)), `${where}: the bound name`).toBe(true);
      expect(/\bElena\b/.test(text), `${where}: the character's own name is replaced`).toBe(false);
    }
    expect(epub).toContain('class="chapter-epigraph');
    expect(html).toContain('class="chapter-epigraph');
  });
});
