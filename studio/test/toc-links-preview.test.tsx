import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { cloudFacts, loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';

/* BEUK:toclinks (V, 2026-12-08) — in the studio's preview a Contents entry is a link: pressing it opens the section it
   names (the preview shows one section at a time), its editor with it. Each entry is an <a href>, so it takes the
   keyboard's focus and Enter as any link does. Every name here is made up. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  styleReset();
  exportReset();
  cloudFacts.available = false;
  cloudFacts.user = null;
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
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

const BOOK = (): Rec => ({
  meta: { title: 'Linked Book', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'toc1', kind: 'front', type: 'toc', title: 'Contents', content: '' },
    { id: 'c1', kind: 'body', type: 'chapter', title: 'The Quay', content: 'The quay was wet.' },
    { id: 'c2', kind: 'body', type: 'chapter', title: 'The Lamp', content: 'A lamp burned in the window of the chandlery.' },
    { id: 'c3', kind: 'body', type: 'chapter', title: 'The Tide', content: 'The tide came in.' },
  ],
});
const backupFile = (book: unknown) =>
  new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-08T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
async function openStudio(book: Rec) {
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(book)] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
}
const flow = () => document.getElementById('pageFlow')?.innerHTML ?? '';

describe('the preview: a Contents entry opens its section', () => {
  it('each entry is a link; pressing "The Lamp" opens that chapter in the preview and the editor', async () => {
    await openStudio(BOOK());
    await act(async () => void desk.select(0));
    await waitFor(() => expect(flow()).toContain('class="toc-list"'), { timeout: 15_000 });
    const links = [...document.querySelectorAll<HTMLAnchorElement>('#pageFlow a.toc-link')];
    expect(links.map((a) => a.textContent)).toEqual(['The Quay', 'The Lamp', 'The Tide']);
    for (const a of links) expect(a.getAttribute('href'), 'a link the keyboard reaches').toMatch(/^#sec-/);
    await act(async () => void fireEvent.click(links[1]!.querySelector('.toc-label')!));
    await waitFor(() => expect(desk.active).toBe(2), { timeout: 15_000 });
    // the text as the page shows it (the flow's HTML sets the paragraph in its own spans)
    const shown = () => (document.getElementById('pageFlow')?.textContent ?? '').replace(/\s+/g, ' ');
    await waitFor(() => expect(shown()).toContain('A lamp burned in the window of the chandlery.'), { timeout: 15_000 });
    expect(shown()).not.toContain('The quay was wet.');
    expect(location.hash, 'the page does not jump to an anchor').toBe('');
  }, 60_000);
});
