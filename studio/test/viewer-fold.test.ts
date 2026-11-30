// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { clipHalf, constrainToSpine, cornerOf, foldFrame, matrixCss, mirrorPt, polygonCss, reflectMatrix } from '../src/viewer/fold';
import type { Pt } from '../src/viewer/types';

/* The fold is the prototype's (book-viewer-proto/index.html 406–486), ported, not redesigned. */
const page = { x: 600, y: 100, w: 576, h: 864 }; // the rhs page of a 6 × 9 spread at 96 px/in
const spine = { x: 600, top: 100, bottom: 964 };
const area = (poly: Pt[]): number => {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
};

describe('fold geometry', () => {
  it('no fold until the grabbed point has moved 0.75 px', () => expect(foldFrame(page, { x: 1176, y: 964 }, { x: 1175.5, y: 964 }, 0.5)).toBeNull());

  it('the fold is the perpendicular bisector of G and P', () => {
    const f = foldFrame(page, { x: 1176, y: 964 }, { x: 976, y: 964 }, 0.5)!;
    expect(f.M).toEqual({ x: 1076, y: 964 });
    expect(f.n).toEqual({ x: 1, y: 0 });
    expect(Math.max(...f.flat.map((p) => p.x))).toBeCloseTo(1076);
    expect(Math.min(...f.fold.map((p) => p.x))).toBeCloseTo(1076);
  });

  it('the reflection carries G onto P', () => {
    const [a, b, c, d, e, g] = foldFrame(page, { x: 1176, y: 964 }, { x: 976, y: 900 }, 0.5)!.matrix;
    expect(a * 1176 + c * 964 + e).toBeCloseTo(976);
    expect(b * 1176 + d * 964 + g).toBeCloseTo(900);
  });

  it('the halves cover the page exactly', () => {
    // shoelace area(flat) + area(fold) ≈ 576 × 864 for a diagonal fold G (1176,964) → P (900,700)
    const f = foldFrame(page, { x: 1176, y: 964 }, { x: 900, y: 700 }, 0.5)!;
    expect(f.flat.length).toBeGreaterThan(2);
    expect(f.fold.length).toBeGreaterThan(2);
    expect(area(f.flat) + area(f.fold)).toBeCloseTo(576 * 864, 6);
    expect(area(f.fold)).toBeGreaterThan(0);
  });

  it('the paper never tears: both spine ends stay within reach of G', () => {
    const G = { x: 1176, y: 964 }, q = constrainToSpine({ x: 0, y: 2000 }, G, spine);
    for (const s of [{ x: 600, y: 100 }, { x: 600, y: 964 }]) expect(Math.hypot(q.x - s.x, q.y - s.y)).toBeLessThanOrEqual(Math.hypot(G.x - s.x, G.y - s.y) + 1e-6);
  });

  it('a point already within reach is left where it is', () => {
    const G = { x: 1176, y: 964 };
    expect(constrainToSpine({ x: 900, y: 800 }, G, spine)).toEqual({ x: 900, y: 800 });
  });

  it('band depth is w × (0.05 + 0.22 × curl) × min(1, len / (w / 2) + 0.25)', () =>
    expect(foldFrame(page, { x: 1176, y: 964 }, { x: 976, y: 964 }, 0.5)!.depth).toBeCloseTo(576 * 0.16 * Math.min(1, 200 / 288 + 0.25)));

  it('the matrix is [a, b, b, d, md·n.x, md·n.y] (reflectMatrix)', () => {
    const M = { x: 1038, y: 832 }, len = Math.hypot(276, 264), n = { x: 276 / len, y: 264 / len };
    const md = 2 * (M.x * n.x + M.y * n.y);
    const m = reflectMatrix(M, n);
    expect(m[0]).toBeCloseTo(1 - 2 * n.x * n.x);
    expect(m[1]).toBeCloseTo(-2 * n.x * n.y);
    expect(m[2]).toBeCloseTo(-2 * n.x * n.y);
    expect(m[3]).toBeCloseTo(1 - 2 * n.y * n.y);
    expect(m[4]).toBeCloseTo(md * n.x);
    expect(m[5]).toBeCloseTo(md * n.y);
  });

  it('clipHalf keeps the side sign × ((X − M)·n) ≥ 0', () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const keep = clipHalf(sq, { x: 4, y: 5 }, { x: 1, y: 0 }, 1);
    expect(Math.min(...keep.map((p) => p.x))).toBeCloseTo(4);
    expect(area(keep)).toBeCloseTo(60);
    expect(area(clipHalf(sq, { x: 4, y: 5 }, { x: 1, y: 0 }, -1))).toBeCloseTo(40);
  });

  it('mirrorPt reflects across the spine', () => expect(mirrorPt({ x: 1176, y: 964 }, 600)).toEqual({ x: 24, y: 964 }));

  it('cornerOf gives the outer corners', () => {
    expect(cornerOf(page, 'rhs', 'bottom')).toEqual({ x: 1176, y: 964 });
    expect(cornerOf({ x: 24, y: 100, w: 576, h: 864 }, 'lhs', 'top')).toEqual({ x: 24, y: 100 });
  });

  it('css is relative to the element origin', () =>
    expect(polygonCss([{ x: 600, y: 100 }, { x: 700, y: 100 }, { x: 700, y: 200 }], { x: 600, y: 100 })).toBe('polygon(0px 0px, 100px 0px, 100px 100px)'));

  it('css numbers are rounded to 0.01', () =>
    expect(polygonCss([{ x: 1.23456, y: 2.0049 }, { x: 3, y: 4 }, { x: 5, y: -0.001 }], { x: 0, y: 0 })).toBe('polygon(1.23px 2px, 3px 4px, 5px 0px)'));

  it('matrixCss maps the element-local point to where the reflection puts it', () => {
    const G = { x: 1176, y: 964 }, P = { x: 976, y: 900 };
    const f = foldFrame(page, G, P, 0.5)!;
    const nums = /^matrix\(([^)]*)\)$/.exec(matrixCss(f.matrix, page))![1].split(',').map(Number);
    expect(nums).toHaveLength(6);
    const [a, b, c, d, e, g] = nums;
    // an element placed at the page box with transform-origin 0 0: local (lx, ly) is drawn at box + T(l)
    const lx = G.x - page.x, ly = G.y - page.y;
    expect(page.x + a * lx + c * ly + e).toBeCloseTo(P.x, 1);
    expect(page.y + b * lx + d * ly + g).toBeCloseTo(P.y, 1);
  });
});
