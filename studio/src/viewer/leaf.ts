/*
 * The turning leaf, on live pages. The page being turned (`front`) stays where it is and is clipped to the part still
 * lying flat; the destination page (`under`) lies beneath it in the same slot; the leaf's back (`back`, the facing page
 * of the destination spread, or plain paper) is a page-sized face, mirrored inside, reflected across the fold and
 * clipped to the lifted part. The prototype's light (index.html 443–486) is four fixed-gradient bands: the shade on the
 * page beneath, the lift shade on the flat part, the bend across the back face, and a drop shadow along the fold.
 *
 * Per frame nothing is written but `transform`, `clip-path` and `opacity`, through style.setProperty, and a value that
 * has not changed is not written again: nothing is laid out while the page moves. begin() builds the layers (that one
 * insertion is laid out before the motion starts); end() removes them and every property draw() wrote.
 *
 * Coordinates are the root's own CSS px (Box, Pt): the root is the stage, unscaled; the fit scale sits on a wrapper
 * above it. The layers use `direction: ltr` (viewer.css): the stage is physical, and the pages carry their own
 * direction (1.0's pivPageEl sets `dir` on each flow).
 */
import { matrixCss, polygonCss } from './fold';
import type { Box, FoldFrame, Pt } from './types';

export type LeafTurn = { box: Box; front: HTMLElement; under: HTMLElement | null; back: HTMLElement | null };
export type LeafStage = { begin(t: LeafTurn): void; draw(f: FoldFrame | null): void; end(): void };

/* a band is a 100 × 100 px element with a fixed gradient running along its x; it is only moved, turned and scaled */
const BAND = 100;
const NONE = 'polygon(0px 0px, 0px 0px, 0px 0px)';
const ORIGIN: Pt = { x: 0, y: 0 };

/** The drop shadow's reach (prototype: a blur of 6 + 22 × SHADOW px). */
export const dropReach = (shadow: number): number => 6 + 22 * shadow;

