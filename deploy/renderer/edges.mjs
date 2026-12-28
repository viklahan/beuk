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
// before) and is taken out; and on its own page, where it is drawn whole
// already, the cut is opened over it into the margin, for text alone:
// all else keeps the page's cut. A mark that stands clear of its page's
// area, a Nastaliq letter's dots, is only in the other page's drawing: it
// goes back into its own word, where the word's own text (/ActualText)
// covers it. So no letter is drawn twice, and a reader copies each once
// and in its place. A letter that begins or ends a line and reaches out
// sideways (the bar of a gaf) gets the same: the outlines in the file's
// fonts say where. A page with nothing of all this is not touched, so a
// book whose letters keep to their lines comes out as printed.

import { deflateSync, inflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { openPdf } from './spreads.mjs';

/** Scripts with letters that can leave their line: everything but Latin, Greek and Cyrillic up to the Mongolian
 *  block, and Arabic's presentation forms. A book without them has nothing to look for. */
export const mayReachOut = (html) => /[\u0590-\u18af\u1c50-\u1c7f\ua8e0-\uabff\ufb1d-\ufdff\ufe70-\ufeff]/.test(html);

const NUM = '-?(?:\\d+\\.?\\d*|\\.\\d+)';
const CM = new RegExp('^ ?(' + Array(6).fill(NUM).join(') (') + ') cm$');
const TM = new RegExp('^(' + Array(6).fill(NUM).join(') (') + ') Tm$');
const RE = new RegExp('^(' + Array(4).fill(NUM).join(') (') + ') re$');
const times = (c, m) => [c[0] * m[0] + c[1] * m[2], c[0] * m[1] + c[1] * m[3], c[2] * m[0] + c[3] * m[2], c[2] * m[1] + c[3] * m[3], c[4] * m[0] + c[5] * m[2] + m[4], c[4] * m[1] + c[5] * m[3] + m[5]];
const four = (v) => String(Math.round(v * 1e4) / 1e4);

/** What a font's size, its Tf line's number, is worth down the page. */
const TF = new RegExp('^/(\\S+) (' + NUM + ') Tf$');
const PAINT = /^(?:f|F|f\*|S|s|B|B\*|b|b\*)$/;
/** What a run of text or a drawing leaves set for the ones after it. */
const STATE = / (?:Tf|Tr|gs|rg|RG|w)$/;

/** One page's drawing read: the area it is cut to, where the long sheet
 *  stands under it, its runs of text (`side`: whether their line lies
 *  above the area, -1, in it or below it, 1; null for turned text), the
 *  other things drawn in it, and the text in its margins. Null when it
 *  does not read as Chromium writes a page.
 *  Coordinates run from the page's top left corner, as in the drawing.
 *  Chromium cuts to the area again after each box with a cut of its own
 *  (a picture, a formula); what such a box holds is never looked at. */
export function readEdges(ops) { const page = readDrawing(ops); return page?.area && page.sheet ? page : null; }
function readDrawing(ops) {
  const lines = ops.split('\n');
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let base = null, area = null, sheet = null, run = null, path = -1, font = '', size = 0;
  let depth = 0; // how deep the cut to the area stands that is in force; 0 when none is
  let placed = false; // whether the sheet has been put under it
  const runs = [], drawn = [], margin = [];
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
    if (path < 0 && / (?:re|m)$/.test(op)) path = i;
    if (/^W\*? n$/.test(op)) {
      path = -1;
      if (depth) continue;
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
    if (op === 'n') { path = -1; continue; }
    if (PAINT.test(op)) { if (depth) drawn.push({ from: path < 0 ? i : path, to: i, m }); path = -1; continue; }
    if (/ (?:Do|sh)$/.test(op)) { if (depth) drawn.push({ from: i, to: i, m }); continue; }
    if (op === 'BT') { run = { from: i, to: i, m, side: 0, y: 0, font: '', size: 0 }; continue; }
    if (op === 'ET') { if (run) { run.to = i; if (depth) runs.push(run); else if (base && run.size) margin.push(run); } run = null; continue; }
    if (op.endsWith(' Tf')) { const f = TF.exec(op); if (f) { font = f[1]; size = Number(f[2]); } continue; }
    if (run && op.endsWith(' Tm')) {
      const t = TM.exec(op);
      if (!t || m[1] || m[2] || Number(t[2])) { run.side = null; continue; } // turned text has no line across the page (a slant is no turn)
      run.y = Number(t[6]) * m[3] + m[5]; run.font = font; run.size = size * m[3];
      if (depth) run.side = run.y < area.top ? -1 : run.y > area.bottom ? 1 : 0;
    }
  }
  return base ? { lines, base, area, sheet, runs, drawn, margin } : null;
}

const SPAN = /^\/Span ?<<\/ActualText (.*)>> ?BDC$/;
const SHOW = new RegExp('^(?:(' + NUM + ') (' + NUM + ') Td )?(<[0-9A-Fa-f]+>) Tj$');
/** A run's glyphs, each with its place from the run's start, its width
 *  and the span of text it is in, by number; and the spans, each with the
 *  line it ends at and the place its line starts from there. `wide`: how
 *  wide the run's font makes a glyph, in ems. */
function glyphsOf(lines, r, wide) {
  const glyphs = [], spans = [], open = [];
  let x = 0, y = 0, pen = 0, tm = '';
  for (let i = r.from + 1; i < r.to; i++) {
    const l = lines[i];
    if (l.endsWith(' Tm')) { tm = l; x = y = pen = 0; continue; }
    if (/ ?(?:BDC|BMC)$/.test(l)) { const s = SPAN.exec(l); open.push(s ? spans.push({ text: s[1], end: 0, x: 0, y: 0 }) - 1 : -1); continue; }
    if (l === 'EMC') { const k = open.pop() ?? -1; if (k >= 0) Object.assign(spans[k], { end: i, x, y }); continue; }
    const g = SHOW.exec(l);
    if (!g) continue;
    if (g[1] != null) { x += Number(g[1]); y += Number(g[2]); pen = x; }
    for (const code of g[3].match(/[0-9A-Fa-f]{4}/g) ?? []) {
      const width = wide(parseInt(code, 16)) * r.size / r.m[3];
      glyphs.push({ code, x: pen, y, width, span: open.at(-1) ?? -1 });
      pen += width;
    }
  }
  return { tm, glyphs, spans, texts: spans.map((s) => s.text).join(' ') };
}
/** The glyphs of `other`'s stray runs (on its `side`) that `page`, whose
 *  they are, does not have, to be put into the words they belong to: by
 *  the line of its drawing they go before. Null for a mark whose word is
 *  not found. */
export function marksFor(page, other, side) {
  const of = (p, r) => glyphsOf(p.lines, r, p.widths(r.font));
  const add = new Map(), near = (a, b) => Math.abs(a - b) < 0.1;
  const own = page.runs.filter((r) => r.side === 0).map((r) => of(page, r));
  let lost = 0;
  for (const run of other.runs) {
    if (run.side !== side) continue;
    const from = of(other, run);
    const twins = own.filter((r) => r.tm === from.tm && r.texts === from.texts);
    const has = (r, g) => r.glyphs.some((o) => o.code === g.code && o.span === g.span && near(o.x, g.x) && near(o.y, g.y));
    // (runs of one line start from one place: the right one is where most of the glyphs are)
    const twin = twins.map((r) => [r, from.glyphs.filter((g) => has(r, g)).length]).sort((a, b) => b[1] - a[1])[0]?.[0];
    for (const g of from.glyphs) {
      if (twin && has(twin, g)) continue;
      const s = twin && twin.spans[g.span];
      if (!s || !s.end) { lost += 1; continue; }
      const dx = g.x - s.x, dy = g.y - s.y;
      add.set(s.end, (add.get(s.end) ?? '') + `${four(dx)} ${four(dy)} Td <${g.code}> Tj\n${four(-dx)} ${four(-dy)} Td\n`);
    }
  }
  return { add, lost };
}

/** The drawing with the runs of the pages beside it taken out (`drop`:
 *  the sides they stand on), its own marks put in (`add`, marksFor) and
 *  its cut opened for its own text to `to` (`top`, `bottom`, `left` and
 *  `right`; as the area where not given), but not over the running head
 *  (`head`, headBox). Everything else stays cut to the area. */
export function mended(page, drop, add, to, head = null) {
  const { area, lines } = page, out = lines.slice();
  for (const [i, marks] of add) out[i] = marks + out[i];
  const { top = area.top, bottom = area.bottom, left: l = area.x, right: r = area.x + area.w } = to;
  const open = top < area.top || bottom > area.bottom || l < area.x || r > area.x + area.w;
  if (open) {
    const points = [[l, bottom], [l, top]];
    if (head && head.foot > top && head.right > l && head.left < r) {
      const a = Math.max(l, head.left), b = Math.min(r, head.right), y = Math.min(area.top, head.foot);
      points.push([a, top], [a, y], [b, y], [b, top]);
    }
    points.push([r, top], [r, bottom]);
    const cut = points.map((p, k) => p.map(four).join(' ') + (k ? ' l' : ' m')).join('\n') + '\nh';
    for (const i of area.at) out[i] = cut;
  }
  // the area's own cut, in the measure in force there
  const cut = (m) => {
    const d = m[0] * m[3] - m[1] * m[2];
    if (!d) return null;
    const at = (x, y) => [(m[3] * (x - m[4]) - m[2] * (y - m[5])) / d, (m[0] * (y - m[5]) - m[1] * (x - m[4])) / d].map(four).join(' ');
    const r = area.x + area.w;
    return `q\n${at(area.x, area.top)} m\n${at(r, area.top)} l\n${at(r, area.bottom)} l\n${at(area.x, area.bottom)} l\nh\nW n\n`;
  };
  const keepCut = (r, after = '') => { const c = cut(r.m); if (c) { out[r.from] = c + out[r.from]; out[r.to] += '\nQ' + after; } };
  for (const r of page.runs) {
    const set = () => lines.slice(r.from + 1, r.to).filter((l) => STATE.test(l));
    if (r.side && drop.includes(r.side)) {
      // (marked content that opens in the run closes in it; should it not, its marks stay)
      const inside = lines.slice(r.from, r.to + 1), marks = inside.reduce((n, l) => n + (/ ?(?:BDC|BMC)$/.test(l) ? 1 : l === 'EMC' ? -1 : 0), 0);
      if (marks) inside.forEach((l, i) => { if (/ Tj$/.test(l)) out[r.from + i] = null; });
      else { out.fill(null, r.from, r.to + 1); out[r.from] = set().join('\n') || null; }
    }
    else if (open && r.side !== 0) keepCut(r, set().map((l) => '\n' + l).join(''));
  }
  if (open) for (const r of page.drawn) if (!within(page, r)) keepCut(r);
  return out.filter((l) => l !== null).join('\n');
}
/** Whether a filled shape keeps to the area by itself. */
function within({ area, lines }, r) {
  if (!/^(?:f|F|f\*)$/.test(lines[r.to])) return false;
  for (let i = r.from; i < r.to; i++) {
    const n = lines[i].split(' ').slice(0, -1).map(Number);
    const [x, y, w, h] = n, points = lines[i].endsWith(' re') ? [x, y, x + w, y, x, y + h, x + w, y + h] : n;
    for (let k = 0; k + 1 < points.length; k += 2) {
      const [, , , , px, py] = times([1, 0, 0, 1, points[k], points[k + 1]], r.m);
      if (!(px >= area.x && px <= area.x + area.w && py >= area.top && py <= area.bottom)) return false;
    }
  }
  return true;
}

/** The room a page's running head takes: how far down it goes and from
 *  where to where across, in the drawing's measure; null where there is
 *  none. `top`: where the text begins. */
function headBox(page, top) {
  let box = null;
  for (const r of page.margin) {
    if (!(r.y < top)) continue;
    const { tm, glyphs } = glyphsOf(page.lines, r, page.widths(r.font)), t = TM.exec(tm);
    if (!t || !glyphs.length) continue;
    const x = (v) => (Number(t[5]) + v) * r.m[0] + r.m[4], air = 0.3 * r.size;
    const left = Math.min(...glyphs.map((g) => x(g.x))) - air, right = Math.max(...glyphs.map((g) => x(g.x + g.width))) + air, foot = r.y + 0.45 * r.size;
    box = box ? { foot: Math.max(box.foot, foot), left: Math.min(box.left, left), right: Math.max(box.right, right) } : { foot, left, right };
  }
  return box;
}

/** A page's drawing, read, with the stream it is in. */
function drawingOf(doc, p, read = readEdges) {
  const at = p.node.get(PDFName.of('Contents')), list = p.node.lookup(PDFName.of('Contents'));
  for (const ref of list instanceof PDFArray ? list.asArray() : [at]) {
    const stream = doc.context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) continue;
    let ops;
    try { ops = inflateSync(stream.contents).toString('latin1'); } catch { continue; }
    const page = read(ops);
    if (page) return { ...page, ref, dict: stream.dict, widths: widthsOf(p) };
  }
  return null;
}
/** The room a head takes that will be stamped on a page (heads.mjs), read
 *  from the page it is typeset on. */
