import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { acceptSuggestions } from '../src/revision/accept';
import { placedSuggestions, suggestDecoStats } from '../src/revision/plugin';
import { cleanupChapters, key, mountChapter, posOf, tick, type } from './suggest-harness';
import { stubLayout } from './caret-pair';
import { ghostKey, ghostPlugin, insertGhost, showGhost } from '../src/aris/ghost';

/* BEUK:suggest, step 4 (design: "Showing it"). The decorations are placed from the records and mapped through
   transactions: typing costs no full re-placing however many suggestions are open (counted: suggestDecoStats.full is
   every record placed again, .one a single record placed again). A click on a suggestion's words never takes focus
   onto them (review K1, the widget-focus bug). Right-to-left: the words carry their own direction (dir=auto), and
   Suggest-then-Accept gives what Write mode gives in Arabic too. A join (a block break suggested away) shows a struck
   pilcrow. */

beforeAll(stubLayout);
afterEach(cleanupChapters);

const sel = (ed: Editor, from: number, to = from) => ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
const WORDS = Array.from({ length: 24 }, (_, i) => `word${String.fromCharCode(97 + i)}`);
const TEXT = [WORDS.slice(0, 12).join(' ') + '.', WORDS.slice(12).join(' ') + '.', 'The last paragraph, where the writer types.'].join('\n\n');

async function twentyOpen() {
  const c = mountChapter(TEXT);
  c.setMode('suggest');
  for (const w of WORDS.slice(0, 20)) {
    sel(c.ed, posOf(c.ed, w, 0), posOf(c.ed, w, w.length));
    await type(c.ed, w.toUpperCase());
  }
  await tick();
  expect(c.revisions()).toHaveLength(20);
  expect(placedSuggestions(c.ed.state).size).toBe(20);
  return c;
}

describe('typing costs no re-placing of the open suggestions (20 open)', () => {
  it('Write mode, typing elsewhere: 0 full re-placings, 0 single ones; the 20 stay drawn where they were', async () => {
    const c = await twentyOpen();
    c.setMode('write');
    await tick();
    sel(c.ed, posOf(c.ed, 'writer', 0));
    const f0 = suggestDecoStats.full;
    const o0 = suggestDecoStats.one;
    await type(c.ed, 'quick ');
    await key(c.ed, 'Backspace');
    expect(suggestDecoStats.full - f0).toBe(0);
    expect(suggestDecoStats.one - o0).toBe(0);
    expect(c.ed.view.dom.querySelectorAll('.ms-rev-ins')).toHaveLength(20);
    // mapped, not guessed: each still covers its own word
    for (const [id, p] of placedSuggestions(c.ed.state)) {
      const r = c.revisions().find((x) => x.id === id)!;
      expect(c.ed.state.doc.textBetween(p.from, p.to)).toBe(r.original);
    }
  });

  it('Suggest mode, typing into one suggestion: 0 full re-placings, one single re-placing per keystroke (that suggestion)', async () => {
    const c = await twentyOpen();
    const f0 = suggestDecoStats.full;
    const o0 = suggestDecoStats.one;
    const t = await (async () => {
      // the caret is just after the last suggestion's words: typing grows it
      await type(c.ed, 'xyz');
      return 3;
    })();
    await tick();
    expect(suggestDecoStats.full - f0).toBe(0);
    expect(suggestDecoStats.one - o0).toBe(t);
    expect(c.revisions()).toHaveLength(20);
    expect(c.revisions().some((r) => r.proposed.endsWith('xyz'))).toBe(true);
  });
});

