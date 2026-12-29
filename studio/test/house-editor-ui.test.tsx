import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { fixtures } from './fixtures';

/* Aris's panel beside the page: opened by its button only, one finding at a time, and what the writer tells her. */

type Rec = Record<string, unknown>;
// jsdom draws nothing; ProseMirror asks where the selection stands to scroll to it
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  for (const d of await indexedDB.databases())
    if (d.name) await new Promise<void>((res) => { const r = indexedDB.deleteDatabase(d.name!); r.onsuccess = r.onerror = r.onblocked = () => res(); });
});

const TEXT = [
  'She saw that the lamp was out. Rain fell on the roof.\n\n“The forged will is mine,” said Tomas.',
  'He found the drawer. She noticed that the sea was loud.',
];
async function open(lang = 'en') {
  const book = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book) as Rec & { sections: Rec[]; meta: Rec };
  const body = book.sections.find((s) => s.kind === 'body')!;
  book.meta.language = lang;
  book.sections = TEXT.map((content, i) => ({ ...structuredClone(body), id: 'sec' + (i + 1), type: 'chapter', number: String(i + 1), title: 'Part ' + (i + 1), content, scenes: [] }));
  book.activeId = 'sec1';
  delete book.bible;
  await importToDevice(book);
  render(<LocaleProvider initial="en"><App /></LocaleProvider>);
  await waitFor(() => expect(document.getElementById('btnHouseEditor')!.getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
}
const panel = () => document.getElementById('houseEditorPanel');
const card = () => panel()?.querySelector<HTMLElement>('.ared-card') ?? null;
const say = () => panel()!.querySelector('.ared-say')!.textContent;
const press = (label: string, el: Element = panel()!) => {
  const b = [...el.querySelectorAll('button')].find((x) => x.textContent === label);
  if (!b) throw new Error(`no button "${label}" in: ${el.textContent}`);
  fireEvent.click(b);
};
const set = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
const lit = () => [...document.querySelectorAll('.ared-lit')].map((x) => x.textContent).join('');
async function call() {
  fireEvent.click(document.getElementById('btnHouseEditor')!);
  await waitFor(() => expect(document.getElementById('houseRead') ?? panel()?.querySelector('.ared-main p')).not.toBeNull(), { timeout: 20_000 });
}
async function ask(id = 'houseRead') {
  await call();
  fireEvent.click(document.getElementById(id)!);
  await waitFor(() => expect(panel()!.querySelector('.ared-card, .ared-main .ared-say')).not.toBeNull(), { timeout: 20_000 });
}
async function tell(kind: string) {
  await call();
  press('What I’ve told her');
  press('Tell her something');
  fireEvent.click(panel()!.querySelector(`[data-tell="${kind}"]`)!);
}

describe('Aris’s panel', () => {
  it('nothing until she is called; one finding at a time, its words lit up on the page; nothing sent anywhere', async () => {
    const sent = vi.spyOn(globalThis, 'fetch');
    await open();
    expect(panel()).toBeNull();
    await call();
    expect(say()).toBe('I’m Aris, Beuk’s own editor.');
    expect(card()).toBeNull();
    fireEvent.click(document.getElementById('houseRead')!);
    await waitFor(() => expect(card()).not.toBeNull());
    expect(panel()!.querySelectorAll('.ared-card')).toHaveLength(1);
    expect(card()!.querySelectorAll('.ared-dots i')).toHaveLength(2);
    // two answers and a way to put it off, nothing else
    expect([...card()!.querySelectorAll('.ared-acts button')].map((b) => b.textContent)).toEqual(['Use this', 'It’s fine', 'Later']);
    await waitFor(() => expect(lit()).toBe(card()!.querySelector('del')!.textContent));
    // the studio asks its own server for its settings as it starts; no request ever carries the book's words
    for (const [url, init] of sent.mock.calls) expect(String(url) + String(init?.body ?? '')).not.toMatch(/lamp|forged|the sea was loud/);
  });

  it('it’s fine: gone when she reads again, Undo brings it straight back, and Put away can bring it back later', async () => {
    await open();
    await ask();
    const firstSaid = say();
    press('It’s fine');
    await waitFor(() => expect(say()).not.toBe(firstSaid));
    press('Undo');
    await waitFor(() => expect(say()).toBe(firstSaid));
    press('It’s fine');
    await waitFor(() => expect(say()).not.toBe(firstSaid));
    press('It’s fine');
    await waitFor(() => expect(say()).toBe('That’s everything.'));
    press('Read again');
    await waitFor(() => expect(say()).toBe('I found nothing to ask about.'));
    press('What I’ve told her');
    expect(document.getElementById('houseAway')!.querySelectorAll('li')).toHaveLength(2);
    press('Bring back', document.getElementById('houseAway')!);
    await waitFor(() => expect(document.getElementById('houseAway')!.querySelectorAll('li')).toHaveLength(1));
    press('Read my book');
    await waitFor(() => expect(card()).not.toBeNull());
    expect(card()!.querySelectorAll('.ared-dots i')).toHaveLength(1);
  });

  it('Later puts a finding at the back, and answers nothing', async () => {
    await open();
    await ask();
    const a = say();
    press('Later');
    await waitFor(() => expect(say()).not.toBe(a));
    press('Later');
    await waitFor(() => expect(say()).toBe(a));
    expect(card()!.querySelectorAll('.ared-dots i.is-done')).toHaveLength(0);
  });

  it('only this chapter: the other chapter is not asked about', async () => {
    await open();
    await ask('houseReadHere');
    expect(say()).toContain('“saw”');
    expect(card()!.querySelectorAll('.ared-dots i')).toHaveLength(1);
    press('It’s fine');
    await waitFor(() => expect(say()).toBe('That’s everything.'));
  });

  it('closed, it is gone and nothing stays lit; the button opens and closes it', async () => {
    await open();
    await ask();
    await waitFor(() => expect(lit()).not.toBe(''));
    fireEvent.click(document.getElementById('btnHouseEditor')!);
    await waitFor(() => expect(panel()).toBeNull());
    expect(lit()).toBe('');
    expect(document.getElementById('btnHouseEditor')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('told of a secret, she asks about the line spoken too early, and forgets it when asked to', async () => {
    await open();
    await tell('secret');
    const remember = () => [...panel()!.querySelectorAll('button')].find((b) => b.textContent === 'Remember this')!;
    expect(remember().disabled).toBe(true);
    set('houseWho', 'Tomas');
    set('houseThing', 'forged will, false will');
    set('houseUntil', 'sec2');
    fireEvent.click(remember());
    await waitFor(() => expect(document.getElementById('houseTold')).not.toBeNull());
    expect(document.getElementById('houseTold')!.textContent).toContain('Tomas doesn’t know about “forged will”, “false will”. Finds out in: ');
    press('Read my book');
    await waitFor(() => expect(card()).not.toBeNull());
    for (let i = 0; i < 3 && card()!.dataset.kind !== 'secret'; i++) press('Later');
    expect(say()).toBe('Tomas talks about “forged will” here. You told me Tomas doesn’t know yet.');
    press('What I’ve told her');
    press('Forget');
    await waitFor(() => expect(document.getElementById('houseTold')).toBeNull());
  });

  it('every kind of thing she can be told is kept, and listed as the sentence it was told in', async () => {
    await open();
    const fill: Record<string, [string, string][]> = {
      hurt: [['houseWho', 'Tomas'], ['housePart', 'wrist']],
      gone: [['houseWho', 'Tomas']],
      lost: [['houseWho', 'Tomas'], ['houseThing', 'lantern, lamp']],
      voice: [['houseWho', 'Tomas'], ['houseWords', 'reckon'], ['houseShorten', 'never']],
      call: [['houseThing', 'the Meridian'], ['houseWords', 'boat, ship']],
    };
    await call();
    press('What I’ve told her');
    let n = 0;
    for (const [kind, blanks] of Object.entries(fill)) {
      press('Tell her something');
      fireEvent.click(panel()!.querySelector(`[data-tell="${kind}"]`)!);
      for (const [id, v] of blanks) set(id, v);
      press('Remember this');
      n++;
      await waitFor(() => expect(document.getElementById('houseTold')?.querySelectorAll('li')).toHaveLength(n));
    }
    const all = document.getElementById('houseTold')!.textContent!;
    expect(all).toContain('Tomas gets a hurt wrist in ');
    expect(all).toContain('Tomas leaves the story in ');
    expect(all).toContain('Tomas no longer has “lantern”, “lamp” after ');
    expect(all).toContain('Tomas never says “reckon”.');
    expect(all).toContain('“the Meridian” is never called “boat”, “ship”.');
  });

  it('a book in French: she says she looks only for repeats, and takes nothing told', async () => {
    await open('fr');
    await call();
    expect(panel()!.textContent).toContain('In this book she looks only for phrases that come back and sentences that keep beginning the same way.');
    press('What I’ve told her');
    expect([...panel()!.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Tell her something');
  });
});
