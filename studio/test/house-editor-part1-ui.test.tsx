import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetAgoraState, setActiveAgoraBook, type AgoraBookDetails } from '../src/agora/index';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { ALWAYS_KEY } from '../src/houseEditor/store';
import { activeEditor } from '../src/editor/active';
import { resetEditorialUi, setWriteMode } from '../src/revision/state';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { fixtures } from './fixtures';

/* Answering what she found: the one-press fixes and their Undo, "never ask again" and "in all my books", the counts in
   Insights, and a read-only Agora member, who can look and change nothing. */

type Rec = Record<string, unknown>;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  resetAgoraState();
});
afterEach(async () => {
  cleanup();
  resetEditorialUi();
  resetAgoraState();
  vi.restoreAllMocks();
  for (const d of await indexedDB.databases())
    if (d.name)
      await new Promise<void>((res) => {
        const r = indexedDB.deleteDatabase(d.name!);
        r.onsuccess = r.onerror = r.onblocked = () => res();
      });
});

async function openBook(sections: { content: string; sceneCards?: { at: number; title?: string; tags?: string[] }[] }[], withBible = true) {
  const book = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book) as Rec & {
    sections: Rec[];
    meta: Rec;
    bible?: Rec;
  };
  const body = book.sections.find((s) => s.kind === 'body')!;
  book.meta.language = 'en';
  book.sections = sections.map((s, i) => ({
    ...structuredClone(body),
    id: 'sec' + (i + 1),
    type: 'chapter',
    number: String(i + 1),
    title: 'Part ' + (i + 1),
    content: s.content,
    scenes: [],
    ...(s.sceneCards ? { sceneCards: s.sceneCards } : {}),
  }));
  book.activeId = 'sec1';
  if (withBible) {
    book.bible = {
      entries: [
        { id: 'c1', type: 'character', name: 'Mara', aliases: [], description: 'Pilot', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] },
        { id: 'c2', type: 'character', name: 'Tomas', aliases: [], description: 'Clerk', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] },
      ],
    };
  } else {
    delete book.bible;
  }
  await importToDevice(book);
  const view = render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnHouseEditor')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  return view;
}

const panel = () => document.getElementById('houseEditorPanel')!;
const card = () => panel().querySelector<HTMLElement>('.ared-card');
const labels = () => [...panel().querySelectorAll('button')].map((b) => b.textContent);
const press = (label: string, el: Element = panel()) => {
  const b = [...el.querySelectorAll('button')].find((x) => x.textContent === label);
  if (!b) throw new Error(`no button "${label}" in: ${el.textContent}`);
  fireEvent.click(b);
};
const page = () => document.getElementById('manuscript')!.textContent!;
/** The paragraphs on the page, so that one left empty shows. */
const paras = () => { const out: string[] = []; activeEditor()!.editor.state.doc.forEach((n) => out.push(n.textContent)); return out; };
async function ask() {
  if (!document.getElementById('houseEditorPanel')) fireEvent.click(document.getElementById('btnHouseEditor')!);
  await waitFor(() => expect(document.getElementById('houseRead')).not.toBeNull(), { timeout: 20_000 });
  fireEvent.click(document.getElementById('houseRead')!);
  await waitFor(() => expect(panel().querySelector('.ared-card, .ared-main .ared-say')).not.toBeNull(), { timeout: 20_000 });
}
/** Go past the findings of other kinds, answering none of them. */
async function to(kind: string) {
  for (let i = 0; i < 10 && card()!.dataset.kind !== kind; i++) press('Later');
  expect(card()!.dataset.kind).toBe(kind);
  await waitFor(() => expect(document.querySelector('.ared-lit')).not.toBeNull());
}

