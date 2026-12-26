/**
 * Reads the outlines out of a font file (TrueType or OpenType/CFF): just enough to draw the letters a Word file uses.
 * A PDF's fonts are read by PDF.js instead.
 */
import type { GlyphShape } from "./types.js";
import { Pen } from "./outline.js";

export class FontFile {
  private v: DataView;
  private tables = new Map<string, { at: number; len: number }>();
  private upem = 1000;
  private count = 0;
  private pieces = 0;
  private hmetrics = 0;
  private longLoca = false;
  private cff: Cff | null = null;
  readonly name: string;
  /** Character code → glyph number, as the font's own table says. */
  readonly map: Map<number, number>;

  constructor(readonly data: Uint8Array) {
    this.v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let base = 0;
    if (this.v.getUint32(0) === 0x74746366) base = this.v.getUint32(12); // a collection: its first font
    const n = this.v.getUint16(base + 4);
    for (let i = 0; i < n; i++) {
      const r = base + 12 + 16 * i;
      const tag = String.fromCharCode(...data.subarray(r, r + 4));
      this.tables.set(tag, { at: this.v.getUint32(r + 8), len: this.v.getUint32(r + 12) });
    }
    const head = this.need("head"), hhea = this.need("hhea"), maxp = this.need("maxp");
    this.upem = this.v.getUint16(head.at + 18) || 1000;
    this.longLoca = this.v.getInt16(head.at + 50) === 1;
    this.count = this.v.getUint16(maxp.at + 4);
    this.hmetrics = this.v.getUint16(hhea.at + 34);
    const cff = this.tables.get("CFF ");
    if (cff) this.cff = new Cff(data.subarray(cff.at, cff.at + cff.len));
    else { this.need("glyf"); this.need("loca"); }
    this.map = this.readMap();
    this.name = this.readName();
  }

  private need(tag: string): { at: number; len: number } {
    const t = this.tables.get(tag);
    if (!t) throw new Error(`the font has no ${tag} table`);
    return t;
  }

  private readName(): string {
    const t = this.tables.get("name");
    if (!t) return "";
    const n = this.v.getUint16(t.at + 2), strings = t.at + this.v.getUint16(t.at + 4);
    let best = "";
    for (let i = 0; i < n; i++) {
      const r = t.at + 6 + 12 * i;
      const id = this.v.getUint16(r + 6);
      if (id !== 4 && id !== 1) continue;
      const raw = this.data.subarray(strings + this.v.getUint16(r + 10), strings + this.v.getUint16(r + 10) + this.v.getUint16(r + 8));
      const wide = this.v.getUint16(r) !== 1;
      let s = "";
      for (let j = wide ? 1 : 0; j < raw.length; j += wide ? 2 : 1) s += String.fromCharCode(raw[j]);
      if (id === 4 || !best) best = s;
    }
    return best;
  }

  private readMap(): Map<number, number> {
    const out = new Map<number, number>();
    const t = this.tables.get("cmap");
    if (!t) return out;
    const n = this.v.getUint16(t.at + 2);
    const subs: { p: number; e: number; at: number }[] = [];
    for (let i = 0; i < n; i++) subs.push({ p: this.v.getUint16(t.at + 4 + 8 * i), e: this.v.getUint16(t.at + 6 + 8 * i), at: t.at + this.v.getUint32(t.at + 8 + 8 * i) });
    // the least trusted first: later ones win
    const rank = (s: { p: number; e: number }) => (s.p === 1 ? 0 : s.p === 0 ? 1 : s.e === 0 ? 2 : 3);
    subs.sort((a, b) => rank(a) - rank(b));
    const mac = new Set<number>();
    for (const s of subs) {
      const put = (c: number, g: number) => {
        if (!g || out.size > 200_000) return;
        // symbol fonts keep their letters at F000 and up; Mac tables speak MacRoman above 127
        if (s.p === 3 && s.e === 0 && c >= 0xf000 && c <= 0xf0ff) { out.set(c, g); if (!out.has(c - 0xf000) || mac.delete(c - 0xf000)) out.set(c - 0xf000, g); }
        else if (s.p === 1) { const u = c < 128 ? c : MAC_ROMAN.charCodeAt(c - 128); if (!out.has(u)) { out.set(u, g); mac.add(u); } }
        else out.set(c, g);
      };
      const f = this.v.getUint16(s.at);
      if (f === 0) for (let c = 0; c < 256; c++) put(c, this.data[s.at + 6 + c]);
      else if (f === 6) {
        const a = this.v.getUint16(s.at + 6), k = this.v.getUint16(s.at + 8);
        for (let i = 0; i < k; i++) put(a + i, this.v.getUint16(s.at + 10 + 2 * i));
      } else if (f === 4) {
        const x2 = this.v.getUint16(s.at + 6);
        const ends = s.at + 14, starts = ends + x2 + 2, deltas = starts + x2, offs = deltas + x2;
        for (let i = 0; i < x2; i += 2) {
          const a = this.v.getUint16(starts + i), b = this.v.getUint16(ends + i), d = this.v.getUint16(deltas + i), o = this.v.getUint16(offs + i);
          for (let c = a; c <= b && c < 0xffff; c++) {
            let g = 0;
            if (o === 0) g = (c + d) & 0xffff;
            else {
              const at = offs + i + o + 2 * (c - a);
              if (at + 1 < this.data.length) g = this.v.getUint16(at);
              if (g) g = (g + d) & 0xffff;
            }
            put(c, g);
          }
        }
      } else if (f === 12) {
        const k = this.v.getUint32(s.at + 12);
        for (let i = 0; i < k; i++) {
          const r = s.at + 16 + 12 * i, a = this.v.getUint32(r), b = this.v.getUint32(r + 4), g = this.v.getUint32(r + 8);
          for (let c = a; c <= b && c - a < 0x10000 && out.size < 200_000; c++) put(c, g + c - a);
        }
      }
    }
    return out;
  }

