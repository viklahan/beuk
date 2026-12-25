/**
 * Works out what every code of an unmapped font stands for.
 *
 * Two witnesses are weighed together over the whole book: what each letter looks like (shape.ts gives a likelihood for
 * every label) and whether the words that come out are words (language.ts). A code has one meaning everywhere, so a
 * guess that makes one word look right and ten look wrong loses.
 */
import { compose } from "./compose.js";
import type { LanguageModel } from "./language.js";
import { boxOf, frameOf, picture, type Box, type Frame, type ShapeReader } from "./shape.js";
import type { GlyphShape, LegacyDocument, LegacyFont } from "./types.js";

/** One code of one font, and what is thought of it. */
export interface Code {
  font: string;
  code: number;
  count: number;
  /** Fixed: the font says plainly what it means (an ordinary Latin or Unicode font). */
  fixed: boolean;
  label: string;
  /** Candidate labels with their shape score (ln, already weighted). */
  candidates: { label: string; shape: number }[];
  /** How much better the chosen label is than the next one, in ln units. */
  margin: number;
  /** The next best reading. */
  second: string;
}

export interface Word { codes: number[]; count: number }

export interface Solution {
  codes: Code[];
  words: Word[];
  language: string;
  fonts: { id: string; name: string; kind: "legacy" | "plain" | "no shapes"; codes: number; frame: Frame | null; note?: string }[];
}

const SHAPE_WEIGHT = +(globalThis.process?.env?.SW ?? 3);
const SHAPE_FLOOR = -11;
const BAD = 9;
/** However often a code is used, the words speak with the weight of this many: an unusual spelling repeated all over a
 *  book is still one habit of its writer, not hundreds of proofs. */
const VOICES = +(globalThis.process?.env?.VO ?? 2);
/** Two codes that look different seldom mean the same. */
const TWICE = +(globalThis.process?.env?.TW ?? 10);

/** Letters a font for an Indian script hardly ever holds: the drawing must be very clear. */
function unlikely(label: string): number {
  if (/^[A-Za-z]$/.test(label)) return 2.5;
  return "|_\\~<>@#©§°{}".includes(label) ? 3 : 0;
}

/** Ink smaller than any dot of a letter: some fonts pad their letters with such specks. */
function isSpeck(s: GlyphShape): boolean {
  const b = boxOf(s.contours);
  return !b || (b.x1 - b.x0 < 0.03 && b.y1 - b.y0 < 0.03);
}

/** The hollow upright box that stands for "no such letter". */
function isBox(s: GlyphShape): boolean {
  if (s.contours.length !== 2) return false;
  return s.contours.every((c) => {
    if (c.length < 8 || c.length > 14) return false;
    const b = boxOf([c]);
    if (!b) return false;
    for (let i = 0; i < c.length; i += 2) {
      const onX = Math.min(Math.abs(c[i] - b.x0), Math.abs(c[i] - b.x1)), onY = Math.min(Math.abs(c[i + 1] - b.y0), Math.abs(c[i + 1] - b.y1));
      if (onX > 0.01 || onY > 0.01) return false;
    }
    return b.y1 - b.y0 > 0.25;
  });
}

const HABIT = 0.2;
const bareCache = new Map<string, string>();
/** A label without its nasal and nukta dots. */
function bare(label: string): string {
  let b = bareCache.get(label);
  if (b === undefined) { b = label.length > 1 ? label.replace(/[ँं\u093c]/g, "") : label === "ँ" ? "ं" : label; bareCache.set(label, b); }
  return b;
}

export class Solver {
  codes: Code[] = [];
  words: Word[] = [];
  private at = new Map<string, number>();
  private wordsOf: number[][] = [];

  constructor(private doc: LegacyDocument, private reader: ShapeReader, private models: LanguageModel[]) {}

  /** Spaces that do not look like spaces: a code with no ink, or the empty box a font draws for a letter it lacks. */
  private blanks(): void {
    const used = new Map<string, number>();
    let all = 0;
    for (const p of this.doc.paragraphs) for (const g of p) if (g.code !== -1) { all++; const k = g.font + "\n" + g.code; used.set(k, (used.get(k) ?? 0) + 1); }
    const inFont = new Map<string, number>();
    for (const [k, n] of used) { const f = k.slice(0, k.lastIndexOf("\n")); inFont.set(f, (inFont.get(f) ?? 0) + n); }
    const space = (font: string, code: number) => {
      const f = this.doc.fonts.get(font)!, s = f.shapes.get(code), said = f.said.get(code) ?? "";
      if (/^\s$/.test(said) && (!s || !s.contours.length || isBox(s))) return true;
      return !!s && isBox(s) && used.get(font + "\n" + code)! > 0.04 * inFont.get(font)!;
    };
    if (!all) return;
    const known = new Map<string, boolean>();
    for (const p of this.doc.paragraphs) for (const g of p) {
      if (g.code === -1) continue;
      const k = g.font + "\n" + g.code;
      let is = known.get(k);
      if (is === undefined) known.set(k, (is = space(g.font, g.code)));
      if (is) g.code = -1;
    }
  }

