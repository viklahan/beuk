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
import { importPending } from '../src/import/import';
import { exportBook } from '../../src/book/editor/index';
import { fixtures } from './fixtures';

/* BEUK:dedicationchoice (V, 2026-12-08: "if detected 2 dedications then merge it together or keep it on separate"; his
   pick: offer both on the card). A Preface that reads like a dedication is flagged on the import card, as before, and the
   card now offers the writer the choice: join it to the book's Dedication page (its paragraphs under the dedication's,
   word for word, the Preface leaving the book, History's "Before merging …" taken first), or make it a dedication page
   of its own (its type changed, its words untouched). Nothing moves until the writer presses one. Every name and line
   here is made up. */

type Rec = Record<string, unknown>;
type Sec = { id: string; kind: string; type: string; title: string; content: string };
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

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const button = (label: string) => Array.from(document.querySelectorAll('button')).find((x) => x.textContent === label) as HTMLElement | undefined;
const live = () => exportBook(desk.ydoc!) as Rec;
const secs = () => live().sections as Sec[];
const flat = (c: string) => c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
async function settle() {
  for (let i = 0; i < 4; i++) await act(() => tick(5));
  const p = importPending();
  if (p) await act(() => p);
  for (let i = 0; i < 3; i++) await act(() => tick(5));
}
async function importText(name: string, text: string) {
  await importToDevice(structuredClone(fixtures('all').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec);
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnImport')?.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  await waitFor(() => expect(desk.ydoc).not.toBeNull());
  const input = $('fileInput') as HTMLInputElement;
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([text], name, { type: 'text/markdown' })] });
  await act(async () => void fireEvent.change(input));
  await waitFor(() => expect(document.body.textContent).toContain(t('import.replaceTitle')));
  await click(button(t('import.replaceYes'))!);
  await settle();
}

const DED = ['For Mira,', 'who asked for one more story.'];
const LETTER = ['My dear Mira,', 'These stories are for you, and for the questions you never stop asking on the way home from school.', 'Keep asking them. The answers are only half the fun.'];
const CHAPTERS = [
  '# The Patch on the Wall', 'Kabir was eight when he first noticed the mark on the wall, a long grey shape above his bed that looked like a dragon.',
  '# The Last Slice', 'By the time the lunch bell finished ringing, Zoya had already opened her tiffin and counted the sandwiches twice.',
];
const MS = ['# Dedication', ...DED, '# Preface', ...LETTER, ...CHAPTERS].join('\n\n');

