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
import type { LegacyDocument, LegacyFont } from "./types.js";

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

const SHAPE_WEIGHT = 1;
const SHAPE_FLOOR = -11;
const BAD = 9;

export class Solver {
  codes: Code[] = [];
  words: Word[] = [];
  private at = new Map<string, number>();
  private wordsOf: number[][] = [];

  constructor(private doc: LegacyDocument, private reader: ShapeReader, private models: LanguageModel[]) {}

  indexOf(font: string, code: number): number { return this.at.get(font + "\n" + code) ?? -1; }

  solve(progress?: (done: number) => void): Solution {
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
        if (read.kind !== "legacy" || !look) {
          this.codes.push({ font: id, code, count: n, fixed: true, label: said, candidates: [], margin: Infinity, second: "" });
          continue;
        }
        const list = Array.from(look, (v, i) => ({ label: this.reader.labels[i], shape: Math.max(v, SHAPE_FLOOR) * SHAPE_WEIGHT }))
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
    const codes = [...count.keys()].filter((c) => font.shapes.get(c)?.contours.length);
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

  private sweep(round: number): number {
    let changed = 0;
    const order = this.codes.map((_, i) => i).filter((i) => !this.codes[i].fixed)
      .sort((a, b) => this.codes[b].count - this.codes[a].count);
    const cap = round === 0 ? 40 : 90;
    for (const c of order) {
      const code = this.codes[c];
      const words = this.wordsOf[c].slice(0, cap);
      const was = code.label;
      let live = code.candidates.map((k) => ({ ...k, total: k.shape }));
      if (!live.some((k) => k.label === was)) live.push({ label: was, shape: SHAPE_FLOOR, total: SHAPE_FLOOR });
      for (let from = 0; from < words.length; from += 12) {
        const part = words.slice(from, from + 12);
        for (const k of live) { code.label = k.label; for (const w of part) k.total += this.wordScore(w); }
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