  indexOf(font: string, code: number): number { return this.at.get(font + "\n" + code) ?? -1; }

  solve(progress?: (done: number) => void): Solution {
    this.blanks();
    const fonts = this.readFonts();
    this.gatherWords();
    const totals = this.models.map((m) => { this.lm = m; return this.words.reduce((a, _, i) => a + this.wordScore(i), 0); });
    this.lm = this.models[totals.indexOf(Math.max(...totals))];
    for (let round = 0; round < 8; round++) {
      const changed = this.sweep(round);
      progress?.((round + 1) / 8);
      if (round === 1 && this.models.length > 1) {
        const again = this.models.map((m) => { this.lm = m; return this.words.reduce((a, _, i) => a + this.wordScore(i), 0); });
        this.lm = this.models[again.indexOf(Math.max(...again))];
      }
      if (!changed && round > 1) break;
    }
    return { codes: this.codes, words: this.words, language: this.lm.lang, fonts };
  }

  private lm!: LanguageModel;

  private readFonts(): Solution["fonts"] {
    const used = new Map<string, Map<number, number>>();
    for (const p of this.doc.paragraphs) for (const g of p) if (g.code !== -1) {
      let m = used.get(g.font);
      if (!m) used.set(g.font, (m = new Map()));
      m.set(g.code, (m.get(g.code) ?? 0) + 1);
    }
    const out: Solution["fonts"] = [];
    for (const [id, count] of used) {
      const font = this.doc.fonts.get(id)!;
      const read = this.readFont(font, count);
      out.push({ id, name: font.name, kind: read.kind, codes: count.size, frame: read.frame });
      for (const [code, n] of count) {
        this.at.set(id + "\n" + code, this.codes.length);
        const said = font.said.get(code) ?? "";
        const look = read.looks.get(code);
        if (read.kind === "legacy" && !look) {
          // nothing drawn, or a speck that only pushes its neighbours apart
          this.codes.push({ font: id, code, count: n, fixed: true, label: "", candidates: [], margin: Infinity, second: "" });
          continue;
        }
        if (read.kind !== "legacy" || !look) {
          this.codes.push({ font: id, code, count: n, fixed: true, label: said, candidates: [], margin: Infinity, second: "" });
          continue;
        }
        const list = Array.from(look, (v, i) => ({ label: this.reader.labels[i], shape: Math.max(v - unlikely(this.reader.labels[i]), SHAPE_FLOOR) * SHAPE_WEIGHT }))
          .sort((a, b) => b.shape - a.shape);
        const cut = list.filter((c, i) => i < 8 || (i < 40 && c.shape > -9));
        this.codes.push({ font: id, code, count: n, fixed: false, label: cut[0].label, candidates: cut, margin: 0, second: "" });
      }
    }
    return out;
  }

  /** Reads a font's shapes, and tells an ordinary font (its letters are what it says) from a legacy one. */
  private readFont(font: LegacyFont, count: Map<number, number>): { kind: "legacy" | "plain" | "no shapes"; frame: Frame | null; looks: Map<number, Float32Array> } {
    const looks = new Map<number, Float32Array>();
    const codes = [...count.keys()].filter((c) => font.shapes.get(c)?.contours.length && !isSpeck(font.shapes.get(c)!));
    if (!codes.length) return { kind: "no shapes", frame: null, looks };
    const boxes: Box[] = [], weight: number[] = [];
    for (const c of codes) { const b = boxOf(font.shapes.get(c)!.contours); if (b) { boxes.push(b); weight.push(count.get(c)!); } }
    const base = frameOf(boxes, weight);
    if (!base) return { kind: "no shapes", frame: null, looks };
    const h = base.top - base.foot;
    const often = [...codes].sort((a, b) => count.get(b)! - count.get(a)!).slice(0, 24);
    const mean = (f: Frame) => {
      let s = 0;
      for (const c of often) { const im = picture(font.shapes.get(c)!, f); if (im) s += Math.max(...this.reader.read(im)); }
      return s / often.length;
    };
    let frame = base, best = mean(base);
    for (const [t, b] of [[0, 0.06], [0, -0.06], [0.07, 0], [-0.07, 0], [0.35, 0], [0.5, 0]]) {
      const f = { top: base.top + t * h, foot: base.foot + b * h };
      const s = mean(f);
      if (s > best + 0.12) { best = s; frame = f; }
    }
    let agree = 0, asked = 0;
    const at = new Map(this.reader.labels.map((l, i) => [l, i] as const));
    for (const c of codes) {
      const im = picture(font.shapes.get(c)!, frame);
      if (!im) continue;
      const look = this.reader.read(im);
      looks.set(c, look);
      const i = at.get(font.said.get(c) ?? "");
      if (i !== undefined && /[A-Za-z]/.test(font.said.get(c)!)) {
        asked++;
        const rank = look.reduce((a, v) => a + (v > look[i] ? 1 : 0), 0);
        if (rank < 6) agree++;
      }
    }
    const devanagariSaid = codes.filter((c) => /[\u0900-\u097f]/.test(font.said.get(c) ?? "")).length;
    const plain = (asked >= 1 && agree > 0.5 * asked) || devanagariSaid > 0.5 * codes.length;
    return { kind: plain ? "plain" : "legacy", frame, looks };
  }