  shape(glyph: number): GlyphShape {
    const h = this.need("hmtx");
    const advance = this.v.getUint16(h.at + 4 * Math.min(glyph, Math.max(0, this.hmetrics - 1))) / this.upem;
    const pen = new Pen(1 / this.upem);
    this.pieces = 0;
    if (this.cff) this.cff.draw(glyph, pen);
    else this.trueType(glyph, pen, 1, 0, 0, 1, 0, 0, 0);
    pen.close();
    return { contours: pen.contours, advance };
  }

  private trueType(g: number, pen: Pen, a: number, b: number, c: number, d: number, e: number, f: number, depth: number): void {
    if (g >= this.count || depth > 6) return;
    if (++this.pieces > 500) throw new Error("a letter made of endless pieces");
    const loca = this.need("loca"), glyf = this.need("glyf");
    const at = (i: number) => (this.longLoca ? this.v.getUint32(loca.at + 4 * i) : 2 * this.v.getUint16(loca.at + 2 * i));
    const from = at(g), to = at(g + 1);
    if (to <= from) return;
    let p = glyf.at + from;
    const n = this.v.getInt16(p);
    p += 10;
    if (n >= 0) {
      const ends: number[] = [];
      for (let i = 0; i < n; i++, p += 2) ends.push(this.v.getUint16(p));
      p += 2 + this.v.getUint16(p);
      const total = n ? ends[n - 1] + 1 : 0;
      const flags: number[] = [];
      while (flags.length < total) {
        const fl = this.data[p++];
        flags.push(fl);
        if (fl & 8) for (let r = this.data[p++]; r > 0; r--) flags.push(fl);
      }
      const read = (short: number, same: number) => {
        const out: number[] = [];
        let v = 0;
        for (let i = 0; i < total; i++) {
          if (flags[i] & short) v += flags[i] & same ? this.data[p++] : -this.data[p++];
          else if (!(flags[i] & same)) { v += this.v.getInt16(p); p += 2; }
          out.push(v);
        }
        return out;
      };
      const xs = read(2, 16), ys = read(4, 32);
      let s = 0;
      for (const end of ends) {
        const pts: { x: number; y: number; on: boolean }[] = [];
        for (let i = s; i <= end; i++) pts.push({ x: a * xs[i] + c * ys[i] + e, y: b * xs[i] + d * ys[i] + f, on: (flags[i] & 1) === 1 });
        s = end + 1;
        if (pts.length < 2) continue;
        const mid = (p0: { x: number; y: number }, p1: { x: number; y: number }) => ({ x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2, on: true });
        let k = pts.findIndex((q) => q.on);
        const start = k >= 0 ? pts[k] : mid(pts[0], pts[pts.length - 1]);
        if (k < 0) k = -1;
        pen.move(start.x, start.y);
        let ctrl: { x: number; y: number } | null = null;
        for (let i = 1; i <= pts.length; i++) {
          const q = pts[(k + i + pts.length) % pts.length];
          if (q.on) { if (ctrl) pen.quad(ctrl.x, ctrl.y, q.x, q.y); else pen.line(q.x, q.y); ctrl = null; }
          else { if (ctrl) { const m = mid(ctrl, q); pen.quad(ctrl.x, ctrl.y, m.x, m.y); } ctrl = q; }
        }
        if (ctrl) pen.quad(ctrl.x, ctrl.y, start.x, start.y);
        pen.close();
      }
      return;
    }
    for (;;) {
      const fl = this.v.getUint16(p), sub = this.v.getUint16(p + 2);
      p += 4;
      let dx = 0, dy = 0;
      if (fl & 1) { if (fl & 2) { dx = this.v.getInt16(p); dy = this.v.getInt16(p + 2); } p += 4; }
      else { if (fl & 2) { dx = this.v.getInt8(p); dy = this.v.getInt8(p + 1); } p += 2; }
      let A = 1, B = 0, C = 0, D = 1;
      const f2 = () => { const r = this.v.getInt16(p) / 16384; p += 2; return r; };
      if (fl & 8) A = D = f2();
      else if (fl & 64) { A = f2(); D = f2(); }
      else if (fl & 128) { A = f2(); B = f2(); C = f2(); D = f2(); }
      this.trueType(sub, pen, a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * dx + c * dy + e, b * dx + d * dy + f, depth + 1);
      if (!(fl & 32)) break;
    }
  }
}

