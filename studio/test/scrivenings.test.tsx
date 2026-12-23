import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { bodyFragment, exportBook, importBook, sectionKeys } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { importToDevice } from '../src/book/store';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { activeEditor } from '../src/editor/active';
import { createChapterEditor } from '../src/editor/createEditor';
import { setEditorNoteLabel } from '../src/editor/writerNote';
import { desk } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { pageDom } from '../src/scrivenings/pageDom';
import { resetScrivenings, scriveningsOn, SCRIVENINGS_KEY, setScrivenings } from '../src/scrivenings/setting';
import { fixtures } from './fixtures';

/* BEUK:scrivenings — the book as one page (src/scrivenings/):
   - a chapter with no editor is drawn exactly as the editor draws it (the same elements, classes and words);
   - the page holds every body chapter in book order, one editor among them, and writes nothing to the book;
   - a click, a chapter's rule, or an arrow key off its end opens another chapter, and typing there is that chapter's. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
afterEach(async () => {
  cleanup();
  localStorage.clear();
  resetScrivenings();
  desk.ydoc = null;
  desk.active = null;
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec & { sections: Rec[] };

/** Markup without what is the live view's alone: ProseMirror's bookkeeping and the attributes it writes on the parts. */
function bare(root: ParentNode): string {
  const box = document.createElement('div');
  box.append(...[...root.childNodes].map((n) => n.cloneNode(true)));
  box.querySelectorAll('.ProseMirror-separator').forEach((n) => n.remove());
  box.querySelectorAll('*').forEach((n) => {
    for (const a of ['contenteditable', 'draggable', 'style']) n.removeAttribute(a);
    if (n.classList.contains('ProseMirror-trailingBreak')) n.removeAttribute('class');
  });
  box.normalize();
  return box.innerHTML;
}

describe('a chapter drawn without an editor', () => {
  const cases: Record<string, string> = {
    'marks, a link and a note reference': 'One *two* **three** ~~four~~ H~2~O [five](https://example.com/) six[^1].\n\n[^1]: The note.',
    'headings, a quotation and a list': '# A\n\n## B\n\n> said\\\n> again\n\n- one\n- two\n\n3. three\n7. seven',
    'a made line break, and a plain new line': 'first\\\nsecond\nthird\\\nfourth',
    'a scene break, a centred block and a source block': 'a\n\n* * *\n\n::: center\nmiddle\n:::\n\n::: verse\nroses\n:::',
    "a writer's note": '::: note\nremember the lamp\n:::\n\nafter',
    'a picture that is there, with a caption, and one that is not': '![A lamp](img:here "The lamp")\n\n![](img:gone)',
    'an empty chapter': '',
  };
  for (const [name, content] of Object.entries(cases))
    it(name, () => {
      const ydoc = new Y.Doc();
      importBook({ meta: { title: 'T' }, sections: [{ id: 's1', kind: 'body', type: 'chapter', title: 'A', content }] }, ydoc);
      const fragment = bodyFragment(ydoc, sectionKeys(ydoc)[0]!)!;
      const picture = (id: string) => (id === 'here' ? 'data:image/png;base64,AA==' : null);
      const element = document.createElement('div');
      document.body.append(element);
      const ed = createChapterEditor({ element, fragment, dir: 'ltr', lang: 'en', label: 'A', onRefuse: () => undefined, pictures: { src: picture, missing: () => 'gone' } });
      setEditorNoteLabel(ed, 'Note');
      const live = bare(ed.view.dom);
      const before = JSON.stringify(exportBook(ydoc));
      const drawn = bare(pageDom(fragment, { note: 'Note', missing: 'gone', picture }));
      expect(drawn).toBe(live);
      expect(JSON.stringify(exportBook(ydoc))).toBe(before);
      ed.destroy();
      element.remove();
    });

  it('every chapter of a real book', () => {
    const ydoc = new Y.Doc();
    importBook(LANTERN(), ydoc);
    let seen = 0;
    for (const key of sectionKeys(ydoc)) {
      const fragment = bodyFragment(ydoc, key);
      if (!fragment) continue;
      const element = document.createElement('div');
      const ed = createChapterEditor({ element, fragment, dir: 'ltr', lang: 'en', label: 'A', onRefuse: () => undefined });
      setEditorNoteLabel(ed, 'Note');
      const words = { note: 'Note', missing: '', picture: () => null };
      expect(bare(pageDom(fragment, words)), key).toBe(bare(ed.view.dom));
      ed.destroy();
      seen++;
    }
    expect(seen).toBeGreaterThan(3);
  });
});

describe('the setting', () => {
  it('is off by default, kept on the device, and forgotten with it', () => {
    expect(scriveningsOn()).toBe(false);
    setScrivenings(true);
    expect(localStorage.getItem(SCRIVENINGS_KEY)).toBe('on');
    resetScrivenings();
    expect(scriveningsOn()).toBe(true);
    setScrivenings(false);
    expect(localStorage.getItem(SCRIVENINGS_KEY)).toBeNull();
  });
});