export function createLeafStage(root: HTMLElement, shade: { curl: number; shadow: number }): LeafStage {
  type Band = { el: HTMLElement; dir: 1 | -1; reach: (f: FoldFrame) => number };
  type Turn = {
    box: Box; front: HTMLElement; layers: HTMLElement[]; face: HTMLElement; beneath: HTMLElement; lift: HTMLElement;
    rootBands: Band[]; faceBands: Band[]; span: number;
    written: Map<CSSStyleDeclaration, Map<string, string>>;
  };
  let cur: Turn | null = null;

  const write = (t: Turn, el: HTMLElement, name: string, value: string) => {
    let m = t.written.get(el.style);
    if (!m) { m = new Map(); t.written.set(el.style, m); }
    if (m.get(name) === value) return;
    m.set(name, value);
    el.style.setProperty(name, value);
  };
  const layer = (cls: string): HTMLElement => {
    const el = document.createElement('div');
    el.className = 'bv-turning ' + cls;
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--bv-sh', String(shade.shadow));
    el.style.setProperty('--bv-curl', String(shade.curl));
    return el;
  };
  const band = (cls: string): HTMLElement => {
    const el = document.createElement('div');
    el.className = 'bv-band ' + cls;
    el.setAttribute('aria-hidden', 'true');
    return el;
  };
  const px = (v: number) => (Math.round(v * 100) / 100 || 0) + 'px';
  const placeAt = (el: HTMLElement, b: Box) => {
    el.style.setProperty('translate', px(b.x) + ' ' + px(b.y));
    el.style.setProperty('width', px(b.w));
    el.style.setProperty('height', px(b.h));
  };
  /* a band from the fold line (through M) along dir·n, `reach` deep, `span` long along the line */
  const bandCss = (M: Pt, n: Pt, dir: 1 | -1, reach: number, span: number): string => {
    const ang = Math.atan2(dir * n.y, dir * n.x);
    const r = (v: number) => Math.round(v * 10000) / 10000 || 0;
    return 'translate(' + px(M.x) + ', ' + px(M.y) + ') rotate(' + r(ang) + 'rad) translate(0px, ' + px(-span / 2) + ') scale(' + r(reach / BAND) + ', ' + r(span / BAND) + ')';
  };

  function begin(t: LeafTurn): void {
    if (cur) end();
    const { box, front, under, back } = t;
    const span = 2 * Math.hypot(box.w, box.h) + 2 * BAND;
    /* the destination page, beneath the front page in the same slot */
    const below = layer('bv-under');
    placeAt(below, box);
    if (under) below.appendChild(under);
    root.insertBefore(below, front.parentNode === root ? front : root.firstChild);
    /* the shade on the page beneath, and the drop shadow along the fold: clipped to the lifted part */
    const beneath = layer('bv-shade-beneath');
    const bUnder = band('bv-band-under'), bDrop = band('bv-band-drop');
    beneath.append(bUnder, bDrop);
    /* the lift shade on the part still lying flat */
    const lift = layer('bv-shade-lift');
    const bLift = band('bv-band-lift');
    lift.append(bLift);
    /* the leaf's back: mirrored inside, reflected across the fold, clipped to the lifted part */
    const face = layer('bv-back');
    placeAt(face, box);
    const inner = document.createElement('div');
    inner.className = 'bv-back-inner';
    inner.style.setProperty('transform', 'scaleX(-1)');
    if (back) inner.appendChild(back);
    else {
      const paper = document.createElement('div');
      paper.className = 'bv-paper';
      inner.appendChild(paper);
    }
    const bBend = band('bv-band-bend');
    face.append(inner, bBend);
    root.append(beneath, lift, face);
    const layers = [below, beneath, lift, face];
    for (const l of [beneath, lift, face]) l.style.setProperty('opacity', '0');
    /* every element draw() moves has a transform from the start: a transform appearing where there was none is a
       layout change to the browser (a new containing block), one going from one value to another is not */
    face.style.setProperty('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    for (const b of [bUnder, bDrop, bLift, bBend]) b.style.setProperty('transform', 'translate(0px, 0px)');
    cur = {
      box, front, layers, face, beneath, lift, span, written: new Map(),
      rootBands: [
        { el: bUnder, dir: 1, reach: (f) => f.depth * 1.6 },
        { el: bDrop, dir: 1, reach: () => dropReach(shade.shadow) },
        { el: bLift, dir: -1, reach: (f) => f.depth },
      ],
      faceBands: [{ el: bBend, dir: 1, reach: (f) => f.depth * 1.4 }],
    };
    cur.written.set(beneath.style, new Map([['opacity', '0']]));
    cur.written.set(lift.style, new Map([['opacity', '0']]));
    cur.written.set(face.style, new Map([['opacity', '0']]));
  }

  function draw(f: FoldFrame | null): void {
    const t = cur;
    if (!t) return;
    if (!f) {
      write(t, t.front, 'clip-path', 'none');
      for (const l of [t.beneath, t.lift, t.face]) write(t, l, 'opacity', '0');
      return;
    }
    const lifted = f.fold.length > 2, flat = f.flat.length > 2;
    write(t, t.front, 'clip-path', flat ? polygonCss(f.flat, t.box) : NONE);
    write(t, t.beneath, 'opacity', lifted ? '1' : '0');
    write(t, t.lift, 'opacity', lifted && flat ? '1' : '0');
    write(t, t.face, 'opacity', lifted ? '1' : '0');
    if (!lifted) return;
    write(t, t.beneath, 'clip-path', polygonCss(f.fold, ORIGIN));
    if (flat) write(t, t.lift, 'clip-path', polygonCss(f.flat, ORIGIN));
    for (const b of t.rootBands) write(t, b.el, 'transform', bandCss(f.M, f.n, b.dir, b.reach(f), t.span));
    write(t, t.face, 'transform', matrixCss(f.matrix, t.box));
    write(t, t.face, 'clip-path', polygonCss(f.fold, t.box));
    const Ml = { x: f.M.x - t.box.x, y: f.M.y - t.box.y };
    for (const b of t.faceBands) write(t, b.el, 'transform', bandCss(Ml, f.n, b.dir, b.reach(f), t.span));
  }

  function end(): void {
    const t = cur;
    if (!t) return;
    cur = null;
    const onFront = t.written.get(t.front.style);
    if (onFront) for (const name of onFront.keys()) t.front.style.removeProperty(name);
    for (const l of t.layers) l.remove();
  }

  return { begin, draw, end };
}