describe('the widget-focus fix (review K1)', () => {
  it("a mousedown on a suggestion's words keeps focus in the page and puts the caret at them", async () => {
    const c = mountChapter('Alpha beta gamma.');
    c.setMode('suggest');
    sel(c.ed, posOf(c.ed, 'beta', 0));
    await type(c.ed, 'new ');
    await tick();
    const w = c.ed.view.dom.querySelector('.ms-rev-ins') as HTMLElement;
    expect(w.textContent).toBe('new ');
    c.ed.view.focus();
    sel(c.ed, 1);
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    w.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(w.contains(document.activeElement)).toBe(false);
    expect(c.ed.state.selection.from).toBe(posOf(c.ed, 'beta', 0));
    expect(c.text()).toBe('Alpha beta gamma.');
  });
});

describe('right to left', () => {
  it('an Arabic chapter: the words are drawn with their own direction, and Accept gives what Write mode gives', async () => {
    const AR = 'كان البحر هادئا.\n\nثم جاءت الريح.';
    const w = mountChapter(AR, { dir: 'rtl' });
    sel(w.ed, posOf(w.ed, 'هادئا', 0));
    await type(w.ed, 'جدا ');
    const want = w.text();
    const s = mountChapter(AR, { dir: 'rtl' });
    s.setMode('suggest');
    sel(s.ed, posOf(s.ed, 'هادئا', 0));
    await type(s.ed, 'جدا ');
    await tick();
    const ins = s.ed.view.dom.querySelector('.ms-rev-ins') as HTMLElement;
    expect(ins.getAttribute('dir')).toBe('auto');
    expect(ins.textContent).toBe('جدا ');
    expect(s.text()).toBe(AR);
    acceptSuggestions(s.ed, s.spine, s.sec, null);
    expect(s.text()).toBe(want);
  });

  /* The flake the case above had (2026-12-11: 'جدا' drawn for 'جدا '): the insertion widget was keyed on the record's
     updatedAt, a millisecond ISO time. Two keystrokes in one millisecond left the key unchanged, so ProseMirror kept
     the old widget and its old words. The clock pinned makes every keystroke land in one millisecond. */
  it('the words drawn follow every keystroke, however many land in one millisecond (the clock pinned)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T12:00:00.000Z') });
    try {
      const s = mountChapter('كان البحر هادئا.', { dir: 'rtl' });
      s.setMode('suggest');
      sel(s.ed, posOf(s.ed, 'هادئا', 0));
      await type(s.ed, 'جدا ');
      await tick();
      expect(s.revisions().map((r) => r.proposed)).toEqual(['جدا ']);
      expect([...s.ed.view.dom.querySelectorAll('.ms-rev-ins')].map((x) => x.textContent)).toEqual(['جدا ']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a join is shown', () => {
  it('Backspace at a paragraph start in Suggest mode draws a struck pilcrow where the break would go', async () => {
    const c = mountChapter('First para.\n\nSecond para.');
    c.setMode('suggest');
    sel(c.ed, posOf(c.ed, 'Second', 0));
    await key(c.ed, 'Backspace');
    await tick();
    expect(c.revisions()).toHaveLength(1);
    expect(c.ed.view.dom.querySelector('.ms-rev-pilcrow')?.textContent).toBe('¶');
    expect(c.text()).toBe('First para.\n\nSecond para.');
  });
});

describe("the assistant's proposal inserted in Suggest mode (review m5)", () => {
  it('is one suggestion and the proposal goes: a second Insert finds none', async () => {
    const TWO = ['First para.', 'Second para.'].join('\n\n');
    const c = mountChapter(TWO);
    c.ed.registerPlugin(ghostPlugin(c.ed));
    c.setMode('suggest');
    showGhost(c.ed, posOf(c.ed, 'para', 4), ' Added words.', () => undefined);
    expect(ghostKey.getState(c.ed.state)).not.toBeNull();
    expect(insertGhost(c.ed, ' Added words.')).not.toBeNull();
    await tick();
    expect(c.text()).toBe(TWO);
    expect(c.revisions().map((r) => r.proposed)).toEqual([' Added words.']);
    expect(ghostKey.getState(c.ed.state)).toBeNull();
    expect(insertGhost(c.ed, ' Added words.')).toBeNull();
    expect(c.revisions()).toHaveLength(1);
  });
});
