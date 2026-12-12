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

/* The preview re-measures a section once its pictures decode (BEUK:pagecount, BEUK:reader). If the preview leaves the
   page before a decode finishes, that late re-measure found no #pageFlow and threw ("Cannot read properties of null
   (reading 'style')"): an unhandled rejection, seen on CI when a test unmounted mid-decode. A detached preview must
   do nothing when its pictures arrive. Every name here is made up. */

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

const PNG64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const BOOK = (): Rec => ({
  meta: { title: 'Picture Book', author: 'A. Writer', language: 'en' },
  sections: [
    { id: 'c1', kind: 'body', type: 'chapter', title: 'The Harbour', content: 'The harbour at dawn.\n\n![A boat](img:pic-boat)\n\nThe boat left.' },
  ],
  images: [{ id: 'pic-boat', name: 'A boat', mediaType: 'image/png', ext: 'png', data: PNG64 }],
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

describe('the preview after it leaves the page', () => {
  it('a picture that finishes decoding after the preview is gone throws nothing', async () => {
    const pending: Array<() => void> = [];
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => new Promise<void>((res) => void pending.push(res));
    const errors: unknown[] = [];
    const onRejection = (e: unknown) => void errors.push(e);
    process.on('unhandledRejection', onRejection);
    try {
      await openStudio(BOOK());
      await act(async () => void desk.select(0));
      await waitFor(() => expect(document.querySelector('#pageFlow img'), 'the preview drew the picture').not.toBeNull(), { timeout: 10_000 });
      await waitFor(() => expect(pending.length, 'a decode is pending').toBeGreaterThan(0), { timeout: 10_000 });
      cleanup(); // the preview leaves the page; its pictures are still decoding
      expect(document.getElementById('pageFlow')).toBeNull();
      for (const res of pending) res();
      await new Promise((r) => setTimeout(r, 50));
      expect(errors.map(String)).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
      delete (HTMLImageElement.prototype as unknown as { decode?: unknown }).decode;
    }
  }, 60_000);
});
