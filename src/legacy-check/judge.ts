/**
 * Is each letter of the book what it was read as?
 *
 * Every code of a legacy font is one drawing. The check takes the syllables that drawing stands in, sets the recovered
 * text of each in open fonts, and lays it over the ink of the page. Then it does the same with the readings the
 * letter could be mistaken for. Where another reading fits the ink clearly better, in every one of the open fonts, the
 * reading is doubted. Neither the words nor the language are looked at, so a slip that makes a fine word is found too.
 */
import { compose, HOOK, NUKTA, REPH, STRAY, VIRAMA } from "../legacy/compose.js";
import type { Frame } from "../legacy/shape.js";
import type { Code } from "../legacy/solve.js";
import type { LegacyDocument } from "../legacy/types.js";
import { syllablesOf, type DrawnWord, type Piece } from "./cut.js";
import { distance, drawingOf, leanOf, pictureOf, type Drawing, type Picture } from "./match.js";

/** Sets a text in one open font and gives its ink, the headline and the foot on the rows of match.ts. */
export type Pen = (text: string) => Picture | null;

/** One other reading of a code, and how far the ink is from it in each open font. */
export interface Rival {
  label: string;
  far: number[];
  /** The book has another key read as this letter: how far that key's drawing is from this one, and how far that key is
   *  from its own reading. */
  held?: { apart: number; far: number[] };
}
export interface Evidence {
  code: Code;
  /** How far the ink is from the recovered reading, in each open font (the mean over its syllables). */
  own: number[];
  rivals: Rival[];
  /** How far the nearest other key with the same reading is drawn from this one. */
  twin?: number;
}

export const TUNE = { contexts: 6, candidates: 14, rivals: 8 };

/** Drawings nobody can tell apart: which of them is meant is no question of shape. */
const ALIKE: string[] = [":ः", "।|lI1", "'‘’`", "\"“”", "-–—", "०0॰", ".·•"];
const alike = (a: string, b: string) => a === b || ALIKE.some((g) => g.includes(a) && g.includes(b));

const SIGNS = "ािीुूृेैॅोौॉ";
/** The readings a label is easily mistaken for, by one dot, one stroke or one hook. */
export function neighbours(label: string): string[] {
  const out = new Set<string>();
  const last = label.slice(-1), stem = label.replace(/[ंँ]+$/, "");
  if (/[\u0900-\u0963\u0971-\u097f\ue000]$/.test(label)) {
    if (stem !== label) out.add(stem);
    if (last !== VIRAMA && last !== "ः" && label !== "ं" && label !== "ँ") { out.add(stem + "ं"); out.add(stem + "ँ"); }
  }
  if (label.includes(NUKTA)) out.add(label.replace(NUKTA, ""));
  else for (const c of "कखगजडढफय") if (label.startsWith(c)) out.add(c + NUKTA + label.slice(1));
  const swap = (a: string, b: string) => { if (label.includes(a)) out.add(label.replace(a, b)); if (label.includes(b)) out.add(label.replace(b, a)); };
  for (const [a, b] of [["ु", "ू"], ["े", "ै"], ["ो", "ौ"], ["ि", "ी"], ["ं", "ँ"], ["ॅ", "ँ"], ["ृ", "ु"], ["ॅ", "े"], ["ब", "व"], ["घ", "ध"], ["भ", "म"], ["थ", "य"], ["ष", "प"], ["ड", "ङ"], ["ड", "ह"], ["ट", "ढ"], ["ठ", "ट"], ["द", "ढ"], ["घ", "छ"],
    ["ज", "ञ"], ["र", "स"], ["त", "न"], ["ग", "म"], ["श", "ग"], ["ऱ", "र"], ["ल", "त"], ["इ", "ड"], ["इ", "ई"], ["उ", "ऊ"], ["ए", "ऐ"], ["ओ", "औ"], ["ऑ", "ओ"], ["अ", "आ"], ["ह्म", "ह्य"], ["द्ध", "द्व"], ["द्ध", "ध्द"], ["द्य", "द्म"], ["द्व", "द्ब"], ["ष्ट", "ष्ठ"], ["ष्ण", "ष्म"], ["न्ह", "ह्न"], ["ह्न", "ह्ण"], ["त्त", "त"], ["क्त", "त्क"], ["च्च", "च्व"]] as const) swap(a, b);
  if (/[\u0915-\u0939]$/.test(label)) out.add(label + VIRAMA + "र");
  if (label.endsWith(VIRAMA + "र")) out.add(label.slice(0, -2));
  if (SIGNS.includes(last)) out.add(label + REPH);
  if (label.includes(REPH) && label.length > 1) out.add(label.replace(REPH, ""));
  if (label.length === 1 && label < "\u0100" || "‘’“”–।॥".includes(label)) for (const c of ".,;:!?'\"()-/।*[]") out.add(c);
  if (/^[०-९]$/.test(label)) for (const c of "०१२३४५६७८९") out.add(c);
  if (/^[0-9]$/.test(label)) for (const c of "0123456789") out.add(c);
  out.delete(label); out.delete("");
  return [...out];
}