export function stampedHead(doc, p) {
  const page = drawingOf(doc, p, readDrawing);
  return page && headBox(page, p.getSize().height / 2 / -page.base[3]);
}

const N = PDFName.of;
const fontOf = (p, name) => {
  const f = p.node.Resources().lookup(N('Font'), PDFDict).lookup(N(name), PDFDict);
  return f.lookupMaybe(N('DescendantFonts'), PDFArray)?.lookup(0, PDFDict) ?? f;
};
/** How far over and under its line a font says it goes, in ems. */
function reachOf(p, name) {
  try {
    const d = fontOf(p, name).lookup(N('FontDescriptor'), PDFDict);
    return { up: d.lookup(N('Ascent'), PDFNumber).asNumber() / 1000, down: -d.lookup(N('Descent'), PDFNumber).asNumber() / 1000 };
  } catch { return { up: 0, down: 0 }; }
}
/** How wide a page's fonts make their glyphs, in ems (0 where they do not say). */
function widthsOf(p) {
  const known = new Map();
  return (name) => {
    if (known.has(name)) return known.get(name);
    const own = new Map(), ranges = [];
    let rest = 1;
    try {
      const f = fontOf(p, name), w = f.lookupMaybe(N('W'), PDFArray), n = (k) => w.lookup(k, PDFNumber).asNumber();
      rest = (f.lookupMaybe(N('DW'), PDFNumber)?.asNumber() ?? 1000) / 1000;
      for (let k = 0; w && k < w.size();) {
        const from = n(k), next = w.lookup(k + 1);
        if (next instanceof PDFArray) { next.asArray().forEach((v, j) => own.set(from + j, next.lookup(j, PDFNumber).asNumber() / 1000)); k += 2; }
        else { ranges.push([from, n(k + 1), n(k + 2) / 1000]); k += 3; }
      }
    } catch { rest = 0; }
    const wide = (g) => own.get(g) ?? ranges.find(([a, b]) => g >= a && g <= b)?.[2] ?? rest;
    known.set(name, wide);
    return wide;
  };
}

