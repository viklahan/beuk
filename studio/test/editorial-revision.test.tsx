import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import * as Y from 'yjs';
import { bodyFragment, exportBook, fragmentText, importBook, sectionByKey, sectionKeys, textOffsetToPos } from '@book/editor/index.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { toBook } from '../src/editor/bridge';
import stringsMeta from '../src/generated/strings-meta.json';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { loadPack } from '../src/i18n/strings';
import {
  buildAnchor,
  readSectionComments,
  readSectionRevisions,
  resolveAnchor,
  writeRawRevisions,
} from '../src/revision/model';
import { cleanupChapters, key as pressKey, mountChapter, posOf, type as typeIn } from './suggest-harness';
import { resetEditorialUi, setSplitOpen, setSuggestModeForTests } from '../src/revision/state';
import { fixtures } from './fixtures';

type Rec = Record<string, unknown>;
type MsHost = HTMLElement & {
  beukEditor?: Editor;
  beukText?: {
    read: () => { text: string; start: number; end: number };
    select: (s: number, e: number) => { text: string; start: number; end: number };
  };
};

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

beforeEach(() => {
  // Suggest mode is held back (state.ts SUGGEST_MODE_AVAILABLE, V 2026-12-10): its tests run with it turned on, so the
  // held code keeps being checked
  setSuggestModeForTests(true);
  localStorage.clear();
  resetSidePrefsCache();
  resetEditorialUi();
});

