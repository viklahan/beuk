import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetAgoraState, setActiveAgoraBook, type AgoraBookDetails } from '../src/agora/index';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { ALWAYS_KEY } from '../src/houseEditor/store';
import * as cutting from '../src/houseEditor/suggestCut';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { fixtures } from './fixtures';

/* Part 1 UI tests: dismissal reasons, learning taste after 3 dismissals, "In all my books" persistence,
   closed "Why this?" audit trail, "Suggest the cut" leaving chapter text untouched, Counts tables (1.10 & 1.17),
   and read-only Agora member hiding every writing control. */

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

const room = () => document.getElementById('modalHouseEditor');
async function ask() {
  fireEvent.click(document.getElementById('btnHouseEditor')!);
  await waitFor(() => expect(room()!.querySelector('.ared-body, .ins-none')).not.toBeNull(), { timeout: 20_000 });
}
const flags = () => [...room()!.querySelectorAll<HTMLElement>('.ared-flags > li')];
const button = (el: Element, label: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === label);

describe('Part 1 room UI', () => {
  it('one-tap dismiss offers optional reasons, three non-fixed dismissals offer "Never in this book" first, and "Why this?" starts closed', async () => {
    await openBook([
      {
        content: [
          'Mara saw the lamp flicker.',
          'Mara saw the door open.',
          'Mara saw the tide rise.',
          'Mara saw the boat drift.',
        ].join('\n\n'),
      },
    ]);
    await ask();
    // Every flag card has a closed "Why this?" audit trail
    const why = flags()[0]!.querySelector<HTMLDetailsElement>('.ared-why');
    expect(why).not.toBeNull();
    expect(why!.open).toBe(false);
    expect(why!.textContent).toContain('Her check: Filter word (version 1)');

    // Leave 3 separate "saw" passages one by one, tagging the first with a reason
    for (let i = 0; i < 3; i++) {
      const card = flags()[0]!;
      fireEvent.click(button(card, 'Leave this one')!);
      if (i === 0) {
        const reasonBtn = await waitFor(() => {
          const b = button(room()!, 'I meant it');
          expect(b).toBeTruthy();
          return b!;
        });
        fireEvent.click(reasonBtn);
      }
      await waitFor(() => expect(flags()).toHaveLength(3 - i));
    }

    // 4th passage is NOT silenced, and offers "Never in this book" BEFORE "Leave this one"
    expect(flags()).toHaveLength(1);
    const fourth = flags()[0]!;
    expect(fourth.getAttribute('data-prefer')).toBe('book');
    const actLabels = [...fourth.querySelectorAll('.ared-acts button')].map((b) => b.textContent);
    expect(actLabels.indexOf('Never in this book')).toBeLessThan(actLabels.indexOf('Leave this one'));
    expect(document.getElementById('houseAway')!.textContent).toContain('I meant it');
  });

  it('"In all my books, on this device" survives a reload and can be taken back', async () => {
    const text = 'Mara saw that the lamp was low.\n\nTomas noticed that the bell was cracked.';
    const view = await openBook([{ content: text }]);
    await ask();
    const sawCard = flags().find((f) => f.textContent!.includes('lamp'))!;
    fireEvent.click(button(sawCard, 'In all my books, on this device')!);
    await waitFor(() => expect(flags()).toHaveLength(1));
    expect(localStorage.getItem(ALWAYS_KEY)).toContain('"saw"');

    // Simulate reload: unmount and re-render App from IndexedDB + localStorage
    view.unmount();
    render(
      <LocaleProvider initial="en">
        <App />
      </LocaleProvider>,
    );
    await waitFor(() => expect(document.getElementById('btnHouseEditor')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
    await ask();
    expect(flags()).toHaveLength(1);
    expect(flags()[0]!.textContent).toContain('bell');

    // Bring back from Put away
    fireEvent.click(button(document.getElementById('houseAway')!, 'Bring back')!);
    await waitFor(() => expect(flags()).toHaveLength(2));
    expect(localStorage.getItem(ALWAYS_KEY)).toBeNull();
  });

  it('"Suggest the cut" records a suggestion and leaves chapter text unchanged; Counts shows Scenes and Who is where', async () => {
    await openBook([
      {
        content: 'Mara saw that her hand was not steady.\n\n“Hold fast,” said Tomas.\n\n***\n\nShe heard the sea. She felt the cold on her neck.',
        sceneCards: [{ at: 0, title: 'The jetty', tags: ['chase', 'harbour'] }],
      },
      {
        content: 'Mara walked alone along the wall.',
      },
    ]);
    await ask();

    const cutCard = flags().find((f) => f.textContent!.includes('not steady'))!;
    const heardCard = flags().find((f) => f.textContent!.includes('heard the sea'))!;
    expect(button(cutCard, 'Suggest the cut')).toBeTruthy();
    expect(button(heardCard, 'Suggest the cut')).toBeUndefined();

    fireEvent.click(button(cutCard, 'Suggest the cut')!);
    await waitFor(() => expect(button(cutCard, 'Suggested')).toBeTruthy());

    // Chapter editor still holds original words untouched
    expect(document.getElementById('manuscript')!.textContent).toContain('Mara saw that her hand was not steady.');

    // Counts: 1.10 Scenes table (words, dialogue share, tags) and 1.17 Who is where table
    const scenesTable = document.getElementById('houseScenesTable')!;
    expect(scenesTable).not.toBeNull();
    expect(scenesTable.textContent).toContain('The jetty');
    expect(scenesTable.textContent).toContain('chase, harbour');

    const whereTable = document.getElementById('houseWhereTable')!;
    expect(whereTable).not.toBeNull();
    expect(whereTable.textContent).toContain('Mara');
    expect(whereTable.textContent).toContain('Tomas');
  });

  it('Put away names what was put away in words, never by the id it is kept under', async () => {
    const para = 'Mara carried the lantern across the frozen courtyard while the watchman counted barrels beneath the crooked granary window and muttered about thieves, smugglers and the missing harbour money.';
    await openBook([{ content: para + "\n\n" + para }]);
    await ask();
    const doubled = flags().find((f) => f.getAttribute('data-kind') === 'doubled')!;
    fireEvent.click(button(doubled, 'Never in this book')!);
    await waitFor(() => expect(document.getElementById('houseAway')).not.toBeNull());
    expect(document.getElementById('houseAway')!.textContent).not.toMatch(/\bdoubled\b/);
  });

  it('a cut asked for after the words changed says so', async () => {
    await openBook([{ content: 'Mara saw that her hand was not steady.' }]);
    await ask();
    const spy = vi.spyOn(cutting, 'suggestCut').mockReturnValue(null);
    fireEvent.click(button(flags()[0]!, 'Suggest the cut')!);
    await waitFor(() => expect(flags()[0]!.textContent).toContain('These words have changed since she read them.'));
    spy.mockRestore();
  });

  it('a read-only Agora member sees none of the writing controls', async () => {
    await openBook([{ content: 'Mara saw that her hand was not steady.' }]);
    const circleBook: AgoraBookDetails = {
      agoraBookId: 'ag-book-1',
      manuscriptId: 'ms-1',
      ownerId: 'user-owner',
      title: 'Circle Book',
      role: 'reviewer',
      readOnly: true,
      readOnlyReason: 'reviewer',
      readOnlyMessage: null,
      paid: true,
      accessState: 'subscribed',
      maxMembers: 25,
      members: [],
      invites: [],
    };
    await ask();
    await act(async () => setActiveAgoraBook(circleBook));
    await waitFor(() => expect(button(room()!, 'Suggest the cut')).toBeUndefined());
    expect(flags()).toHaveLength(1);
    const r = room()!;
    expect(button(r, 'Show me')).toBeTruthy();
    expect(button(r, 'Suggest the cut')).toBeUndefined();
    expect(button(r, 'Leave this one')).toBeUndefined();
    expect(button(r, 'Never in this book')).toBeUndefined();
    expect(button(r, 'In all my books, on this device')).toBeUndefined();
    expect(r.querySelectorAll('form')).toHaveLength(0);
  });
});
