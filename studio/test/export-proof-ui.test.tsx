import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset, exportRun } from '../src/export/state';
import { EXPORT_GROUPS } from '../src/export/groups';
import { cloudReset, loadCloud } from '../src/cloud/cloud';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';

/* The export screen in the studio (V, 2026-11-23): a proof of the whole book offered first — an offer, never a gate —
   then the formats in seven groups with only the chosen one open (src/export/groups.ts, src/export/Proof.tsx).
   - Both proof buttons open the book viewer (src/viewer/, 2026-11-29) on the dialog stack: "Turn the print pages" as
     print (1.0's own print pages, the closed cover first), "Read the whole book on screen" as an e-book (the standalone
     page's own sections). Its states are said in words: preparing, nothing to show, the error. Browsing writes nothing.
   - 1.0's own Print Interior View stays in the print section (#btnOpenSpreads), with its keys.
   - 1.0's handlers still hear their buttons inside the groups, and what 1.0 shows or scrolls to opens its group. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  (globalThis as unknown as { JSZip: unknown }).JSZip = createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
  installCanvas();
  // jsdom measures no text: 1.0's notes-at-the-foot layout (pivFootnoteLayout) reads a range's boxes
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
  // (one test changes the interface language: 1.0's words are English again for the next)
  setClosureT(t);
  setClosureLang('en');
  document.documentElement.setAttribute('dir', 'ltr');
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  cloudReset();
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
const isOpen = (id = 'modalExport') => !!$(id) && $(id).classList.contains('open');
const head = (id: string) => document.querySelector<HTMLButtonElement>(`#modalExport [data-exg="${id}"] .exg-head`)!;
const body = (id: string) => document.querySelector<HTMLElement>(`#modalExport [data-exg="${id}"] .exg-body`)!;
const openIds = () => EXPORT_GROUPS.map((g) => g.id).filter((id) => head(id).getAttribute('aria-expanded') === 'true');
const groupOf = (el: Element | null): string | null => el?.closest('[data-exg]')?.getAttribute('data-exg') ?? null;
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
async function studioWith(doc: Rec) {
  await importToDevice(doc);
  const r = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  return r;
}
async function openExport() {
  await click($('btnExport'));
  await waitFor(() => expect(document.querySelectorAll('#platformGrid [data-platform]').length).toBe(11));
  expect(isOpen()).toBe(true);
  await tick();
}

describe('the export screen: a proof first, then the formats in groups', { timeout: 120_000 }, () => {
  it('opens short: the proof offered above Store-ready, seven closed groups under real buttons, Close below; nothing waits on the proof', async () => {
    await studioWith(LANTERN());
    await openExport();
    const box = document.querySelector('#modalExport .modal')!;
    expect(Array.from(box.children).map((x) => x.id || x.className)).toEqual(['expH', 'm-sub', 'exp-proof', 'st-entry', 'exg-list', 'modal-actions']);
    // the proof: a heading, one plain sentence, two buttons
    const proof = box.querySelector('.exp-proof')!;
    expect(proof.querySelector('h3')!.textContent).toBe(t('proof.h'));
    expect(proof.querySelector('p')!.textContent).toBe(t('proof.sub'));
    expect(Array.from(proof.querySelectorAll('button')).map((b) => [b.id, b.textContent, b.type])).toEqual([['btnProofRead', t('proof.read'), 'button'], ['btnProofPrint', t('proof.print'), 'button']]);
    // the groups: closed, named in the interface's words, with their one line
    expect(openIds()).toEqual([]);
    for (const g of EXPORT_GROUPS) {
      expect(head(g.id).querySelector('.exg-title')!.textContent, g.id).toBe(t(g.title));
      expect(head(g.id).querySelector('.exg-sub')!.textContent, g.id).toBe(t(g.sub));
      expect(head(g.id).querySelectorAll('svg').length, g.id).toBe(2);
      expect(body(g.id).hidden, g.id).toBe(true);
    }
    // signed out, no shelf: 1.0 hides the archive, and nothing else is in its group, so its header is hidden too
    expect($('archiveSec').style.display).toBe('none');
    expect((document.querySelector('[data-exg="archive"]') as HTMLElement).hidden).toBe(!$('betaSec'));
    // an offer, never a gate: before the proof was ever opened, every export's own button is there and enabled
    for (const id of ['btnStoreReady', 'btnBuildEpub', 'btnInspect', 'btnValidate', 'btnA11y', 'btnPreflight', 'btnOpenPrintView', 'btnOpenSpreads', 'btnDownloadPrintHtml', 'btnPrintReadyPdf', 'btnDownloadMd', 'btnCopyMd',
      'btnDownloadHtml', 'btnDownloadDocx', 'btnMsOpen', 'btnAcxOpen', 'btnBoxSetAdd', 'btnBuildBoxSet', 'btnCloseExport']) {
      expect(($(id) as HTMLButtonElement).disabled, id).toBe(false);
    }
    // the keyboard's way through the open screen: the proof, Store-ready, the headers that show, Close (a closed group's controls are not in it)
    const { focusablesIn } = await import('../src/shell/Dialog');
    const shownHeads = EXPORT_GROUPS.filter((g) => !(document.querySelector(`[data-exg="${g.id}"]`) as HTMLElement).hidden).map((g) => 'exgHead-' + g.id);
    expect(focusablesIn(box as HTMLElement).map((e) => e.id)).toEqual(['btnProofRead', 'btnProofPrint', 'btnStoreReady', ...shownHeads, 'btnCloseExport']);
  });

  it("1.0's own handlers hear their buttons inside a group; one group is open at a time; the screen opens closed again", async () => {
    await studioWith(LANTERN());
    await openExport();
    await click(head('ebook'));
    expect(openIds()).toEqual(['ebook']);
    // 1.0's runValidation, on 1.0's own button
    await click($('btnValidate'));
    expect($('validateResults').style.display).toBe('');
    expect($('validateResults').textContent!.length).toBeGreaterThan(20);
    // 1.0's preset buttons, drawn by 1.0 into the grid inside the group
    await click(document.querySelector('[data-platform="kdp"]'));
    expect(document.querySelector('#platformGrid .active')!.getAttribute('data-platform')).toBe('kdp');
    await click(document.querySelector('[data-platform="generic"]'));
    await click(head('print'));
    expect(openIds()).toEqual(['print']);
    // 1.0's runPrintPreflight (print's module), on 1.0's own button
    await click($('btnPreflight'));
    expect($('preflightResults').style.display).toBe('');
    expect($('preflightResults').textContent!.length).toBeGreaterThan(20);
    await click(head('files'));
    expect(openIds()).toEqual(['files']);
    await click($('btnCloseExport'));
    expect(isOpen()).toBe(false);
    await openExport();
    expect(openIds()).toEqual([]);
  });

  it('a change of interface language gives the groups and the proof their words in it (Arabic: the page turns right to left)', async () => {
    await studioWith(LANTERN());
    await openExport();
    const ar = JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'src', 'generated', 'packs', 'ar.json'), 'utf8')) as Record<string, string>;
    await click($('btnUiLang'));
    await click(document.querySelector('#uiLangMenu [data-lang="ar"]'));
    await waitFor(() => expect(head('ebook').querySelector('.exg-title')!.textContent).toBe(ar['expg.ebook']), { timeout: 20_000 });
    for (const g of EXPORT_GROUPS) {
      expect(head(g.id).querySelector('.exg-title')!.textContent, g.id).toBe(ar[g.title]);
      expect(head(g.id).querySelector('.exg-sub')!.textContent, g.id).toBe(ar[g.sub]);
    }
    expect(document.querySelector('.exp-proof h3')!.textContent).toBe(ar['proof.h']);
    expect($('btnProofRead').textContent).toBe(ar['proof.read']);
    expect($('btnProofPrint').textContent).toBe(ar['proof.print']);
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    // 1.0's own words in the modal followed too, and the screen is still open, its groups as they were
    expect($('btnCloseExport').textContent).toBe(ar['exp.close']);
    expect(isOpen()).toBe(true);
    expect(openIds()).toEqual([]);
  });

  it("what 1.0 shows or scrolls to from outside a group opens it: the store check's Validate and its print link", async () => {
    await studioWith(LANTERN());
    await openExport();
    expect(openIds()).toEqual([]);
    // 1.0's storeAct, as the store-ready check's own links call it: "validate" runs the validator into #validateResults
    await act(async () => void exportRun((cc) => cc.api.storeAct({ kind: 'validate' })));
    await tick();
    expect($('validateResults').style.display).toBe('');
    expect(openIds()).toEqual(['ebook']);
    // "print": 1.0's preflightJumpTo scrolls to the trim sizes (jsdom has no scrollIntoView: the group opens all the same)
    await act(async () => void exportRun((cc) => cc.api.storeAct({ kind: 'print' })));
    expect(openIds()).toEqual(['print']);
    expect($('trimGrid').closest('[hidden]')).toBeNull();
  });

  /* ---- the book viewer (2026-11-29): both buttons open it; the prototype V accepted is its bar ---- */
  const viewer = () => (document.querySelector('#modalBookViewer .bv-viewer') ? (window as unknown as { beukViewer?: { state: () => Rec | null } }).beukViewer?.state() ?? null : null);
  const vstate = () => document.querySelector<HTMLElement>('#modalBookViewer .bv-state p');
  const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
  const vkey = (key: string, o: Rec = {}) => act(async () => void fireEvent.keyDown(document.querySelector('#modalBookViewer .bv-viewer')!, { key, ...o }));

  it('"Turn the print pages" opens the book viewer on the closed cover, on the dialog stack; Escape closes only it, and the focus goes back', async () => {
    await studioWith(LANTERN());
    await openExport();
    $('btnProofPrint').focus(); // a pointer press focuses the button in a browser (jsdom's click does not)
    await click($('btnProofPrint'));
    expect(isOpen('modalBookViewer')).toBe(true);
    expect($('bvTitle').textContent).toBe(t('proof.title'));
    // said in words while it is set, never blank
    expect(vstate()?.textContent).toBe(t('proof.preparing'));
    await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
    expect(viewer()).toMatchObject({ mode: 'print', open: false });
    expect(vstate()).toBeNull();
    // the pages are 1.0's own: the print module's model counts them
    const { printSeam } = await import('../src/print/print');
    const m = (await printSeam.model())!;
    expect(String(viewer()!.pos)).toBe(t('bv.coverPosPlural', { n: m.pages.length }));
    expect(document.querySelectorAll('#modalBookViewer .bv-leafroot .piv-page').length).toBeGreaterThan(0);
    // the export screen stays open under it; Escape closes only the viewer
    expect(isOpen()).toBe(true);
    await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect($('modalBookViewer')).toBeNull();
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe($('btnProofPrint'));
    expect(viewer()).toBeNull();
  });

  it('"Read the whole book on screen" opens the same viewer as an e-book: the reader holds the standalone page\'s own sections', async () => {
    await studioWith(LANTERN());
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
    expect(viewer()!.mode).toBe('ebook');
    const want = new DOMParser().parseFromString(exportRun((cc) => cc.api.buildStandaloneHtml() as string)!, 'text/html').querySelectorAll('section.book-section').length;
    expect(want).toBeGreaterThan(5);
    expect(document.querySelectorAll('#modalBookViewer .bv-ebflow > section.bv-ebsec').length).toBe(want);
    // the switch says which view is on, and M goes to print
    const [p, e] = Array.from(document.querySelectorAll('#modalBookViewer .bv-seg button'));
    expect([p!.getAttribute('aria-pressed'), e!.getAttribute('aria-pressed')]).toEqual(['false', 'true']);
    await vkey('m');
    expect(viewer()!.mode).toBe('print');
    await click(document.querySelector('#btnBookViewerClose'));
    expect($('modalBookViewer')).toBeNull();
  });

  it('browsing writes nothing to the book: open, turn, switch, close; and 1.0\'s own guides switch is left as it was', async () => {
    await studioWith(LANTERN());
    await openExport();
    const { printIfLoaded } = await import('../src/print/print');
    let updates = 0;
    const count = () => void updates++;
    desk.ydoc!.on('update', count);
    try {
      await click($('btnProofPrint'));
      await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
      const guides = (printIfLoaded()!.api.piv as unknown as { guides: boolean }).guides;
      await vkey('ArrowRight');
      await wait(1000);
      expect(viewer()!.open).toBe(true);
      await vkey('ArrowRight');
      await wait(700);
      await vkey('ArrowRight');
      await wait(700);
      expect(viewer()!.spread).toBe(2);
      await vkey('End');
      await wait(800);
      await vkey('m');
      await wait(100);
      await vkey('m');
      await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
      expect($('modalBookViewer')).toBeNull();
      expect((printIfLoaded()!.api.piv as unknown as { guides: boolean }).guides).toBe(guides);
    } finally {
      desk.ydoc!.off('update', count);
    }
    expect(updates).toBe(0);
  });

  it('a book with nothing in it says so in words, and nothing is drawn', async () => {
    const doc = LANTERN();
    for (const s of doc.sections as Rec[]) s.included = false;
    await studioWith(doc);
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(vstate()?.textContent).toBe(t('proof.empty')));
    expect(document.querySelector('#modalBookViewer .bv-viewer')).toBeNull();
    expect(exportRun((cc) => (cc.getState().sections as Rec[]).filter((s) => cc.api.inBook(s)).length)).toBe(0);
  });

  it('when building the book throws, the error is shown in words, and nothing is drawn', async () => {
    await studioWith(LANTERN());
    await openExport();
    vi.spyOn(c.api, 'buildStandaloneHtml').mockImplementation(() => {
      throw new Error('the page fell over at section 7');
    });
    await click($('btnProofRead'));
    await waitFor(() => expect(vstate()?.textContent).toBe(t('proof.failed', { error: 'the page fell over at section 7' })));
    expect(vstate()!.getAttribute('role')).toBe('alert');
    expect(document.querySelector('#modalBookViewer .bv-viewer')).toBeNull();
  });

  it('the viewer keeps the focus inside: Shift+Tab from the viewer itself or its first control, Tab from its last, never reach the export screen under it (I3)', async () => {
    await studioWith(LANTERN());
    await openExport();
    await click($('btnProofPrint'));
    await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
    const box = document.querySelector('#modalBookViewer .modal') as HTMLElement;
    const surface = box.querySelector('.bv-viewer') as HTMLElement;
    const tab = async (shift: boolean) => {
      let taken = false;
      await act(async () => void (taken = !fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: shift })));
      return taken;
    };
    const { focusablesIn } = await import('../src/shell/Dialog');
    // the book open: the cover is out of sight, and out of the list
    await vkey('ArrowRight');
    await wait(1000);
    const list = focusablesIn(box);
    expect(list.length).toBeGreaterThan(3);
    expect(list.some((el) => el.classList.contains('bv-cover') || !!el.closest('[inert], .bv-ebflow'))).toBe(false);
    // from the viewer's own surface (where the focus is as it opens)
    await act(async () => void surface.focus());
    expect(await tab(true)).toBe(true);
    expect(box.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(list[list.length - 1]);
    // from the first control, back to the last
    await act(async () => void list[0]!.focus());
    expect(await tab(true)).toBe(true);
    expect(document.activeElement).toBe(list[list.length - 1]);
    // from the last, on to the first
    expect(await tab(false)).toBe(true);
    expect(document.activeElement).toBe(list[0]);
  });

  it("a right-to-left book's e-book keeps its direction: every section says dir=\"rtl\" and its language (I2)", async () => {
    const doc = LANTERN();
    (doc.meta as Rec).language = 'ar';
    await studioWith(doc);
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
    const secs = Array.from(document.querySelectorAll<HTMLElement>('#modalBookViewer .bv-ebflow > section.bv-ebsec'));
    expect(secs.length).toBeGreaterThan(5);
    for (const s of secs) {
      expect(s.getAttribute('dir')).toBe('rtl');
      expect(s.getAttribute('lang')).toBe('ar');
    }
    expect(document.querySelector('#modalBookViewer .bv-ebflow')!.getAttribute('dir')).toBeNull();
  });

  it('the remembered place: the first time on the closed cover; reopened, where the reader left off; never in the book', async () => {
    await studioWith(LANTERN());
    await openExport();
    let updates = 0;
    const count = () => void updates++;
    desk.ydoc!.on('update', count);
    try {
      await click($('btnProofPrint'));
      await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
      expect(viewer()).toMatchObject({ open: false, spread: 0 });
      await vkey('ArrowRight');
      await wait(1000);
      await vkey('ArrowRight');
      await wait(700);
      await vkey('ArrowRight');
      await wait(700);
      expect(viewer()).toMatchObject({ open: true, spread: 2 });
      await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
      expect($('modalBookViewer')).toBeNull();
      await click($('btnProofPrint'));
      await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
      expect(viewer()).toMatchObject({ open: true, spread: 2, moving: false });
      await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
    } finally {
      desk.ydoc!.off('update', count);
    }
    expect(updates).toBe(0);
    const stored = JSON.parse(localStorage.getItem('beuk.viewer.v1')!);
    expect(Object.values(stored.books as Record<string, { print: unknown }>).map((b) => b.print)).toEqual([{ spread: 2, open: true }]);
  });

  it("the book's typefaces are loaded before the print model is built (re-review N1: a model on fallback metrics breaks its pages elsewhere than the PDF)", async () => {
    await studioWith(LANTERN());
    await openExport();
    const { printIfLoaded } = await import('../src/print/print');
    const pc = printIfLoaded()!;
    const order: string[] = [];
    const loads: string[] = [];
    const had = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        load: (spec: string) => {
          order.push('load');
          loads.push(spec);
          return new Promise((r) => setTimeout(() => r([]), 20));
        },
        ready: Promise.resolve(),
      },
    });
    const real = pc.api.buildPrintViewModel;
    vi.spyOn(pc.api, 'buildPrintViewModel').mockImplementation((...a: unknown[]) => {
      order.push('model');
      return real(...a);
    });
    const bake = pc.api.pivBakeAcross;
    vi.spyOn(pc.api, 'pivBakeAcross').mockImplementation((...a: unknown[]) => {
      order.push('bake');
      return bake(...a);
    });
    try {
      await click($('btnProofPrint'));
      await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
    } finally {
      if (had) Object.defineProperty(document, 'fonts', had);
      else delete (document as unknown as { fonts?: unknown }).fonts;
    }
    const st = exportRun((cc) => cc.getState() as Rec)!;
    const th = st.theme as Rec;
    const stack = (f: unknown) => String(pc.api.fontStack(f));
    for (const face of [stack(th.bodyFont), stack(th.headFont), stack(pc.api.labelFaceOf(th))]) {
      for (const style of ['', 'italic ', 'bold ', 'italic bold ']) expect(loads, style + face).toContain(style + '10pt ' + face);
    }
    expect(order.indexOf('model')).toBeGreaterThan(order.lastIndexOf('load'));
    // the across halves are baked before the one model is built (1.0's view bakes, then builds again when they land)
    expect(order.indexOf('bake')).toBeGreaterThan(-1);
    expect(order.indexOf('model')).toBeGreaterThan(order.indexOf('bake'));
    expect(order.filter((x) => x === 'model').length).toBe(1);
    await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
  });

  it('opened as an e-book, a switch to print at once builds the print model only after the across bake has landed (re-review 2)', async () => {
    await studioWith(LANTERN());
    await openExport();
    const { printIfLoaded } = await import('../src/print/print');
    const pc = printIfLoaded()!;
    const order: string[] = [];
    let land: () => void = () => undefined;
    const landed = new Promise<void>((r) => {
      land = r;
    });
    vi.spyOn(pc.api, 'pivBakeAcross').mockImplementation(() => {
      order.push('bake');
      return landed.then(() => {
        order.push('baked');
        return false;
      });
    });
    const real = pc.api.buildPrintViewModel;
    vi.spyOn(pc.api, 'buildPrintViewModel').mockImplementation((...a: unknown[]) => {
      order.push('model');
      return real(...a);
    });
    await click($('btnProofRead'));
    await waitFor(() => expect(viewer()?.mode).toBe('ebook'), { timeout: 20_000 });
    await vkey('m');
    await wait(200);
    expect(viewer()!.mode).toBe('ebook');
    expect(order).not.toContain('model');
    await act(async () => land());
    await waitFor(() => expect(viewer()!.mode).toBe('print'), { timeout: 20_000 });
    expect(order.indexOf('model')).toBeGreaterThan(order.indexOf('baked'));
    await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
  });

  it('storage that throws: the viewer still opens, on the closed cover, and nothing throws', async () => {
    await studioWith(LANTERN());
    await openExport();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await click($('btnProofPrint'));
    await waitFor(() => expect(viewer()).not.toBeNull(), { timeout: 20_000 });
    expect(viewer()).toMatchObject({ open: false, spread: 0 });
    await vkey('ArrowRight');
    await wait(1000);
    expect(viewer()!.open).toBe(true);
    await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect($('modalBookViewer')).toBeNull();
  });

  it("1.0's Print Interior View is where it was: the print section's own button opens it, unchanged", async () => {
    await studioWith(LANTERN());
    await openExport();
    await click(head('print'));
    await click($('btnOpenSpreads'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    expect($('pivCounter').textContent).toMatch(/^Spread 1 of \d+ · Page 1$/);
    expect($('modalBookViewer')).toBeNull();
    await click($('btnClosePrintView'));
    await tick();
    expect(isOpen('modalPrintView')).toBe(false);
  });

  /* ---- the keys (2026-11-28): "Turn the print pages" (1.0's pivKey) ---- */
  const spreadNow = () => Number(/^Spread (\d+) of (\d+)/.exec($('pivCounter').textContent!)![1]);
  const spreadsAll = () => Number(/^Spread (\d+) of (\d+)/.exec($('pivCounter').textContent!)![2]);
  /** A key pressed where the focus is (the page's body when nothing is focused); true when it was taken (prevented). */
  const press = async (key: string, o: { shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean } = {}, at?: Element) => {
    let taken = false;
    await act(async () => void (taken = !fireEvent.keyDown(at ?? document.activeElement ?? document.body, { key, ...o })));
    return taken;
  };
  /** What #pivLive should say for the spread shown, from the print module's own model (1.0's pivSpreadPages). */
  async function liveWanted(): Promise<string> {
    const { printIfLoaded } = await import('../src/print/print');
    const api = printIfLoaded()!.api as unknown as { piv: { model: { pages: { n: number }[] }; spread: number }; pivSpreadPages: (m: unknown, s: number) => { left: { n: number } | null; right: { n: number } | null } };
    const m = api.piv.model;
    const pr = api.pivSpreadPages(m, api.piv.spread);
    const first = (pr.left || pr.right)!, last = (pr.right || pr.left)!;
    const n = m.pages[m.pages.length - 1]!.n;
    return first === last ? t('piv.livePage', { a: first.n, n }) : t('piv.livePages', { a: first.n, b: last.n, n });
  }
  /** The live region speaks once the turning has settled (300 ms after the last turn): wait past that. */
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 380)));
  async function printViewOf(doc: Rec) {
    await studioWith(doc);
    await openExport();
    await click(head('print'));
    await click($('btnOpenSpreads'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    expect(spreadNow()).toBe(1);
    expect(spreadsAll()).toBeGreaterThanOrEqual(4);
    // the focus is on the spreads (not on the first button, where Space would press Full screen or Close)
    expect(document.activeElement).toBe($('pivStage'));
    expect($('pivLive').textContent).toBe('');
    expect([$('pivLive').getAttribute('aria-live'), $('pivLive').getAttribute('aria-atomic')]).toEqual(['polite', 'true']);
  }

  it('The Print Interior View: → PageDown Space go on a spread, ← PageUp Shift+Space go back, Home and End the first and last; each said politely, none scrolls the page', async () => {
    await printViewOf(LANTERN());
    const N = spreadsAll();
    for (const [key, o, want] of [
      ['ArrowRight', {}, 2], ['PageDown', {}, 3], [' ', {}, 4], [' ', { shiftKey: true }, 3], ['ArrowLeft', {}, 2], ['PageUp', {}, 1],
      ['PageUp', {}, 1], ['ArrowLeft', {}, 1], // at the first spread: nowhere further back, and still taken (the page behind never scrolls)
      ['End', {}, N], ['PageDown', {}, N], ['ArrowRight', {}, N], ['Home', {}, 1],
    ] as const) {
      expect(await press(key, o), key).toBe(true);
      expect(spreadNow(), `${key} ${JSON.stringify(o)}`).toBe(want);
      await settle();
      expect($('pivLive').textContent, key).toBe(await liveWanted());
    }
    expect($('pivLive').textContent).toMatch(/^Page 1 of \d+$/);
    await press('End');
    await settle();
    expect($('pivLive').textContent).toMatch(/^Pages? \d+(–\d+)? of \d+$/);
    // the buttons are the same function: they turn and are said the same way
    await press('Home');
    await click($('btnPivNext'));
    expect(spreadNow()).toBe(2);
    await settle();
    expect($('pivLive').textContent).toBe(await liveWanted());
    expect($('pivLive').textContent).toMatch(/^Pages \d+–\d+ of \d+$/);
    await click($('btnPivPrev'));
    expect(spreadNow()).toBe(1);
    await settle();
    expect($('pivLive').textContent).toBe(await liveWanted());
    // keys that are not the reader's are left alone
    for (const k of ['a', 'Enter', 'ArrowDown', 'ArrowUp', 'Tab']) expect(await press(k), k).toBe(false);
    expect(spreadNow()).toBe(1);
  });

  it('The Print Interior View: nothing turns while a field has the focus, with Ctrl/Alt held, with a dialog above, or once the view is closed; Space presses a focused button once', async () => {
    await printViewOf(LANTERN());
    // a field of the view: its arrows are its own
    for (const id of ['pivTrim', 'pivJump', 'pivNotes']) {
      await act(async () => void $(id).focus());
      expect(document.activeElement, id).toBe($(id));
      for (const k of ['ArrowRight', 'ArrowLeft', 'PageDown', 'End', ' ']) expect(await press(k), `${id} ${k}`).toBe(false);
      expect(spreadNow(), id).toBe(1);
    }
    // a text field anywhere (a key pressed on it), and a field that holds the focus while the key lands elsewhere
    const input = document.createElement('input');
    $('pivModalBox').appendChild(input);
    expect(await press('ArrowRight', {}, input)).toBe(false);
    await act(async () => void input.focus());
    expect(await press('ArrowRight', {}, document.body)).toBe(false);
    input.remove();
    expect(spreadNow()).toBe(1);
    // the browser's own: Alt+← is Back, Ctrl+End and Shift+arrows are someone else's
    expect(await press('ArrowRight', { altKey: true }, document.body)).toBe(false);
    expect(await press('ArrowLeft', { altKey: true }, document.body)).toBe(false);
    expect(await press('End', { ctrlKey: true }, document.body)).toBe(false);
    expect(await press('ArrowRight', { shiftKey: true }, document.body)).toBe(false);
    expect(spreadNow()).toBe(1);
    // Space on a focused button is that button's (the browser presses it): not a second turn
    await act(async () => void $('btnPivNext').focus());
    expect(await press(' ')).toBe(false);
    expect(spreadNow()).toBe(1);
    // ...but the arrows still turn there
    expect(await press('ArrowRight')).toBe(true);
    expect(spreadNow()).toBe(2);
    // a dialog above the view (1.0's modal system: the last open .modal-back is the top one): the keys are its
    const above = document.createElement('div');
    above.className = 'modal-back open';
    above.innerHTML = '<div class="modal" role="dialog"><button type="button" id="aboveBtn">OK</button></div>';
    document.body.appendChild(above);
    for (const k of ['ArrowRight', 'PageDown', 'End', 'Home']) expect(await press(k, {}, document.body), k).toBe(false);
    expect(await press('ArrowRight', {}, above.querySelector('#aboveBtn')!)).toBe(false);
    expect(spreadNow()).toBe(2);
    above.remove();
    // focus on something outside the view (a menu or a popover over it): not the view's key
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.tabIndex = -1;
    document.body.appendChild(menu);
    expect(await press('ArrowRight', {}, menu)).toBe(false);
    menu.remove();
    expect(spreadNow()).toBe(2);
    expect(await press('ArrowRight', {}, document.body)).toBe(true);
    expect(spreadNow()).toBe(3);
    // closed: the keys are nobody's here
    await click($('btnClosePrintView'));
    expect(isOpen('modalPrintView')).toBe(false);
    // (opened from the print section, closing the view leaves the studio, as 1.0 does: the export screen stays shut)
    await tick();
    expect(isOpen()).toBe(false);
    const before = $('pivCounter').textContent;
    expect(await press('ArrowRight', {}, document.body)).toBe(false);
    expect($('pivCounter').textContent).toBe(before);
  });

  it('The Print Interior View: ten fast turns (a held key, its repeats) turn ten spreads at once and are said once, the settled spread', async () => {
    await printViewOf(LANTERN());
    const N = spreadsAll();
    expect(N).toBeGreaterThanOrEqual(10);
    const said: string[] = [];
    const mo = new MutationObserver(() => said.push($('pivLive').textContent ?? ''));
    mo.observe($('pivLive'), { childList: true, characterData: true, subtree: true });
    try {
      // a held →: the first press, then the keyboard's repeats
      expect(await press('ArrowRight', {}, document.body)).toBe(true);
      for (let i = 0; i < 9; i++) await act(async () => void fireEvent.keyDown(document.body, { key: 'ArrowRight', repeat: true }));
      expect(spreadNow()).toBe(Math.min(11, N)); // the turning is at once (ten turns from the first spread; the last book spread at most)
      expect(said).toEqual([]); // nothing said while it turns
      await settle();
      expect(said).toEqual([await liveWanted()]);
      // the buttons, pressed quickly, the same
      for (let i = 0; i < 5; i++) await click($('btnPivPrev'));
      expect(spreadNow()).toBe(Math.min(11, N) - 5);
      expect(said.length).toBe(1);
      await settle();
      expect(said).toEqual([said[0], await liveWanted()]);
      // closed before it settles: nothing is said into the closed view, and the next opening starts silent
      await press('ArrowRight', {}, document.body);
      await click($('btnClosePrintView'));
      await settle();
      expect(said.length).toBe(2);
    } finally {
      mo.disconnect();
    }
  });

  it('The Print Interior View: a pointer click on Previous or Next gives the focus back to the spreads (Shift+Space then goes back); a keyboard press keeps it on the button', async () => {
    await printViewOf(LANTERN());
    // a pointer click (detail 1): the turn, then the focus on the spreads, quietly (no ring for this focus)
    await act(async () => void fireEvent.click($('btnPivNext'), { detail: 1 }));
    expect(spreadNow()).toBe(2);
    expect(document.activeElement).toBe($('pivStage'));
    expect($('pivStage').classList.contains('piv-autofocus')).toBe(true);
    expect(await press(' ', { shiftKey: true })).toBe(true);
    expect(spreadNow()).toBe(1);
    await act(async () => void fireEvent.click($('btnPivNext'), { detail: 1 }));
    await act(async () => void fireEvent.click($('btnPivPrev'), { detail: 1 }));
    expect(spreadNow()).toBe(1);
    expect(document.activeElement).toBe($('pivStage'));
    // a keyboard press of the button (Enter or Space: a click with detail 0) leaves the focus where the writer put it
    await act(async () => void $('btnPivNext').focus());
    expect($('pivStage').classList.contains('piv-autofocus')).toBe(false); // the quiet focus is over once the stage loses it
    await act(async () => void fireEvent.click($('btnPivNext'), { detail: 0 }));
    expect(spreadNow()).toBe(2);
    expect(document.activeElement).toBe($('btnPivNext'));
  });

  it('The Print Interior View: the focus as the view opens is on the spreads without a ring (that focus is the view\'s, not the writer\'s); the stylesheet takes the ring off only then', async () => {
    await printViewOf(LANTERN());
    expect($('pivStage').classList.contains('piv-autofocus')).toBe(true);
    const css = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n') + readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    expect(css).toContain('.piv-stage.piv-autofocus:focus-visible { outline: none; }');
  });

  it('The Print Interior View: when the pages are bigger than the stage (Actual size), the keys are the browser\'s own scrolling; when they fit, they turn', async () => {
    await printViewOf(LANTERN());
    const st = $('pivStage');
    const size = (sw: number, cw: number, sh: number, ch: number) => {
      Object.defineProperty(st, 'scrollWidth', { configurable: true, get: () => sw });
      Object.defineProperty(st, 'clientWidth', { configurable: true, get: () => cw });
      Object.defineProperty(st, 'scrollHeight', { configurable: true, get: () => sh });
      Object.defineProperty(st, 'clientHeight', { configurable: true, get: () => ch });
    };
    try {
      size(1800, 900, 700, 700); // wider than the stage
      for (const k of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', ' ', 'Home', 'End']) expect(await press(k, {}, st), `wide ${k}`).toBe(false);
      size(900, 900, 2400, 700); // taller than the stage
      for (const k of ['ArrowRight', 'PageDown', ' ', 'End']) expect(await press(k, {}, st), `tall ${k}`).toBe(false);
      expect(spreadNow()).toBe(1);
      size(900, 900, 700, 700); // it fits: the keys turn
      expect(await press('ArrowRight', {}, st)).toBe(true);
      expect(spreadNow()).toBe(2);
      size(900, 900, 701, 700); // a pixel of rounding is not an overflow
      expect(await press('PageDown', {}, st)).toBe(true);
      expect(spreadNow()).toBe(3);
    } finally {
      for (const p of ['scrollWidth', 'clientWidth', 'scrollHeight', 'clientHeight']) delete (st as unknown as Rec)[p];
    }
  });

  it("The Print Interior View in a right-to-left book: its spreads are drawn as they print (mirrored) and the arrows turn with them, ← on and → back (V's ruling, 2026-11-30)", async () => {
    const doc = LANTERN();
    (doc.meta as Rec).language = 'ar';
    await printViewOf(doc);
    // what the reader sees: the spread mirrored as it prints (BEUK:customtrim, pivMirrored), the lower page on the RIGHT
    // (pivSpreadPages: left is the even page, right the odd one after it; a right-to-left book draws the odd one left)
    expect($('pivSpread').getAttribute('dir')).toBe('ltr');
    expect(exportRun((cc) => String(cc.getState().meta.language))).toBe('ar');
    const N = spreadsAll();
    await press('ArrowLeft', {}, document.body);
    const drawn = Array.from($('pivSpread').querySelectorAll<HTMLElement>(':scope > .piv-page')).map((p) => Number(p.getAttribute('data-page')));
    expect(drawn.length).toBe(2);
    expect(drawn[0]! > drawn[1]!, 'the next page is drawn to the left').toBe(true);
    await press('Home', {}, document.body);
    for (const [key, want] of [['ArrowLeft', 2], ['ArrowLeft', 3], ['ArrowRight', 2], ['PageDown', 3], ['PageUp', 2], ['End', N], ['ArrowLeft', N], ['Home', 1], ['ArrowRight', 1]] as const) {
      expect(await press(key, {}, document.body), key).toBe(true);
      expect(spreadNow(), key).toBe(want);
    }
    await settle();
    expect($('pivLive').textContent).toBe(await liveWanted());
    expect(await press(' ', {}, document.body)).toBe(true);
    expect(spreadNow()).toBe(2);
  });

  it("the share section 1.0's cloud module injects lands in the archive group, and again when the modal is built for another book", async () => {
    await studioWith(LANTERN());
    const cm = await loadCloud();
    await act(async () => void cm.api.betaInjectDom());
    await openExport();
    expect($('betaSec')).not.toBeNull();
    expect($('archiveSec').nextElementSibling).toBe($('betaSec'));
    expect(groupOf($('betaSec'))).toBe('archive');
    expect(groupOf($('archiveSec'))).toBe('archive');
    // the share section shows (signed out: its sign-in line), so the group's header does
    expect((document.querySelector('[data-exg="archive"]') as HTMLElement).hidden).toBe(false);
    await click($('btnCloseExport'));
    // another book: the modal's markup is placed anew, and the export modal itself runs 1.0's betaInjectDom on it
    // (ExportModal, once the modal is built: after the grouping)
    const first = $('modalExport');
    cleanup();
    expect($('betaSec')).toBeNull();
    await studioWith(structuredClone(fixtures('real').find((f) => f.name === 'real/salt-road-book-one')!.book) as Rec);
    await waitFor(() => expect($('betaSec')).not.toBeNull());
    expect($('modalExport')).not.toBe(first);
    await openExport();
    expect(groupOf($('betaSec'))).toBe('archive');
    expect($('archiveSec').nextElementSibling).toBe($('betaSec'));
    expect(openIds()).toEqual([]);
  });
});

describe('the words of the export screen (drafts in 12 languages, for V to sign off)', () => {
  const KEYS = [
    ...EXPORT_GROUPS.flatMap((g) => [g.title, g.sub]),
    'proof.h', 'proof.sub', 'proof.read', 'proof.print', 'proof.title', 'proof.preparing', 'proof.empty', 'proof.failed',
    // (the scrolling frame's words, proof.note/frame/linkOff/linkBack/progress, went with it on 2026-11-29)
  ];
  const PIV_KEYS = ['piv.livePages', 'piv.livePage'];
  const PACKS = path.join(import.meta.dirname, '..', 'src', 'generated', 'packs');
  const pack = (code: string): Record<string, string> => JSON.parse(readFileSync(path.join(PACKS, `${code}.json`), 'utf8'));
  const holes = (s: string): string[] => [...s.matchAll(/\{[A-Za-z]+\}/g)].map((m) => m[0]).sort();
  it('there are 22, all in the English pack, and nothing else is under expg. or proof.; the interior view adds 2 (piv.live*)', () => {
    expect(KEYS.length).toBe(22);
    expect(Object.keys(en).filter((k) => k.startsWith('expg.') || k.startsWith('proof.')).sort()).toEqual([...KEYS].sort());
    expect(Object.keys(en).filter((k) => k.startsWith('piv.live')).sort()).toEqual([...PIV_KEYS].sort());
    const e = en as Record<string, string>;
    expect([e['piv.livePages'], e['piv.livePage']]).toEqual(['Pages {a}–{b} of {n}', 'Page {a} of {n}']);
    for (const gone of ['proof.note', 'proof.frame', 'proof.linkOff', 'proof.linkBack', 'proof.progress']) expect(e[gone], gone).toBeUndefined();
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    const e = pack('en');
    // the same letters as English in some languages (the word is the same there)
    const SAME: Record<string, string[]> = { it: ['expg.ebook'], pl: ['expg.ebook', 'expg.audiobook'] };
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of [...KEYS, ...PIV_KEYS]) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(e[k]!));
        if (code !== 'en' && !(SAME[code] || []).includes(k)) expect(p[k], `${code} ${k} is still the English`).not.toBe(e[k]);
        expect(p[k], `${code} ${k}`).not.toMatch(/!/);
      }
    }
  });
  it('docs/strings-pending-signoff.md lists every key as a draft, and approves none', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    expect(doc.toLowerCase()).toContain('not approved');
    for (const k of [...KEYS, ...PIV_KEYS]) expect(doc, k).toContain('`' + k + '`');
  });
});
