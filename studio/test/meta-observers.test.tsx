import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { Profiler, type ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { bodyFragment, bodyKeyOf, getMetaValue, importBook, sectionAt, sectionKeys, setMetaValue } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { EveryChapter } from '../src/chapters/EveryChapter';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { covenantDesk } from '../src/covenant/marks';
import { createChapterEditor } from '../src/editor/createEditor';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { ArtRows } from '../src/pictures/ArtRows';
import { SectionImages } from '../src/pictures/SectionImages';
import { DialogStackProvider } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';

/* Agora Part 0B, Task 7, ruling R36: one behaviour test per META observer site added in revision 5 (CovenantDialog,
   CoverRow, ArtRows, SectionImages, StyleTab, EveryChapter). Model v3 stores a book value field by field (an object)
   or element by element (a keyed list), so a change INSIDE a value never shows in META's own keysChanged; each site now
   names its keys through observeMetaKeys. Each test makes a nested change of the site's own key (the site reacts) and
   a change of a key it does not read (it does not).
   - ArtRows, SectionImages, EveryChapter react by drawing again: counted as React commits of their tree (Profiler).
   - CovenantHost schedules the marks (covenantDesk.schedule), CoverRow redraws 1.0's cover settings
     (renderCoverSettings), StyleTab re-syncs 1.0's controls (syncStudioControls): spied, in the studio itself. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const BOOK = (): Rec => ({
  meta: { title: 'Observer Book', author: 'A. Writer', language: 'en' },
  theme: { name: 'Classic', body: { size: 11 } },
  cover: { name: 'front', mediaType: 'image/png', data: PNG },
  images: [{ id: 'p1', name: 'Harbour', mediaType: 'image/png', data: PNG }],
  bible: { entries: [] },
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', number: '1', title: 'One', content: 'Opening words [img:p1] stand here.', plateId: 'p1' },
    { id: 's2', kind: 'body', type: 'chapter', number: '2', title: 'Two', content: 'More words follow.' },
    { id: 's3', kind: 'body', type: 'chapter', number: '3', title: 'Three', content: 'And more again.' },
  ],
});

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
}, 60_000);
beforeEach(() => {
  localStorage.clear();
  resetSidePrefsCache();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const settle = (ms = 0) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
/** A nested change of `key`: a field inside its stored map, or an element added to its keyed list. */
function nested(y: Y.Doc, key: string): void {
  act(() => {
    const v = getMetaValue(y, key);
    if (key === 'images') setMetaValue(y, 'images', [...(v as Rec[]), { id: 'p' + Math.random().toString(36).slice(2, 8), name: 'Added', mediaType: 'image/png', data: PNG }]);
    else if (key === 'meta') setMetaValue(y, 'meta', { ...(v as Rec), language: (v as Rec).language === 'fr' ? 'en' : 'fr' });
    else if (key === 'theme') setMetaValue(y, 'theme', { ...(v as Rec), body: { size: Number(((v as Rec).body as Rec).size) + 1 } });
    else if (key === 'cover') setMetaValue(y, 'cover', { ...(v as Rec), name: String((v as Rec).name) + '+' });
    else if (key === 'bible') setMetaValue(y, 'bible', { ...(v as Rec), entries: [{ id: 'b' + Math.random().toString(36).slice(2, 8), type: 'character', name: 'Mara' }] });
    else throw new Error('no nested change for ' + key);
  });
}
/** A change of a key none of these sites reads. */
const other = (y: Y.Doc) =>
  act(() => {
    setMetaValue(y, 'notebook', { notes: [{ id: 'n' + Math.random().toString(36).slice(2, 8), title: 'A note', text: 'Unrelated.' }] });
  });

/* ---- the sites that draw again: their tree's commits counted ---- */

function counted(node: ReactNode): { commits: () => number } {
  let n = 0;
  render(
    <LocaleProvider initial="en">
      <ToastProvider>
        <DialogStackProvider>
          <Profiler id="site" onRender={() => void n++}>
            {node}
          </Profiler>
        </DialogStackProvider>
      </ToastProvider>
    </LocaleProvider>,
  );
  return { commits: () => n };
}
/** Commits the change makes (after the tree has settled). */
async function commitsOf(r: { commits: () => number }, change: () => void): Promise<number> {
  await settle(50);
  const before = r.commits();
  change();
  await settle(50);
  return r.commits() - before;
}
const doc = () => {
  const y = new Y.Doc();
  importBook(BOOK(), y);
  return y;
};

describe('META observer sites that draw again (revision 5)', () => {
  it('ArtRows: a picture added to images, and meta.language, draw it again; another key does not', async () => {
    const y = doc();
    const r = counted(<ArtRows ydoc={y} section={sectionAt(y, 0) as Y.Map<unknown>} />);
    await waitFor(() => expect(document.getElementById('chPlate')).not.toBeNull(), { timeout: 20_000 });
    expect(await commitsOf(r, () => nested(y, 'images'))).toBeGreaterThan(0);
    expect(await commitsOf(r, () => nested(y, 'meta'))).toBeGreaterThan(0);
    expect(await commitsOf(r, () => other(y))).toBe(0);
  }, 60_000);

  it('SectionImages: a picture added to images draws it again; another key does not', async () => {
    const y = doc();
    const element = document.createElement('div');
    document.body.appendChild(element);
    const ed: Editor = createChapterEditor({ element, fragment: bodyFragment(y, sectionKeys(y)[0]!)!, dir: 'ltr', lang: 'en', label: 'One', onRefuse: () => undefined });
    try {
      const r = counted(<SectionImages editor={ed} ydoc={y} sectionType={() => 'chapter'} />);
      await settle(300);
      expect(await commitsOf(r, () => nested(y, 'images'))).toBeGreaterThan(0);
      expect(await commitsOf(r, () => other(y))).toBe(0);
    } finally {
      ed.destroy();
    }
  }, 60_000);

  it('EveryChapter (its dialog open): a picture added to images draws it again; another key does not', async () => {
    const y = doc();
    const r = counted(<EveryChapter ydoc={y} section={sectionAt(y, 0) as Y.Map<unknown>} />);
    await waitFor(() => expect(document.getElementById('btnEveryChapter')).not.toBeNull(), { timeout: 20_000 });
    await act(async () => {
      fireEvent.click(document.getElementById('btnEveryChapter')!);
    });
    await waitFor(() => expect(document.getElementById('modalEveryChapter')).not.toBeNull());
    expect(await commitsOf(r, () => nested(y, 'images'))).toBeGreaterThan(0);
    expect(await commitsOf(r, () => other(y))).toBe(0);
  }, 60_000);
});

/* ---- the sites that call 1.0: spied, in the studio ---- */

const backupFile = (book: unknown) => new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-11-28T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
async function openStudio(): Promise<Y.Doc> {
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(BOOK())] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  await settle(100);
  const ed = (document.getElementById('manuscript') as HTMLElement & { beukEditor?: Editor }).beukEditor!;
  const collab = ed.extensionManager.extensions.find((x) => x.name === 'collaboration')!;
  return bodyKeyOf((collab.options as { fragment: Y.XmlFragment }).fragment.doc!)!.spine;
}
/** Calls the change makes to `spy` (after the studio has settled, and the sites' own 0 ms timers have run). */
async function callsOf(spy: { mock: { calls: unknown[] } }, change: () => void): Promise<number> {
  await settle(100);
  const before = spy.mock.calls.length;
  change();
  await settle(100);
  return spy.mock.calls.length - before;
}

