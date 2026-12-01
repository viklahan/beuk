import 'fake-indexeddb/auto';
import { createRequire } from 'node:module';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import ar from '../src/generated/packs/ar.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { cloudFacts, loadClosure, setClosureLang, setClosureT } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { loadPack } from '../src/i18n/strings';
import { translate, type Pack, type PluralForms, type Tables } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset, exportRun } from '../src/export/state';
import { importPending } from '../src/import/import';
import { loadCloud } from '../src/cloud/cloud';
import { fixtures } from './fixtures';
import { textCorpus } from './import-fixture';
import { installCanvas } from './print-fixture';

/* BEUK:reportcopy (V, 2026-12-01: "Need to allow user to copy or download the full export/import reports").
   Every report Beuk shows a writer about an import or an export has "Copy report" and "Download report", in the 2.0
   studio (which runs 1.0's own report code, lifted from client/index.html). For each report:
   - Copy and Download give the same text, and the file is named <book>-<report>-<YYYY-MM-DD>.txt;
   - the text opens with its header (the report, the book, the file, the store or preset, when, the Beuk build);
   - every line the report shows is in the text, in the order the report shows it. "A line the report shows" is read off
     the rendered DOM here (every text node that is not inside one of the report's controls: a button that is an action,
     a fold's "Show all", an icon, something hidden), never a hand-written list. */

type Rec = Record<string, unknown>;
const tr = (pack: Rec, lang: string) => (k: string, p?: Rec) => translate({ packs: { [lang]: pack as Pack }, pluralForms: meta.pluralForms as PluralForms } as unknown as Tables, lang, k, p); // a one-language table: the computed key is not known to be `en`
const t = tr(en, 'en');
const tAr = tr(ar, 'ar');

beforeAll(async () => {
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  (globalThis as unknown as { JSZip: unknown }).JSZip = createRequire(import.meta.url)('../../client/assets/vendor/jszip.min.js');
  installCanvas();
  HTMLCanvasElement.prototype.getContext = function () {
    const target: Rec = {
      measureText: (s: string) => ({ width: String(s).length * 10 }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      createRadialGradient: () => ({ addColorStop: () => undefined }),
      createPattern: () => ({}),
      canvas: null,
    };
    return new Proxy(target, { get: (o, k) => (k in o ? o[k as string] : () => undefined), set: (o, k, v) => ((o[k as string] = v), true) }) as never;
  } as never;
  (globalThis as unknown as { Path2D: unknown }).Path2D = class {};
  (window as unknown as { lucide: unknown }).lucide = { icons: {} };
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
  setClosureT(t);
  setClosureLang('en');
  localStorage.clear();
  desk.ydoc = null;
  desk.active = null;
  exportRun((cc) => {
    (cc.api.storeUi as Rec).server = null;
    (cc.api.storeUi as Rec).mode = 'print';
  });
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
const titleOf = (doc: Rec) => String((doc.meta as Rec).title);
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const isOpen = (id: string) => !!$(id) && $(id).classList.contains('open');
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
async function studioWith(doc: Rec, lang = 'en') {
  await importToDevice(doc);
  render(
    <LocaleProvider initial={lang}>
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnExport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(desk.ydoc).not.toBeNull());
}
async function openExport() {
  await click($('btnExport'));
  await waitFor(() => expect(isOpen('modalExport')).toBe(true));
}
async function openStore() {
  await openExport();
  await click($('btnStoreReady'));
  await waitFor(() => expect(isOpen('modalStore')).toBe(true));
  // the Print / eBook switch is the page's, kept from an earlier test: every test starts on Print
  if ($('storeModePrint').getAttribute('aria-pressed') !== 'true') await click($('storeModePrint'));
  await waitFor(() => expect($('modalStore').classList.contains('st-ebook')).toBe(false));
}

/** The day as the writer's clock reads it (the file name's date) */
const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
const slugOf = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'book';

/** What "Copy report" put on the clipboard and what "Download report" saved (its text and its name). */
async function both(copyBtn: Element, saveBtn: Element): Promise<{ copied: string; saved: string; name: string; type: string }> {
  let copied = '';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => void (copied = s) } });
  await click(copyBtn);
  await act(() => tick(5));
  let last: Blob | null = null;
  const got: { blob: Blob; name: string }[] = [];
  const sp = [
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((last = b as Blob), 'blob:x')),
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined),
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (last) got.push({ blob: last, name: this.download });
    }),
  ];
  await click(saveBtn);
  await act(() => tick(5));
  sp.forEach((s) => s.mockRestore());
  expect(got.length, 'one file').toBe(1);
  const saved = await got[0]!.blob.text();
  // RC_SAMPLES=<dir>: keep each report's text as a file there (the PR's samples); off, nothing is written
  if (process.env.RC_SAMPLES) {
    let to = path.join(process.env.RC_SAMPLES, got[0]!.name);
    for (let n = 2; existsSync(to); n++) to = path.join(process.env.RC_SAMPLES, n + '-' + got[0]!.name);
    writeFileSync(to, saved);
  }
  return { copied, saved, name: got[0]!.name, type: got[0]!.blob.type };
}

