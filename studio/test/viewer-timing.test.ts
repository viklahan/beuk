// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ebookFrame, ebookPageAt, ebookPageCount, ebookSectionAt, ebookText } from '../src/viewer/ebookLayout';
import {
  CONTROLS_FADE_MS, COVER_MS, EBOOK_SLIDE_MS, PEEK_LEAVE_MS, PEEK_MS, REDUCED_FADE_MS, TURN_MS, ebookDragTurn, ebookTap, easeInOut, easeOut, peekK, releaseCompletes,
  releaseMs, releaseVelocity, turnLift, turnMs, viewerKey,
} from '../src/viewer/timing';

/* The prototype V accepted (book-viewer-proto/index.html) is the bar: these are its numbers and its rules. */
describe('the timings are the prototype’s', () => {
  it('420 ms turns, 260/220 ms peek, 900 ms cover, 240 ms reduced fade, 300 ms e-book slide, 2.4 s controls', () => {
    expect([TURN_MS, PEEK_MS, PEEK_LEAVE_MS, COVER_MS, REDUCED_FADE_MS, EBOOK_SLIDE_MS, CONTROLS_FADE_MS]).toEqual([420, 260, 220, 900, 240, 300, 2400]);
  });
  it('a held key riffles at 0.7 ×, a jump across spreads takes 1.15 ×', () => {
    expect(turnMs(false, 1)).toBe(420);
    expect(turnMs(true, 1)).toBeCloseTo(294);
    expect(turnMs(false, 5)).toBeCloseTo(483);
    expect(turnMs(false, -3)).toBeCloseTo(483);
  });
  it('the corner rises by pageH × (0.06 + 0.2 × curl); the peek moves k = pageW × (0.05 + 0.07 × curl)', () => {
    expect(turnLift(864, 0.5)).toBeCloseTo(864 * 0.16);
    expect(peekK(576, 0.5)).toBeCloseTo(576 * 0.085);
  });
  it('the easings run 0 → 1, in-out symmetric', () => {
    expect([easeInOut(0), easeInOut(0.5), easeInOut(1), easeOut(0), easeOut(1)]).toEqual([0, 0.5, 1, 0, 1]);
    expect(easeInOut(0.25) + easeInOut(0.75)).toBeCloseTo(1);
  });
});

describe('a drag released: completes, flicks or springs back (prototype endPointer)', () => {
  it('past halfway it completes; short of it, it springs back', () => {
    expect(releaseCompletes(0.51, 0, 1, false)).toBe(true);
    expect(releaseCompletes(0.49, 0, 1, false)).toBe(false);
  });
  it('a flick the turn’s way (> 0.45 px/ms) completes from 4% on; the other way it does not', () => {
    expect(releaseCompletes(0.05, -0.6, 1, false)).toBe(true); // forward: the pointer moves left
    expect(releaseCompletes(0.03, -0.6, 1, false)).toBe(false);
    expect(releaseCompletes(0.05, 0.6, 1, false)).toBe(false);
    expect(releaseCompletes(0.05, 0.6, -1, false)).toBe(true); // back: the pointer moves right
    expect(releaseCompletes(0.3, -0.44, 1, false)).toBe(false);
  });
  it('a cancelled pointer never completes', () => expect(releaseCompletes(0.9, -2, 1, true)).toBe(false));
  it('velocity is over the last 100 ms: a drag that stops and is then let go is no flick', () => {
    const moving = [{ x: 500, t: 900 }, { x: 460, t: 940 }, { x: 420, t: 980 }];
    expect(releaseVelocity(moving, 400, 1000)).toBeCloseTo(-1);
    const stopped = [{ x: 500, t: 600 }, { x: 300, t: 700 }];
    expect(releaseVelocity(stopped, 300, 1000)).toBe(0);
  });
  it('the release takes 420 × (0.3 + 0.7 × dist / 2pw), between 140 ms and 462 ms', () => {
    expect(releaseMs(0, 500)).toBe(140);
    expect(releaseMs(500, 500)).toBeCloseTo(420 * 0.65);
    expect(releaseMs(5000, 500)).toBeCloseTo(462);
  });
});