describe('one-press fixes', () => {
  it('a note left in brackets is taken out, with its spare space, and Undo puts it back', async () => {
    await openBook([{ content: 'The lamp burned low [TK: check the oil] and the wind rose.\n\nNobody spoke.' }]);
    await ask();
    await to('leftover');
    press('Take it out');
    await waitFor(() => expect(paras()).toEqual(['The lamp burned low and the wind rose.', 'Nobody spoke.']));
    expect(panel().textContent).toContain('Changed.');
    press('Undo');
    await waitFor(() => expect(page()).toContain('low [TK: check the oil] and'));
    expect(card()!.dataset.kind).toBe('leftover');
  });

  it('a slip in how someone talks is put right in full, keeping the capital', async () => {
    const formal = Array.from({ length: 30 }, () => '“I do not agree with that,” said Mara.').join('\n\n');
    await openBook([{ content: formal + '\n\n“Can’t you see it is late,” said Mara.\n\n“We can’t stay here,” said Mara.' }]);
    await ask();
    await to('voice');
    for (let i = 0; i < 10 && !labels().includes('Use “cannot”'); i++) press('Later');
    await waitFor(() => expect(document.querySelector('.ared-lit')!.textContent).toBe('can’t'));
    press('Use “cannot”');
    await waitFor(() => expect(page()).toContain('“We cannot stay here,” said Mara.'));
  });

  it('a filter word that can be cut shows before and after, and Use this makes the change', async () => {
    await openBook([{ content: 'Mara saw that her hand was not steady.' }]);
    await ask();
    expect(card()!.querySelector('del')!.textContent).toBe('Mara saw that her hand was not steady.');
    expect(card()!.querySelector('ins')!.textContent).toBe('Her hand was not steady.');
    expect(page()).toContain('Mara saw that');
    await waitFor(() => expect(document.querySelector('.ared-lit')).not.toBeNull());
    press('Use this');
    await waitFor(() => expect(paras()).toEqual(['Her hand was not steady.']));
    press('Undo');
    await waitFor(() => expect(paras()).toEqual(['Mara saw that her hand was not steady.']));
  });

  it('in Suggest mode the change waits as a suggestion, and she says so', async () => {
    await openBook([{ content: 'Mara saw that her hand was not steady.' }]);
    await act(async () => setWriteMode('suggest'));
    await ask();
    await waitFor(() => expect(document.querySelector('.ared-lit')).not.toBeNull());
    press('Use this');
    await waitFor(() => expect(panel().textContent).toContain('Suggest mode is on'));
    expect(page()).toContain('Mara saw that');
    expect(labels()).not.toContain('Undo');
  });

  it('anything else is the writer’s to fix: the page waits, then the next one comes', async () => {
    await openBook([{ content: 'She saw the lamp flicker.\n\nShe saw the door open.\n\nShe heard the sea.' }]);
    await ask();
    press('Let me fix it');
    expect(panel().dataset.view).toBe('edit');
    expect(panel().textContent).toContain('Change it on the page. Take your time.');
    while (panel().dataset.view === 'edit') {
      press('Done, next');
      if (card()) press('Let me fix it');
    }
    await waitFor(() => expect(panel().dataset.view).toBe('end'));
    expect(paras()).toEqual(['She saw the lamp flicker.', 'She saw the door open.', 'She heard the sea.']);
  });

  it('a finding whose words the writer has already changed is not asked about', async () => {
    await openBook([{ content: 'She heard the sea.\n\nShe noticed that the lamp was out.' }]);
    await ask();
    const other = card()!.textContent!.includes('heard') ? 'She noticed that the lamp was out.' : 'She heard the sea.';
    await waitFor(() => expect(document.querySelector('.ared-lit')).not.toBeNull());
    await act(async () => {
      const ed = activeEditor()!.editor;
      ed.state.doc.forEach((n, pos) => { if (n.textContent === other) queueMicrotask(() => ed.commands.insertContentAt({ from: pos + 1, to: pos + 1 + n.content.size }, 'Quiet.')); });
    });
    await waitFor(() => expect(page()).toContain('Quiet.'));
    press('It’s fine');
    await waitFor(() => expect(panel().dataset.view).toBe('end'));
  });
});

