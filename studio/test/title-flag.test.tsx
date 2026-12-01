import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import es from '../src/generated/packs/es.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, loadClosure, setClosureLang, setClosureT, type Closure, type EbookAudit, type EpubFile, type StoreAudit } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleRelease, styleReset } from '../src/style/session';
import { exportReset, exportRun } from '../src/export/state';
import { fixtures } from './fixtures';

/* V's ruling, 2026-12-01 ("Flag it"): a book whose title is blank, or is still the placeholder 1.0 shows for a book with
   none ("Untitled Book", or that placeholder in another interface language: 1.0's imIsPlaceholderTitle), is FLAGGED by
   the studio, never refused and never given a title:
   - the export shows a warning before the EPUB is built (1.0's buildEpub, which 2.0's export modal runs; "Save this
     EPUB"), and the build goes on as before;
   - Store-ready shows a must-level fail: print (a required row, both stores) and the KDP eBook card (an "ns" line,
     which decides the verdict).
   1.0's own code throughout (client/index.html BEUK:titleflag), run through the export closure. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  (globalThis as unknown as { JSZip: unknown }).JSZip = createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  desk.ydoc = null;
  desk.active = null;
  exportReset();
  styleRelease();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec & { meta: Rec };
const titled = (title: string) => {
  const b = LANTERN();
  b.meta.title = title;
  return b;
};
const SPANISH_PLACEHOLDER = (es as Record<string, string>)['misc.untitledBook']!;
/** The four titles: the writer's own, blank, blank but for spaces, and the placeholder in English and in Spanish. */
const CASES: [string, string, 'none' | 'placeholder' | null][] = [
  ['own', 'The Lantern Coast', null],
  ['blank', '', 'none'],
  ['spaces', '   ', 'none'],
  ['placeholder', 'Untitled Book', 'placeholder'],
  ['placeholder (es)', SPANISH_PLACEHOLDER, 'placeholder'],
];
function onDesk(doc: Rec) {
  const y = new Y.Doc();
  importBook(doc, y);
  desk.ydoc = y;
  exportReset();
}
const stored = () => exportRun((cc) => String((cc.getState().meta as Rec).title ?? ''))!;

describe('Store-ready, print: a blank or placeholder title is a required fail on both stores', () => {
  for (const [name, title, kind] of CASES)
    it(name, () => {
      onDesk(titled(title));
      for (const sc of [{ store: 'kdp', binding: 'paperback', ink: 'bw_white' }, { store: 'ingramspark', binding: 'paperback', ink: 'bw_white' }]) {
        const a = exportRun((cc) => cc.api.storeAudit(sc) as StoreAudit)!;
        const row = a.groups.interior!.find((r) => r.id === 'title')!;
        expect(row, sc.store).toBeTruthy();
        expect(row.required, sc.store).toBe(true);
        expect(row.name).toBe(t('store.c.title.name'));
        if (!kind) {
          expect(row.status, sc.store).toBe('pass');
          expect(row.evidence).toBe(t('store.c.title.ok', { title: 'The Lantern Coast' }));
        } else {
          expect(row.status, sc.store).toBe('fail');
          expect(row.evidence).toBe(kind === 'none' ? t('store.c.title.none') : t('store.c.title.placeholder', { title: title.trim() }));
          expect(row.fix).toBe(t('store.c.title.fix'));
          expect(row.action).toEqual({ kind: 'settings', label: t('store.ebk.act.settings') });
          expect(a.verdict, sc.store).toBe('notReady');
        }
      }
      // the check never writes a title in
      expect(stored()).toBe(title);
    });
});

describe('Store-ready, the KDP eBook card: the "title" line is a must (not stated) that fails and decides', () => {
  for (const [name, title, kind] of CASES)
    it(name, () => {
      onDesk(titled(title));
      const p = exportRun((cc) => ({ files: cc.api.epubFiles('kdp') as EpubFile[], ctx: cc.api.ebookContext('kdp') as Rec }))!;
      const a = exportRun((cc) => cc.api.ebookAuditFiles('kdp', p.files, p.ctx) as EbookAudit)!;
      const row = a.rows.find((r) => r.id === 'title')!;
      expect(row).toBeTruthy();
      expect(row.sev).toBe('ns');
      expect(row.decides).toBe(true);
      expect(row.name).toBe(t('store.ebk.n.title'));
      expect(row.rules.map((q) => q.id)).toEqual(['meta-kdp-01', 'kdp-e-22']);
      if (!kind) expect(row.status).toBe('pass');
      else {
        expect(row.status).toBe('fail');
        expect(row.evidence).toBe(kind === 'none' ? t('store.c.title.none') : t('store.c.title.placeholder', { title: title.trim() }));
        expect(row.action).toEqual({ kind: 'settings', label: t('store.ebk.act.settings') });
        // a failed must never reads Ready: "Check before upload" at best
        expect(['notReady', 'checkBefore']).toContain(a.verdict);
        expect(a.must).toBeGreaterThan(0);
      }
      expect(stored()).toBe(title);
    });
});

/* ---- the export screen: 1.0's buildEpub in 2.0's export modal ---- */
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
async function studioWith(doc: Rec) {
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  styleReset();
  cloudFacts.available = false;
  cloudFacts.user = null;
  await importToDevice(doc);
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  await click($('btnExport'));
  await waitFor(() => expect(document.querySelectorAll('#platformGrid [data-platform]').length).toBe(11));
}
const FLAG = (kind: 'none' | 'placeholder' | null, title: string) => (kind === 'none' ? t('epub.titleNone') : kind === 'placeholder' ? t('epub.titlePlaceholder', { title: title.trim() }) : null);

describe('the export: a warning before the EPUB is built; the build is not refused by the studio', { timeout: 90_000 }, () => {
  beforeEach(() => localStorage.clear());
  for (const [name, title, kind] of CASES.filter((x) => x[0] !== 'spaces'))
    it(`store-ready EPUB, ${name}`, async () => {
      await studioWith(titled(title));
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      await click($('btnBuildEpub'));
      // offline here: 1.0's own words follow, as before (no shelf, nothing sent)
      await waitFor(() => expect(toasts()).toContain(t('epub.offline')));
      const said = toasts();
      const flag = FLAG(kind, title);
      if (flag) {
        expect(said).toContain(flag);
        // the warning comes first
        expect(said.indexOf(flag)).toBeLessThan(said.indexOf(t('epub.offline')));
      } else {
        expect(said).not.toContain(t('epub.titleNone'));
        expect(said.some((x) => x.startsWith("This book's title is"))).toBe(false);
      }
      expect(fetchSpy.mock.calls.filter(([u]) => String(u).includes('/api/epub'))).toEqual([]);
    });
});