const MAC_ROMAN =
  "ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ";

/** The compact outlines of OpenType fonts: Type 2 charstrings. */
class Cff {
  private v: DataView;
  private glyphs: Uint8Array[];
  private gsubrs: Uint8Array[];
  private subrs: Uint8Array[][] = [];
  private fdOf: (g: number) => number = () => 0;

  constructor(private d: Uint8Array) {
    this.v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    let r = this.index(d[2]);
    r = this.index(r.end);
    const top = this.dict(r.items[0]);
    r = this.index(r.end);
    this.gsubrs = this.index(r.end).items;
    const letters = top.get(17);
    if (!letters) throw new Error("the font has no letters");
    this.glyphs = this.index(letters[0]).items;
    const local = (dict: Map<number, number[]>): Uint8Array[] => {
      const pr = dict.get(18);
      if (!pr) return [];
      const priv = this.dict(d.subarray(pr[1], pr[1] + pr[0]));
      const s = priv.get(19);
      return s ? this.index(pr[1] + s[0]).items : [];
    };
    const fds = top.get(1236);
    if (fds) {
      this.subrs = this.index(fds[0]).items.map((x) => local(this.dict(x)));
      const sel = (top.get(1237) ?? [0])[0];
      if (d[sel] === 0) this.fdOf = (g) => d[sel + 1 + g];
      else {
        const n = this.v.getUint16(sel + 1);
        this.fdOf = (g) => {
          for (let i = n - 1; i >= 0; i--) if (this.v.getUint16(sel + 3 + 3 * i) <= g) return d[sel + 5 + 3 * i];
          return 0;
        };
      }
    } else this.subrs = [local(top)];
  }

  private index(at: number): { items: Uint8Array[]; end: number } {
    const n = this.v.getUint16(at);
    if (!n) return { items: [], end: at + 2 };
    const z = this.d[at + 2];
    const off = (i: number) => { let v = 0; for (let j = 0; j < z; j++) v = v * 256 + this.d[at + 3 + i * z + j]; return v; };
    const base = at + 2 + (n + 1) * z;
    const items: Uint8Array[] = [];
    for (let i = 0; i < n; i++) items.push(this.d.subarray(base + off(i), base + off(i + 1)));
    return { items, end: base + off(n) };
  }