/** A control of the report, not a line of it: a button that is an action (the import card's chapters and pages, and a
 *  reason in the count's table, are buttons that are also the report's words), a fold's "Show all", an icon, the
 *  report's own two buttons, anything hidden. */
const control = (el: Element): boolean => {
  if (el.tagName === 'BUTTON') return !(el.matches('.ir-page, .ir-row') || (el.matches('.ir-seelist') && !!el.closest('.ir-twhy')));
  return el.matches('svg, [aria-hidden="true"], [hidden], .ir-fold > summary, .rpt-actions') || (el as HTMLElement).style?.display === 'none';
};
/** Every line of words the report shows under `root`, from the rendered DOM, in document order. */
function shownLines(root: Element, skip: (el: Element) => boolean = () => false): string[] {
  const out: string[] = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    let off = false;
    for (let p = n.parentElement; p && p !== root.parentElement; p = p.parentElement) if (control(p) || skip(p)) { off = true; break; }
    if (off) continue;
    for (const part of (n.nodeValue || '').split('\n')) {
      const s = part.replace(/\s+/g, ' ').trim();
      if (s) out.push(s);
    }
  }
  return out;
}
/** Each shown line is in the text, in the order shown (searched on from where the last one was found). */
function inOrder(text: string, lines: string[]): void {
  const flat = text.replace(/[ \t]+/g, ' ');
  let at = 0;
  for (const l of lines) {
    const i = flat.indexOf(l, at);
    expect(i, `"${l}" is in the text after position ${at}`).toBeGreaterThanOrEqual(0);
    at = i;
  }
}
const header = (text: string) => text.split('\n').slice(0, text.split('\n').indexOf(''));

