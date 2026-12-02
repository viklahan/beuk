import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment } from 'y-prosemirror';
import { fragmentText, toDoc } from '@book/editor/index.js';
import { createChapterEditor, type EditorPictures } from '../src/editor/createEditor';

/* V on prod (2026-12-01, a30b4a7, "The House of Mirrors"): the Frontispiece's page in the editor showed "s71fcgx3" in
   faint italics in a dashed box, while the preview showed the picture. OBSERVED through the Beuk connector: the section's
   stored text is exactly "![](img:s71fcgx3)", a whole picture marker with no alt text and no caption (the import's
   shape for a picture the file gave no description, see import-frontispiece.test.ts). The editor drew a picture marker
   as a box whose only line was `caption ?? alt || id`: with both empty, the picture's internal id.

   The editor now draws the picture itself in the box (when the book's library has it) and, under it, the caption or
   the alt text as the marker holds them. The id is never shown: a picture that is not in the library says so in the
   writer's language. Nothing here writes to the book: the text the editor holds is the marker, byte for byte. */

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

const editors: Editor[] = [];
afterEach(() => {
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  document.body.innerHTML = '';
});

const ID = 's71fcgx3';
const SRC = 'data:image/png;base64,iVBORw0KGgo=';
const MISSING = 'the picture is no longer in the library';

function mount(text: string, pictures?: EditorPictures): { ed: Editor; host: HTMLElement; frag: Y.XmlFragment } {
  const doc = new Y.Doc();
  const frag = doc.getXmlFragment('body');
  prosemirrorToYXmlFragment(toDoc(text), frag);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ed = createChapterEditor({ element: host, fragment: frag, dir: 'ltr', lang: 'en', label: 'Frontispiece', onRefuse: () => undefined, ...(pictures && { pictures }) });
  editors.push(ed);
  return { ed, host, frag };
}
const figure = (host: HTMLElement) => host.querySelector('figure.ms-image') as HTMLElement | null;
/** A library of one picture, and a way to say it changed (as the book's images key does). */
function library(has: Record<string, string>) {
  const subs = new Set<() => void>();
  const pictures: EditorPictures = { src: (id) => has[id] ?? null, missing: () => MISSING, subscribe: (fn) => (subs.add(fn), () => subs.delete(fn)) };
  return { pictures, has, changed: () => subs.forEach((fn) => fn()), subs };
}

describe('a picture marker in the editor never shows the picture\'s id', () => {
  it('the frontispiece as stored on prod, "![](img:s71fcgx3)": no id on the page, with or without a library', () => {
    for (const pictures of [undefined, library({ [ID]: SRC }).pictures, library({}).pictures]) {
      const { host } = mount('![](img:' + ID + ')', pictures);
      const fig = figure(host);
      expect(fig, 'the marker is drawn as a picture box').not.toBeNull();
      expect(fig!.textContent).not.toContain(ID);
      document.body.innerHTML = '';
    }
  });

  it('with the picture in the library, the box draws the picture, and no line under it when the marker has no words', () => {
    const { host } = mount('![](img:' + ID + ')', library({ [ID]: SRC }).pictures);
    const img = figure(host)!.querySelector('img');
    expect(img?.getAttribute('src')).toBe(SRC);
    expect(img?.getAttribute('alt')).toBe('');
    expect(figure(host)!.querySelector('figcaption')).toBeNull();
  });

  it('the caption, else the alt text, stands under the picture as the marker holds it', () => {
    const lib = library({ [ID]: SRC }).pictures;
    const a = mount('![A chart of the harbour](img:' + ID + ')', lib);
    expect(figure(a.host)!.querySelector('figcaption')?.textContent).toBe('A chart of the harbour');
    const b = mount('![A chart](img:' + ID + ' "The harbour at dawn")', lib);
    expect(figure(b.host)!.querySelector('figcaption')?.textContent).toBe('The harbour at dawn');
  });

  it('a picture that is not in the library says so, in the words given; the alt text still stands when it has some', () => {
    const lib = library({}).pictures;
    const a = mount('![](img:' + ID + ')', lib);
    expect(figure(a.host)!.querySelector('img')).toBeNull();
    expect(figure(a.host)!.textContent).toBe(MISSING);
    const b = mount('![A chart](img:' + ID + ')', lib);
    expect(figure(b.host)!.textContent).toContain('A chart');
    expect(figure(b.host)!.textContent).toContain(MISSING);
  });

  it('a picture added to the library after the page opened is drawn when the library says it changed', () => {
    const lib = library({});
    const { host } = mount('![](img:' + ID + ')', lib.pictures);
    expect(figure(host)!.querySelector('img')).toBeNull();
    lib.has[ID] = SRC;
    lib.changed();
    expect(figure(host)!.querySelector('img')?.getAttribute('src')).toBe(SRC);
    expect(figure(host)!.textContent).toBe('');
  });

  it('the editor lets go of the library when it closes', () => {
    const lib = library({ [ID]: SRC });
    const { ed } = mount('![](img:' + ID + ')', lib.pictures);
    expect(lib.subs.size).toBe(1);
    ed.destroy();
    expect(lib.subs.size).toBe(0);
  });

  it('the book\'s text is the marker, byte for byte: drawing the picture writes nothing', () => {
    const lib = library({});
    const { host, frag } = mount('![](img:' + ID + ')', lib.pictures);
    lib.has[ID] = SRC;
    lib.changed();
    expect(figure(host)!.querySelector('img')).not.toBeNull();
    expect(fragmentText(frag)).toBe('![](img:' + ID + ')');
  });
});