describe('on the desk', () => {
  const button = () => document.getElementById('btnScrivenings')!;
  const manuscript = () => document.getElementById('manuscript') as HTMLElement & { beukEditor: Editor };
  const openAt = () => Number(manuscript().dataset.section);
  const pages = () => [...document.querySelectorAll<HTMLElement>('.desk > .ms-page')].map((p) => Number(p.dataset.section));
  const sections = () => exportBook(desk.ydoc!).sections as Rec[];
  const click = (el: Element) => act(async () => void fireEvent.click(el));

  it('holds every chapter in order with one editor; a click, a rule and the arrows move it; the book is never touched by the view', async () => {
    const book = LANTERN();
    await importToDevice(book);
    render(
      <LocaleProvider initial="en">
        <App />
      </LocaleProvider>,
    );
    await waitFor(() => expect(document.querySelector('#manuscript [contenteditable="true"]')).toBeTruthy(), { timeout: 20_000 });
    const before = JSON.stringify(sections());
    const mounted = manuscript().beukEditor;

    await click(button());
    expect(button().getAttribute('aria-pressed')).toBe('true');
    const want = book.sections.flatMap((s, i) => ((s.kind ?? 'body') === 'body' && s.type !== 'part' && !c.api.AUTO_TYPES.includes(String(s.type ?? 'chapter')) ? [i] : []));
    expect(want.length).toBeGreaterThan(2);
    expect(pages()).toEqual(want);
    expect(manuscript().beukEditor).toBe(mounted); // turning the view on does not remount the open chapter
    expect(document.querySelectorAll('.desk [contenteditable="true"].ms-editor').length).toBe(1);
    expect(document.querySelectorAll('.scriv-rule[aria-current="true"]').length).toBe(1);

    // a click in another chapter opens it, at its place
    const other = want.find((i) => i !== openAt())!;
    await click(document.querySelector(`.scriv-page[data-section="${other}"] .ms-editor > p`)!);
    await waitFor(() => expect(openAt()).toBe(other));
    expect(activeEditor()?.section).toBe(other);
    expect(pages()).toEqual(want);
    expect(JSON.stringify(sections())).toBe(before);

    // typing there is that chapter's edit and no other's, and the words stand when it is left
    act(() => {
      const v = manuscript().beukEditor.view;
      v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc)).insertText('ZQX '));
    });
    sections().forEach((s, i) => expect(String(s.content ?? ''), `section ${i}`).toBe((i === other ? 'ZQX ' : '') + String(book.sections[i]!.content ?? '')));

    // its rule opens a chapter
    const first = want[0]!, second = want[1]!;
    await click(document.querySelector(`button.scriv-rule[data-section="${openAt() === first ? second : first}"]`)!);
    await waitFor(() => expect(openAt()).not.toBe(other));
    expect(document.querySelector(`.scriv-page[data-section="${other}"]`)!.textContent).toContain('ZQX ');

    // the arrow keys: off the last line into the next chapter's first, and back
    if (openAt() !== first) await click(document.querySelector(`button.scriv-rule[data-section="${first}"]`)!);
    await waitFor(() => expect(openAt()).toBe(first));
    const press = async (key: string, at: 'start' | 'end') => {
      const v = manuscript().beukEditor.view;
      act(() => v.dispatch(v.state.tr.setSelection(at === 'start' ? TextSelection.atStart(v.state.doc) : TextSelection.atEnd(v.state.doc))));
      v.endOfTextblock = () => true; // jsdom lays nothing out
      await act(async () => void fireEvent.keyDown(v.dom, { key }));
    };
    await press('ArrowUp', 'start'); // nothing before the first chapter
    expect(openAt()).toBe(first);
    await press('ArrowDown', 'start'); // not its last block: the caret stays in the chapter
    expect(openAt()).toBe(first);
    await press('ArrowDown', 'end');
    await waitFor(() => expect(openAt()).toBe(second));
    expect(manuscript().beukEditor.state.selection.head).toBeLessThan(3);
    await press('ArrowUp', 'start');
    await waitFor(() => expect(openAt()).toBe(first));
    const { state } = manuscript().beukEditor;
    expect(state.selection.head).toBe(TextSelection.atEnd(state.doc).head);

    // a change made elsewhere to a chapter that is not open is drawn
    act(() => {
      const f = bodyFragment(desk.ydoc!, sectionKeys(desk.ydoc!)[second]!)!;
      let n: unknown = f.get(0);
      while (n instanceof Y.XmlElement) n = n.get(0);
      (n as Y.XmlText).insert(0, 'FROMAFAR ');
    });
    await waitFor(() => expect(document.querySelector(`.scriv-page[data-section="${second}"]`)!.textContent).toContain('FROMAFAR '));

    await click(button());
    expect(pages()).toEqual([first]);
    expect(document.querySelector('.scriv-rule')).toBeNull();
  }, 60_000);
});
