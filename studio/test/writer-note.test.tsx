import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { exportBook, importBook, toDoc } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type EpubFile } from '../src/closure/index';
import { createChapterEditor } from '../src/editor/createEditor';
import { desk } from '../src/environment/page';
import { exportReset, exportRun } from '../src/export/state';
import { appendToSection } from '../src/generators/model';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { loadPreview, type PreviewClosure } from '../src/preview/preview';
import { loadPrint, printRun } from '../src/print/print';
import { styleEnter, styleRelease, styleState } from '../src/style/session';
import { installCanvas } from './print-fixture';

/* V's ruling (2026-12-11): the Workshop's "Insert brief in chapter" writes a "::: note" block into the chapter (the
   illustration brief: its title, the picture's use and medium, the prompt and the alt text). The engine had no "note"
   kind, so every book output printed it as the chapter's own paragraphs (OBSERVED on 5eefab4f: EPUB, Word, preview,
   print). A note is the writer's: the book file keeps it and the editor shows it, as a note; no book output carries it.

   The brief below is the exact shape WorkshopPanel.tsx writes (`::: note ${ws.note.brief}\n${use · medium · aspect}\n
   ${prompt}\n${Alt text}: ${alt}\n:::`), every word of it made up here. Each output of a chapter holding it is held to
   the same output of the chapter without it: identical, so neither the brief nor any trace of it is there, and the
   letter and the paragraphs around it are set exactly as before. */

type Rec = Record<string, unknown>;
type Api = Record<string, (...a: unknown[]) => unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);

const TITLE = 'Lantern on the Quay';
const LINE = 'Chapter opener · Watercolour · Aspect: 3:2';
const PROMPT = 'A brass lantern hangs from a mooring post, fog over the harbour';
const ALT = 'A lantern glowing on a foggy quay';
const BRIEF = `::: note ${t('ws.note.brief', { title: TITLE })}\n${LINE}\n${PROMPT}\n${t('ws.altTextLabel')}: ${ALT}\n:::`;
const WORDS = [TITLE, 'Illustration brief', LINE, PROMPT, ALT, 'Alt text:'];

const OPEN = 'Elena studied the tide chart before dawn.';
const LETTER = '::: letter\nDear Elena,\n\nThe ferry sails at six.\n:::';
const AFTER = 'She folded the letter twice.';

function bookWith(content: string): Rec {
  return {
    version: 1,
    meta: { title: 'The Salt Ledger', author: 'A. Writer', language: 'en', bookId: 'urn:uuid:00000000-0000-4000-8000-00000000b1ef' },
    sections: [{ id: 'sec-ch1', kind: 'body', type: 'chapter', title: 'Elena at the Quay', content }],
  };
}
const PLAIN = `${OPEN}\n\n${LETTER}\n\n${AFTER}`;
const WITH_NOTE = `${OPEN}\n\n${BRIEF}\n\n${LETTER}\n\n${AFTER}`;

let c: Closure;
let pv: PreviewClosure;
beforeAll(async () => {
  installCanvas();
  c = await loadClosure();
  await loadPrint();
  pv = await loadPreview();
  setClosureT(t);
  setClosureLang('en');
}, 120_000);
const editors: Editor[] = [];
afterEach(() => {
  desk.ydoc = null;
  exportReset();
  styleRelease();
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  document.body.innerHTML = '';
});

const filesText = (files: EpubFile[]) => files.map((f) => f.path + '\u0001' + String(f.content)).join('\u0002');
async function outputs(y: Y.Doc): Promise<Record<string, string>> {
  desk.ydoc = y;
  exportReset();
  styleRelease();
  const out = exportRun((cc) => {
    const a = cc.api as unknown as Api;
    return {
      epub: filesText(a.epubFiles!('generic') as EpubFile[]),
      word: filesText(a.buildDocxFiles!() as EpubFile[]),
      markdown: String(a.buildMarkdown!()),
      'standalone html': String(a.buildStandaloneHtml!()),
    };
  })!;
  await printRun((p) => (p.api as unknown as Api).preparePrintPress!());
  const print = printRun((p) => String((p.vars as { buildPrintHtml: () => unknown }).buildPrintHtml()))!;
  expect(styleEnter()).toBeTruthy();
  const st = styleState() as unknown as { sections: Rec[] };
  pv.setState(st);
  const preview = st.sections.map((s) => String(pv.api.sectionHtml!(s))).join('\n');
  styleRelease();
  return { ...out, print, preview };
}
const docOf = (content: string): Y.Doc => {
  const y = new Y.Doc();
  importBook(bookWith(content), y);
  return y;
};

