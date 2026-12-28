import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudiobookSection } from '../src/audiobook/AudiobookSection';
import type { Look, Row } from '../src/audiobook/maker';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { DialogStackProvider } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';

/* What the audiobook's screen says and offers in each state, over a maker that only holds a state. The making itself is
   test/audiobook-maker.test.ts, the whole of it in a browser e2e/audiobook.mjs. */
const fake = vi.hoisted(() => {
  const heard = new Set<() => void>(), calls: unknown[][] = [];
  const note = (name: string) => (...a: unknown[]) => (calls.push([name, ...a]), Promise.resolve());
  const m = {
    look: {} as unknown,
    calls,
    subscribe: (f: () => void) => (heard.add(f), () => heard.delete(f)),
    set: (l: unknown) => { m.look = l; heard.forEach((f) => f()); },
    canHear: () => true, roomNeeded: () => 2.04e9, linesOf: () => [],
    open: note('open'), make: note('make'), stop: note('stop'), setFine: note('setFine'), setVoice: note('setVoice'), setWho: note('setWho'), setKind: note('setKind'), setSay: note('setSay'), names: () => [{ word: 'Siobhan', count: 12, own: '', known: 'Shevawn' }, { word: 'Mara', count: 3, own: 'MAH-ra', known: '' }], hearName: note('hearName'), addPerson: note('addPerson'), soundsRight: note('soundsRight'), again: note('again'), hearLine: (...a: unknown[]) => (fake.calls.push(['hearLine', ...a]), new Promise(() => {})), forget: note('forget'), dropVoices: note('dropVoices'),
  };
  return m;
});
vi.mock('../src/audiobook/maker', () => ({ makerOf: () => fake }));
vi.mock('../src/book/BookProvider', () => ({ useBook: () => ({ book: { id: 'b' } }) }));

const row = (over: Partial<Row> = {}): Row => ({ id: 's1', name: '01 One', title: 'One', kind: 'section', pieces: 10, done: 0, state: 'wait', checked: null, faults: [], mp3: null, starts: [], ...over });
const look = (over: Partial<Look> = {}): Look => ({
  phase: 'new', bar: null, title: 'The Bell', minutes: 400, rows: [row()], cast: [], doubts: [], people: [], listen: [], toFetch: 217_800_000, fetched: 0, pieces: 10, done: 0, speed: null, secondsLeft: null, fine: false, takes: null, error: '', changed: false,
  ...over,
});
const person = (id: string, voice: string) => ({ id, name: id, aliases: [], sex: 'man' as const, age: 'adult' as const, evidence: '', lines: 3, voice, untold: false, kind: null, settled: false });
const show = (over: Partial<Look> = {}) => {
  fake.look = look(over);
  return render(<LocaleProvider initial="en"><ToastProvider><DialogStackProvider><AudiobookSection /></DialogStackProvider></ToastProvider></LocaleProvider>);
};
const text = (): string => document.querySelector('.ab')!.textContent!;
beforeEach(() => void (fake.calls.length = 0));
afterEach(cleanup);

