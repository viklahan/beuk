import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type * as Y from 'yjs';
import { bodyFragment, fragmentText, sectionByKey, sectionKeys } from '@book/editor/index.js';
import en from '../src/generated/packs/en.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { desk } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { addCommentReply, addSectionComment, buildAnchor, readSectionComments, setCommentResolved } from '../src/revision/model';
import { closeCommentComposer, focusEditorialItem, openCommentComposer, resetEditorialUi, setSplitOpen, setSplitTab } from '../src/revision/state';
import { fixtures } from './fixtures';

/* Review M5 (V's rule: a tooltip on every new control): every control the revision studio ships — the comment box's
   kinds, Cancel and Save; the focused comment's Reply, Resolve/Reopen and Delete; the side pane's tabs, filters, Jump,
   Reply, Resolve/Reopen, Delete, "Open for editing" and the Bible's kind filters — names its tip, and the tip is a
   string the packs hold. */

type MsHost = HTMLElement & { beukText?: { read: () => { text: string } } };
const pack = en as Record<string, string>;

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});
beforeEach(() => {
  localStorage.clear();
  resetSidePrefsCache();
  resetEditorialUi();
});
afterEach(async () => {
  cleanup();
  resetEditorialUi();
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

async function open() {
  const book = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Record<string, unknown>;
  book.bible = { entries: [{ id: 'b1', name: 'Ana', type: 'character' }, { id: 'b2', name: 'The harbour', type: 'place' }] };
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  const file = new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [file] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
  const ydoc = desk.ydoc!;
  const text = (document.getElementById('manuscript') as MsHost).beukText!.read().text;
  const key = sectionKeys(ydoc).find((k) => {
    const fr = bodyFragment(ydoc, k);
    return !!fr && fragmentText(fr) === text;
  })!;
  const sec = sectionByKey(ydoc, key)! as unknown as Y.Map<unknown>;
  await act(async () => {
    addSectionComment(ydoc, sec, { anchor: buildAnchor(text, 0, 4), body: 'open one', category: 'general' });
    addSectionComment(ydoc, sec, { anchor: buildAnchor(text, 6, 10), body: 'done one', category: 'general' });
  });
  const [a, b] = readSectionComments(sec);
  await act(async () => {
    setCommentResolved(ydoc, sec, b!.id, true);
    addCommentReply(ydoc, sec, a!.id, 'a reply');
  });
  return { ydoc, sec, text, open: a!, done: b! };
}

const tipOf = (el: Element | null | undefined) => {
  expect(el, 'the control is there').toBeTruthy();
  const k = el!.getAttribute('data-tip');
  expect(k, el!.outerHTML.slice(0, 120)).toBeTruthy();
  expect(pack[k!], `${k} is a string in the pack`).toBeTruthy();
  return k;
};
const all = (sel: string) => [...document.querySelectorAll(sel)];

describe('a tooltip on every revision control that ships', () => {
  it('the comment box, the focused comment and the side pane', async () => {
    const s = await open();

    // the comment box
    await act(async () => openCommentComposer(buildAnchor(s.text, 0, 4)));
    await waitFor(() => expect(document.getElementById('revCommentComposer')).not.toBeNull());
    expect(all('.rev-cat-btn').length).toBeGreaterThan(1);
    for (const b of all('.rev-cat-btn')) expect(tipOf(b)).toBe('next.rev.catTip');
    expect(tipOf(document.getElementById('btnCancelComment'))).toBe('next.rev.cancelCommentTip');
    expect(tipOf(document.getElementById('btnSaveComment'))).toBe('next.rev.saveCommentTip');
    await act(async () => closeCommentComposer());

    // the focused comment (the side pane closed)
    await act(async () => focusEditorialItem(s.open.id));
    await waitFor(() => expect(document.getElementById('revQuickCard')).not.toBeNull());
    const card = document.getElementById('revQuickCard')!;
    expect(tipOf(card.querySelector('.rev-reply-row button'))).toBe('next.rev.replyTip');
    expect(tipOf(card.querySelector('#btnRevCmtResolve'))).toBe('next.rev.resolveTip');
    expect(tipOf(document.getElementById('btnRevCmtDelete'))).toBe('next.rev.deleteTip');
    await act(async () => focusEditorialItem(null));

    // the side pane: tabs, filters, a comment card's controls
    await act(async () => setSplitOpen(true, 'revisions'));
    await waitFor(() => expect(document.getElementById('splitRefPane')).not.toBeNull());
    const tabTips = Object.fromEntries(all('[data-split-tab]').map((b) => [b.getAttribute('data-split-tab'), tipOf(b)]));
    expect(tabTips).toEqual({ revisions: 'next.rev.tabRevisionsTip', chapter: 'next.rev.tabChapterTip', bible: 'next.rev.tabBibleTip', notes: 'next.rev.tabNotesTip' });
    expect(tipOf(document.querySelector('[data-rev-filter="comments"]'))).toBe('next.rev.filterOpenTip');
    expect(tipOf(document.querySelector('[data-rev-filter="resolved"]'))).toBe('next.rev.filterResolvedTip');
    const cmt = document.querySelector(`[data-rev-card="${s.open.id}"]`)!;
    expect(tipOf(cmt.querySelector('.rev-link'))).toBe('next.rev.jumpTip');
    expect(tipOf(cmt.querySelector('.rev-reply-row button'))).toBe('next.rev.replyTip');
    expect(tipOf(cmt.querySelector('[data-cmt-resolve]'))).toBe('next.rev.resolveTip');
    expect(tipOf(cmt.querySelector('[data-cmt-delete]'))).toBe('next.rev.deleteTip');
    // a resolved one offers Reopen
    await act(async () => fireEvent.click(document.querySelector('[data-rev-filter="resolved"]')!));
    await waitFor(() => expect(document.querySelector(`[data-rev-card="${s.done.id}"]`)).not.toBeNull());
    expect(tipOf(document.querySelector(`[data-rev-card="${s.done.id}"] [data-cmt-resolve]`))).toBe('next.rev.reopenTip');

    // another chapter: Open for editing
    await act(async () => setSplitTab('chapter'));
    await waitFor(() => expect(document.getElementById('splitChapterSelect')).not.toBeNull());
    const sel = document.getElementById('splitChapterSelect') as HTMLSelectElement;
    const other = [...sel.options].find((o) => o.value !== sel.value)!;
    await act(async () => fireEvent.change(sel, { target: { value: other.value } }));
    await waitFor(() => expect(document.getElementById('btnSplitOpenChap')).not.toBeNull());
    expect(tipOf(document.getElementById('btnSplitOpenChap'))).toBe('next.rev.openForEditTip');

    // the Bible's kind filters
    await act(async () => setSplitTab('bible'));
    await waitFor(() => expect(all('#splitBible .split-flt').length).toBe(3));
    const [allKinds, ...kinds] = all('#splitBible .split-flt');
    expect(tipOf(allKinds)).toBe('next.rev.filterAllEntriesTip');
    for (const k of kinds) expect(tipOf(k)).toBe('next.rev.filterKindTip');
  }, 60_000);
});
