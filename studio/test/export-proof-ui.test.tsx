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
   then the formats in six groups with only the chosen one open (src/export/groups.ts, src/export/Proof.tsx).
   - "Read the whole book on screen" frames exactly what 1.0's buildStandaloneHtml() returns for the open book, built in
     the export session, in a frame with no script and no same-origin, on the dialog stack. Its states are said in
     words: preparing, nothing to show, the error.
   - "Turn the print pages" is 1.0's own Print Interior View (#btnOpenSpreads); closing it brings the writer back to the
     export screen (1.0's view closes the export screen as it opens: that is unchanged).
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
/** What the proof's frame holds: the blobs handed to URL.createObjectURL, by the address each was given. */
function blobs() {
  const made = new Map<string, Blob>();
  const revoked: string[] = [];
  let n = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    const u = 'blob:proof-' + ++n;
    made.set(u, b as Blob);
    return u;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void revoked.push(u));
  return { made, revoked };
}
const frame = () => document.querySelector<HTMLIFrameElement>('#modalProof iframe');
const state = () => document.querySelector<HTMLElement>('#modalProof .proof-state');

describe('the export screen: a proof first, then the formats in groups', { timeout: 120_000 }, () => {
  it('opens short: the proof offered above Store-ready, six closed groups under real buttons, Close below; nothing waits on the proof', async () => {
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
    // the keyboard's way through the open screen: the proof, Store-ready, the six headers that show, Close (a closed group's controls are not in it)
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

  it("\"Read the whole book on screen\" frames exactly 1.0's buildStandaloneHtml(), in a frame that runs no script, on the dialog stack", async () => {
    const { made, revoked } = blobs();
    await studioWith(LANTERN());
    await openExport();
    await click($('btnProofRead'));
    // said in words while it builds: never a blank frame
    expect(isOpen('modalProof')).toBe(true);
    expect($('proofH').textContent).toBe(t('proof.title'));
    expect(state()!.textContent).toBe(t('proof.preparing'));
    expect(state()!.getAttribute('role')).toBe('status');
    expect(frame()).toBeNull();
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(state()).toBeNull();
    const f = frame()!;
    // the frame: sandboxed, with the studio's own origin and nothing else allowed (the building session's call, 2026-11-24): no script, no form,
    // no pop-up, no navigation of the page around it. Named for a screen reader.
    expect(f.hasAttribute('sandbox')).toBe(true);
    expect(f.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(f.hasAttribute('srcdoc')).toBe(false);
    expect(f.getAttribute('title')).toBe(t('proof.frame'));
    // what it holds is 1.0's standalone page for the open book, to the character, as an HTML document
    const blob = made.get(f.getAttribute('src')!)!;
    expect(blob.type).toBe('text/html;charset=utf-8');
    const want = exportRun((cc) => cc.api.buildStandaloneHtml() as string)!;
    expect(want.length).toBeGreaterThan(5000);
    expect(want.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(await blob.text()).toBe(want);
    // what this view is, said in the dialog
    expect(document.querySelector('#modalProof .m-sub')!.textContent).toBe(t('proof.note'));
    // Tab stays inside: the dialog stack's list is the frame and Close; the stop before the frame (not in that list)
    // takes a Shift+Tab that leaves the frame backwards and hands it to Close
    const { focusablesIn } = await import('../src/shell/Dialog');
    expect(focusablesIn(document.querySelector('#modalProof .modal') as HTMLElement).map((e) => e.id || e.tagName)).toEqual(['IFRAME', 'btnProofClose']);
    const guard = document.querySelector<HTMLElement>('#modalProof .proof-guard')!;
    expect([guard.getAttribute('aria-hidden'), guard.tabIndex, guard.nextElementSibling]).toEqual(['true', 0, f]);
    await act(async () => void guard.focus());
    expect(document.activeElement).toBe($('btnProofClose'));
    // on the dialog stack: the export screen stays open under it; Escape closes only the proof; focus returns to its button
    expect(isOpen()).toBe(true);
    await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect($('modalProof')).toBeNull();
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe($('btnProofRead'));
    expect(revoked).toEqual([f.getAttribute('src')]);
    // opened again, it is built again from the book as it now stands
    await click($('btnProofRead'));
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(await made.get(frame()!.getAttribute('src')!)!.text()).toBe(want);
    await click(document.querySelector('#modalProof #btnProofClose'));
    expect($('modalProof')).toBeNull();
    expect(isOpen()).toBe(true);
  });

  it('a book with nothing in it says so in words, and no frame is shown', async () => {
    blobs();
    const doc = LANTERN();
    for (const s of doc.sections as Rec[]) s.included = false;
    await studioWith(doc);
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(state()!.textContent).toBe(t('proof.empty')));
    expect(frame()).toBeNull();
    expect(exportRun((cc) => (cc.getState().sections as Rec[]).filter((s) => cc.api.inBook(s)).length)).toBe(0);
  });

  it('when building the page throws, the error is shown in words, and no frame', async () => {
    blobs();
    await studioWith(LANTERN());
    await openExport();
    vi.spyOn(c.api, 'buildStandaloneHtml').mockImplementation(() => {
      throw new Error('the page fell over at section 7');
    });
    await click($('btnProofRead'));
    await waitFor(() => expect(state()!.textContent).toBe(t('proof.failed', { error: 'the page fell over at section 7' })));
    expect(state()!.getAttribute('role')).toBe('alert');
    expect(frame()).toBeNull();
  });

  /** A frame's <body> (jsdom leaves a frame it could not load with no <html> at all: made here). */
  function bodyOf(f: HTMLIFrameElement): HTMLElement {
    const doc = f.contentDocument!;
    if (!doc.body) {
      const html = doc.documentElement ?? doc.appendChild(doc.createElement('html'));
      html.appendChild(doc.createElement('body'));
    }
    return doc.body;
  }
  /** The proof open with the book "arrived" in its frame: jsdom loads no frame, so a small page with the book's kinds of
   *  link is written into the frame's document, then the frame's load is fired, as the browser fires it. */
  async function proofWithLinks() {
    const got = blobs();
    await studioWith(LANTERN());
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(frame()).not.toBeNull());
    const f = frame()!;
    const doc = f.contentDocument!;
    bodyOf(f).innerHTML =
      '<p id="top">One<a id="ref" href="#s9-fn1"><sup>1</sup></a> <a id="toc" href="#ch2">Chapter Two</a> <a id="hash" href="#">top</a></p>' +
      '<p><a id="out" class="ext-link" href="https://example.org/a"><em id="deep">a site</em></a> <a id="rel" href="chapter2.html">a file</a> <a id="mail" href="mailto:a@example.org">mail</a></p>' +
      '<p id="plain">Plain words.</p><p id="s9-fn1">A note <a id="backref" href="#top">back</a></p>';
    await act(async () => void fireEvent.load(f)); // the book arrives
    return { f, doc, ...got };
  }
  const off = () => document.querySelector('#modalProof .proof-off');

  it('a link inside the book is left to work; a link that leaves the book is stopped, the reader keeps their place, and the dialog says so', async () => {
    const { f, doc } = await proofWithLinks();
    expect(off()).toBeNull();
    // inside the book: a note's reference, the contents list, a note's way back, a bare "#": nothing is stopped
    for (const id of ['ref', 'toc', 'backref', 'hash']) {
      const ev = new (doc.defaultView as unknown as typeof globalThis).MouseEvent('click', { bubbles: true, cancelable: true });
      await act(async () => void doc.getElementById(id)!.dispatchEvent(ev));
      expect(ev.defaultPrevented, id).toBe(false);
    }
    expect(off()).toBeNull();
    // out of the book: an outside address (pressed on a word inside the link), a file beside it, a mail address;
    // by the left button and by the middle one
    for (const [id, type] of [['deep', 'click'], ['rel', 'click'], ['mail', 'click'], ['out', 'auxclick']] as const) {
      const ev = new (doc.defaultView as unknown as typeof globalThis).MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'auxclick' ? 1 : 0 });
      await act(async () => void doc.getElementById(id)!.dispatchEvent(ev));
      expect(ev.defaultPrevented, id).toBe(true);
      expect(off()!.textContent, id).toBe(t('proof.linkOff'));
      expect(off()!.getAttribute('role')).toBe('status');
    }
    // a press on plain words stops nothing
    const plain = new (doc.defaultView as unknown as typeof globalThis).MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => void doc.getElementById('plain')!.dispatchEvent(plain));
    expect(plain.defaultPrevented).toBe(false);
    // the reader keeps their place: the same frame, the same document, never framed again
    expect(frame()).toBe(f);
    expect(f.contentDocument).toBe(doc);
    expect(doc.getElementById('s9-fn1')).not.toBeNull();
    expect(isOpen('modalProof')).toBe(true);
  });

  it('Escape with the focus inside the frame closes the proof, and only the proof; focus returns to its button', async () => {
    const { f, doc, revoked } = await proofWithLinks();
    // another key pressed inside the frame closes nothing
    await act(async () => void fireEvent.keyDown(doc.getElementById('plain')!, { key: 'a' }));
    await act(async () => void fireEvent.keyDown(doc.getElementById('plain')!, { key: 'Enter' }));
    expect(isOpen('modalProof')).toBe(true);
    // the reader clicked into the book: the page's focused element is the frame, and the key is pressed in the frame's
    // document, which the page's own key listener (the dialog stack's) never hears
    f.focus();
    expect(document.activeElement).toBe(f);
    const esc = new (doc.defaultView as unknown as typeof globalThis).KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => void doc.getElementById('plain')!.dispatchEvent(esc));
    expect($('modalProof')).toBeNull();
    expect(esc.defaultPrevented).toBe(true);
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe($('btnProofRead'));
    expect(revoked).toEqual([f.getAttribute('src')]);
  });

  it('if the frame still leaves the book, it is never left blank: the book is framed again, and the dialog says why', async () => {
    const { f: first, made } = await proofWithLinks();
    const url = first.getAttribute('src')!;
    expect(frame()).toBe(first);
    expect(off()).toBeNull();
    await act(async () => void fireEvent.load(first)); // the frame loaded something else (nothing here stopped it)
    const again = frame()!;
    expect(again).not.toBe(first);
    expect(again.getAttribute('src')).toBe(url);
    expect(again.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(made.size).toBe(1);
    expect(off()!.textContent).toBe(t('proof.linkBack'));
    // the book framed again is listened to as the first was: a link out of it is stopped there too
    bodyOf(again).innerHTML = '<a id="out2" href="https://example.org/b">out</a>';
    await act(async () => void fireEvent.load(again));
    const ev = new (again.contentDocument!.defaultView as unknown as typeof globalThis).MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => void again.contentDocument!.getElementById('out2')!.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    expect(off()!.textContent).toBe(t('proof.linkOff'));
  });

  it("\"Turn the print pages\" is 1.0's Print Interior View; closing it brings the writer back to the export screen", async () => {
    await studioWith(LANTERN());
    await openExport();
    await click(head('files'));
    await click($('btnProofPrint'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    // 1.0's openPrintInteriorView closes the export screen as the view opens (unchanged)
    expect(isOpen()).toBe(false);
    expect($('pivCounter').textContent).toMatch(/^Spread 1 of \d+ · Page 1$/);
    const topFocus = vi.spyOn($('btnExport'), 'focus');
    await click($('btnClosePrintView'));
    expect(isOpen('modalPrintView')).toBe(false);
    await waitFor(() => expect(isOpen()).toBe(true));
    await tick();
    expect(openIds()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe($('btnProofPrint')));
    // the top bar's Export held the focus as the screen opened again, so the screen's close returns it there: Escape
    // closes the export screen and the dialog stack focuses the top bar's Export a second time. (Where focus then
    // RESTS is not asserted here: jsdom lays nothing out, so React's own after-commit restore can focus a control inside
    // the closed, hidden modal, which a browser cannot.)
    expect(topFocus).toHaveBeenCalledTimes(1);
    await act(async () => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(isOpen()).toBe(false);
    expect(topFocus).toHaveBeenCalledTimes(2);
    // 1.0's own button for the view (in the Print group) is as it was: closing the view leaves the studio, not the export screen
    await openExport();
    await click(head('print'));
    await click($('btnOpenSpreads'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    await click($('btnClosePrintView'));
    await tick();
    expect(isOpen('modalPrintView')).toBe(false);
    expect(isOpen()).toBe(false);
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
    await click($('btnProofPrint'));
    await waitFor(() => expect(isOpen('modalPrintView')).toBe(true));
    expect(spreadNow()).toBe(1);
    expect(spreadsAll()).toBeGreaterThanOrEqual(4);
    // the focus is on the spreads (not on the first button, where Space would press Full screen or Close)
    expect(document.activeElement).toBe($('pivStage'));
    expect($('pivLive').textContent).toBe('');
    expect([$('pivLive').getAttribute('aria-live'), $('pivLive').getAttribute('aria-atomic')]).toEqual(['polite', 'true']);
  }

  it('Turn the print pages: → PageDown Space go on a spread, ← PageUp Shift+Space go back, Home and End the first and last; each said politely, none scrolls the page', async () => {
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

  it('Turn the print pages: nothing turns while a field has the focus, with Ctrl/Alt held, with a dialog above, or once the view is closed; Space presses a focused button once', async () => {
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
    await waitFor(() => expect(isOpen()).toBe(true));
    const before = $('pivCounter').textContent;
    expect(await press('ArrowRight', {}, document.body)).toBe(false);
    expect($('pivCounter').textContent).toBe(before);
  });

  it('Turn the print pages: ten fast turns (a held key, its repeats) turn ten spreads at once and are said once, the settled spread', async () => {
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

  it('Turn the print pages: a pointer click on Previous or Next gives the focus back to the spreads (Shift+Space then goes back); a keyboard press keeps it on the button', async () => {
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

  it('Turn the print pages: the focus as the view opens is on the spreads without a ring (that focus is the view\'s, not the writer\'s); the stylesheet takes the ring off only then', async () => {
    await printViewOf(LANTERN());
    expect($('pivStage').classList.contains('piv-autofocus')).toBe(true);
    const css = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n') + readFileSync(path.join(import.meta.dirname, '..', '..', 'client', 'index.html'), 'utf8');
    expect(css).toContain('.piv-stage.piv-autofocus:focus-visible { outline: none; }');
  });

  it('Turn the print pages: when the pages are bigger than the stage (Actual size), the keys are the browser\'s own scrolling; when they fit, they turn', async () => {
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

  it('Turn the print pages in a right-to-left book: the keys follow the DRAWN direction (the view draws its spreads left to right), so → goes on and ← goes back, as in every book', async () => {
    const doc = LANTERN();
    (doc.meta as Rec).language = 'ar';
    await printViewOf(doc);
    // what the reader sees: the spread is drawn left to right in this book too (only an across spread is mirrored),
    // the lower page on the left (pivSpreadPages: left is the even page, right the odd one after it)
    expect($('pivSpread').getAttribute('dir')).toBe('ltr');
    expect(exportRun((cc) => String(cc.getState().meta.language))).toBe('ar');
    const N = spreadsAll();
    await press('ArrowRight', {}, document.body);
    const drawn = Array.from($('pivSpread').querySelectorAll<HTMLElement>(':scope > .piv-page')).map((p) => Number(p.getAttribute('data-page')));
    expect(drawn.length).toBe(2);
    expect(drawn[0]! < drawn[1]!, 'the next page is drawn to the right').toBe(true);
    await press('Home', {}, document.body);
    for (const [key, want] of [['ArrowRight', 2], ['ArrowRight', 3], ['ArrowLeft', 2], ['PageDown', 3], ['PageUp', 2], ['End', N], ['ArrowRight', N], ['Home', 1], ['ArrowLeft', 1]] as const) {
      expect(await press(key, {}, document.body), key).toBe(true);
      expect(spreadNow(), key).toBe(want);
    }
    await settle();
    expect($('pivLive').textContent).toBe(await liveWanted());
    expect(await press(' ', {}, document.body)).toBe(true);
    expect(spreadNow()).toBe(2);
  });

  /* ---- the keys (2026-11-28): "Read the whole book on screen", in the frame ---- */
  /** The proof with a small book in its frame (jsdom lays nothing out, so the frame's scroll box and its headings'
   *  places are given here: a frame `h` tall over a page `total` tall, each heading at its offset in the page). */
  async function proofReading(o: { dir?: 'rtl'; lang?: string; h?: number; total?: number } = {}) {
    blobs();
    await studioWith(LANTERN());
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(frame()).not.toBeNull());
    const f = frame()!;
    const doc = f.contentDocument!;
    const body = bodyOf(f);
    if (o.dir) doc.documentElement.setAttribute('dir', o.dir);
    doc.documentElement.setAttribute('lang', o.lang ?? 'en');
    body.style.lineHeight = '30px';
    body.innerHTML =
      '<section class="book-section"><div class="cover-page"><p>The cover</p></div></section>' +
      '<section class="book-section"><header class="chapter-opening"><p class="chapter-number">Chapter 1</p><h1 class="chapter-title">The   Harbour</h1></header><p id="words">Words <a id="lnk" href="#ch2">on</a>.</p><input id="field"/></section>' +
      '<section class="book-section"><div class="part-divider"><h1 class="part-title">Part Two</h1></div></section>' +
      '<section class="book-section"><header class="chapter-opening"><h1 class="chapter-title">Last Light</h1></header><h2>Not a section heading</h2></section>';
    const h = o.h ?? 600, total = o.total ?? 6000;
    const offsets = [700, 3000, 5800];
    const el = (doc.scrollingElement ?? doc.documentElement) as HTMLElement;
    let top = 0;
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => h });
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => total });
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => void (top = v) });
    Array.from(doc.querySelectorAll('h1')).forEach((hd, i) => {
      hd.getBoundingClientRect = () => ({ x: 0, y: offsets[i]! - top, top: offsets[i]! - top, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
    });
    await act(async () => void fireEvent.load(f)); // the book arrives
    const scroll = async (to: number) => {
      top = to;
      await act(async () => void doc.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).Event('scroll')));
      await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    };
    const key = async (k: string, opts: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean } = {}, at: Element = body) => {
      const ev = new (doc.defaultView as unknown as typeof globalThis).KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts });
      await act(async () => void at.dispatchEvent(ev));
      await act(() => new Promise<void>((r) => setTimeout(r, 30)));
      return ev.defaultPrevented;
    };
    return { f, doc, el, top: () => top, scroll, key };
  }
  const bar = () => document.querySelector<HTMLElement>('#modalProof .proof-bar');
  const chapter = () => document.querySelector<HTMLElement>('#modalProof .proof-chapter');

  it('Read the whole book on screen: the book has the focus at once; a screen less two lines by PageDown, Space and →, back by PageUp, Shift+Space and ←; Home and End', async () => {
    const { f, top, key } = await proofReading();
    expect(document.activeElement).toBe(f);
    // a screen is the frame's 600px less two of the book's 30px lines: the line the reader was on stays in sight
    for (const [k, o, want] of [
      ['PageDown', {}, 540], [' ', {}, 1080], ['ArrowRight', {}, 1620], [' ', { shiftKey: true }, 1080], ['PageUp', {}, 540], ['ArrowLeft', {}, 0],
      ['PageUp', {}, 0], ['ArrowLeft', {}, 0], // at the top: nowhere further
      ['End', {}, 5400], ['PageDown', {}, 5400], [' ', {}, 5400], ['Home', {}, 0],
    ] as const) {
      expect(await key(k, o), `${k} ${JSON.stringify(o)}`).toBe(true);
      expect(top(), `${k} ${JSON.stringify(o)}`).toBe(want);
    }
    // the line keys are the browser's own (measured in Chromium: 40px a press), so they are left to it, as other keys are
    for (const k of ['ArrowDown', 'ArrowUp', 'a', 'Enter', 'Tab']) expect(await key(k), k).toBe(false);
    expect(top()).toBe(0);
    // Space on a link in the book reads on, as on the page itself
    expect(await key(' ', {}, f.contentDocument!.getElementById('lnk')!)).toBe(true);
    expect(top()).toBe(540);
    // Escape still closes the proof
    expect(await key('Escape')).toBe(true);
    expect($('modalProof')).toBeNull();
  });

  it('Read the whole book on screen: nothing moves while a field in the book has the focus, or with Ctrl, Alt or Meta held', async () => {
    const { doc, top, key } = await proofReading();
    const field = doc.getElementById('field')!;
    for (const k of ['PageDown', ' ', 'ArrowRight', 'End']) expect(await key(k, {}, field), k).toBe(false);
    const ed = doc.createElement('div');
    ed.contentEditable = 'true';
    // (jsdom does not compute isContentEditable: the browser's answer for this element is given)
    Object.defineProperty(ed, 'isContentEditable', { value: true });
    doc.body.appendChild(ed);
    expect(await key('PageDown', {}, ed)).toBe(false);
    for (const o of [{ ctrlKey: true }, { altKey: true }]) {
      for (const k of ['End', 'ArrowRight', 'ArrowLeft', 'PageDown']) expect(await key(k, o), `${k} ${JSON.stringify(o)}`).toBe(false);
    }
    expect(await key('ArrowRight', { shiftKey: true })).toBe(false);
    expect(top()).toBe(0);
  });

  it('Read the whole book on screen, a right-to-left book: the frame really is laid out right to left (its page says dir="rtl" and sets its text flush right)', async () => {
    const { made } = blobs();
    const doc = LANTERN();
    (doc.meta as Rec).language = 'ar';
    await studioWith(doc);
    await openExport();
    await click($('btnProofRead'));
    await waitFor(() => expect(frame()).not.toBeNull());
    const html = await made.get(frame()!.getAttribute('src')!)!.text();
    expect(html).toMatch(/^<!DOCTYPE html>\n<html lang="ar" dir="rtl">/);
    // buildBookCss's right-to-left rules (BEUK:scriptfonts): what a left-to-right book sets flush left is set flush right
    expect(html).toContain('body { text-align: right; }');
    // ...so the frame's ← and → follow that page and the bar under it (next test): ← is where its lines and its bar run
  });

  it('Read the whole book on screen, a right-to-left book: ← reads on and → goes back, as its lines and the bar run; PageDown, PageUp, Home and End are not mirrored; the bar runs right to left', async () => {
    const { top, key } = await proofReading({ dir: 'rtl', lang: 'ar' });
    for (const [k, want] of [['ArrowLeft', 540], ['ArrowLeft', 1080], ['ArrowRight', 540], ['PageDown', 1080], ['PageUp', 540], ['End', 5400], ['ArrowLeft', 5400], ['Home', 0], ['ArrowRight', 0]] as const) {
      expect(await key(k), k).toBe(true);
      expect(top(), k).toBe(want);
    }
    expect(document.querySelector('#modalProof .proof-where')!.getAttribute('dir')).toBe('rtl');
    // the fill is sized by the logical inline-size (no physical width, left or right), so in this right-to-left row it
    // starts at the row's start, the right edge, and grows leftward: at the bottom it is the whole way
    const fill = document.querySelector<HTMLElement>('#modalProof .proof-bar-fill')!;
    expect(fill.getAttribute('style')).toMatch(/^inline-size: \d+(\.\d+)?%;?$/);
    await key('End');
    expect(fill.style.inlineSize).toBe('100%');
    expect(fill.closest('[dir]')!.getAttribute('dir')).toBe('rtl');
    expect(chapter()!.getAttribute('lang')).toBe('ar');
  });

  it('Read the whole book on screen: a thin bar says how far through the book, and the heading being read stands beside it', async () => {
    const { scroll, key } = await proofReading();
    const b = bar()!;
    expect(b.getAttribute('role')).toBe('progressbar');
    expect(b.getAttribute('aria-label')).toBe(t('proof.progress'));
    expect([b.getAttribute('aria-valuemin'), b.getAttribute('aria-valuemax'), b.getAttribute('aria-valuenow')]).toEqual(['0', '100', '0']);
    const fill = () => (bar()!.querySelector('.proof-bar-fill') as HTMLElement).style.inlineSize;
    expect(fill()).toBe('0%');
    // on the cover: no heading has been reached yet
    expect(chapter()!.textContent).toBe('');
    expect(document.querySelector('#modalProof .proof-where')!.getAttribute('dir')).toBe('ltr');
    // a key: 540 of 5400 is a tenth of the way; the first chapter's heading is above the frame's top third
    await key('PageDown');
    expect(bar()!.getAttribute('aria-valuenow')).toBe('10');
    expect(fill()).toBe('10%');
    expect(chapter()!.textContent).toBe('The Harbour');
    // the reader scrolls (the wheel, a drag): measured on the next frame
    await scroll(2900);
    expect(chapter()!.textContent).toBe('Part Two');
    expect(bar()!.getAttribute('aria-valuenow')).toBe('54');
    expect(fill()).toBe('53.7%');
    await scroll(2700); // Part Two's heading is 300px down: below the top third, still the first chapter
    expect(chapter()!.textContent).toBe('The Harbour');
    // at the very bottom, the last heading in sight (here 400px down a 600px frame), and the whole way
    await key('End');
    expect(chapter()!.textContent).toBe('Last Light');
    expect(bar()!.getAttribute('aria-valuenow')).toBe('100');
    expect(fill()).toBe('100%');
    await key('Home');
    expect(chapter()!.textContent).toBe('');
    expect(bar()!.getAttribute('aria-valuenow')).toBe('0');
    // a heading inside a chapter (h2) is not a section's: never shown
    await scroll(5300);
    expect(chapter()!.textContent).toBe('Part Two');
  });

  it('Read the whole book on screen: when the book grows after it arrived (a late typeface, a picture), the bar and the heading are measured again, without a scroll', async () => {
    // jsdom has no ResizeObserver: a stand-in that records what is watched and lets the test say "it changed size"
    // (Chromium, measured: the page's own ResizeObserver on the frame's <body> fires when the frame's content grows)
    const watched: { cb: ResizeObserverCallback; els: Element[] }[] = [];
    const had = (globalThis as Rec).ResizeObserver;
    (globalThis as Rec).ResizeObserver = class {
      private rec: { cb: ResizeObserverCallback; els: Element[] };
      constructor(cb: ResizeObserverCallback) {
        this.rec = { cb, els: [] };
        watched.push(this.rec);
      }
      observe(el: Element) {
        this.rec.els.push(el);
      }
      unobserve() {}
      disconnect() {
        this.rec.els = [];
      }
    };
    try {
      let total = 6000;
      const { doc, el, key } = await proofReading();
      Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => total });
      const body = doc.body;
      const mine = watched.find((w) => w.els.includes(body));
      expect(mine, "the frame's body is watched").toBeTruthy();
      await key('PageDown'); // 540 of 5400
      expect(bar()!.getAttribute('aria-valuenow')).toBe('10');
      // the book grows to 11400 tall (5400 → 10800 to scroll): the same place is now 5% of the way
      total = 11400;
      await act(async () => void mine!.cb([], {} as ResizeObserver));
      await act(() => new Promise<void>((r) => setTimeout(r, 30)));
      expect(bar()!.getAttribute('aria-valuenow')).toBe('5');
      expect((bar()!.querySelector('.proof-bar-fill') as HTMLElement).style.inlineSize).toBe('5%');
    } finally {
      (globalThis as Rec).ResizeObserver = had;
    }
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
    'proof.h', 'proof.sub', 'proof.read', 'proof.print', 'proof.title', 'proof.note', 'proof.preparing', 'proof.empty', 'proof.failed', 'proof.frame', 'proof.linkOff', 'proof.linkBack',
    // the keys (2026-11-28, BEUK:proofkeys): the bar's name; the interior view's two live lines are piv.* (below)
    'proof.progress',
  ];
  const PIV_KEYS = ['piv.livePages', 'piv.livePage'];
  const PACKS = path.join(import.meta.dirname, '..', 'src', 'generated', 'packs');
  const pack = (code: string): Record<string, string> => JSON.parse(readFileSync(path.join(PACKS, `${code}.json`), 'utf8'));
  const holes = (s: string): string[] => [...s.matchAll(/\{[A-Za-z]+\}/g)].map((m) => m[0]).sort();
  it('there are 25, all in the English pack, and nothing else is under expg. or proof.; the interior view adds 2 (piv.live*)', () => {
    expect(KEYS.length).toBe(25);
    expect(Object.keys(en).filter((k) => k.startsWith('expg.') || k.startsWith('proof.')).sort()).toEqual([...KEYS].sort());
    expect(Object.keys(en).filter((k) => k.startsWith('piv.live')).sort()).toEqual([...PIV_KEYS].sort());
    const e = en as Record<string, string>;
    expect([e['piv.livePages'], e['piv.livePage'], e['proof.progress']]).toEqual(['Pages {a}–{b} of {n}', 'Page {a} of {n}', 'How far through the book']);
  });
  it("the proof's words say what its links do: inside the book they work, out of it they are off; only the fallback speaks of the first page", () => {
    const e = en as Record<string, string>;
    expect(e['proof.note']).toMatch(/Links inside the book work/);
    expect(e['proof.note']).toMatch(/links that leave (it|the book) are off/);
    expect(e['proof.note']).not.toMatch(/switched off in this view/);
    expect(e['proof.linkOff']).not.toMatch(/first page/);
    expect(e['proof.linkOff']).toMatch(/where you were/);
    expect(e['proof.linkBack']).toMatch(/first page/);
  });
  it('every interface language has every key, as text of its own, with the English placeholders', () => {
    const e = pack('en');
    // the same letters as English in some languages (the word is the same there)
    const SAME: Record<string, string[]> = { it: ['expg.ebook'], pl: ['expg.ebook'] };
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