describe('Copy report and Download report give the same full text (BEUK:reportcopy)', { timeout: 180_000 }, () => {
  it('Store-ready? Print: the header, every line of the report in order, the statuses in words; the same text both ways', async () => {
    const doc = LANTERN();
    await studioWith(doc);
    await openStore();
    expect($('btnStoreCopy').textContent).toBe(t('rpt.copy'));
    expect($('btnStoreText').textContent).toBe(t('rpt.download'));
    expect($('btnStoreDownload').textContent, "the print report's web page keeps its own button, named apart").toBe(t('rpt.downloadPage'));
    const r = await both($('btnStoreCopy'), $('btnStoreText'));
    expect(r.copied).toBe(r.saved);
    expect(r.type).toBe('text/plain;charset=utf-8');
    expect(r.name).toBe(slugOf(titleOf(doc)) + '-store-ready-print-' + today() + '.txt');
    expect(toasts()).toContain(t('rpt.copied'));
    const head = header(r.copied);
    expect(head[0]).toBe(t('rpt.n.storePrint'));
    expect(head).toContain(t('rpt.h.book') + ': ' + titleOf(doc));
    expect(head).toContain(t('rpt.h.file') + ': ' + t('rpt.noFile'));
    expect(head.some((l) => l.startsWith(t('rpt.h.store') + ': Amazon KDP · '))).toBe(true);
    expect(head.some((l) => /^Date and time: \d{4}-\d\d-\d\d \d\d:\d\d \(UTC[+-]\d\d:\d\d\)$/.test(l))).toBe(true);
    expect(head).toContain(t('rpt.h.build') + ': ' + t('rpt.buildUnknown')); // jsdom has no built studio script to name
    inOrder(r.copied, shownLines($('storeReport')));
    // every row's status is its word
    for (const li of Array.from(document.querySelectorAll('#storeReport .st-row'))) expect(r.copied).toContain(t('store.st.' + (li as HTMLElement).dataset.stStatus));
  });

  it("Store-ready? eBook (the KDP card): every line, the passed ones behind their fold too, the store's quoted words in quotation marks with their sources' addresses", async () => {
    const doc = LANTERN();
    await studioWith(doc);
    await openStore();
    await click($('storeModeEbook'));
    await waitFor(() => expect(document.querySelector('#storeReport [data-ebook-store="kdp"]')).not.toBeNull(), { timeout: 30_000 });
    const r = await both($('btnStoreCopy'), $('btnStoreText'));
    expect(r.copied).toBe(r.saved);
    expect(r.name).toBe(slugOf(titleOf(doc)) + '-store-ready-ebook-' + today() + '.txt');
    const head = header(r.copied);
    expect(head[0]).toBe(t('rpt.n.storeEbook'));
    const audits = exportRun((cc) => (cc.api.storeUi as Rec).lastEbook as { file: string; rules: { name: string } }[])!;
    expect(head).toContain(t('rpt.h.store') + ': ' + audits.map((a) => a.rules.name).join(', '));
    expect(head).toContain(t('rpt.h.file') + ': ' + [...new Set(audits.map((a) => a.file))].join(', '));
    const box = $('storeReport');
    expect(box.querySelector('details.st-passed')!.hasAttribute('open'), 'the passed lines are folded on screen').toBe(false);
    inOrder(r.copied, shownLines(box));
    const quotes = Array.from(box.querySelectorAll('.st-quotes q'));
    expect(quotes.length).toBeGreaterThan(0);
    for (const q of quotes) expect(r.copied).toContain('“' + (q.textContent || '').replace(/\s+/g, ' ').trim() + '”');
    for (const a of Array.from(box.querySelectorAll<HTMLAnchorElement>('.st-quotes a.st-src'))) expect(r.copied).toContain((a.textContent || '').trim() + ' <' + new URL(a.getAttribute('href')!).href + '>');
  });

  it('the export screen: Structural validation, Accessibility and the print preflight — each has the two buttons under its answer, with the same text both ways', async () => {
    const doc = LANTERN();
    await studioWith(doc);
    await openExport();
    const runs: [string, string, string, string][] = [
      ['btnValidate', 'validateResults', 'structural-validation', 'rpt.n.validate'],
      ['btnA11y', 'a11yResults', 'accessibility', 'rpt.n.a11y'],
      ['btnPreflight', 'preflightResults', 'print-preflight', 'rpt.n.preflight'],
    ];
    for (const [btn, boxId, key, name] of runs) {
      await click($(btn));
      const box = $(boxId);
      await waitFor(() => expect(box.querySelector('.rpt-actions')).not.toBeNull());
      const copy = box.querySelector('.rpt-actions [data-rpt="copy"]')!, save = box.querySelector('.rpt-actions [data-rpt="save"]')!;
      expect([copy.textContent, save.textContent]).toEqual([t('rpt.copy'), t('rpt.download')]);
      const r = await both(copy, save);
      expect(r.copied, key).toBe(r.saved);
      expect(r.name).toBe(slugOf(titleOf(doc)) + '-' + key + '-' + today() + '.txt');
      expect(header(r.copied)[0]).toBe(t(name));
      inOrder(r.copied, shownLines(box));
      if (key === 'structural-validation') {
        // a line's level is its icon on screen: in the text it is its word
        const levels = Array.from(box.querySelectorAll('.val-list li')).map((li) => (li.className.match(/v-(error|warning|pass)/) || [])[1]);
        const word = { error: t('store.st.fail'), warning: t('store.st.warn'), pass: t('store.st.pass') } as Record<string, string>;
        const listed = r.copied.split('\n').filter((l) => /^- /.test(l));
        expect(listed.length).toBe(levels.length);
        listed.forEach((l, i) => expect(l.startsWith('- ' + word[levels[i]!]! + ': '), l).toBe(true));
      }
    }
  });

  it('the import report: the card and the full account (every fold), in order, the same text both ways; nothing of the manuscript the report does not show', async () => {
    const doc = LANTERN();
    await studioWith(doc);
    const f = textCorpus().find((x) => x.name === 'plain-manuscript.txt')!;
    const input = $('fileInput') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([f.text], f.name, { type: f.type })] });
    await act(async () => void fireEvent.change(input));
    await waitFor(() => expect(document.body.textContent).toContain(t('import.replaceTitle')));
    await click(Array.from(document.querySelectorAll('button')).find((x) => x.textContent === t('import.replaceYes'))!);
    for (let i = 0; i < 6; i++) await act(() => tick(5));
    const p = importPending();
    if (p) await act(() => p);
    await waitFor(() => expect(isOpen('modalImportReport')).toBe(true), { timeout: 20_000 });
    expect([$('btnIrCopy').textContent, $('btnIrSave').textContent]).toEqual([t('rpt.copy'), t('rpt.download')]);
    // from the card
    const onCard = await both($('btnIrCopy'), $('btnIrSave'));
    expect(onCard.copied).toBe(onCard.saved);
    // from the full account, every fold open: the same report
    await click($('btnIrEvery'));
    for (const d of Array.from(document.querySelectorAll<HTMLDetailsElement>('#irBody details'))) d.open = true;
    const r = await both($('btnIrCopy'), $('btnIrSave'));
    expect(r.copied).toBe(r.saved);
    expect(r.copied.replace(/^Date and time: .*$/m, '')).toBe(onCard.copied.replace(/^Date and time: .*$/m, ''));
    const head = header(r.copied);
    expect(head[0]).toBe(t('rpt.n.import'));
    expect(head).toContain(t('rpt.h.fileImported') + ': ' + f.name);
    // the book is the one the import made; the date is the report's own (the import's)
    expect(r.name).toMatch(/^[\p{L}\p{M}\p{N}-]+-import-report-\d{4}-\d\d-\d\d\.txt$/u);
    expect(r.name.endsWith('-import-report-' + today() + '.txt')).toBe(true);
    // the card's lines (it shows four chapters; the text has them all), then the full account's
    inOrder(r.copied, shownLines(document.querySelector('#irBody .ir-card')!));
    inOrder(r.copied, [($('irSub').textContent || '').replace(/\s+/g, ' ').trim(), ...shownLines(document.querySelector('#irBody .ir-list')!)]);
    // nothing of the manuscript goes in that the report does not show
    const shown = ($('modalImportReport').textContent || '').replace(/\s+/g, ' ');
    for (const para of f.text.split(/\n\n+/).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length > 12))
      if (!shown.includes(para)) expect(r.copied, para).not.toContain(para);
  });

  it('a refused clipboard: the writer is told so, and the focus goes to Download report', async () => {
    await studioWith(LANTERN());
    await openStore();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('NotAllowedError')) } });
    const exec = vi.fn(() => false);
    (document as unknown as { execCommand: unknown }).execCommand = exec;
    await click($('btnStoreCopy'));
    await act(() => tick(10));
    expect(exec).toHaveBeenCalledWith('copy');
    expect(toasts().some((x) => x.includes(t('rpt.copyRefused')))).toBe(true);
    expect(toasts()).not.toContain(t('rpt.copied'));
    expect(document.activeElement).toBe($('btnStoreText'));
    delete (document as unknown as { execCommand?: unknown }).execCommand;
  });

  it('Arabic: the header in Arabic, the words in their logical order, no direction marks added', async () => {
    await loadPack('ar'); // the provider starts in a language only once its pack is loaded
    setClosureT(tAr);
    setClosureLang('ar');
    const doc = LANTERN();
    await studioWith(doc, 'ar');
    await openStore();
    expect($('btnStoreCopy').textContent).toBe(tAr('rpt.copy'));
    const r = await both($('btnStoreCopy'), $('btnStoreText'));
    expect(r.copied).toBe(r.saved);
    const head = header(r.copied);
    expect(head[0]).toBe(tAr('rpt.n.storePrint'));
    expect(head[1]).toBe(tAr('rpt.h.book') + ': ' + titleOf(doc));
    expect(r.copied).not.toMatch(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/);
    inOrder(r.copied, shownLines($('storeReport')));
  });

  it("bulk import's summary: every book added, skipped or left out, and why", async () => {
    const c = await loadClosure();
    const box = document.createElement('div');
    box.id = 'bulkSummary';
    document.body.appendChild(box);
    (c.api as unknown as { renderBulkSummary: (s: Rec) => void }).renderBulkSummary({ added: [{ title: 'Salt and Lanterns' }, { title: 'كتاب الملح' }], skipped: [{ name: 'cover.png', reason: 'unsupported' }], failed: [{ name: 'broken.docx', reason: 'unreadable' }], vault: false });
    const copy = box.querySelector('.rpt-actions [data-rpt="copy"]')!, save = box.querySelector('.rpt-actions [data-rpt="save"]')!;
    const r = await both(copy, save);
    expect(r.copied).toBe(r.saved);
    expect(r.name).toBe('shelf-bulk-import-' + today() + '.txt');
    expect(header(r.copied)).toContain(t('rpt.h.book') + ': ' + t('rpt.shelf'));
    inOrder(r.copied, shownLines(box));
    box.remove();
  });

  it("EPUBCheck's answer in the archive: every message (the panel shows eight), the file and its preset", async () => {
    const cm = await loadCloud();
    const api = cm.api as unknown as { epubCheckResultHtml: (j: Rec) => string; epubCheckAttach: (b: HTMLElement, j: Rec, id: string) => void };
    const messages = Array.from({ length: 11 }, (_, i) => ({ severity: i < 2 ? 'ERROR' : 'WARNING', message: 'RSC-0' + (10 + i) + ' finding number ' + i, location: 'OEBPS/Text/c' + i + '.xhtml', beuk: i === 0 ? 'BEUK-R304' : undefined }));
    const job = { status: 'done', finishedAt: '2026-11-30T10:20:00.000Z', result: { passed: false, counts: { fatal: 0, errors: 2, warnings: 9, infos: 0, usages: 0 }, messages } };
    (cloudFacts as unknown as Rec).archive = [{ id: 'exp-1', manuscriptId: 'm-other', format: 'epub', preset: 'kdp', filename: 'salt-road-kdp.epub' }];
    const box = document.createElement('div');
    box.innerHTML = api.epubCheckResultHtml(job);
    document.body.appendChild(box);
    api.epubCheckAttach(box, job, 'exp-1');
    const r = await both(box.querySelector('[data-rpt="copy"]')!, box.querySelector('[data-rpt="save"]')!);
    expect(r.copied).toBe(r.saved);
    const done = new Date(job.finishedAt);
    expect(r.name).toBe('salt-road-kdp-epubcheck-' + done.getFullYear() + '-' + String(done.getMonth() + 1).padStart(2, '0') + '-' + String(done.getDate()).padStart(2, '0') + '.txt');
    const head = header(r.copied);
    expect(head).toContain(t('rpt.h.file') + ': salt-road-kdp.epub');
    expect(head).toContain(t('rpt.h.store') + ': kdp');
    expect(head.some((l) => l.startsWith(t('rpt.h.book') + ':')), 'the export is of a book this desk does not hold: no book line is guessed').toBe(false);
    // the panel's lines, but its "…and N more" (the text has them all instead), then every message
    inOrder(r.copied, shownLines(box, (el) => el.matches('.cr-more')));
    for (const m of messages) expect(r.copied).toContain(m.severity + ' ' + m.message + ' ' + m.location);
    expect(r.copied).toContain('BEUK-R304 <');
    box.remove();
    delete (cloudFacts as unknown as Rec).archive;
  });
});