describe('a "::: note" block is the writer\'s: no book output carries it', () => {
  it('EPUB, Word, Markdown, standalone HTML, print and the preview of a chapter with a brief are those of the chapter without it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-12-11T12:00:00.000Z'));
    try {
      const plain = await outputs(docOf(PLAIN));
      // written as the Workshop writes it: appended to the chapter, then the letter and the closing line after it
      const y = docOf(OPEN);
      appendToSection(y, 'sec-ch1', BRIEF);
      appendToSection(y, 'sec-ch1', LETTER);
      appendToSection(y, 'sec-ch1', AFTER);
      expect((exportBook(y) as { sections: { content: string }[] }).sections[0]!.content).toBe(WITH_NOTE);
      const noted = await outputs(y);
      for (const k of Object.keys(plain)) {
        for (const w of WORDS) expect(noted[k]!.includes(w), `${k} carries "${w}"`).toBe(false);
        expect(noted[k]!.includes('The ferry sails at six.'), `${k} keeps the letter`).toBe(true);
        expect(noted[k]!.includes(AFTER), `${k} keeps the paragraph after the note`).toBe(true);
        expect(noted[k], `${k} is the chapter without the note`).toBe(plain[k]);
      }
    } finally {
      vi.useRealTimers();
    }
  }, 300_000);

  it('a note anywhere: first in the chapter, between two paragraphs with no blank line, unclosed at the end', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-12-11T12:00:00.000Z'));
    try {
      const cases: [string, string][] = [
        [`${BRIEF}\n\n${OPEN}\n\n${AFTER}`, `${OPEN}\n\n${AFTER}`],
        [`${OPEN}\n${BRIEF}\n${AFTER}`, `${OPEN}\n\n${AFTER}`],
        [`${OPEN}\n\n${AFTER}\n\n${BRIEF.slice(0, -4)}`, `${OPEN}\n\n${AFTER}`],
        [`${OPEN}\n\n::: Note ${TITLE}\n${PROMPT}\n:::\n\n${AFTER}`, `${OPEN}\n\n${AFTER}`],
      ];
      for (const [withNote, without] of cases) {
        const a = await outputs(docOf(withNote));
        const b = await outputs(docOf(without));
        for (const k of Object.keys(a)) {
          expect(a[k]!.includes(PROMPT), `${k} carries the prompt: ${JSON.stringify(withNote)}`).toBe(false);
          expect(a[k], `${k}: ${JSON.stringify(withNote)}`).toBe(b[k]);
        }
      }
    } finally {
      vi.useRealTimers();
    }
  }, 300_000);

  it('the book file keeps the note: the backup holds it, character for character', async () => {
    const y = docOf(WITH_NOTE);
    const stored = exportBook(y) as Rec;
    expect((stored.sections as { content: string }[])[0]!.content).toBe(WITH_NOTE);
    const backup = String(await c.api.backupExportText!(stored, ''));
    expect(backup).toContain(JSON.stringify(BRIEF).slice(1, -1));
  });
});

/* The second half of the same report (2026-12-11, from Gemini's drop of that day): the brief's words were still
   counted as the book's (the studio's word count, a section's words, the goals and History that read them) and still
   said (the desk's Read aloud, the ACX narrator's script). Each now reads the chapter as the book outputs do, through
   dropWriterNotes: the count and the script of a chapter with a note are those of the chapter without it. */