describe('META observer sites that call 1.0 (revision 5), in the studio', () => {
  it('CovenantHost: bible and meta (its language) schedule the marks; another key does not', async () => {
    const y = await openStudio();
    const spy = vi.spyOn(covenantDesk, 'schedule');
    expect(await callsOf(spy, () => nested(y, 'bible'))).toBeGreaterThan(0);
    expect(await callsOf(spy, () => nested(y, 'meta'))).toBeGreaterThan(0);
    expect(await callsOf(spy, () => other(y))).toBe(0);
  }, 60_000);

  it('StyleTab (shown once): a field inside theme re-syncs 1.0\'s controls; another key does not', async () => {
    const y = await openStudio();
    await act(async () => {
      fireEvent.click(document.getElementById('tabBtnType')!);
    });
    await settle(300);
    const spy = vi.spyOn(c.api, 'syncStudioControls');
    expect(await callsOf(spy, () => nested(y, 'theme'))).toBeGreaterThan(0);
    expect(await callsOf(spy, () => other(y))).toBe(0);
  }, 60_000);

  it("CoverRow (Project Settings open): a field inside cover redraws 1.0's cover settings; another key does not", async () => {
    const y = await openStudio();
    await act(async () => {
      fireEvent.click(document.getElementById('btnSettings2')!);
    });
    await waitFor(() => expect(document.getElementById('btnCoverUpload')).not.toBeNull(), { timeout: 20_000 });
    await settle(100);
    const spy = vi.spyOn(c.api, 'renderCoverSettings');
    expect(await callsOf(spy, () => nested(y, 'cover'))).toBeGreaterThan(0);
    expect(await callsOf(spy, () => other(y))).toBe(0);
  }, 60_000);
});