interface Context { key: string; drawing: Drawing; labels: string[]; at: number }

export class Judge {
  private far = new Map<string, number>();
  private set: Map<string, Drawing | null>[];
  private drawn = new Map<string, Drawing | null>();
  private leans = new Map<string, number>();

  constructor(private doc: LegacyDocument, private frames: Map<string, Frame | null>, private pens: Pen[]) { this.set = pens.map(() => new Map()); }

  private lean(font: string): number {
    let l = this.leans.get(font);
    if (l === undefined) this.leans.set(font, (l = leanOf(this.doc.fonts.get(font)?.shapes.values() ?? [])));
    return l;
  }

  /** The ink of some pieces, on their line; a font that leans is set upright, as the open fonts are. */
  drawing(pieces: Piece[]): { key: string; drawing: Drawing | null } {
    const first = pieces[0];
    const key = pieces.map((p) => `${p.font}/${p.code}@${(p.x - first.x).toFixed(1)}`).join();
    let d = this.drawn.get(key);
    if (d === undefined) {
      const frame = this.frames.get(first.font), all: Float64Array[] = [];
      let whole = !!frame;
      for (const p of pieces) {
        const s = this.doc.fonts.get(p.font)?.shapes.get(p.code);
        if (!s) { whole = false; break; }
        const lean = this.lean(p.font);
        for (const c of s.contours) {
          const o = new Float64Array(c.length);
          for (let i = 0; i < c.length; i += 2) { o[i] = (c[i] - lean * c[i + 1]) * p.size + p.x - first.x; o[i + 1] = c[i + 1] * p.size + p.y; }
          all.push(o);
        }
      }
      const pic = whole ? pictureOf(all, frame!) : null;
      d = pic && drawingOf(pic);
      this.drawn.set(key, d);
    }
    return { key, drawing: d };
  }

  /** The same text in one open font; a joined letter also with a visible halant and with a half form, as old fonts have it. */
  private distanceTo(pen: number, key: string, d: Drawing, text: string): number {
    const k = `${pen}\n${key}\n${text}`;
    let best = this.far.get(k);
    if (best !== undefined) return best;
    best = 2;
    const ways = [text];
    if (/\u094d[\u0915-\u0939]/.test(text)) for (const j of ["\u200c", "\u200d"]) ways.push(text.replace(/\u094d(?=[\u0915-\u0939])/g, VIRAMA + j));
    for (const w of ways) {
      const shown = w.endsWith(VIRAMA) ? w + "\u200d" : w;
      let r = this.set[pen].get(shown);
      if (r === undefined) { const p = this.pens[pen](shown); this.set[pen].set(shown, (r = p && drawingOf(p))); }
      if (r) best = Math.min(best, distance(d, r));
    }
    this.far.set(k, best);
    return best;
  }