  private gatherWords(): void {
    const seen = new Map<string, number>();
    for (const p of this.doc.paragraphs) {
      let w: number[] = [];
      const end = () => {
        if (!w.length) return;
        const key = w.join(",");
        const i = seen.get(key);
        if (i === undefined) { seen.set(key, this.words.length); this.words.push({ codes: w, count: 1 }); } else this.words[i].count++;
        w = [];
      };
      for (const g of p) { if (g.code === -1) end(); else w.push(this.indexOf(g.font, g.code)); }
      end();
    }
    this.wordsOf = this.codes.map(() => []);
    this.words.forEach((w, i) => { for (const c of new Set(w.codes)) this.wordsOf[c].push(i); });
    for (const l of this.wordsOf) l.sort((a, b) => this.words[b].count - this.words[a].count);
  }

  text(word: number[]): { text: string; bad: number } { return compose(word.map((c) => this.codes[c].label)); }

  private wordScore(i: number): number {
    const w = this.words[i];
    const { text, bad } = this.text(w.codes);
    return (this.lm.score(text) - BAD * bad) * Math.sqrt(w.count);
  }

  /** Labels the shape reader did not think of, but that the words ask for. */
  private propose(c: number, words: number[]): void {
    const code = this.codes[c], was = code.label;
    const few = words.slice(0, 5);
    const known = new Set(code.candidates.map((k) => k.label));
    const found: { label: string; s: number }[] = [];
    for (const label of this.reader.labels) {
      if (known.has(label) || label < "\u0100") continue;
      code.label = label;
      let s = 0;
      for (const w of few) s += this.wordScore(w);
      found.push({ label, s });
    }
    code.label = was;
    found.sort((a, b) => b.s - a.s);
    for (const f of found.slice(0, 5)) code.candidates.push({ label: f.label, shape: SHAPE_FLOOR * SHAPE_WEIGHT });
  }

  private sweep(round: number): number {
    let changed = 0;
    const order = this.codes.map((_, i) => i).filter((i) => !this.codes[i].fixed)
      .sort((a, b) => this.codes[b].count - this.codes[a].count);
    const cap = round === 0 ? 40 : 90;
    for (const c of order) {
      const code = this.codes[c];
      const words = this.wordsOf[c].slice(0, cap);
      const was = code.label;
      if (round < 2) this.propose(c, words);
      const taken = new Set<string>();
      this.codes.forEach((o, i) => { if (i !== c && o.font === code.font) taken.add(o.label); });
      const top1 = code.candidates[0].shape;
      let live = code.candidates.map((k) => ({
        label: k.label, prior: k.shape - (taken.has(k.label) && k.shape < top1 - 1.5 * SHAPE_WEIGHT ? TWICE : 0), words: 0, total: 0,
      }));
      if (!live.some((k) => k.label === was)) live.push({ label: was, prior: SHAPE_FLOOR * SHAPE_WEIGHT - TWICE, words: 0, total: 0 });
      let seen = 0;
      for (let from = 0; from < words.length; from += 12) {
        const part = words.slice(from, from + 12);
        for (const w of part) seen += Math.sqrt(this.words[w].count);
        const weight = Math.min(1, VOICES / seen);
        for (const k of live) { code.label = k.label; for (const w of part) k.words += this.wordScore(w); }
        // whether a nasal dot is written is a habit of time and house (नाही, नाहीं): there the drawing decides
        const group = new Map<string, number>();
        for (const k of live) { const g = bare(k.label); group.set(g, Math.max(group.get(g) ?? -Infinity, k.words)); }
        for (const k of live) { const best = group.get(bare(k.label))!; k.total = k.prior + (best - HABIT * (best - k.words)) * weight; }
        const top = Math.max(...live.map((k) => k.total));
        const kept = live.filter((k) => k.total > top - 40);
        live = kept.length > 1 ? kept : live.sort((a, b) => b.total - a.total).slice(0, 2);
      }
      live.sort((a, b) => b.total - a.total);
      code.label = live[0].label;
      code.second = live[1]?.label ?? "";
      code.margin = live[1] ? live[0].total - live[1].total : Infinity;
      if (code.label !== was) changed++;
    }
    return changed;
  }
}