afterEach(async () => {
  setSuggestModeForTests(null);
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

const backupFile = (book: unknown) =>
  new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-10-31T00:00:00.000Z', book })], 'a.beuk-backup.json', { type: 'application/json' });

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

describe('Editorial Revision Studio — anchor engine & coalescing', () => {
  it('re-anchors quotes accurately after edits earlier in the chapter and flags detached anchors', () => {
    const original = 'Dawn broke cold over the salt marsh. Clara checked the lantern twice before crossing the causeway.';
    const idx = original.indexOf('lantern');
    const anchor = buildAnchor(original, idx, idx + 'lantern'.length);

    // Prepending a whole sentence shifts offsets, yet context fingerprint resolves cleanly
    const shifted = 'A bell rang from the harbor. ' + original;
    const res = resolveAnchor(shifted, anchor);
    expect(res.detached).toBe(false);
    expect(shifted.slice(res.start, res.end)).toBe('lantern');

    // Deleting the quoted passage marks the anchor as detached
    const rewritten = 'Dawn broke cold over the salt marsh. Clara walked into the fog without looking back.';
    const detached = resolveAnchor(rewritten, anchor);
    expect(detached.detached).toBe(true);
  });

  it('coalesces consecutive suggested insertions and backspaces cleanly', async () => {
    // typed in Suggest mode, as the writer types it (BEUK:suggest record.ts): one suggestion grows, Backspace trims it
    const c = mountChapter('The harbor was silent.');
    c.setMode('suggest');
    c.ed.commands.setTextSelection(posOf(c.ed, 'silent'));
    await typeIn(c.ed, 'deeply ');
    expect(c.revisions()).toHaveLength(1);
    const id = c.revisions()[0]!.id;
    await typeIn(c.ed, 'and eerily ');
    expect(c.revisions()).toHaveLength(1);
    expect(c.revisions()[0]).toMatchObject({ id, kind: 'insert', proposed: 'deeply and eerily ' });
    // Backspace inside the active insertion trims the proposed text instead of spawning a delete
    await pressKey(c.ed, 'Backspace');
    expect(c.revisions()).toHaveLength(1);
    expect(c.revisions()[0]!.proposed).toBe('deeply and eerily');
    expect(c.text()).toBe('The harbor was silent.');
    cleanupChapters();
  });
});

describe('Editorial Revision Studio — Suggesting Mode, Comments & Split View', () => {
  it('captures non-destructive suggestions in Suggest mode, renders live decorations, and supports Accept / Reject', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await openStudio(structuredClone(f.book));

    const host = document.getElementById('manuscript') as MsHost;
    const ed = host.beukEditor!;
    const before = host.beukText!.read().text;
    expect(before.length).toBeGreaterThan(20);

    // Enable Suggesting mode from the toolbar
    await act(async () => {
      fireEvent.click(document.getElementById('btnSuggestMode')!);
    });
    expect(document.getElementById('btnSuggestMode')!.getAttribute('aria-pressed')).toBe('true');
    expect(host.getAttribute('data-suggest-mode')).toBe('on');
    expect(document.getElementById('revisionBar')).not.toBeNull();

    // Typing a replacement over the first 4 characters (the transaction ProseMirror makes for typed text)
    const bookDoc = toBook(ed.state.doc);
    const from = textOffsetToPos(bookDoc, 0);
    const to = textOffsetToPos(bookDoc, 4);
    await act(async () => {
      ed.view.dispatch(ed.state.tr.insertText('HOLD', from, to));
    });

    // Original chapter prose must remain completely untouched until accepted
    expect(host.beukText!.read().text).toBe(before);

    // Live inline deletion + proposed insertion decorations appear on the page
    await waitFor(() => {
      expect(host.querySelector('.ms-rev-del')).not.toBeNull();
      expect(host.querySelector('.ms-rev-ins')).not.toBeNull();
    });
    expect(host.querySelector('.ms-rev-ins')!.textContent).toBe('HOLD');
    expect(document.getElementById('revSummary')!.textContent).toContain('1 suggestion');

    // Accept the suggestion from the RevisionBar ("Accept all")
    await act(async () => {
      fireEvent.click(document.getElementById('btnRevAcceptAll')!);
    });
    await waitFor(() => {
      expect(host.beukText!.read().text.startsWith('HOLD')).toBe(true);
    });
    expect(host.querySelector('.ms-rev-ins')).toBeNull();

    // Create a second suggestion and reject it — text stays unchanged
    const afterAccept = host.beukText!.read().text;
    const pos0 = textOffsetToPos(toBook(ed.state.doc), 0);
    await act(async () => {
      ed.view.dispatch(ed.state.tr.insertText('DRAFT ', pos0, pos0));
    });
    await waitFor(() => expect(host.querySelector('.ms-rev-ins')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('btnRevRejectAll')!);
    });
    // Reject all asks first (review I4)
    await waitFor(() => expect(document.getElementById('btnConfirmYes')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('btnConfirmYes')!);
    });
    await waitFor(() => expect(host.querySelector('.ms-rev-ins')).toBeNull());
    expect(host.beukText!.read().text).toBe(afterAccept);
  }, 15_000);

  it('creates anchored inline comments with categories, threaded replies, resolve/reopen, and delete', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await openStudio(structuredClone(f.book));

    const host = document.getElementById('manuscript') as MsHost;
    let expectedQuote = '';
    await act(async () => {
      const snap = host.beukText!.select(0, 12);
      expectedQuote = snap.text.slice(0, 12);
    });

    // Open inline comment composer from toolbar
    await act(async () => {
      fireEvent.click(document.getElementById('btnAddComment')!);
    });
    const input = await waitFor(() => {
      const el = document.getElementById('revCommentInput') as HTMLTextAreaElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    // Pick Continuity category and save
    const continuityBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.rev-cat-btn')).find((b) => b.textContent === 'Continuity')!;
    await act(async () => {
      fireEvent.click(continuityBtn);
      fireEvent.change(input, { target: { value: 'Verify timeline with Chapter 1 lantern scene.' } });
    });
    await act(async () => {
      fireEvent.click(document.getElementById('btnSaveComment')!);
    });

    // Highlight decoration renders inside the manuscript editor and quick card shows the quote
    await waitFor(() => expect(host.querySelector('.ms-rev-comment')).not.toBeNull());
    expect(document.getElementById('revQuickCard')!.textContent).toContain('Continuity');
    expect(document.getElementById('revQuickCard')!.textContent).toContain(expectedQuote);

    // Add a threaded reply in the quick card
    const replyInput = document.querySelector<HTMLInputElement>('#revQuickCard .rev-reply-input')!;
    await act(async () => {
      fireEvent.change(replyInput, { target: { value: 'Confirmed against master clock.' } });
      fireEvent.keyDown(replyInput, { key: 'Enter' });
    });
    await waitFor(() => expect(document.getElementById('revQuickCard')!.textContent).toContain('Confirmed against master clock.'));

    // Open Split View → Revisions tab, resolve the comment, inspect under Resolved filter, then delete
    await act(async () => {
      fireEvent.click(document.getElementById('btnSplitView')!);
    });
    await waitFor(() => expect(document.getElementById('splitRevisions')).not.toBeNull());
    const resolveBtn = document.querySelector<HTMLButtonElement>('[data-cmt-resolve]')!;
    await act(async () => {
      fireEvent.click(resolveBtn);
    });
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('[data-rev-filter="resolved"]')!);
    });
    await waitFor(() => expect(document.getElementById('splitRevisions')!.textContent).toContain('Verify timeline with Chapter 1 lantern scene.'));

    const deleteBtn = document.querySelector<HTMLButtonElement>('[data-cmt-delete]')!;
    await act(async () => {
      fireEvent.click(deleteBtn);
    });
    await waitFor(() => expect(document.querySelector('[data-cmt-delete]')).toBeNull());
  });

  it('opens resizable Split Reference View across Revisions, Chapter, Bible, and Outline tabs', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    const book = structuredClone(f.book) as Rec;
    book.bible = {
      entries: [
        { id: 'b1', name: 'Clara Vance', kind: 'character', aliases: ['The Signalman'], notes: 'Carries an engraved brass lighter.', changes: [] },
        { id: 'b2', name: 'Gullwick Quay', type: 'place', aliases: [], notes: 'The ferry ties up here.', changes: [] },
      ],
    };
    book.notebook = {
      notes: [
        { id: 'n1', title: 'Tide table', body: 'High tide hits the causeway at 05:40.', folder: 'Research' },
      ],
    };
    await openStudio(book);

    // Toggle Split View on
    await act(async () => {
      fireEvent.click(document.getElementById('btnSplitView')!);
    });
    await waitFor(() => expect(document.getElementById('splitRefPane')).not.toBeNull());
    expect(document.querySelector('.desk-split-shell.is-split')).not.toBeNull();

    // Switch to Chapter reference tab
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('[data-split-tab="chapter"]')!);
    });
    await waitFor(() => expect(document.getElementById('splitChapter')).not.toBeNull());
    expect(document.getElementById('splitChapterSelect')).not.toBeNull();

    // Switch to Story Bible tab and search
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('[data-split-tab="bible"]')!);
    });
    await waitFor(() => expect(document.getElementById('splitBible')!.textContent).toContain('Clara Vance'));
    expect(document.getElementById('splitBible')!.textContent).toContain('brass lighter');
    // the entry's kind in the interface's words (the Covenant's own labels), never the stored code
    const kindTexts = Array.from(document.querySelectorAll('#splitBible .split-flt, #splitBible .rev-meta-line')).map((el) => el.textContent ?? '');
    expect(kindTexts.some((x) => x.startsWith('Character'))).toBe(true);
    expect(kindTexts.some((x) => x.startsWith('Place'))).toBe(true);
    expect(kindTexts.some((x) => /^(character|place)/.test(x))).toBe(false);

    // Switch to Outline & Notes tab
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('[data-split-tab="notes"]')!);
    });
    await waitFor(() => expect(document.getElementById('splitNotes')!.textContent).toContain('Tide table'));

    // Close Split View
    await act(async () => {
      fireEvent.click(document.getElementById('btnCloseSplit')!);
    });
    await waitFor(() => expect(document.getElementById('splitRefPane')).toBeNull());
  });

  it('shows a research file of the Notebook beside the page', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    const book = structuredClone(f.book) as Rec;
    const file = (id: string, name: string, text: string) => ({ id, name, mediaType: 'text/plain', data: btoa(text), bytes: text.length });
    book.research = { files: [file('f1', 'tides.txt', 'High water 05:40'), file('f2', 'ferries.txt', 'The Cormorant sails at six')] };
    book.notebook = { notes: [{ id: 'n1', title: 'Tide table', body: 'See the files.', files: ['f1', 'f2'] }] };
    await openStudio(book);
    await act(async () => {
      fireEvent.click(document.getElementById('btnSplitView')!);
    });
    await act(async () => {
      fireEvent.click(document.querySelector<HTMLButtonElement>('[data-split-tab="files"]')!);
    });
    await waitFor(() => expect(document.getElementById('splitFileView')!.textContent).toContain('High water 05:40'));
    const pick = document.getElementById('splitFileSelect') as HTMLSelectElement;
    expect([...pick.options].map((o) => o.text)).toEqual(['tides.txt', 'ferries.txt']);
    await act(async () => {
      fireEvent.change(pick, { target: { value: 'f2' } });
    });
    await waitFor(() => expect(document.getElementById('splitFileView')!.textContent).toContain('The Cormorant sails at six'));
  });

  it('has no Research tab in a book without research files, though the device remembers it', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await openStudio(structuredClone(f.book) as Rec);
    act(() => setSplitOpen(true, 'files'));
    await waitFor(() => expect(document.getElementById('splitRefPane')).not.toBeNull());
    expect(document.querySelector('[data-split-tab="files"]')).toBeNull();
    expect(document.querySelector('[data-split-tab="revisions"]')!.getAttribute('aria-selected')).toBe('true');
  });

  it('keeps chapter body and book export 100% clean when open suggestions and comments exist', () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    const ydoc = new Y.Doc();
    importBook(structuredClone(f.book), ydoc);
    const key = sectionKeys(ydoc)[0]!;
    const sec = sectionByKey(ydoc, key) as Y.Map<unknown>;
    const exportedBefore = exportBook(ydoc) as { sections: { content: string }[] };
    const cleanText = exportedBefore.sections[0]!.content;

    writeRawRevisions(ydoc, sec, (l) => [
      ...l,
      { id: 'sug_u', author: 'dev_t', createdAt: '', updatedAt: '', from: null, to: null, slice: { content: [{ type: 'text', text: 'UNACCEPTED_SUGGESTION' }] }, deleted: cleanText.slice(0, 5), context: { before: '', after: cleanText.slice(5, 29) } },
    ]);
    expect(readSectionRevisions(sec)).toHaveLength(1);
    expect(readSectionComments(sec)).toHaveLength(0);

    const exportedAfter = exportBook(ydoc) as { sections: { content: string }[] };
    expect(exportedAfter.sections[0]!.content).toBe(cleanText);
    expect(exportedAfter.sections[0]!.content).not.toContain('UNACCEPTED_SUGGESTION');
    const frag = bodyFragment(ydoc, key);
    if (frag) {
      expect(fragmentText(frag)).not.toContain('UNACCEPTED_SUGGESTION');
    }
  });
});

