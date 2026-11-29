import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foldFrame } from '../src/viewer/fold';
import { createLeafStage } from '../src/viewer/leaf';

/* jsdom does not keep clip-path, so every write is read from the spies on CSSStyleDeclaration. */
const box = { x: 600, y: 100, w: 576, h: 864 };
const G = { x: 1176, y: 964 };

type Write = { style: CSSStyleDeclaration; name: string; value: string };
let sets: Write[] = [];
let removes: { style: CSSStyleDeclaration; name: string }[] = [];
let setSpy: ReturnType<typeof vi.spyOn>;
let removeSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  sets = [];
  removes = [];
  const origSet = CSSStyleDeclaration.prototype.setProperty;
  const origRemove = CSSStyleDeclaration.prototype.removeProperty;
  setSpy = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty').mockImplementation(function (this: CSSStyleDeclaration, name: string, value: string | null, prio?: string) {
    sets.push({ style: this, name, value: String(value) });
    return origSet.call(this, name, value, prio);
  });
  removeSpy = vi.spyOn(CSSStyleDeclaration.prototype, 'removeProperty').mockImplementation(function (this: CSSStyleDeclaration, name: string) {
    removes.push({ style: this, name });
    return origRemove.call(this, name);
  });
});
afterEach(() => {
  setSpy.mockRestore();
  removeSpy.mockRestore();
  document.body.innerHTML = '';
});

const setup = (withBack = true) => {
  const root = document.createElement('div');
  const front = document.createElement('div');
  front.className = 'slot';
  root.appendChild(front);
  document.body.appendChild(root);
  const under = document.createElement('div');
  under.className = 'under-page';
  const back = withBack ? document.createElement('div') : null;
  if (back) back.className = 'back-page';
  const stage = createLeafStage(root, { curl: 0.5, shadow: 0.6 });
  return { root, front, under, back, stage };
};
const frames = [
  foldFrame(box, G, { x: 1100, y: 940 }, 0.5)!,
  foldFrame(box, G, { x: 900, y: 860 }, 0.5)!,
  foldFrame(box, G, { x: 500, y: 900 }, 0.5)!,
];

describe('the leaf: live pages folded with clip-path and transform', () => {
  it('a frame writes only transform, clip-path and opacity', () => {
    const { front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    sets = [];
    for (const f of frames) stage.draw(f);
    expect(sets.length).toBeGreaterThan(0);
    const names = new Set(sets.map((s) => s.name));
    for (const n of names) expect(['transform', 'clip-path', 'opacity']).toContain(n);
    // the front page itself is clipped to the flat part, and nothing else is written on it
    const onFront = sets.filter((s) => s.style === front.style);
    expect(onFront.map((s) => s.name)).toContain('clip-path');
    expect(onFront.every((s) => s.name === 'clip-path' || s.name === 'opacity')).toBe(true);
  });

  it('the back face is the mirrored page', () => {
    const { root, front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    const inner = root.querySelector('.bv-back-inner') as HTMLElement;
    expect(inner).not.toBeNull();
    expect(inner.contains(back)).toBe(true);
    expect(sets.some((s) => s.style === inner.style && s.name === 'transform' && s.value === 'scaleX(-1)')).toBe(true);
    // the back face's own transform is the reflection, about its top-left corner
    sets = [];
    stage.draw(frames[1]);
    const face = root.querySelector('.bv-back') as HTMLElement;
    expect(sets.some((s) => s.style === face.style && s.name === 'transform' && s.value.startsWith('matrix('))).toBe(true);
    expect(sets.some((s) => s.style === face.style && s.name === 'clip-path' && s.value.startsWith('polygon('))).toBe(true);
  });

  it('a null back draws paper', () => {
    const { root, front, under, stage } = setup(false);
    stage.begin({ box, front, under, back: null });
    expect(root.querySelector('.bv-back-inner .bv-paper')).not.toBeNull();
  });

  it('the destination page lies beneath the front page', () => {
    const { root, front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    expect(root.contains(under)).toBe(true);
    // beneath: earlier in paint order than the front page
    expect(under.compareDocumentPosition(front) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('turning layers are hidden from screen readers', () => {
    const { root, front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    const face = root.querySelector('.bv-back') as HTMLElement;
    expect(face.getAttribute('aria-hidden')).toBe('true');
    const bands = [...root.querySelectorAll('.bv-band')];
    expect(bands.length).toBeGreaterThanOrEqual(4);
    for (const b of bands) expect(b.closest('[aria-hidden="true"]')).not.toBeNull();
    for (const b of bands) expect(b.getAttribute('aria-hidden')).toBe('true');
  });

  it('end() removes every layer and every property it wrote', () => {
    const { root, front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    sets = [];
    for (const f of frames) stage.draw(f);
    stage.draw(null);
    const wroteOnFront = new Set(sets.filter((s) => s.style === front.style).map((s) => s.name));
    expect(wroteOnFront.size).toBeGreaterThan(0);
    removes = [];
    stage.end();
    const removedOnFront = new Set(removes.filter((r) => r.style === front.style).map((r) => r.name));
    for (const n of wroteOnFront) expect(removedOnFront).toContain(n);
    expect(root.querySelector('.bv-turning')).toBeNull();
    expect(front.getAttribute('style') ?? '').toBe('');
    expect(root.contains(under)).toBe(false);
    expect(root.contains(back)).toBe(false);
    expect(root.contains(front)).toBe(true);
  });

  it('draw(null) shows the page flat', () => {
    const { front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    stage.draw(frames[1]);
    sets = [];
    stage.draw(null);
    expect(sets.some((s) => s.style === front.style && s.name === 'clip-path' && s.value === 'none')).toBe(true);
  });

  it('an unchanged value is not written again', () => {
    const { front, under, back, stage } = setup();
    stage.begin({ box, front, under, back });
    stage.draw(frames[1]);
    sets = [];
    stage.draw(frames[1]);
    expect(sets).toEqual([]);
  });
});
