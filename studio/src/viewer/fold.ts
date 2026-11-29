/*
 * The fold's geometry: the prototype's (book-viewer-proto/index.html 406–486: clipHalf, constrain, drawTurn), ported,
 * not redesigned. A page is folded along the perpendicular bisector of G (the point of the page that was grabbed — a
 * corner for a key or a click) and P (where that point is now). The part on G's side is reflected across the fold and
 * shows the leaf's back; the rest still lies flat. Pure: no DOM.
 */
import type { Box, FoldFrame, Pt, Spine } from './types';

/** The part of `poly` with sign × ((X − M)·n) ≥ 0 (Sutherland–Hodgman against one line). */
export function clipHalf(poly: Pt[], M: Pt, n: Pt, sign: 1 | -1): Pt[] {
  const out: Pt[] = [];
  const f = (p: Pt) => sign * ((p.x - M.x) * n.x + (p.y - M.y) * n.y);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/** The paper never tears: P is held so both ends of the spine stay within G's reach (3 passes over both ends). */
export function constrainToSpine(p: Pt, G: Pt, spine: Spine): Pt {
  const S = [{ x: spine.x, y: spine.top }, { x: spine.x, y: spine.bottom }];
  let q = { x: p.x, y: p.y };
  for (let k = 0; k < 3; k++) {
    for (const s of S) {
      const rg = Math.hypot(G.x - s.x, G.y - s.y), d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d > rg) q = { x: s.x + ((q.x - s.x) * rg) / d, y: s.y + ((q.y - s.y) * rg) / d };
    }
  }
  return q;
}

/** The reflection across the line through M perpendicular to the unit n, as [a, b, b, d, md·n.x, md·n.y]. */
export function reflectMatrix(M: Pt, n: Pt): FoldFrame['matrix'] {
  const a = 1 - 2 * n.x * n.x, b = -2 * n.x * n.y, d = 1 - 2 * n.y * n.y, md = 2 * (M.x * n.x + M.y * n.y);
  return [a, b, b, d, md * n.x, md * n.y];
}

const rectPoly = (r: Box): Pt[] => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];

/** One frame of the fold of `page` with G grabbed and now at P; null while |G − P| < 0.75 (the page lies flat). */
export function foldFrame(page: Box, G: Pt, P: Pt, curl: number): FoldFrame | null {
  const dx = G.x - P.x, dy = G.y - P.y, len = Math.hypot(dx, dy);
  if (len < 0.75) return null;
  const n = { x: dx / len, y: dy / len }, M = { x: (G.x + P.x) / 2, y: (G.y + P.y) / 2 };
  const poly = rectPoly(page);
  const depth = page.w * (0.05 + 0.22 * curl) * Math.min(1, len / (page.w * 0.5) + 0.25);
  return { flat: clipHalf(poly, M, n, -1), fold: clipHalf(poly, M, n, 1), M, n, matrix: reflectMatrix(M, n), depth };
}

/** A page's outer corner: the lhs page's outer edge is its left, the rhs page's its right. */
export function cornerOf(page: Box, outer: 'lhs' | 'rhs', which: 'top' | 'bottom'): Pt {
  return { x: outer === 'rhs' ? page.x + page.w : page.x, y: which === 'top' ? page.y : page.y + page.h };
}

/** p reflected across the spine (where a turned corner lands). */
export function mirrorPt(p: Pt, spineX: number): Pt {
  return { x: 2 * spineX - p.x, y: p.y };
}

/* css numbers to 0.01 (and never "-0") */
const num = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return String(r === 0 ? 0 : r);
};

/** A clip-path polygon for an element whose top-left corner sits at `origin`. */
export function polygonCss(poly: Pt[], origin: Pt): string {
  return 'polygon(' + poly.map((p) => num(p.x - origin.x) + 'px ' + num(p.y - origin.y) + 'px').join(', ') + ')';
}

/**
 * The reflection as a css transform for an element placed at `origin` with transform-origin 0 0: its local point l
 * is drawn at origin + T(l) = m(origin + l), so T(l) = A·l + (A·origin + t − origin).
 */
export function matrixCss(m: FoldFrame['matrix'], origin: Pt): string {
  const [a, b, c, d, e, f] = m;
  const tx = a * origin.x + c * origin.y + e - origin.x;
  const ty = b * origin.x + d * origin.y + f - origin.y;
  /* the linear part to 1e-4: at 0.01 a page-sized element would be off by several px */
  const lin = (v: number) => {
    const r = Math.round(v * 10000) / 10000;
    return String(r === 0 ? 0 : r);
  };
  return 'matrix(' + [lin(a), lin(b), lin(c), lin(d), num(tx), num(ty)].join(', ') + ')';
}
