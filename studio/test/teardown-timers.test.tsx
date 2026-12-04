import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';

/* Nothing the studio leaves pending may touch a page that has gone. On CI (2026-12-04, studio suite) every test passed
   and the run failed: the Print Interior View's page-turn announcement (1.0's pivSay, 300 ms after a turn) fired after
   test/custom-trim-ui.test.tsx's page had been taken down, and threw `document is not defined`. It shows only when the
   file's worker outlives its page by 300 ms, so it was rare; this file makes that order happen on purpose — the studio
   unmounts (what afterEach's cleanup does), then `document` goes (what the environment's teardown does) while the
   announcement is still pending — and fails on any uncaught error it raises. The fix: print's timers do nothing once
   printUnwire has run (src/print/print.ts printSetTimeout). The same order also catches Shell's lazy Aris mount
   resolving after the studio has gone (src/shell/Shell.tsx, its `alive`), when that import is still on its way. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  installCanvas();
  Element.prototype.scrollIntoView = function () {} as never;
  Range.prototype.getClientRects = function () {
    return [] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
  };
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

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const isOpen = (id: string) => !!$(id) && $(id).classList.contains('open');

describe('after the studio has gone', { timeout: 120_000 }, () => {
  it("a page turn's announcement, still pending, touches no page: nothing is thrown once `document` has gone", async () => {
    await importToDevice(LANTERN());
    render(
      <LocaleProvider initial="en">
        <App />
      </LocaleProvider>,
    );
    await waitFor(() => expect($('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    await click($('btnExport'));
    await waitFor(() => expect(document.querySelectorAll('#trimGrid [data-trim]').length).toBeGreaterThan(10));
    await click($('btnOpenSpreads'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    await click($('btnPivNext')); // the turn: its announcement is 300 ms out

    const thrown: string[] = [];
    const onError = (e: unknown) => void thrown.push(String((e as Error)?.stack ?? e).split('\n').slice(0, 3).join(' | '));
    process.on('uncaughtException', onError);
    process.on('unhandledRejection', onError);
    cleanup(); // the studio unmounts, as afterEach does first
    const g = globalThis as Record<string, unknown>;
    const page = g.document;
    delete g.document; // the page goes, as the environment's teardown does
    try {
      await new Promise((r) => setTimeout(r, 600)); // past the 300 ms announcement
    } finally {
      g.document = page;
      process.off('uncaughtException', onError);
      process.off('unhandledRejection', onError);
    }
    expect(thrown).toEqual([]);
  });
});