describe('a Preface that reads like a dedication: the card offers to join it to the dedication, or make it one', () => {
  it('the card names the choice; nothing has moved yet', async () => {
    await importText('Harbour.md', MS);
    const box = document.querySelector('#irBody .ir-ded')!;
    expect(box).not.toBeNull();
    const pre = secs().find((s) => s.type === 'preface')!;
    expect(flat(pre.content)).toBe(LETTER.join(' '));
    expect(flat(secs().find((s) => s.type === 'dedication')!.content)).toBe(DED.join(' '));
    expect(box.querySelector(`[data-irdedjoin="${pre.id}"]`)!.textContent).toBe(t('ir.card.dedJoin', { page: 'Dedication' }));
    expect(box.querySelector(`[data-irdedmake="${pre.id}"]`)!.textContent).toBe(t('ir.card.dedMake'));
    expect(box.querySelector(`[data-irsec="${pre.id}"]`)).not.toBeNull();
    expect(box.textContent).toContain(t('ir.card.dedLede', { text: 'My dear Mira,', type: 'Preface' }));
  }, 120_000);

  it('Join: the letter goes under the dedication word for word and the Preface leaves; the card’s Undo gives both back', async () => {
    await importText('Harbour.md', MS);
    const pre = secs().find((s) => s.type === 'preface')!;
    const ded = secs().find((s) => s.type === 'dedication')!;
    const before = JSON.stringify(secs());
    await click(document.querySelector(`#irBody [data-irdedjoin="${pre.id}"]`));
    await settle();
    expect(secs().some((s) => s.type === 'preface')).toBe(false);
    expect(secs().filter((s) => s.type === 'dedication').map((s) => [s.id, flat(s.content)])).toEqual([[ded.id, [...DED, ...LETTER].join(' ')]]);
    expect($('toasts').textContent).toContain(t('chop.merged', { a: 'Dedication', b: 'Preface' }));
    // the card says what was done, where the choice was made, with its Undo; the report (kept with the book) holds it
    const box = document.querySelector('#irBody .ir-ded')!;
    expect(box.querySelector('h3')!.textContent).toBe(t('chop.merged', { a: 'Dedication', b: 'Preface' }));
    expect(box.querySelector('[data-irdedjoin], [data-irdedmake]')).toBeNull();
    const item = (live().importReport as { items: Rec[] }).items.find((x) => x.kind === 'dedicationLike')!;
    expect(item.reversible).toBe(true);
    const undo = box.querySelector(`[data-irundo="${String(item.id)}"]`)!;
    expect(undo.textContent).toBe(t('ir.undoThis'));
    // the full account lists it with the same Undo
    await click($('btnIrEvery'));
    await settle();
    const rows = Array.from(document.querySelectorAll(`#irBody [data-irundo="${String(item.id)}"]`)).filter((b) => !b.closest('.ir-ded'));
    expect(rows.map((b) => b.textContent)).toEqual([t('ir.undoThis')]);
    await click($('btnIrBack'));
    await settle();
    await click(document.querySelector(`#irBody .ir-ded [data-irundo="${String(item.id)}"]`));
    await settle();
    expect(JSON.stringify(secs())).toBe(before);
    // a flag again: the choice is offered as before
    const again = (live().importReport as { items: Rec[] }).items.find((x) => x.kind === 'dedicationLike')!;
    expect(again.reversible).toBe(false);
    expect((again.data as Rec).joined).toBeUndefined();
    expect(document.querySelector(`#irBody .ir-ded [data-irdedjoin="${pre.id}"]`)).not.toBeNull();
  }, 120_000);

  it('Join, then the dedication edited: the Undo refuses and says why; nothing changes', async () => {
    await importText('Harbour.md', MS);
    const pre = secs().find((s) => s.type === 'preface')!;
    await click(document.querySelector(`#irBody [data-irdedjoin="${pre.id}"]`));
    await settle();
    // the writer edits the dedication (as the editor writes it: the stored book), then presses Undo
    const { importRun } = await import('../src/import/import');
    await act(async () => void importRun((c) => {
      const st = c.getState() as unknown as { sections: Sec[] };
      st.sections.find((s) => s.type === 'dedication')!.content += '\n\nWith love.';
    }));
    await settle();
    const edited = JSON.stringify(secs());
    expect(edited).toContain('With love.');
    const item = (live().importReport as { items: Rec[] }).items.find((x) => x.kind === 'dedicationLike')!;
    await click(document.querySelector(`#irBody .ir-ded [data-irundo="${String(item.id)}"]`));
    await settle();
    expect(JSON.stringify(secs())).toBe(edited);
    expect(document.querySelector('#irBody .ir-ded .ir-fail')!.textContent).toBe(t('ir.failed', { reason: t('ir.why.gone') }));
  }, 120_000);

  it('Make it a dedication page: its type changes, its words do not; the first dedication stays as it was', async () => {
    await importText('Harbour.md', MS);
    const pre = secs().find((s) => s.type === 'preface')!;
    const ded = secs().find((s) => s.type === 'dedication')!;
    await click(document.querySelector(`#irBody [data-irdedmake="${pre.id}"]`));
    await settle();
    expect(secs().some((s) => s.type === 'preface')).toBe(false);
    expect(secs().filter((s) => s.type === 'dedication').map((s) => [s.id, s.kind, flat(s.content)])).toEqual([
      [ded.id, 'front', DED.join(' ')],
      [pre.id, 'front', LETTER.join(' ')],
    ]);
    expect(document.querySelector('#irBody .ir-ded')).toBeNull();
  }, 120_000);

  it('a page holding notes is not offered the join (its notes would need renumbering); Make is still offered', async () => {
    await importText('Harbour.md', ['# Dedication', ...DED, '# Preface', 'My dear Mira,', 'These stories are for you.[^1]', '[^1]: The first was told on a ferry.', ...CHAPTERS].join('\n\n'));
    const pre = secs().find((s) => s.type === 'preface')!;
    const box = document.querySelector('#irBody .ir-ded')!;
    expect(box).not.toBeNull();
    expect(box.querySelector('[data-irdedjoin]')).toBeNull();
    expect(box.querySelector(`[data-irdedmake="${pre.id}"]`)).not.toBeNull();
    expect(box.textContent).toContain(t('ir.card.dedLedeAlone', { text: 'My dear Mira,', type: 'Preface' }));
  }, 120_000);
});