describe('Editorial Revision Studio — localization & unified tooltips', () => {
  it('provides native translations and exact placeholders for every next.rev.* key across all 15 languages', () => {
    const packsDir = path.join(import.meta.dirname, '..', 'src', 'generated', 'packs');
    const loadPack = (code: string) => JSON.parse(readFileSync(path.join(packsDir, `${code}.json`), 'utf8')) as Record<string, string>;
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort();
    const en = loadPack('en');
    const revKeys = Object.keys(en).filter((k) => k.startsWith('next.rev.') || k.startsWith('next.selBar.')).sort();
    expect(revKeys.length).toBeGreaterThanOrEqual(65);

    const COGNATE_OK = new Set([
      'es:next.rev.cat.general',
      'fr:next.rev.tabBible',
      'fr:next.rev.filterSuggestions',
      'nl:next.rev.cat.plot',
      // the count's noun is the same word in French and English (fix pass: plural forms)
      'fr:next.rev.summarySug',
      'fr:next.rev.summarySugPlural',
    ]);
    for (const code of stringsMeta.order) {
      const pack = loadPack(code);
      for (const k of revKeys) {
        expect(typeof pack[k] === 'string' && pack[k]!.length > 0, `${code} ${k}`).toBe(true);
        expect(placeholders(pack[k]!), `${code} ${k}`).toEqual(placeholders(en[k]!));
        if (code !== 'en' && !COGNATE_OK.has(`${code}:${k}`)) {
          expect(pack[k], `${code} ${k} should be translated`).not.toBe(en[k]);
        }
      }
    }
  });

  it('wires Beuk unified tooltips (data-tip) across revision controls and switches tooltip text live with locale', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await loadPack('fr');
    render(
      <LocaleProvider initial="fr">
        <App />
      </LocaleProvider>,
    );
    await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
    await act(async () => {
      fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(structuredClone(f.book))] } });
    });
    await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });

    const tips = window.beukTips!;
    expect(tips).toBeTruthy();

    const btnSuggest = document.getElementById('btnSuggestMode')!;
    const btnComment = document.getElementById('btnAddComment')!;
    const btnSplit = document.getElementById('btnSplitView')!;

    expect(btnSuggest.getAttribute('data-tip')).toBe('next.rev.suggestTitle');
    expect(btnComment.getAttribute('data-tip')).toBe('next.rev.commentTitle');
    expect(btnSplit.getAttribute('data-tip')).toBe('next.rev.splitTitle');

    // Unified tooltip engine resolves native French tooltip text once the French pack loads
    await waitFor(() => expect(tips.textFor(btnSuggest)).toContain('Mode suggestion'), { timeout: 10_000 });
    expect(tips.textFor(btnComment)).toContain('commentaire en ligne');
    expect(tips.textFor(btnSplit)).toContain('volet de référence');

    // Open Split View and verify localized close & resize divider tooltips
    await act(async () => {
      fireEvent.click(btnSplit);
    });
    await waitFor(() => expect(document.getElementById('splitRefPane')).not.toBeNull());
    const closeSplit = document.getElementById('btnCloseSplit')!;
    const divider = document.querySelector<HTMLElement>('.split-divider')!;
    expect(tips.textFor(closeSplit)).toBe('Fermer la vue scindée');
    expect(tips.textFor(divider)).toContain('redimensionner');
  }, 15_000);

  it('shows the floating mini format toolbar on text selection, applies Bold/Comment, and hides on Escape or collapse', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await openStudio(structuredClone(f.book));

    // Collapsed caret: no floating selection toolbar
    expect(document.getElementById('selectionToolbar')).toBeNull();

    // Select a phrase in the manuscript
    const host = document.getElementById('manuscript') as HTMLElement & {
      beukText?: { select: (s: number, e: number) => { text: string; start: number; end: number } };
      beukEditor?: { view: { coordsAtPos: (pos: number) => { left: number; right: number; top: number; bottom: number } } };
    };
    if (host.beukEditor) {
      host.beukEditor.view.coordsAtPos = () => ({ left: 220, right: 320, top: 240, bottom: 264 });
    }
    await act(async () => {
      host.beukText!.select(0, 4);
    });

    await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
    const bar = document.getElementById('selectionToolbar')!;
    expect(bar.querySelector('#selBtnBold')?.getAttribute('data-tip')).toBe('tool.boldTitle');
    expect(bar.querySelector('#selBtnItalic')?.getAttribute('data-tip')).toBe('tool.italicTitle');
    expect(bar.querySelector('#selBtnLink')?.getAttribute('data-tip')).toBe('tool.linkTitle');
    expect(bar.querySelector('#selBtnRedact')?.getAttribute('data-tip')).toBe('tool.redactTitle');
    expect(bar.querySelector('#selBtnQuote')?.getAttribute('data-tip')).toBe('tool.blockquoteTitle');
    expect(bar.querySelector('#selBtnComment')?.getAttribute('data-tip')).toBe('next.rev.commentTitle');
    expect(bar.querySelector('#selBtnSuggest')?.getAttribute('data-tip')).toBe('next.rev.suggestTitle');

    // Toggle Bold from the floating toolbar
    await act(async () => {
      fireEvent.click(document.getElementById('selBtnBold')!);
    });
    await waitFor(() => expect(document.getElementById('selBtnBold')?.getAttribute('aria-pressed')).toBe('true'));

    // Dismiss with Escape
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    await waitFor(() => expect(document.getElementById('selectionToolbar')).toBeNull());

    // Selecting a different range brings it back, and clicking Comment opens the inline composer
    await act(async () => {
      host.beukText!.select(2, 12);
    });
    await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('selBtnComment')!);
    });
    await waitFor(() => expect(document.getElementById('revCommentComposer')).not.toBeNull());
  });

  it('a backup that carries comments and suggestions opens with them: the bar counts them and the page draws them', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    const book = structuredClone(f.book) as Rec & { sections: Rec[] };
    const ch = book.sections.find((s) => s.kind === 'body' && s.type === 'chapter' && String(s.content || '').length > 40)!;
    const text = String(ch.content);
    ch.comments = [{ id: 'cmt_x', category: 'plot', anchor: buildAnchor(text, 0, 12), body: 'From the backup', replies: [], resolved: false, createdAt: '', updatedAt: '' }];
    // the stored form (BEUK:suggest): placed by its context, as a backup carries no relative positions that mean anything here.
    // `occ` as the studio writes it (record.ts newRecord): its words with that context stood once when it was made. A
    // record without `occ` is never placed by a search (re-check 2; revision-suggest-lifecycle pins it), and the search
    // still checks they stand once now
    ch.revisions = [{ id: 'sug_x', author: 'dev_x', createdAt: '', updatedAt: '', from: null, to: null, slice: { content: [{ type: 'text', text: 'KEPT' }] }, deleted: text.slice(0, 4), context: { before: '', after: text.slice(4, 28) }, occ: { n: 1 } }];
    await openStudio(book);
    const host = document.getElementById('manuscript') as MsHost;
    // the first chapter with words opens; make sure it is this one
    expect(host.beukText!.read().text).toBe(text);
    // one of each reads as one: "1 suggestion · 1 comment", never "1 suggestions · 1 comments"
    await waitFor(() => expect(document.getElementById('revSummary')!.textContent).toBe('1 suggestion · 1 comment'));
    await waitFor(() => expect(host.querySelector('.ms-rev-ins')!.textContent).toBe('KEPT'));
    expect(host.querySelector('.ms-rev-comment')).not.toBeNull();
    // and the chapter's words are as stored
    expect(host.beukText!.read().text).toBe(text);
  });

  it('the floating toolbar is reachable from the keyboard: Alt+F10 moves into it, the arrows walk it, Escape hides it and gives the page back', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await openStudio(structuredClone(f.book));
    const host = document.getElementById('manuscript') as MsHost;
    host.beukEditor!.view.coordsAtPos = () => ({ left: 220, right: 320, top: 240, bottom: 264 });
    await act(async () => {
      host.beukText!.select(0, 4);
    });
    await waitFor(() => expect(document.getElementById('selectionToolbar')).not.toBeNull());
    const bar = document.getElementById('selectionToolbar')!;
    expect(bar.getAttribute('aria-keyshortcuts')).toBe('Alt+F10');
    await act(async () => {
      fireEvent.keyDown(host.querySelector('.ms-editor')!, { key: 'F10', altKey: true });
    });
    expect(document.activeElement?.id).toBe('selBtnBold');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    });
    expect(document.activeElement?.id).toBe('selBtnItalic');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    });
    expect(document.activeElement?.id).toBe('selBtnBold');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    });
    await waitFor(() => expect(document.getElementById('selectionToolbar')).toBeNull());
    expect(host.contains(document.activeElement)).toBe(true);
    // and the selection is the writer's, as it was
    expect(host.beukText!.read()).toMatchObject({ start: 0, end: 4 });
  });

  it('keeps .is-split-active off .center-body when switching to Outline or Workshop while Split View is open', async () => {
    const f = fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!;
    await openStudio(structuredClone(f.book));

    await act(async () => {
      fireEvent.click(document.getElementById('btnSplitView')!);
    });
    await waitFor(() => expect(document.querySelector('.center-body.is-split-active')).not.toBeNull());

    // Switch to Outline tab: .center-body must NOT have .is-split-active
    await act(async () => {
      fireEvent.click(document.getElementById('tabBtnOutline')!);
    });
    await waitFor(() => expect(document.getElementById('olRoot')).not.toBeNull());
    expect(document.querySelector('.center-body')!.classList.contains('is-split-active')).toBe(false);

    // Switch to Workshop tab: .center-body must NOT have .is-split-active
    await act(async () => {
      fireEvent.click(document.getElementById('tabBtnWorkshop')!);
    });
    await waitFor(() => expect(document.querySelector('.ws-root')).not.toBeNull());
    expect(document.querySelector('.center-body')!.classList.contains('is-split-active')).toBe(false);

    // Switch back to Write tab: .center-body restores .is-split-active
    await act(async () => {
      fireEvent.click(document.getElementById('tabBtnContent')!);
    });
    await waitFor(() => expect(document.querySelector('.center-body')!.classList.contains('is-split-active')).toBe(true));
  });
});