  gather(codes: Code[], words: DrawnWord[], progress?: (done: number) => void): Evidence[] {
    const at = new Map(codes.map((c) => [c.font + "\n" + c.code, c] as const));
    const contexts = new Map<Code, Map<string, Context & { n: number }>>();
    for (const w of words) {
      if (w.fixed) continue;
      for (const y of syllablesOf(w)) {
        if (y.text.includes(STRAY)) continue;
        const { key, drawing } = this.drawing(y.pieces);
        if (!drawing) continue;
        y.pieces.forEach((p, i) => {
          const c = at.get(p.font + "\n" + p.code)!;
          if (c.fixed) return;
          let m = contexts.get(c);
          if (!m) contexts.set(c, (m = new Map()));
          const had = m.get(key + "#" + i);
          if (had) had.n++; else m.set(key + "#" + i, { key, drawing, labels: y.pieces.map((q) => q.label), at: i, n: 1 });
        });
      }
    }
    // each code's own drawing, and which other code of its font has which reading
    const alone = new Map<Code, Drawing | null>(), byLabel = new Map<string, Code[]>();
    for (const c of contexts.keys()) {
      alone.set(c, this.drawing([{ font: c.font, code: c.code, x: 0, y: 0, size: 1, label: c.label }]).drawing);
      const k = c.font + "\n" + c.label; byLabel.set(k, [...(byLabel.get(k) ?? []), c]);
    }
    /** The other key of this font with that reading whose drawing is nearest, and how near. */
    const nearest = (c: Code, label: string): { code: Code; apart: number } | null => {
      const me = alone.get(c);
      let best: { code: Code; apart: number } | null = null;
      for (const o of byLabel.get(c.font + "\n" + label) ?? []) {
        const d = alone.get(o);
        if (o === c || !me || !d) continue;
        const apart = distance(me, d);
        if (!best || apart < best.apart) best = { code: o, apart };
      }
      return best;
    };
    const text = (x: Context, label: string): string | null => {
      const r = compose(x.labels.map((l, i) => (i === x.at ? label : l)));
      return r.bad || r.text.includes(STRAY) || !r.text ? null : r.text;
    };
    // short syllables say most about one letter; often-used ones count first among equals
    const places = new Map([...contexts].map(([c, m]) => [c, [...m.values()].sort((a, b) => a.labels.length - b.labels.length || b.n - a.n).slice(0, TUNE.contexts).filter((x) => text(x, c.label) !== null)] as const));
    const mean = (c: Code, pen: number, label: string, upTo = Infinity): number => {
      let s = 0, n = 0;
      for (const x of places.get(c)!.slice(0, upTo)) {
        const t = text(x, label);
        // a reading that makes no text in this place is far off there, but does not end the matter
        s += t === null ? 0.35 : this.distanceTo(pen, x.key, x.drawing, t); n++;
      }
      return s / n;
    };
    const all = (c: Code, label: string) => this.pens.map((_, p) => mean(c, p, label));
    const out: Evidence[] = [];
    let done = 0;
    for (const c of contexts.keys()) {
      progress?.(done++ / contexts.size);
      const used = places.get(c)!, own = c.label;
      if (!used.length) continue;
      const others = new Set(neighbours(own));
      for (const k of [...c.candidates].sort((a, b) => b.shape - a.shape).slice(0, TUNE.candidates)) others.add(k.label);
      if (c.second) others.add(c.second);
      let list = [...others].filter((l) => !alike(l, own) && used.some((x) => { const o = text(x, l); return o !== null && o !== text(x, own); }));
      if (list.length > TUNE.rivals) list = list.map((l) => ({ l, d: mean(c, 0, l, 2) })).sort((a, b) => a.d - b.d).slice(0, TUNE.rivals).map((o) => o.l);
      out.push({
        code: c, own: all(c, own), twin: nearest(c, own)?.apart,
        rivals: list.map((label) => { const h = nearest(c, label); return { label, far: all(c, label), ...(h && places.get(h.code)!.length ? { held: { apart: h.apart, far: all(h.code, label) } } : {}) }; }),
      });
    }
    return out;
  }
}