describe('a note\'s words are not the book\'s: the word count and what is read aloud leave it out', () => {
  const api = () => c.api as unknown as Api;
  it('countWords and sectionWords of a chapter with a brief are those of the chapter without it', () => {
    expect(api().countWords!(WITH_NOTE)).toBe(api().countWords!(PLAIN));
    expect(api().countWords!(`${OPEN}\n${BRIEF}\n${AFTER}`)).toBe(api().countWords!(`${OPEN}\n\n${AFTER}`));
    expect(api().countWords!(BRIEF)).toBe(0);
    const sec = (content: string) => api().normalizeSection!({ id: 's', kind: 'body', type: 'chapter', title: 'Elena at the Quay', content });
    expect(api().sectionWords!(sec(WITH_NOTE))).toBe(api().sectionWords!(sec(PLAIN)));
    // a letter, an insert or a verse still counts as it did: only a note is taken out
    expect(api().countWords!(LETTER)).toBe(api().countWords!('Dear Elena,\n\nThe ferry sails at six.'));
  });

  it('Read aloud and the ACX narrator\'s script say nothing of the brief', () => {
    const aloud = String(api().raCleanText!(WITH_NOTE));
    for (const w of [TITLE, LINE, PROMPT, ALT]) expect(aloud.includes(w), `read aloud says "${w}"`).toBe(false);
    expect(aloud).toContain('The ferry sails at six.');
    expect(aloud).toContain(AFTER);
    const y = docOf(WITH_NOTE);
    desk.ydoc = y;
    exportReset();
    const plan = exportRun((cc) => JSON.stringify((cc.api as unknown as Api).acxBuildPlan!()))!;
    for (const w of [TITLE, LINE, PROMPT, ALT]) expect(plan.includes(w), `the ACX script says "${w}"`).toBe(false);
    expect(plan).toContain('The ferry sails at six.');
    expect(plan).toContain(AFTER);
  });
});

describe('the editor shows a note as a note', () => {
  beforeAll(() => {
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => rect as DOMRect;
    Element.prototype.scrollIntoView = () => undefined;
    document.elementFromPoint = () => null;
  });
  function mount(text: string): { ed: Editor; host: HTMLElement } {
    const doc = new Y.Doc();
    const frag = doc.getXmlFragment('body');
    prosemirrorToYXmlFragment(toDoc(text), frag);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const ed = createChapterEditor({ element: host, fragment: frag, dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => undefined });
    editors.push(ed);
    return { ed, host };
  }

  // imported where used, so that a build without the module fails these tests alone
  const labelled = async () => (await import('../src/editor/writerNote')).setEditorNoteLabel;

  it('every word of the brief is on the page, in a block marked as a note and labelled as one; the letter is not', async () => {
    const setEditorNoteLabel = await labelled();
    const { ed, host } = mount(WITH_NOTE);
    setEditorNoteLabel(ed, t('ws.note.label'));
    const notes = [...host.querySelectorAll('.ms-raw.ms-note')];
    expect(notes.length).toBe(1);
    for (const w of [TITLE, LINE, PROMPT, ALT]) expect(notes[0]!.textContent).toContain(w);
    expect(notes[0]!.getAttribute('data-note')).toBe(t('ws.note.label'));
    expect(t('ws.note.label')).not.toBe('ws.note.label');
    const raws = [...host.querySelectorAll('.ms-raw')];
    const letter = raws.find((r) => (r.textContent ?? '').includes('Dear Elena'));
    expect(letter, 'the letter is a raw block too').toBeTruthy();
    expect(letter!.classList.contains('ms-note')).toBe(false);
    expect(host.textContent).toContain(OPEN);
  });

  it('a note typed into the text becomes a note, and stops being one when its fence says another kind', () => {
    const { ed, host } = mount(LETTER);
    expect(host.querySelectorAll('.ms-note').length).toBe(0);
    const at = 1 + '::: '.length; // inside the raw block: just after "::: "
    ed.view.dispatch(ed.state.tr.insertText('note', at, at + 'letter'.length));
    expect(host.querySelectorAll('.ms-raw.ms-note').length).toBe(1);
    ed.view.dispatch(ed.state.tr.insertText('letter', at, at + 'note'.length));
    expect(host.querySelectorAll('.ms-note').length).toBe(0);
  });

  it('showing a note as one writes nothing: the label is the editor\'s view, never the chapter\'s text', async () => {
    const setEditorNoteLabel = await labelled();
    const { ed } = mount(WITH_NOTE);
    const before = ed.state.doc.toJSON();
    setEditorNoteLabel(ed, t('ws.note.label'));
    expect(ed.state.doc.toJSON()).toEqual(before);
  });
});