/** The outlines' boxes in the file's fonts: for a page and the name of a
 *  font there, a glyph's [left, foot, right, top] in ems from its own
 *  place; null
 *  for one that draws nothing or a font that does not say. */
function boxesOf(doc) {
  const known = new Map();
  const read = (stream) => {
    const f = Buffer.from(inflateSync(stream.contents)), tables = {};
    for (let k = 0; k < f.readUInt16BE(4); k++) tables[f.toString('latin1', 12 + 16 * k, 16 + 16 * k)] = f.readUInt32BE(20 + 16 * k);
    const { head, loca, glyf, maxp } = tables, em = f.readUInt16BE(head + 18), long = f.readInt16BE(head + 50), count = f.readUInt16BE(maxp + 4);
    const at = (g) => (long ? f.readUInt32BE(loca + 4 * g) : 2 * f.readUInt16BE(loca + 2 * g));
    return (g) => (g < count && at(g + 1) > at(g) ? [2, 4, 6, 8].map((k) => f.readInt16BE(glyf + at(g) + k) / em) : null);
  };
  return (p, name) => {
    try {
      const ref = fontOf(p, name).lookup(N('FontDescriptor'), PDFDict).get(N('FontFile2'));
      if (!known.has(ref)) { known.set(ref, () => null); known.set(ref, read(doc.context.lookup(ref))); }
      return known.get(ref);
    } catch { return () => null; }
  };
}
/** How far the page's letters reach out at its sides: `left` and `right`
 *  where one that stands in the area draws beyond it. */