  private dict(b: Uint8Array): Map<number, number[]> {
    const out = new Map<number, number[]>();
    let st: number[] = [];
    for (let i = 0; i < b.length; ) {
      const c = b[i++];
      if (c <= 21) { let k = c; if (c === 12) k = 1200 + b[i++]; out.set(k, st); st = []; }
      else if (c === 28) { st.push(((b[i] << 8) | b[i + 1]) << 16 >> 16); i += 2; }
      else if (c === 29) { st.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); i += 4; }
      else if (c === 30) {
        let s = "";
        for (let go = true; go && i < b.length; ) { const x = b[i++]; for (const n of [x >> 4, x & 15]) { if (n === 15) { go = false; break; } s += "0123456789.EE -"[n] ?? ""; if (n === 12) s += "-"; } }
        st.push(parseFloat(s) || 0);
      } else if (c <= 246) st.push(c - 139);
      else if (c <= 250) st.push((c - 247) * 256 + b[i++] + 108);
      else if (c <= 254) st.push(-(c - 251) * 256 - b[i++] - 108);
    }
    return out;
  }

  draw(g: number, pen: Pen): void {
    if (g >= this.glyphs.length) return;
    const local = this.subrs[this.fdOf(g)] ?? [];
    const bias = (s: Uint8Array[]) => (s.length < 1240 ? 107 : s.length < 33900 ? 1131 : 32768);
    let st: number[] = [], x = 0, y = 0, hints = 0, done = false, steps = 0;
    const line = (dx: number, dy: number) => { x += dx; y += dy; pen.line(x, y); };
    const curve = (a: number, b: number, c: number, d: number, e: number, f: number) => {
      const x1 = x + a, y1 = y + b, x2 = x1 + c, y2 = y1 + d;
      x = x2 + e; y = y2 + f;
      pen.cubic(x1, y1, x2, y2, x, y);
    };
    const run = (b: Uint8Array, depth: number): void => {
      for (let i = 0; i < b.length && !done; ) {
        if (++steps > 100_000) throw new Error("a letter drawn without end");
        const c = b[i++];
        if (c >= 32 || c === 28) {
          if (c === 28) { st.push(((b[i] << 8) | b[i + 1]) << 16 >> 16); i += 2; }
          else if (c <= 246) st.push(c - 139);
          else if (c <= 250) st.push((c - 247) * 256 + b[i++] + 108);
          else if (c <= 254) st.push(-(c - 251) * 256 - b[i++] - 108);
          else { st.push(((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) / 65536); i += 4; }
          continue;
        }
        switch (c) {
          case 1: case 3: case 18: case 23: hints += st.length >> 1; st = []; break;
          case 19: case 20: hints += st.length >> 1; st = []; i += (hints + 7) >> 3; break;
          case 21: { const n = st.length; x += st[n - 2]; y += st[n - 1]; pen.move(x, y); st = []; break; }
          case 22: x += st[st.length - 1]; pen.move(x, y); st = []; break;
          case 4: y += st[st.length - 1]; pen.move(x, y); st = []; break;
          case 5: for (let j = 0; j + 1 < st.length; j += 2) line(st[j], st[j + 1]); st = []; break;
          case 6: case 7: { let h = c === 6; for (const v of st) { if (h) line(v, 0); else line(0, v); h = !h; } st = []; break; }
          case 8: for (let j = 0; j + 5 < st.length; j += 6) curve(st[j], st[j + 1], st[j + 2], st[j + 3], st[j + 4], st[j + 5]); st = []; break;
          case 24: { let j = 0; for (; j + 7 < st.length; j += 6) curve(st[j], st[j + 1], st[j + 2], st[j + 3], st[j + 4], st[j + 5]); line(st[j], st[j + 1]); st = []; break; }
          case 25: { let j = 0; for (; j + 7 < st.length; j += 2) line(st[j], st[j + 1]); curve(st[j], st[j + 1], st[j + 2], st[j + 3], st[j + 4], st[j + 5]); st = []; break; }
          case 26: { let j = 0, d = 0; if (st.length & 1) d = st[j++]; for (; j + 3 < st.length; j += 4) { curve(d, st[j], st[j + 1], st[j + 2], 0, st[j + 3]); d = 0; } st = []; break; }
          case 27: { let j = 0, d = 0; if (st.length & 1) d = st[j++]; for (; j + 3 < st.length; j += 4) { curve(st[j], d, st[j + 1], st[j + 2], st[j + 3], 0); d = 0; } st = []; break; }
          case 30: case 31: {
            let h = c === 31, j = 0;
            while (j + 3 < st.length) {
              const last = st.length - j === 5 ? st[j + 4] : 0;
              if (h) curve(st[j], 0, st[j + 1], st[j + 2], last, st[j + 3]); else curve(0, st[j], st[j + 1], st[j + 2], st[j + 3], last);
              h = !h; j += 4;
            }
            st = []; break;
          }
          case 10: case 29: {
            const s = c === 10 ? local : this.gsubrs;
            const sub = s[(st.pop() ?? 0) + bias(s)];
            if (sub && depth < 10) run(sub, depth + 1);
            break;
          }
          case 11: return;
          case 14: done = true; break;
          case 12: {
            const e = b[i++];
            if (e === 34) { const s = st; const y0 = y; curve(s[0], 0, s[1], s[2], s[3], 0); curve(s[4], 0, s[5], y0 - y, s[6], 0); }
            else if (e === 35) { const s = st; curve(s[0], s[1], s[2], s[3], s[4], s[5]); curve(s[6], s[7], s[8], s[9], s[10], s[11]); }
            else if (e === 36) { const s = st, y0 = y; curve(s[0], s[1], s[2], s[3], s[4], 0); curve(s[5], 0, s[6], s[7], s[8], 0); void y0; }
            else if (e === 37) {
              const s = st, dx = s[0] + s[2] + s[4] + s[6] + s[8], dy = s[1] + s[3] + s[5] + s[7] + s[9];
              curve(s[0], s[1], s[2], s[3], s[4], s[5]);
              if (Math.abs(dx) > Math.abs(dy)) curve(s[6], s[7], s[8], s[9], s[10], -dy); else curve(s[6], s[7], s[8], s[9], -dx, s[10]);
            }
            st = []; break;
          }
          default: st = [];
        }
      }
    };
    run(this.glyphs[g], 0);
  }
}