describe('never again', () => {
  it('comes only after “It’s fine”, takes the rest of that phrase with it, and Put away names it in words', async () => {
    await openBook([{ content: 'She saw the lamp flicker.\n\nShe saw the door open.\n\nShe heard the sea.' }]);
    await ask();
    expect(labels().some((x) => /^Never/.test(x!))).toBe(false);
    for (let i = 0; i < 3 && !card()!.textContent!.includes('“saw”'); i++) press('Later');
    press('It’s fine');
    press('Never ask about “saw” again');
    await waitFor(() => expect(panel().textContent).toContain('I won’t ask about that again.'));
    expect(card()!.textContent).toContain('“heard”');
    press('It’s fine');
    await waitFor(() => expect(panel().dataset.view).toBe('end'));
    press('What I’ve told her');
    expect(document.getElementById('houseAway')!.textContent).toContain('Filter word “saw” · The whole book');
  });

  it('a doubled paragraph put away for good is named in words, never by the id it is kept under', async () => {
    const para = 'Mara carried the lantern across the frozen courtyard while the watchman counted barrels beneath the crooked granary window and muttered about thieves, smugglers and the missing harbour money.';
    await openBook([{ content: para + '\n\n' + para }]);
    await ask();
    await to('doubled');
    press('It’s fine');
    press('Never ask about this again');
    press('What I’ve told her');
    await waitFor(() => expect(document.getElementById('houseAway')).not.toBeNull());
    expect(document.getElementById('houseAway')!.textContent).not.toMatch(/\bdoubled\b/);
  });

  it('“In all my books, on this device” survives a reload and can be taken back', async () => {
    const view = await openBook([{ content: 'Mara saw that the lamp was low.\n\nTomas noticed that the bell was cracked.' }]);
    await ask();
    for (let i = 0; i < 2 && !card()!.textContent!.includes('“saw”'); i++) press('Later');
    press('It’s fine');
    press('Never ask about “saw” again');
    press('In all my books, on this device');
    expect(localStorage.getItem(ALWAYS_KEY)).toContain('"saw"');
    view.unmount();
    render(<LocaleProvider initial="en"><App /></LocaleProvider>);
    await waitFor(() => expect(document.getElementById('btnHouseEditor')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    await ask();
    expect(card()!.textContent).toContain('“noticed”');
    expect(card()!.querySelectorAll('.ared-dots i')).toHaveLength(1);
    press('What I’ve told her');
    const row = [...document.querySelectorAll('#houseAway li')].find((x) => x.textContent!.includes('In all my books'))!;
    press('Bring back', row);
    await waitFor(() => expect(localStorage.getItem(ALWAYS_KEY)).toBeNull());
  });
});

describe('the rest', () => {
  it('the counts are in Insights, read only when opened', async () => {
    await openBook([
      { content: 'Mara saw that her hand was not steady.\n\n“Hold fast,” said Tomas.\n\n***\n\nShe heard the sea.', sceneCards: [{ at: 0, title: 'The jetty', tags: ['chase', 'harbour'] }] },
      { content: 'Mara walked alone along the wall.' },
    ]);
    fireEvent.click(document.getElementById('btnInsights')!);
    const counts = await waitFor(() => { const d = document.getElementById('houseCounts') as HTMLDetailsElement | null; expect(d).not.toBeNull(); return d!; }, { timeout: 20_000 });
    expect(document.getElementById('houseScenesTable')).toBeNull();
    await act(async () => { counts.open = true; fireEvent(counts, new Event('toggle')); });
    await waitFor(() => expect(document.getElementById('houseScenesTable')).not.toBeNull());
    expect(document.getElementById('houseScenesTable')!.textContent).toContain('The jetty');
    expect(document.getElementById('houseScenesTable')!.textContent).toContain('chase, harbour');
    expect(document.getElementById('houseWhereTable')!.textContent).toContain('Mara');
    expect(document.getElementById('houseWhereTable')!.textContent).toContain('Tomas');
  });

  it('a read-only Agora member can look through what she found, and has no way to change anything', async () => {
    await openBook([{ content: 'Mara saw that her hand was not steady.\n\nShe heard the sea.' }]);
    const circleBook: AgoraBookDetails = {
      agoraBookId: 'ag-book-1', manuscriptId: 'ms-1', ownerId: 'user-owner', title: 'Circle Book', role: 'reviewer', readOnly: true, readOnlyReason: 'reviewer',
      readOnlyMessage: null, paid: true, accessState: 'subscribed', maxMembers: 25, members: [], invites: [],
    };
    await ask();
    await act(async () => setActiveAgoraBook(circleBook));
    await waitFor(() => expect(labels()).not.toContain('It’s fine'));
    expect(card()).not.toBeNull();
    for (const x of ['Use this', 'Let me fix it', 'Take it out']) expect(labels()).not.toContain(x);
    press('What I’ve told her');
    expect(labels()).not.toContain('Tell her something');
    expect(panel().querySelectorAll('form')).toHaveLength(0);
  });
});