function sidesOf(page, boxes) {
  const { area } = page, end = area.x + area.w, to = {};
  for (const r of page.runs) {
    if (r.side !== 0) continue;
    const { tm, glyphs } = glyphsOf(page.lines, r, page.widths(r.font)), t = TM.exec(tm), box = boxes(r.font);
    if (!t) continue;
    for (const g of glyphs) {
      // (a slant made by the browser leans what is high to the right, what is under the line to the left)
      const slant = Number(t[3]), x = (Number(t[5]) + g.x + slant * g.y) * r.m[0] + r.m[4], w = g.width * r.m[0];
      // (what stands outside itself was not meant to be seen)
      if (x < area.x - 1 || x + w > end + 1 || (x > area.x + r.size && x + w < end - r.size)) continue;
      const b = box(parseInt(g.code, 16));
      if (!b) continue;
      const left = x + (b[0] + slant * Math.min(0, b[1])) * r.size, right = x + (b[2] + slant * Math.max(0, b[3])) * r.size;
      if (left < area.x - 0.5) to.left = Math.min(to.left ?? area.x, left - 2);
      if (right > end + 0.5) to.right = Math.max(to.right ?? end, right + 2);
    }
  }
  return to;
}

/** Give every page of the book its own ink back. `doc`: the printed book,
 *  before or after other things were stamped on it. `heads`: the room the
 *  head takes that is still to be stamped on page k (stampedHead): no ink
 *  is let into it. Returns how many page edges were mended. */