describe('the audiobook’s screen', () => {
  it('says before anything what it takes, and guesses no time on a device it never timed', () => {
    show();
    const facts = document.getElementById('abFacts')!.textContent!;
    expect(facts).toMatch(/218 MB/);
    expect(facts).toMatch(/2\.0 GB/);
    expect(facts).toMatch(/depends on this device/);
    expect(text()).toMatch(/Audible \(ACX\) does not take them/);
    fireEvent.click(document.getElementById('abMake')!);
    expect(fake.calls.map((c) => c[0])).toContain('make');
    act(() => fake.set(look({ toFetch: 0, speed: 2, secondsLeft: 12_000 })));
    expect(document.getElementById('abFacts')!.textContent).not.toMatch(/depends on this device|MB/);
  });
  it('shows what the voices may not be used for, word for word, with the licence', () => {
    show();
    const more = Array.from(document.querySelectorAll('details')).find((d) => d.querySelector('a[href*="audiobook-voices"]'))!;
    expect(more.querySelectorAll('ul[lang="en"] li')).toHaveLength(13);
    expect(more.querySelectorAll('a[href^="/studio/audiobook-voices/"]')).toHaveLength(2);
  });
  it('a book it cannot make: why, and no button', () => {
    show({ bar: 'language' });
    expect(document.getElementById('abBar')!.textContent).toMatch(/English only/);
    expect(document.getElementById('abMake')).toBeNull();
  });
  it('the finer sound stands with the voices, off, with its own time, and waits while a book is made', () => {
    show({ cast: [person('narrator', 'arthur')], takes: { plain: 7200, fine: 10_800 } });
    const box = document.getElementById('abFine') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.closest('#abCast')).not.toBeNull();
    expect(box.closest('label')!.textContent).toMatch(/About 3 h.* against 2 h/);
    fireEvent.click(box);
    expect(fake.calls).toContainEqual(['setFine', true]);
    act(() => fake.set(look({ phase: 'recording', cast: [person('narrator', 'arthur')] })));
    expect((document.getElementById('abFine') as HTMLInputElement).disabled).toBe(true);
    expect(document.getElementById('abStop')).not.toBeNull();
    expect(document.getElementById('abMake')).toBeNull();
  });
  it('people the text does not tell of: asked before the button, most lines first, one tap each', () => {
    const cast = [person('narrator', 'arthur'), { ...person('pip', 'clara'), untold: true, lines: 4 }, { ...person('jeanne', 'toby'), untold: true, lines: 90 }, person('tom', 'walter')];
    show({ cast });
    const box = document.getElementById('abUntold') as HTMLDetailsElement;
    expect(box.open).toBe(true);
    expect(box.querySelector('summary')!.textContent).toMatch(/2 to choose/);
    expect(Array.from(box.querySelectorAll('li')).map((l) => l.getAttribute('data-who'))).toEqual(['jeanne', 'pip']);
    expect(box.compareDocumentPosition(document.getElementById('abMake')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(Array.from(box.querySelectorAll('li[data-who="pip"] button')).find((b) => b.textContent === 'Boy')!);
    expect(fake.calls).toContainEqual(['setKind', 'pip', 'boy']);
    act(() => fake.set(look({ cast: cast.map((c) => (c.id === 'pip' ? { ...c, kind: 'boy' as const, settled: true } : c)) })));
    expect(box.querySelector('summary')!.textContent).toMatch(/1 to choose/);
    expect(box.querySelector('li[data-who="pip"] [aria-pressed="true"]')!.textContent).toBe('Boy');
    cleanup();
    show({ cast: [person('narrator', 'arthur'), person('tom', 'walter')] });
    expect(document.getElementById('abUntold')).toBeNull();
  });
  it('a recording that may miss words is shown, to be heard, passed or made again', () => {
    vi.stubGlobal('AudioContext', class { currentTime = 0; resume = async () => {}; close = async () => {}; });
    show({ phase: 'done', listen: [{ section: 's1', line: 'l3', text: 'Seven. Eight. Nine.', keys: ['k1', 'k2'] }] });
    const box = document.getElementById('abListen') as HTMLDetailsElement;
    expect(box.open).toBe(true);
    expect(box.textContent).toMatch(/Lines to listen to \(1\).*Some words may be missing.*Seven\. Eight\. Nine\./);
    const [hear, right, again] = Array.from(box.querySelectorAll('button'));
    fireEvent.click(hear!);
    expect(fake.calls).toContainEqual(['hearLine', 's1', 'l3']);
    fireEvent.click(right!);
    expect(fake.calls).toContainEqual(['soundsRight', ['k1', 'k2']]);
    fireEvent.click(again!);
    expect(fake.calls).toContainEqual(['again', 's1', 'l3']);
    act(() => fake.set(look({ phase: 'done' })));
    expect(document.getElementById('abListen')).toBeNull();
  });
  it('while the book is read it says so and offers nothing; a reader that did not start is said, not hidden', () => {
    show({ phase: 'opening' });
    expect(document.getElementById('abReading')!.textContent).toBe('Reading your book…');
    expect(document.getElementById('abMake')).toBeNull();
    act(() => fake.set(look({ bar: 'reader', error: 'the reader did not start' })));
    expect(document.getElementById('abBar')!.textContent).toMatch(/could not be read.*Reload the page/);
    expect(text()).toContain('the reader did not start');
    expect(document.getElementById('abReading')!.textContent).toBe('');
    expect(document.getElementById('abMake')).toBeNull();
  });
  it('the names and how each is said: Beuk’s own way shown, the writer’s written over it once, on leaving the box', () => {
    show({ cast: [person('narrator', 'arthur')], toFetch: 0 });
    const list = document.getElementById('abNames') as HTMLDetailsElement;
    expect(list.querySelectorAll('li')).toHaveLength(0); // read only when it is opened
    list.open = true;
    fireEvent(list, new Event('toggle'));
    const [a, b] = Array.from(list.querySelectorAll('input'));
    expect(a!.placeholder).toBe('Shevawn');
    expect(list.textContent).toMatch(/In the book: 12 · said like “Shevawn”/);
    expect(b!.value).toBe('MAH-ra');
    fireEvent.blur(b!);
    expect(fake.calls.filter((c) => c[0] === 'setSay')).toEqual([]);
    fireEvent.change(a!, { target: { value: ' Shivonne ' } });
    fireEvent.blur(a!);
    fireEvent.change(b!, { target: { value: '' } });
    fireEvent.blur(b!);
    expect(fake.calls.filter((c) => c[0] === 'setSay')).toEqual([['setSay', 'Siobhan', 'Shivonne'], ['setSay', 'Mara', '']]);
    expect(list.textContent).not.toMatch(/said like/);
  });
  it('a line it was not sure of: one tap says who speaks', () => {
    const doubt = { faint: true, names: ['s1:x', 's1:y'], parts: [{ text: '“It starts here,”', asked: true }, { text: 'said Tom,', asked: false }, { text: '“not there.”', asked: true }], who: 'tom', sure: false, why: '', section: 'One', before: '', after: '', near: ['tom', 'mara', 'narrator'] };
    show({ cast: [person('narrator', 'arthur'), person('tom', 'walter'), person('mara', 'ivy'), person('hale', 'toby')], people: [person('narrator', 'arthur'), person('tom', 'walter'), person('mara', 'ivy'), person('hale', 'toby')], doubts: [{ ...doubt, faint: false, names: ['s1:z'] }, doubt] });
    // those the narrator reads for now; and apart, those that have a voice already
    expect(document.querySelector('#abDoubts summary')!.textContent).toBe('Who says this? (1 to check)');
    expect(document.getElementById('abDoubts')!.textContent).toMatch(/The narrator reads these lines until you choose/);
    expect(document.querySelector('#abChecks summary')!.textContent).toBe('Lines worth a check (1)');
    expect(document.getElementById('abDoubts')!.compareDocumentPosition(document.getElementById('abChecks')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelectorAll('#abMake')).toHaveLength(1);
    expect(Array.from(document.querySelectorAll('#abDoubts b')).map((b) => b.textContent!.trim())).toEqual(['“It starts here,”', '“not there.”']);
    fireEvent.click(Array.from(document.querySelectorAll('#abDoubts button')).find((b) => b.textContent === 'mara')!);
    expect(fake.calls).toContainEqual(['setWho', ['s1:x', 's1:y'], 'mara']);
    // the few near it are buttons; everyone else is in the one menu, and someone the reader did not find can be added
    expect(Array.from(document.querySelectorAll('#abDoubts .ab-tools button')).map((b) => b.textContent)).toEqual(['tom', 'mara', 'Narrator']);
    const menu = document.querySelector<HTMLSelectElement>('#abDoubts select')!;
    expect(Array.from(menu.options).map((o) => o.textContent)).toEqual(['Someone else', 'hale', 'Add someone…']);
    fireEvent.change(menu, { target: { value: 'hale' } });
    expect(fake.calls).toContainEqual(['setWho', ['s1:x', 's1:y'], 'hale']);
    fireEvent.change(menu, { target: { value: '+' } });
    const add = document.querySelector<HTMLFormElement>('#abDoubts form')!, name = add.querySelector<HTMLInputElement>('input[type="text"]')!;
    expect(document.activeElement).toBe(name);
    fireEvent.keyDown(name, { key: 'Escape' });
    expect(document.querySelector('#abDoubts form')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('#abDoubts select'));
    fireEvent.change(document.querySelector('#abDoubts select')!, { target: { value: '+' } });
    fireEvent.change(document.querySelector('#abDoubts input[type="text"]')!, { target: { value: 'the postman' } });
    fireEvent.click(Array.from(document.querySelectorAll('#abDoubts form label')).find((l) => l.textContent === 'Man')!.querySelector('input')!);
    fireEvent.submit(document.querySelector('#abDoubts form')!);
    expect(fake.calls).toContainEqual(['addPerson', 'the postman', 'man', ['s1:x', 's1:y']]);
  });
  it('a finished file shows what was measured, and says it when a number is outside the shops’ limits', () => {
    const checked = { rate: 44100, channels: 1, kbps: 192, constant: true, frames: 1, seconds: 754, rms: -20.4, peak: -3.8, floor: -71, ok: true };
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
    show({ phase: 'done', toFetch: 0, done: 10, rows: [row({ state: 'ready', done: 10, checked, mp3: new Blob(['x']) }), row({ id: 's2', name: '02 Two', state: 'ready', done: 10, checked: { ...checked, peak: -1 }, faults: ['peak'], mp3: new Blob(['x']) })] });
    const [a, b] = Array.from(document.querySelectorAll('.ab-numbers'));
    expect(a!.textContent).toMatch(/12:34.*20\.4.*3\.8.*71/);
    expect(a!.className).not.toContain('off');
    expect(b!.className).toContain('off');
    expect(document.getElementById('abSave')).not.toBeNull();
    fireEvent.click(document.getElementById('abDrop')!);
    expect(fake.calls).toContainEqual(['dropVoices']);
  });
  it('a stop with a reason says it in words', () => {
    show({ phase: 'failed', done: 3, error: 'QuotaExceededError' });
    expect(screen.getByRole('alert').textContent).toMatch(/space|room/i);
    expect(document.getElementById('abMake')!.textContent).toMatch(/Carry on/);
  });
});
