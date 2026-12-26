// The ink that crosses a page's edge, given back to its own page.
//
// Chromium prints a book as one long sheet cut into pages, and each page
// shows only what lies inside its text area (measured on Chromium 159).
// Letters that reach out of their line — a Nastaliq word's first strokes,
// a high vowel sign — lose what stands above the area on a page's first
// line, and that same ink shows as specks at the foot of the page before.
// It goes the other way too, under the last line.
//
// Each page's own drawing says all of it: every glyph with any ink inside
// the area is in it, whole, with its line's baseline. So a glyph whose
// baseline lies outside the area belongs to the next page (or the one
// before); it is taken out here and drawn there, in the margin its ink
// was cut from. A page without such a glyph is not touched, so a book
// whose letters keep to their lines comes out as printed.

import { deflateSync, inflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFName, PDFRawStream, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { openPdf } from './spreads.mjs';

/** Scripts with letters that can leave their line: everything but Latin, Greek and Cyrillic up to the Mongolian
 *  block, and Arabic's presentation forms. A book without them has nothing to look for. */
export const mayReachOut = (html) => /[\u0590-\u18af\u1c50-\u1c7f\ua8e0-\uabff\ufb1d-\ufdff\ufe70-\ufeff]/.test(html);

const NUM = '-?(?:\\d+\\.?\\d*|\\.\\d+)';
const CM = new RegExp('^ ?(' + Array(6).fill(NUM).join(') (') + ') cm$');
const TM = new RegExp('^(' + Array(6).fill(NUM).join(') (') + ') Tm$');
const RE = new RegExp('^(' + Array(4).fill(NUM).join(') (') + ') re$');
const times = (c, m) => [c[0] * m[0] + c[1] * m[2], c[0] * m[1] + c[1] * m[3], c[2] * m[0] + c[3] * m[2], c[2] * m[1] + c[3] * m[3], c[4] * m[0] + c[5] * m[2] + m[4], c[4] * m[1] + c[5] * m[3] + m[5]];
const three = (v) => String(Math.round(v * 1e4) / 1e4);

/** One page's drawing read: the area it is cut to, where the long sheet
 *  stands under it, and its runs of text whose line lies above or below
 *  the area. Null when it does not read as Chromium writes a page.
 *  Coordinates run from the page's top left corner, as in the drawing.
 *  Chromium cuts to the area again after each box with a cut of its own
 *  (a picture, a formula); what such a box holds is never looked at. */
export function readEdges(ops) {
  const lines = ops.split('\n');
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let base = null, area = null, sheet = null, run = -1, side = 0;
  let depth = 0; // how deep the cut to the area stands that is in force; 0 when none is
  let placed = false; // whether the sheet has been put under it
  const outside = [];
  for (let i = 0; i < lines.length; i++) {
    const op = lines[i];
    if (op === 'q' || op === ' q') { stack.push(m); continue; }
    if (op === 'Q' || op === ' Q') { m = stack.pop() ?? m; if (stack.length < depth) depth = 0; continue; }
    if (op.endsWith(' cm')) {
      const c = CM.exec(op);
      if (!c) return null;
      const by = c.slice(1).map(Number);
      if (!base) { if (by[1] || by[2] || !(by[3] < 0)) return null; base = by; m = [1, 0, 0, 1, 0, 0]; continue; }
      m = times(by, m);
      if (depth && !placed) {
        if (sheet && sheet.some((v, k) => v !== m[k])) return null; // two sheets under one page
        sheet = m; placed = true;
      }
      continue;
    }
    if (/^W\*? n$/.test(op) && !depth) {
      // the page's cut: the first clip, a rectangle in the page's own measure, and every later one like it
      const r = RE.exec(lines[i - 1]);
      const plain = base && r && m[0] === 1 && m[3] === 1 && !m[1] && !m[2] && !m[4] && !m[5];
      if (!area) {
        if (!plain) return null;
        const [x, y, w, h] = r.slice(1).map(Number);
        area = { x, top: y, w, bottom: y + h, cut: lines[i - 1], at: new Set() };
      }
      if (plain && lines[i - 1] === area.cut) { area.at.add(i - 1); depth = stack.length; placed = false; }
      continue;
    }
    if (op === 'BT') { run = i; side = 0; continue; }
    if (op === 'ET') { if (side) outside.push({ from: run, to: i, side }); run = -1; continue; }
    if (run >= 0 && depth && op.endsWith(' Tm')) {
      const t = TM.exec(op);
      if (!t || m[1] || m[2] || Number(t[2])) continue; // turned text has no line across the page (a slant is no turn)
      const y = Number(t[6]) * m[3] + m[5];
      side = y < area.top ? -1 : y > area.bottom ? 1 : 0;
    }
  }
  return base && area && sheet ? { lines, base, area, sheet, outside } : null;
}

const SHOWS = /<[0-9A-Fa-f]*> Tj$/;
/** The drawing without the runs that are another page's. */
export function withoutRuns(page, side) {
  const out = page.lines.slice();
  for (const r of page.outside) if (r.side === side) for (let i = r.from; i <= r.to; i++) if (SHOWS.test(out[i])) out[i] = null;
  return out.filter((l) => l !== null).join('\n');
}
/** Those runs alone, to be drawn on the page they belong to: `to`, that
 *  page, read. Only their ink in its margin: the rest is there already.
 *  Nothing for a reader to read out (an empty /ActualText), the page's
 *  own text says it. */
export function runsFor(page, side, to) {
  const keep = new Uint8Array(page.lines.length);
  for (const r of page.outside) if (r.side === side) keep.fill(1, r.from, r.to + 1);
  const out = [];
  let text = false;
  page.lines.forEach((l, i) => {
    // of another run only what it leaves set: its font, its colour
    if (l === 'BT') text = true;
    const other = text && !keep[i];
    if (l === 'ET') text = false;
    if (other && !/ (?:Tf|Tr|gs|rg|RG|w)$/.test(l)) return;
    if (page.area.at.has(i)) {
      // the margin of the page they belong to, in this page's place on the sheet
      const dy = to.sheet[5] - page.sheet[5], a = to.area;
      const top = side > 0 ? a.top - 2000 : a.bottom;
      out.push([a.x - (to.sheet[4] - page.sheet[4]), top - dy, a.w, 2000].map(three).join(' ') + ' re');
      return;
    }
    if (/ (?:BDC|BMC)$|^EMC$| Do$| sh$/.test(l)) return;
    out.push(/^(?:f|F|f\*|S|s|B|B\*|b|b\*)$/.test(l) ? 'n' : l);
  });
  return '/Span <</ActualText <FEFF>>> BDC\n' + out.join('\n') + '\nEMC';
}

/** Give every page of the book its own ink back. `doc`: the printed book,
 *  before or after other things were stamped on it. Returns how many page
 *  edges were mended. */
export function mendEdges(doc) {
  const N = PDFName.of;
  const pages = doc.getPages();
  const held = pages.map((p) => {
    const at = p.node.get(N('Contents')), list = p.node.lookup(N('Contents'));
    for (const ref of list instanceof PDFArray ? list.asArray() : [at]) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      let ops;
      try { ops = inflateSync(stream.contents).toString('latin1'); } catch { continue; }
      const page = readEdges(ops);
      if (page) return { ...page, ref, dict: stream.dict };
    }
    return null;
  });
  let mended = 0;
  held.forEach((page, k) => {
    if (!page || !page.outside.length) return;
    let left = page;
    for (const side of [1, -1]) {
      const to = held[k + side];
      if (!page.outside.some((r) => r.side === side) || !to) continue;
      // the two pages must meet on the sheet: the one's foot is the other's head
      const edge = (p, y) => (y - p.sheet[5]) / p.sheet[3];
      const [upper, lower] = side > 0 ? [page, to] : [to, page];
      if (page.sheet[0] !== to.sheet[0] || page.base[0] !== to.base[0] || Math.abs(edge(upper, upper.area.bottom) - edge(lower, lower.area.top)) > 1) continue;
      const from = pages[k].node.Resources(), resources = {};
      for (const kind of ['Font', 'ExtGState']) { const d = from && from.lookupMaybe(N(kind), PDFDict); if (d) resources[kind] = d.clone(doc.context); }
      const size = pages[k + side].getSize();
      const form = doc.context.flateStream(runsFor(page, side, to), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, size.width, size.height], Resources: resources });
      const name = pages[k + side].node.newXObject('BeukEdge', doc.context.register(form));
      // from this page's place on the sheet to that one's
      const s = page.base[0];
      pages[k + side].pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, 1, (to.sheet[4] - page.sheet[4]) * s, (to.sheet[5] - page.sheet[5]) * page.base[3]), drawObject(name), popGraphicsState());
      left = { ...left, lines: withoutRuns(left, side).split('\n'), outside: [] };
      if (side > 0) left = { ...(readEdges(left.lines.join('\n')) ?? left) };
      mended += 1;
    }
    if (left !== page) doc.context.assign(page.ref, PDFRawStream.of(page.dict, new Uint8Array(deflateSync(Buffer.from(left.lines.join('\n'), 'latin1'), { level: 3 }))));
  });
  return mended;
}

/** The same for a file nothing else is done to: one with nothing to mend
 *  comes back as it was, byte for byte. */
export async function mendBook(pdf, mend = mendEdges) {
  const doc = await openPdf(pdf, false);
  return mend(doc) ? Buffer.from(await doc.save({ useObjectStreams: false })) : pdf;
}