export function mendEdges(doc, heads = () => null) {
  const pages = doc.getPages();
  const held = pages.map((p) => drawingOf(doc, p));
  // two pages must meet on the sheet: the one's foot is the other's head
  const edge = (p, y) => (y - p.sheet[5]) / p.sheet[3];
  const meet = (a, b) => !!a && !!b && a.sheet[0] === b.sheet[0] && a.base[0] === b.base[0] && Math.abs(edge(a, a.area.bottom) - edge(b, b.area.top)) <= 1;
  const strays = (k, side) => !!held[k] && held[k].runs.some((r) => r.side === side) && (side > 0 ? meet(held[k], held[k + 1]) : meet(held[k - 1], held[k]));
  const boxes = boxesOf(doc);
  const mendAt = held.map((page, k) => {
    if (!page) return null;
    const drop = [1, -1].filter((side) => strays(k, side));
    let up = strays(k - 1, 1), down = strays(k + 1, -1);
    // the book's first line and its last have no page beside them to tell of their ink: by what their font says
    if (!k) up = page.runs.some((r) => r.side === 0 && r.y - reachOf(pages[k], r.font).up * r.size < page.area.top);
    if (k === held.length - 1) down = page.runs.some((r) => r.side === 0 && r.y + reachOf(pages[k], r.font).down * r.size > page.area.bottom);
    const to = sidesOf(page, (name) => boxes(pages[k], name));
    const sides = Object.keys(to).length;
    if (up) to.top = page.area.top - 2000;
    if (down) to.bottom = page.area.bottom + 2000;
    return drop.length || up || down || sides ? { drop, to, edges: up + down + sides } : null;
  });
  let edges = 0, lost = 0;
  mendAt.forEach((at, k) => {
    if (!at) return;
    const page = held[k], { area } = page;
    edges += at.edges;
    const add = new Map();
    for (const side of [-1, 1]) {
      if (!strays(k + side, -side)) continue;
      const marks = marksFor(page, held[k + side], -side);
      lost += marks.lost;
      for (const [i, m] of marks.add) add.set(i, (add.get(i) ?? '') + m);
    }
    doc.context.assign(page.ref, PDFRawStream.of(page.dict, new Uint8Array(deflateSync(Buffer.from(mended(page, at.drop, add, at.to, heads(k) ?? headBox(page, area.top)), 'latin1'), { level: 3 }))));
  });
  if (lost) console.log('edges: ' + lost + ' mark(s) without a word of their own, not drawn');
  return edges;
}

/** The same for a file nothing else is done to: one with nothing to mend
 *  comes back as it was, byte for byte. */
export async function mendBook(pdf, mend = mendEdges) {
  const doc = await openPdf(pdf, false);
  return mend(doc) ? Buffer.from(await doc.save({ useObjectStreams: false })) : pdf;
}
