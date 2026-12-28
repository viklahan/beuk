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
    open: note('open'), make: note('make'), stop: note('stop'), setFine: note('setFine'), setVoice: note('setVoice'), setWho: note('setWho'), forget: note('forget'), dropVoices: note('dropVoices'),
  };
  return m;
});
vi.mock('../src/audiobook/maker', () => ({ makerOf: () => fake }));
vi.mock('../src/book/BookProvider', () => ({ useBook: () => ({ book: { id: 'b' } }) }));

const row = (over: Partial<Row> = {}): Row => ({ id: 's1', name: '01 One', title: 'One', kind: 'section', pieces: 10, done: 0, state: 'wait', checked: null, faults: [], mp3: null, starts: [], ...over });
const look = (over: Partial<Look> = {}): Look => ({
  phase: 'new', bar: null, title: 'The Bell', minutes: 400, rows: [row()], cast: [], doubts: [], toFetch: 217_800_000, fetched: 0, pieces: 10, done: 0, speed: null, secondsLeft: null, fine: false, takes: null, error: '', changed: false,
  ...over,
});
const person = (id: string, voice: string) => ({ id, name: id, aliases: [], sex: 'man' as const, age: 'adult' as const, evidence: '', lines: 3, voice });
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
  it('a line it was not sure of: one tap says who speaks', () => {
    const line = { id: 'l1', text: '“It starts here.”', spoken: 'It starts here.', who: 'tom', sure: false, why: '', as: 'speech', pauseAfterMs: 300 };
    show({ cast: [person('narrator', 'arthur'), person('tom', 'walter'), person('mara', 'ivy')], doubts: [{ name: 's1:x', line, section: 'One', before: '', after: '' }] as unknown as Look['doubts'] });
    fireEvent.click(Array.from(document.querySelectorAll('#abDoubts button')).find((b) => b.textContent === 'mara')!);
    expect(fake.calls).toContainEqual(['setWho', 's1:x', 'mara']);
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