describe('the keys (#83’s reading keys, the prototype’s map)', () => {
  const k = (key: string, o: Record<string, boolean> = {}, closed = false) => viewerKey({ key, ...o }, closed);
  it('→ PageDown Space go on; ← PageUp Shift+Space go back; Home End', () => {
    expect([k('ArrowRight'), k('PageDown'), k(' ')]).toEqual(['next', 'next', 'next']);
    expect([k('ArrowLeft'), k('PageUp'), k(' ', { shiftKey: true })]).toEqual(['prev', 'prev', 'prev']);
    expect([k('Home'), k('End')]).toEqual(['home', 'end']);
  });
  it('M switches print and e-book, C the contents, F full screen; Enter opens only the closed book', () => {
    expect([k('m'), k('M'), k('c'), k('f')]).toEqual(['mode', 'mode', 'toc', 'full']);
    expect(k('Enter', {}, true)).toBe('open');
    expect(k('Enter', {}, false)).toBeNull();
  });
  it('nothing with Ctrl, Alt or Meta held (the browser’s and the system’s own)', () => {
    for (const m of ['ctrlKey', 'altKey', 'metaKey']) expect(k('ArrowRight', { [m]: true })).toBeNull();
  });
  it('Escape and other keys are not the viewer’s (Escape closes the dialog)', () => {
    expect([k('Escape'), k('a'), k('ArrowDown'), k('Tab')]).toEqual([null, null, null, null]);
  });
});

describe('the e-book: the 6-inch reader and its pages', () => {
  it('a 1440 × 900 stage holds a reader 722 px high, screen ratio 0.74, bezel 4.8%', () => {
    const z = ebookFrame(1440, 900);
    expect(z.devH).toBe(722);
    expect(z.bez).toBeCloseTo(722 * 0.048);
    expect(z.scrH).toBe(Math.round(722 - 2 * 722 * 0.048));
    expect(z.scrW).toBe(Math.round((722 - 2 * 722 * 0.048) * 0.74));
  });
  it('the device is never taller than 1040 px, and never wider than the stage', () => {
    expect(ebookFrame(2560, 2000).devH).toBe(1040);
    const narrow = ebookFrame(390, 900);
    expect(narrow.devW).toBeLessThanOrEqual(390 - 40 + 1e-9);
  });
  it('the text box: padding 7.5% / 7% / 7.5%, the gap 2 × padX (one screen = one page), type 17 px at a 560 px screen', () => {
    const t = ebookText(560, 760);
    expect([t.padX, t.padT, t.padB, t.gap, t.W, t.fontPx]).toEqual([42, 53, 57, 84, 476, 17]);
    expect(t.W + t.gap).toBe(560);
    expect(ebookText(560, 760, 1.2).fontPx).toBeCloseTo(20.4);
  });
  it('pages are counted from the flow’s width: n columns of a 560 px step are n pages', () => {
    const padX = 42, step = 560;
    for (const n of [1, 2, 10, 144]) expect(ebookPageCount(n * step - 2 * padX, padX, step)).toBe(n);
    expect(ebookPageCount(0, padX, step)).toBe(1);
  });
  it('chapters start on their own page, and the page shown names the chapter it is in', () => {
    const starts = [0, 3, 3, 9].map((p) => ebookPageAt(p * 560, 560, 12));
    expect(starts).toEqual([0, 3, 3, 9]);
    expect([0, 2, 3, 8, 9, 11].map((p) => ebookSectionAt(starts, p))).toEqual([0, 0, 2, 2, 3, 3]);
    expect(ebookPageAt(99 * 560, 560, 12)).toBe(11);
  });
  it('a drag turns past 18% of a page or faster than 0.4 px/ms; a tap in the first 30% goes back', () => {
    expect(ebookDragTurn(-120, 0, 560, false)).toBe(1);
    expect(ebookDragTurn(120, 0, 560, false)).toBe(-1);
    expect(ebookDragTurn(-80, 0, 560, false)).toBe(0);
    expect(ebookDragTurn(-20, -0.5, 560, false)).toBe(1);
    expect(ebookDragTurn(-300, -2, 560, true)).toBe(0);
    expect([ebookTap(0.1), ebookTap(0.29), ebookTap(0.31), ebookTap(0.9)]).toEqual([-1, -1, 1, 1]);
  });
});
