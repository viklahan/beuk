/**
 * Works out what every code of an unmapped font stands for.
 *
 * Two witnesses are weighed together over the whole book: what each letter looks like (shape.ts gives a likelihood for
 * every label) and whether the words that come out are words (language.ts). A code has one meaning everywhere, so a
 * guess that makes one word look right and ten look wrong loses.
 */
import { compose, DOT, NUKTA } from "./compose.js";
import type { LanguageModel } from "./language.js";
import { boxOf, frameOf, isBox, isHeadline, isSpeck, joined, picture, tidy, undotted, type Box, type Frame, type ShapeReader } from "./shape.js";
import { KNOWN_TABLES, labelIn, tableNamed, type KnownTable } from "./tables.js";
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

/** legacy: read from its shapes. table: its shapes are missing, and a table somebody made fits its words. plain: an
 *  ordinary font. unread: its shapes are missing and no table fits; its text is left as it was typed, and marked. */
export type Kind = "legacy" | "table" | "plain" | "unread";

export interface Solution {
  codes: Code[];
  words: Word[];
  language: string;
  fonts: { id: string; name: string; kind: Kind; codes: number; frame: Frame | null; note?: string }[];
}

const SHAPE_WEIGHT = 3;
const SHAPE_FLOOR = -11;
const BAD = 9;
const CLAIM = -3;
const HANGING: [string, number][] = [["्य", -6], ["्व", -8], ["्न", -8], ["्म", -8]];
/** Hindi has no nasal open e: the bow with a dot, typed as two pieces or read as such, is the chandrabindu. */
export const bowed = (t: string) => t.replace(/ॅं|ँं/g, "ँ").replace(/ॉं/g, "ाँ");
/** One outline, as wide as high, that fills its box as a circle does, and larger than a dot. */
function isDisc(shape: GlyphShape): boolean {
  const own = shape.contours.filter((c) => c.length > 6), b = boxOf(shape.contours);
  if (own.length !== 1 || !b) return false;
  const c = own[0], w = b.x1 - b.x0, h = b.y1 - b.y0;
  let area = 0;
  for (let i = 0; i < c.length; i += 2) { const j = (i + 2) % c.length; area += c[i] * c[j + 1] - c[j] * c[i + 1]; }
  return w > 0.25 && Math.abs(w - h) < 0.12 * h && Math.abs(Math.abs(area) / 2 / (w * h) - Math.PI / 4) < 0.05;
}
/** The bullets of the Wingdings font, which the file calls by the letters of their keys. */
const SIGNS: Record<string, string> = { l: "•", n: "■", u: "◆", v: "❖", q: "❑", "§": "▪", "Ø": "➢", "ü": "✓" };
const sign = (said: string) => { const c = said.codePointAt(0) ?? 0; return SIGNS[c >= 0xf000 && c < 0xf100 ? String.fromCharCode(c - 0xf000) : said] ?? said; };
/** A code of a sign font that the file names by a number, not by a letter. */
export const UNNAMED = /[\u0000-\u001f\u007f-\u009f\uf000-\uf8ff]/;
/** The Symbol font, from 0x20 and from 0xa1: the signs of sums, which files often name by their code only. */
const SYMBOL = [" !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼",
  "ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐—↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪€〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭"];
const symbol = (code: number) => (code < 0x7f ? SYMBOL[0][code - 0x20] : SYMBOL[1][code - 0xa1]) ?? "";
/** Marks that never stand between two letters. */
export const INSIDE = /^[!|\\_~^#${}]$/;
const TWINS: [string, string][] = [["ु", "ू"], ["रु", "रू"], ["हु", "हू"], ["दु", "दू"]];
/** Names of ordinary Latin fonts. */
const LATIN_NAME = /^(times|arial|helvetica|calibri|cambria|georgia|verdana|trebuchet|tahoma|courier|bookman|palatino|garamond|century|minion)/i;
const NO_BOX: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
/** Stands for a letter whose drawing is damaged or missing. */
export const LOST = "\ue00f";
const DASHES = "-–—";
const STANDING = ["।", "|", "1", "l", "I", "/", "\\", "!"], RAISED = ["'", "‘", "’", '"', "“", "”"];
/** However often a code is used, the words speak with the weight of this many: an unusual spelling repeated all over a
 *  book is still one habit of its writer, not hundreds of proofs. */
const VOICES = 2;
/**
 * Against a clear drawing, one word says no more than this: a strange one (a name, a line of Sanskrit), and one that
 * another reading makes a known word. It holds for a code of few words only: many that agree are to be believed.
 */
const STRANGE = 12, KNOWN = 20, FEW = 8;
/** A hanging letter the network has no label for is less likely still beside a clear drawing. */
const CLEAR_OF = 3;
/** Two codes that look different seldom mean the same. */
const TWICE = 10;

/** Letters a font for an Indian script hardly ever holds: the drawing must be very clear. */
function unlikely(label: string): number {
  if (/^[A-Za-z]$/.test(label)) return 2.5;
  return "|_\\~<>@#©§°{}₹".includes(label) ? 3 : 0;
}

/** How much of a font's raw text could be words, names or figures in Latin letters: one minus this is gibberish. */
export function looksLatin(typed: string[]): number {
  let fine = 0, all = 0;
  for (const t of typed) {
    all += t.length;
    const body = /^[\d\s"'“”‘’(),.;:!?\-–—/&%$*#+=•\[\]]*(.*?)[\d\s"'“”‘’(),.;:!?\-–—/&%$*#+=•\[\]]*$/.exec(t)![1];
    const parts = body.split(/[-'’/.&,;:@()+=\d]+/).filter(Boolean);
    const ok = parts.every((p) => /^([A-ZÀ-Þ]?[a-zß-ÿ]+|[A-ZÀ-Þ]+s?|[A-Z][a-z]+[A-Z][a-z]+)$/.test(p) // one word, one case
      && !/[À-ÿ].*[À-ÿ].*[À-ÿ]/.test(p) && !/[bcdfghjklmnpqrstvwxz]{5}/i.test(p.replace(/^[A-Z]+$/, ""))
      && (p.length < 4 || p === p.toUpperCase() || /[aeiouyÀ-ÿ]/i.test(p)));
    if (ok) fine += t.length;
  }
  return all ? fine / all : 1;
}

const HABIT = 0.2;
const bareCache = new Map<string, string>();
/** A label without its nasal and nukta dots. The short i keeps them: nobody has the habit of dotting it. */
function bare(label: string): string {
  let b = bareCache.get(label);
  if (b === undefined) { b = label.length > 1 && label[0] !== "ि" ? label.replace(/[ँं\u093c]/g, "") : label === "ँ" ? "ं" : label; bareCache.set(label, b); }
  return b;
}

export class Solver {
  codes: Code[] = [];
  words: Word[] = [];
  private at = new Map<string, number>();
  private wordsOf: number[][] = [];

  constructor(private doc: LegacyDocument, private reader: ShapeReader, private models: LanguageModel[]) {
    this.taught = new Set(reader.labels);
    for (const p of doc.paragraphs) for (const g of p) if (!doc.fonts.has(g.font)) doc.fonts.set(g.font, { id: g.font, name: g.font, shapes: new Map(), said: new Map() });
    for (const f of doc.fonts.values()) for (const [code, s] of f.shapes) {
      const t = tidy(s);
      if (t.shape !== s) f.shapes.set(code, t.shape);
      if (t.hurt) (f.damaged ??= new Set()).add(code);
    }
  }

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

  /**
   * Fonts that share one arrangement of codes (a bold and its regular, or a font somebody has mapped) help each other:
   * found by comparing the clear readings, never by name.
   */
  private link(): void {
    const inFont = new Map<string, Map<number, Code>>();
    for (const c of this.codes) if (!c.fixed) {
      let m = inFont.get(c.font);
      if (!m) inFont.set(c.font, (m = new Map()));
      m.set(c.code, c);
    }
    const said: { font: string | null; labels: (code: number) => { label: string; weight: number } | null }[] = [];
    for (const [font, m] of inFont) said.push({ font, labels: (code) => { const c = m.get(code); return c && c.margin > 6 ? { label: c.label, weight: Math.min(9, 2 + 2 * Math.log2(1 + c.count)) } : null; } });
    for (const t of KNOWN_TABLES) said.push({ font: null, labels: (code) => { const l = labelIn(t, code); return l === undefined ? null : { label: l, weight: 4 }; } });
    this.hints = new Map();
    for (const [font, m] of inFont) for (const s of said) {
      if (s.font === font) continue;
      let both = 0, same = 0;
      for (const [code, c] of m) { const o = s.labels(code); if (!o || c.margin < 8) continue; both++; if (o.label === c.label) same++; }
      if (same < (s.font ? 6 : 15) || same < 0.8 * both) continue;
      for (const [code, c] of m) {
        const o = s.labels(code);
        if (!o) continue;
        const h = this.hints.get(c) ?? new Map<string, number>();
        h.set(o.label, Math.max(h.get(o.label) ?? 0, o.weight));
        this.hints.set(c, h);
      }
    }
  }
  private hints = new Map<Code, Map<string, number>>();

  /** A code of our own for a row of strokes that draws one dash: the strokes stand at `at`, in ems. */
  dash(id: string, stroke: number, at: number[], label: string): number {
    const font = this.doc.fonts.get(id)!, one = font.shapes.get(stroke)!, key = `${stroke} ${label} ${at.length}`;
    let codes = this.dashes.get(id);
    if (!codes) this.dashes.set(id, (codes = new Map()));
    let code = codes.get(key);
    if (code === undefined) {
      codes.set(key, (code = 0x200000 + codes.size));
      font.shapes.set(code, { advance: at[at.length - 1] + one.advance, contours: at.flatMap((x) => one.contours.map((c) => c.map((v, i) => (i % 2 ? v : v + x)))) });
      font.said.set(code, label);
      this.at.set(id + "\n" + code, this.codes.length);
      this.codes.push({ font: id, code, count: 0, fixed: true, label, candidates: [], margin: Infinity, second: "" });
    }
    this.codes[this.indexOf(id, code)].count++;
    return code;
  }
  private dashes = new Map<string, Map<string, number>>();

  indexOf(font: string, code: number): number { return this.at.get(font + "\n" + code) ?? -1; }

  solve(progress?: (done: number) => void): Solution {
    this.blanks();
    const fonts = this.readFonts();
    this.gatherWords();
    const totals = this.models.map((m) => { this.lm = m; return this.words.reduce((a, _, i) => a + this.wordScore(i), 0); });
    this.lm = this.models[totals.indexOf(Math.max(...totals))];
    for (let round = 0; round < 8; round++) {
      if (round === 1) try { this.stemless(); this.hungYa(); this.marksInside(); } catch { /* the letters stay as they were read */ }
      if (round > 0) try { this.link(); } catch { /* no hints, then */ }
      let changed = 0;
      try { changed = this.sweep(round); } catch (e) { this.trouble.push(`the words could not be weighed to the end (${(e as Error).message})`); break; }
      progress?.((round + 1) / 8);
      if (round === 1 && this.models.length > 1) {
        const again = this.models.map((m) => { this.lm = m; return this.words.reduce((a, _, i) => a + this.wordScore(i), 0); });
        this.lm = this.models[again.indexOf(Math.max(...again))];
      }
      if (!changed && round > 1) break;
    }
    try { if (this.repair()) this.repair(); this.bullets(); this.missingOne(); this.bars(); this.latinHeights(); } catch (e) { this.trouble.push(`the last look at the words stopped (${(e as Error).message})`); }
    if (this.trouble.length) for (const f of fonts.slice(0, 1)) f.note = [f.note, ...this.trouble].filter(Boolean).join("; ");
    return { codes: this.codes, words: this.words, language: this.lm.lang, fonts };
  }

  private lm!: LanguageModel;

  /**
   * Some conjuncts are drawn without the stem at their right, which the font leaves to the code of the long a. The
   * network has seen few of them so: a code read poorly and always followed by that stem is looked at together with it.
   */
  private stemless(): void {
    const after = new Map<number, Map<number, number>>();
    for (const w of this.words) for (let i = 0; i < w.codes.length; i++) {
      const m = after.get(w.codes[i]) ?? new Map<number, number>();
      const n = w.codes[i + 1] ?? -1;
      m.set(n, (m.get(n) ?? 0) + w.count); after.set(w.codes[i], m);
    }
    for (const [c, m] of after) {
      const code = this.codes[c];
      // the old half sha before va, la and ca looks like shra without its stem; with a stem or a vowel sign after it, it is shra
      const shra = code.fixed ? undefined : code.candidates.find((k) => k.label === "श्र्" && k.shape > -6);
      if (shra) {
        let signs = 0, of = 0;
        for (const [n, times] of m) { of += times; if (n < 0 || !/^[\u0915-\u0939]/.test(this.codes[n].label)) signs += times; }
        const own = code.candidates.find((k) => k.label === "श्"), shape = shra.shape - 0.5;
        if (signs < 0.2 * of) { if (own) own.shape = Math.max(own.shape, shape); else code.candidates.push({ label: "श्", shape }); code.candidates.sort((x, y) => y.shape - x.shape); continue; }
      }
      if (code.fixed || !code.candidates.length || code.candidates[0].shape > -1.5) continue;
      if (code.candidates.some((k) => k.shape > -4.5 && /[\u0904-\u0939]$/.test(k.label))) continue; // it reads as a whole letter as it is
      const [n, times] = [...m].reduce((a, b) => (b[1] > a[1] ? b : a)), all = [...m.values()].reduce((a, b) => a + b, 0);
      const stem = this.codes[n], font = this.doc.fonts.get(code.font)!, frame = this.frames.get(code.font);
      if (!stem || stem.label !== "ा" || stem.font !== code.font || times < 0.8 * all || !frame) continue;
      const a = font.shapes.get(code.code), b = font.shapes.get(stem.code);
      if (!a || !b) continue;
      const im = picture({ advance: a.advance + b.advance, contours: [...a.contours, ...b.contours.map((k) => k.map((v, i) => (i % 2 ? v : v + a.advance)))] }, frame);
      if (!im) continue;
      const look = this.reader.read(im);
      for (const [i, label] of this.reader.labels.entries()) if (look[i] > -2 && /[\u0915-\u0939]$/.test(label)) {
        const half = label + "\u094d", own = code.candidates.find((k) => k.label === half), shape = look[i] * SHAPE_WEIGHT - 0.5;
        if (own) own.shape = Math.max(own.shape, shape); else code.candidates.push({ label: half, shape });
      }
      code.candidates.sort((x, y) => y.shape - x.shape);
    }
  }

  /**
   * Latin letters of one shape (c, o, s, v, w, x, z) are small or capital by their height alone, and so is an o told
   * from a nought. The letters whose shape leaves no doubt say how high each kind stands in the font.
   */
  private latinHeights(): void {
    for (const [id, font] of this.doc.fonts) {
      const own = this.codes.filter((c) => c.font === id && !c.fixed && /^[A-Za-z0-9]$/.test(c.label));
      const top = (c: Code) => boxOf(font.shapes.get(c.code)?.contours ?? [])?.y1 ?? NaN;
      const middle = (l: Code[]) => { const v = l.map(top).filter((y) => y > 0).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : NaN; };
      const sure = (is: RegExp) => own.filter((c) => is.test(c.label) && c.candidates[0]?.label === c.label);
      const low = middle(sure(/^[aemnru]$/)), high = middle(sure(/^[ABDEFGHKLMNPRTbdhkl]$/));
      if (!(low > 0) && !(high > 0)) continue;
      const small = low > 0 ? low : 0.7 * high, tall = high > 0 ? high : low / 0.7;
      if (tall < 1.15 * small) continue; // small capitals, or a mistake
      /** Never seen in a number, only between Latin letters. */
      const among = (c: Code) => {
        const i = this.codes.indexOf(c), words = this.wordsOf[i] ?? [];
        let letters = 0;
        for (const w of words) {
          const l = this.words[w].codes, at = l.indexOf(i), [a, b] = [l[at - 1], l[at + 1]].map((k) => (k === undefined ? "" : this.codes[k].label));
          if (/^[0-9]$/.test(a) || /^[0-9]$/.test(b) || !l.some((k) => /^[A-Za-z]$/.test(this.codes[k].label))) return false;
          if (/^[A-Za-z]$/.test(a) || /^[A-Za-z]$/.test(b)) letters++;
        }
        return letters > 0;
      };
      // figures of the old style stand as low as small letters
      const figures = middle(own.filter((c) => /^[0-9]$/.test(c.label) && !among(c))), low9 = Math.abs(figures - small) < Math.abs(figures - tall);
      for (const c of own) {
        const y = top(c), is = Math.abs(y - small) < Math.abs(y - tall) ? "small" : "tall";
        const beside = /^[0-9]$/.test(c.label) && (!low9 || (is === "tall" && c.label === "0")) && among(c);
        const to = /^[cosuvwxz]$/i.test(c.label) ? (is === "small" ? c.label.toLowerCase() : c.label.toUpperCase())
          : c.label === "0" && beside ? (is === "small" ? "o" : "O")
          // no figure is as low as an a, where figures stand as high as capitals
          : /^[1-9]$/.test(c.label) && is === "small" && beside ? this.smallLetter(c, font) ?? c.label : c.label;
        if (to !== c.label) { c.second = c.label; c.label = to; }
      }
    }
  }
  private smallLetter(c: Code, font: LegacyFont): string | null {
    const frame = this.frames.get(c.font), im = frame && picture(font.shapes.get(c.code)!, frame);
    if (!im) return null;
    const look = this.reader.read(im);
    let best = -Infinity, label: string | null = null;
    for (const [i, l] of this.reader.labels.entries()) if (/^[acemnorsuvwxz]$/.test(l) && look[i] > best) { best = look[i]; label = l; }
    return label;
  }
  private readonly frames = new Map<string, Frame>();

  /** The signs before the items of a list come from a font of signs, whose codes mean nothing outside it: a sign that always stands alone, and comes again, is a bullet. */
  private bullets(): void {
    const seen = new Map<number, { alone: number; first: number }>(), kinds = new Map<string, number>();
    for (const c of this.codes) kinds.set(c.font, (kinds.get(c.font) ?? 0) + 1);
    for (const p of this.doc.paragraphs) for (const [i, g] of p.entries()) {
      if (g.code === -1 || (i && p[i - 1].code !== -1) || (p[i + 1] && p[i + 1].code !== -1)) continue;
      const c = this.indexOf(g.font, g.code), s = seen.get(c) ?? { alone: 0, first: 0 };
      s.alone++; if (!i || p[i - 1].turn) s.first++;
      seen.set(c, s);
    }
    for (const c of this.codes) if (c.fixed && UNNAMED.test(c.label) && /symbol/i.test(this.doc.fonts.get(c.font)?.name ?? "")) c.label = symbol(c.label.codePointAt(0)! & 0xff) || c.label;
    // a font of three signs at most, named by numbers: its drawings were measured against each other, not against letters
    for (const [i, c] of this.codes.entries()) {
      const s = seen.get(i);
      if (!c.fixed && kinds.get(c.font)! <= 3 && UNNAMED.test(this.doc.fonts.get(c.font)?.said.get(c.code) ?? "") && s && s.first >= 3 && s.first >= 0.8 * c.count) c.label = "•";
    }
    for (const [i, c] of this.codes.entries()) {
      const unnamed = UNNAMED.test(c.label), font = this.doc.fonts.get(c.font), s = seen.get(i);
      if (!c.fixed || c.label === LOST || (!unnamed && !(kinds.get(c.font)! <= 3 && /^[A-Za-z\u00a1-\u00ff]$/.test(c.label)))) continue;
      const low = c.label.codePointAt(0)! & 0xff, circled = low > 0x80 && low <= 0x8a && /wingding/i.test(font?.name ?? "");
      if (unnamed && circled && this.codes.some((o) => o.font === c.font && o !== c && UNNAMED.test(o.label) && Math.abs((o.label.codePointAt(0)! & 0xff) - low) === 1)) continue;
      if (s && s.alone >= 0.8 * c.count && (unnamed ? s.first >= 0.5 * s.alone || s.alone >= 2 : s.first >= 3 && s.first >= 0.8 * s.alone)) c.label = "•";
      else if (unnamed && low === 0xb7) c.label = "•";
    }
    for (const c of this.codes) if (c.fixed && c.label !== LOST && UNNAMED.test(c.label)) {
      const low = c.label.codePointAt(0)! & 0xff, name = this.doc.fonts.get(c.font)?.name ?? "";
      c.label = /wingding/i.test(name) && low > 0x80 && low <= 0x8a ? String.fromCodePoint(0x2460 + low - 0x81) : LOST;
      if (c.label === LOST) this.hurt.add(this.codes.indexOf(c));
    }
  }

  /** A danda beside the figures of a font (the number of a stanza) makes a word that looks Latin. Its drawing says what it is. */
  private bars(): void {
    for (const [i, c] of this.codes.entries()) {
      if (c.fixed || !/^[Il|]$/.test(c.label)) continue;
      const danda = c.candidates.find((k) => k.label === "।"), own = c.candidates.find((k) => k.label === c.label);
      if (!danda || danda.shape < (own?.shape ?? -99) + 5 || !this.codes.some((k) => k.font === c.font && /[\u0915-\u0939]/.test(k.label))) continue;
      if (this.wordsOf[i].every((w) => !/[A-HJ-Za-km-z]/.test(this.text(this.words[w].codes).text))) { c.second = c.label; c.label = "।"; }
    }
  }

  /** A one is a bare stroke in many fonts. A stroke that stands among figures, in a font that seems to have no one, is it. */
  private missingOne(): void {
    for (const [zero, last] of [[48, 57], [0x966, 0x96f]]) {
      const one = String.fromCharCode(zero + 1), figure = (l: string) => l.length === 1 && l.charCodeAt(0) >= zero && l.charCodeAt(0) <= last;
      for (const font of new Set(this.codes.map((c) => c.font))) {
        const own = this.codes.filter((c) => c.font === font && !c.fixed);
        if (own.some((c) => c.label === one) || new Set(own.filter((c) => figure(c.label)).map((c) => c.label)).size < 4) continue;
        let best: Code | null = null;
        for (const c of own) {
          if (!["/", "।", "|", "l", "I", ")"].includes(c.label)) continue;
          const words = this.wordsOf[this.codes.indexOf(c)];
          // beside a figure, and not between two long numbers as a slash is
          const among = words.filter((w) => { const t = this.text(this.words[w].codes).text; return new RegExp(`[${String.fromCharCode(zero)}-${String.fromCharCode(last)}]`).test(t) && !/[\u0900-\u0963]/.test(t); });
          if (among.length >= 2 && among.length > 0.7 * words.length && (!best || c.count > best.count)) best = c;
        }
        if (best) { best.second = best.label; best.label = one; best.margin = 5; }
      }
    }
  }

  private readFonts(): Solution["fonts"] {
    const used = new Map<string, Map<number, number>>();
    for (const p of this.doc.paragraphs) for (const g of p) if (g.code !== -1) {
      let m = used.get(g.font);
      if (!m) used.set(g.font, (m = new Map()));
      m.set(g.code, (m.get(g.code) ?? 0) + 1);
    }
    const out: Solution["fonts"] = [];
    // one Unicode font can hold both scripts
    const indian = new Set([...used.keys()].filter((id) => [...this.doc.fonts.get(id)!.said.values()].some((v) => /[\u0900-\u097f]/.test(v))));
    for (const [id, count] of used) {
      const font = this.doc.fonts.get(id)!;
      // one font that cannot be read costs its own words and no more
      let read: ReturnType<Solver["readFont"]> = { kind: "legacy", frame: null, looks: new Map() }, bare: ReturnType<Solver["withoutShapes"]> | null = null, wrong = "";
      try {
        read = this.readFont(font, count, this.sibling(font, count, used));
        if (read.kind === "no shapes") bare = this.withoutShapes(font, count);
      } catch (e) { wrong = `this font could not be read (${(e as Error).message}); its words are marked`; }
      const kind: Kind = wrong ? "unread" : bare?.kind ?? (read.kind as Kind);
      const entry: Solution["fonts"][number] = { id, name: font.name, kind, codes: count.size, frame: read.frame, ...(bare?.note ? { note: bare.note } : {}) };
      out.push(entry);
      let lost = 0;
      const hurt = (code: number, n: number) => { this.hurt.add(this.codes.length); lost++; this.codes.push({ font: id, code, count: n, fixed: true, label: LOST, candidates: [], margin: 0, second: "" }); };
      this.kinds.set(id, kind);
      if (read.frame) this.frames.set(id, read.frame);
      for (const [code, n] of count) {
        this.at.set(id + "\n" + code, this.codes.length);
        const said = font.said.get(code) ?? "";
        const look = read.looks.get(code);
        if (wrong || (font.damaged?.has(code) && !look && !bare?.table && !(read.kind !== "legacy" && said.trim()))) { hurt(code, n); continue; }
        if (read.kind === "legacy" && !look && (font.damaged?.has(code) || !font.shapes.has(code))) { hurt(code, n); continue; }
        if (read.kind === "legacy" && !look) {
          // nothing drawn, or a speck that only pushes its neighbours apart
          this.codes.push({ font: id, code, count: n, fixed: true, label: "", candidates: [], margin: Infinity, second: "" });
          continue;
        }
        if (bare?.table) {
          this.codes.push({ font: id, code, count: n, fixed: true, label: labelIn(bare.table, code) ?? labelIn(bare.table, said.codePointAt(0) ?? 0) ?? said, candidates: [], margin: Infinity, second: "" });
          continue;
        }
        const drawing = font.shapes.get(code);
        // nobody says what it is: neither the file nor, for want of a legacy font around it, its drawing
        if (read.kind !== "legacy" && !said && (!drawing || (drawing.contours.length > 0 && !isSpeck(drawing) && !isBox(drawing)))) { hurt(code, n); continue; }
        if (read.kind !== "legacy" || !look) {
          this.codes.push({ font: id, code, count: n, fixed: true, label: /wingding/i.test(font.name) ? sign(said) : said, candidates: [], margin: Infinity, second: "" });
          continue;
        }
        if (isHeadline(font.shapes.get(code)!, read.frame!)) { this.codes.push({ font: id, code, count: n, fixed: true, label: "", candidates: [], margin: Infinity, second: "" }); continue; }
        let cut: Code["candidates"];
        try { cut = this.candidatesOf(font.shapes.get(code)!, look, read.frame!, said, indian.has(id)); } catch { hurt(code, n); continue; }
        if (!cut.length) { hurt(code, n); continue; }
        if (font.damaged?.has(code)) { this.hurt.add(this.codes.length); lost++; }
        // a visarga drawn as one and not as a colon is no colon, and like no other letter
        const visarga = cut[0].label === "ः" && cut[0].shape > -2 && !cut.some((c) => c !== cut[0] && c.shape > cut[0].shape - 9);
        this.codes.push({ font: id, code, count: n, fixed: visarga, label: cut[0].label, candidates: cut, margin: 0, second: "" });
      }
      const note = wrong || (lost ? `${lost} letters of this font are damaged or missing; the words with them are marked` : "");
      if (note) entry.note = entry.note ? `${entry.note}; ${note}` : note;
    }
    return out;
  }

  private trouble: string[] = [];
  /** Codes (by number in `codes`) whose drawing is damaged or missing. */
  hurt = new Set<number>();

  /** A piece of a letter drawn apart (a hook, a lower half) may look like a mark. What stands inside words, and mostly there, is no mark. */
  private marksInside(): void {
    const at = new Map<number, { inside: number; all: number }>(), letter = (c?: number) => c !== undefined && /^[\u0900-\u0963\ue000-\ue002]/.test(this.codes[c].label);
    for (const w of this.words) for (const [i, c] of w.codes.entries()) {
      const m = at.get(c) ?? { inside: 0, all: 0 };
      m.all += w.count; if (letter(w.codes[i - 1]) && letter(w.codes[i + 1])) m.inside += w.count;
      at.set(c, m);
    }
    for (const [c, m] of at) {
      const code = this.codes[c];
      if (code.fixed || !INSIDE.test(code.label) || m.inside < 0.5 * m.all) continue;
      const best = Math.max(...code.candidates.map((k) => k.shape));
      for (const k of code.candidates) if (INSIDE.test(k.label)) k.shape -= 25;
      // or it adds nothing: the letter beside it is whole without it
      if (!code.candidates.some((k) => k.label === "")) code.candidates.push({ label: "", shape: best - 8 });
      code.candidates.sort((x, y) => y.shape - x.shape);
    }
  }

  /**
   * The ya that hangs beside tta, ttha, dda and ddha (natya, pathya) looks like cha. A code that stands after such
   * letters and nowhere else, in a font whose cha is another code, is that ya.
   */
  private hungYa(): void {
    const before = new Map<number, { hangs: number; all: number }>();
    for (const w of this.words) for (const [i, c] of w.codes.entries()) {
      const m = before.get(c) ?? { hangs: 0, all: 0 }, label = i ? this.codes[w.codes[i - 1]].label : "";
      m.all += w.count;
      if (/(?:[टठडढ]\u093c?|[छङ]|द्ध|द्द)$/.test(label)) m.hangs += w.count;
      before.set(c, m);
    }
    for (const [c, m] of before) {
      const code = this.codes[c], top = code.candidates[0], own = /^(?:च|न्च|ऱ्च|ऱ्य|घ|थ|ध|व्य|न्य|त्र)(\u094d?)$/.exec(top?.label ?? "");
      if (code.fixed || !own || m.hangs < m.all) continue;
      if (!this.codes.some((k, i) => i !== c && k.font === code.font && k.label === "च" && !/्य/.test(k.label))) continue;
      const label = "्य" + own[1], ya = code.candidates.find((k) => k.label === label), shape = Math.min(top.shape, -0.5);
      for (const k of code.candidates) if (/^(?:च|न्च|ऱ्च|ऱ्य|घ|थ|ध)\u094d?$/.test(k.label)) k.shape -= 6;
      if (ya) ya.shape = Math.max(ya.shape, shape); else code.candidates.push({ label, shape });
      code.candidates.sort((x, y) => y.shape - x.shape);
    }
  }
  /** What one drawing may be, the likeliest first. */
  private candidatesOf(shape: GlyphShape, look: Float32Array, frame: Frame, said: string, indian: boolean): Code["candidates"] {
      const list = Array.from(look, (v, i) => ({ label: this.reader.labels[i], shape: Math.max(v - unlikely(this.reader.labels[i]), SHAPE_FLOOR) * SHAPE_WEIGHT }))
        .sort((a, b) => b.shape - a.shape);
      const cut = list.filter((c, i) => i < 8 || (i < 40 && c.shape > -9));
      // a dot may be drawn after its letter or before it: where its ink lies from where it is set says which, not surely
      const dot = cut.find((c) => c.label === NUKTA);
      if (dot) {
        const b = boxOf(shape.contours) ?? NO_BOX, ahead = (b.x0 + b.x1) / 2 > Math.max(0, shape.advance) + 0.02 || (b.x0 > 0 && shape.advance < 0.05);
        cut.push({ label: DOT, shape: dot.shape - (ahead ? 0 : 4) });
        if (ahead) dot.shape -= 4;
      }
      // letters that hang whole under ta, da and their like have no label of their own in the network
      for (const [label, shape] of HANGING) if (!cut.some((c) => c.label === label)) cut.push({ label, shape: (shape - (cut[0].shape > -1.5 && cut[0].shape - cut[1].shape > 9 ? CLEAR_OF : 0)) * SHAPE_WEIGHT });
      if (cut[0].shape < -0.8) for (const j of joined(shape, frame, this.reader)) {
        const shape = Math.max(j.shape - 1, SHAPE_FLOOR) * SHAPE_WEIGHT, own = cut.find((c) => c.label === j.label);
        if (own) own.shape = Math.max(own.shape, shape); else cut.push({ label: j.label, shape });
      }
      // a ra whose e is drawn into it looks like the sign of the rupee, which few old fonts have
      if (cut[0].label === "₹" && !cut.some((c) => c.label === "रे")) cut.push({ label: "रे", shape: cut[0].shape });
      // the vowels that stand alone take a dot too (bhashaon): the letter is read without it
      const plain = undotted(shape, frame), im = plain && picture(plain, frame);
      if (im) {
        const l = this.reader.read(im);
        for (const [i, label] of this.reader.labels.entries()) if (/^[अ-औ]$/.test(label) && l[i] > -3) {
          const own = cut.find((c) => c.label === label + "ं"), shape = (l[i] - 0.3) * SHAPE_WEIGHT;
          if (own) own.shape = Math.max(own.shape, shape); else cut.push({ label: label + "ं", shape });
          for (const c of cut) if (/^[अ-औॲ]$/.test(c.label)) c.shape = Math.min(c.shape, -4 * SHAPE_WEIGHT);
        }
      }
      // what hangs in the upper half is no stroke that stands on the line, and the other way round
      const body = (boxOf(shape.contours) ?? NO_BOX), mid = (frame.top + frame.foot) / 2;
      const high = body.y0 > mid, tall = body.y0 < mid && body.y1 > mid;
      if (cut.some((c) => (high && STANDING.includes(c.label)) || (tall && RAISED.includes(c.label)))) {
        const fit = cut.filter((c) => !((high && STANDING.includes(c.label)) || (tall && RAISED.includes(c.label))));
        if (fit.length > 1) {
          for (const [i, v] of look.entries()) { const label = this.reader.labels[i]; if ((high && RAISED.includes(label)) || (tall && STANDING.includes(label))) { if (!fit.some((c) => c.label === label)) fit.push({ label, shape: Math.max(v, SHAPE_FLOOR) * SHAPE_WEIGHT }); } }
          // the share of the readings that cannot be goes to the rest
          const lift = fit.includes(cut[0]) ? 0 : Math.max(...fit.map((c) => c.shape)) + 1;
          cut.splice(0, cut.length, ...fit.map((c) => ({ label: c.label, shape: c.shape - lift })));
        }
      }
      // a round thing without a hole is no nought and no letter
      if (/^[0०oO•●]$/.test(cut[0].label) && isDisc(shape)) cut.splice(0, cut.length, { label: "•", shape: 0 }, ...cut.filter((c) => c.label !== "•").map((c) => ({ label: c.label, shape: Math.min(c.shape, SHAPE_FLOOR * SHAPE_WEIGHT) })));
      // a hyphen and the two dashes differ only in length, which the drawing tells
      if (DASHES.includes(cut[0].label)) {
        const b = (boxOf(shape.contours) ?? NO_BOX), long = b.x1 - b.x0;
        const label = long < 0.42 ? "-" : long < 0.78 ? "–" : "—";
        const others = cut.filter((c) => !DASHES.includes(c.label));
        cut.splice(0, cut.length, { label, shape: cut[0].shape }, ...others);
      }
      // a font that claims Devanagari for a code is heard, not believed: such claims are often broken
      if (/^[\u0900-\u097f]+$/.test(said) || (indian && /^[A-Za-z]$/.test(said) && cut.slice(0, 6).some((c) => c.label === said))) {
        const own = cut.find((c) => c.label === said);
        if (own) own.shape = Math.max(own.shape, CLAIM * SHAPE_WEIGHT); else cut.push({ label: said, shape: CLAIM * SHAPE_WEIGHT });
        }
      cut.sort((a, b) => b.shape - a.shape);
    return cut;
  }

  kinds = new Map<string, Kind>();
  /** Ordinary fonts by their looks whose text makes poor Latin all the same: formulas, codes, or a mistake of ours. */
  odd = new Set<string>();

  /** The different pieces of text set in one font, as codes. */
  private runsOf(font: LegacyFont): number[][] {
    const runs = new Map<string, number[]>();
    for (const p of this.doc.paragraphs) {
      let w: number[] = [];
      const end = () => { if (w.length > 1) runs.set(w.join(), w); w = []; };
      for (const g of p) { if (g.code === -1 || g.font !== font.id) end(); else w.push(g.code); }
      end();
      if (runs.size > 600) break;
    }
    return [...runs.values()];
  }

  /**
   * A font whose letters the file does not carry. Its words can only be tried against the tables somebody has made, and
   * against plain Latin. The language alone cannot solve a font nobody has mapped, so then the text stays as it is.
   */
  private withoutShapes(font: LegacyFont, count: Map<number, number>): { kind: Kind; table?: KnownTable; note?: string } {
    const said = (c: number) => font.said.get(c) || String.fromCodePoint(c);
    if ([...count.keys()].every((c) => font.shapes.get(c)?.contours.length && isSpeck(font.shapes.get(c)!))) return { kind: "plain" };
    const runs = this.runsOf(font), typed = runs.map((w) => w.map(said).join(""));
    if (/[\u0900-\u097f]/.test(typed.join(""))) return { kind: "plain" };
    const latin = looksLatin(typed);
    const named = tableNamed(font.name);
    let best: { table: KnownTable; hits: number; of: number } | null = null;
    for (const table of KNOWN_TABLES) {
      let hits = 0, of = 0;
      for (const w of runs) {
        const text = compose(w.map((c) => labelIn(table, c) ?? labelIn(table, said(c).codePointAt(0)!) ?? said(c))).text;
        for (const m of text.match(/[\u0900-\u0963]{3,}/g) ?? []) { of++; if (this.models.some((l) => l.word(m) !== null)) hits++; }
      }
      if (of && (!best || hits / of + (table === named ? 0.02 : 0) > best.hits / best.of + (best.table === named ? 0.02 : 0))) best = { table, hits, of };
    }
    const share = best ? best.hits / best.of : 0;
    if (best && (best.of >= 8 ? share > 0.45 : best.table === named && (share > 0.3 || !best.of)))
      return { kind: "table", table: best.table, note: `the file does not carry this font; read with the ${best.table.name} table, which makes ${Math.round(100 * share)}% of its words known words` };
    // signs alone (!"#) are no Latin: in an old font they are letters
    const signs = typed.length > 0 && !/[A-Za-z]/.test(typed.join("")) && !/^[\d\s.,:;()\-–/]*$/.test(typed.join(""));
    if (!typed.length || (latin >= 0.8 && !signs) || (latin >= 0.4 && LATIN_NAME.test(font.name))) return { kind: "plain" };
    return { kind: "unread", note: "the file does not carry this font and no known table fits it, so its text is left as typed: give the font file with --fonts" };
  }

  /** A file may cut one font into parts. A part of few letters stands on the same line as the largest part does. */
  private sibling(font: LegacyFont, count: Map<number, number>, used: Map<string, Map<number, number>>): Frame | null {
    let best: LegacyFont | null = null, size = Math.max(15, 2 * count.size);
    for (const [id, m] of used) { const f = this.doc.fonts.get(id)!; if (f !== font && f.name && f.name === font.name && m.size >= size && f.shapes.size) { best = f; size = m.size; } }
    if (!best) return null;
    const boxes: Box[] = [], weight: number[] = [];
    for (const [c, n] of used.get(best.id)!) {
      const shape = best.shapes.get(c), b = shape?.contours.length && !isSpeck(shape) ? boxOf(shape.contours) : null;
      if (b) { boxes.push(b); weight.push(n); }
    }
    return frameOf(boxes, weight);
  }

  /** Reads a font's shapes, and tells an ordinary font (its letters are what it says) from a legacy one. */
  private readFont(font: LegacyFont, count: Map<number, number>, sibling: Frame | null = null): { kind: "legacy" | "plain" | "no shapes"; frame: Frame | null; looks: Map<number, Float32Array> } {
    const looks = new Map<number, Float32Array>();
    const codes = [...count.keys()].filter((c) => font.shapes.get(c)?.contours.length && !isSpeck(font.shapes.get(c)!));
    if (!codes.length) return { kind: "no shapes", frame: null, looks };
    const boxes: Box[] = [], weight: number[] = [];
    for (const c of codes) { const b = boxOf(font.shapes.get(c)!.contours); if (b) { boxes.push(b); weight.push(count.get(c)!); } }
    const base = frameOf(boxes, weight) ?? sibling;
    if (!base) return { kind: "no shapes", frame: null, looks };
    const h = base.top - base.foot;
    const often = [...codes].sort((a, b) => count.get(b)! - count.get(a)!).slice(0, 12);
    const mean = (f: Frame) => {
      let s = 0;
      for (const c of often) { const im = picture(font.shapes.get(c)!, f); if (im) s += Math.max(...this.reader.read(im)); }
      return s / often.length;
    };
    let frame = base, best = mean(base);
    if (best < -0.6) for (const [t, b] of [[0, 0.06], [0, -0.06], [0.07, 0], [-0.07, 0], [0.35, 0], [0.5, 0]]) {
      const f = { top: base.top + t * h, foot: base.foot + b * h };
      const s = mean(f);
      if (s > best + 0.12) { best = s; frame = f; }
    }
    // still unreadable: the letters may stand quite elsewhere
    if (best < -1.5) for (const top of [0.4, 0.5, 0.6, 0.7, 0.8]) for (const foot of [0, -0.1, 0.1]) {
      const f = { top, foot }, s = mean(f);
      if (s > best + 0.3) { best = s; frame = f; }
    }
    if (sibling && mean(sibling) > best - 0.5) frame = sibling;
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
    // Latin letters that look like what the font says they are, and hardly a letter that looks Indian: an ordinary font
    let letters = 0, indian = 0;
    for (const c of codes) {
      const look = looks.get(c);
      if (!look) continue;
      let best = 0;
      for (let i = 1; i < look.length; i++) if (look[i] > look[best]) best = i;
      const label = this.reader.labels[best], n = Math.sqrt(count.get(c)!);
      if (/^[A-Za-z]/.test(label)) letters += n;
      else if (/^[\u0900-\u0965\u0970-\u097f\ue000-\ue0ff]/.test(label) && look[best] > -1.5) { letters += n; indian += n; }
    }
    const claims = codes.some((c) => /[\u0900-\u097f]/.test(font.said.get(c) ?? ""));
    const latin = LATIN_NAME.test(font.name);
    const symbols = /wingding|webding|dingbat|symbol/i.test(font.name);
    const plain = (!claims && asked >= 1 && (agree > 0.5 * asked || latin) && indian < (latin ? 0.6 : 0.35) * letters) || symbols;
    // whatever the letters seem to be, text that cannot be read as Latin is not left as it is
    const typed = plain ? this.runsOf(font).map((w) => w.map((c) => font.said.get(c) ?? "\x80").join("")) : [];
    const sense = looksLatin(typed);
    const gibberish = !symbols && ((typed.length >= 6 && sense < 0.5) || (typed.length >= 3 && sense < 0.75 && indian > 0.12 * letters));
    if (plain && !gibberish && !symbols && typed.length >= 3 && sense < 0.75) this.odd.add(font.id);
    return { kind: plain && !gibberish ? "plain" : "legacy", frame, looks };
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

  text(word: number[]): { text: string; bad: number } {
    const t = compose(word.map((c) => this.codes[c].label));
    return this.lm?.lang === "hi" && t.text.includes("ं") ? { text: bowed(t.text), bad: t.bad } : t;
  }

  private wordScore(i: number): number {
    const w = this.words[i];
    const { text, bad } = this.text(w.codes);
    return (this.lm.score(text) - BAD * bad) * Math.sqrt(w.count);
  }

  /** Is this text words of the language? null when there is nothing in it to judge. */
  private isWord(text: string): boolean | null {
    const parts = text.match(/[\u0900-\u0963]{2,}/g);
    return parts ? parts.every((p) => this.models.some((m) => m.word(p) !== null)) : null;
  }

  /**
   * One letter taken for another spoils every word it is in. Where most of the words of a code are no words, and
   * another reading makes most of them words, the drawing is overruled, whatever it looks like.
   */
  private repair(): number {
    let changed = 0;
    const order = this.codes.map((_, i) => i).filter((i) => !this.codes[i].fixed).sort((a, b) => this.codes[b].count - this.codes[a].count);
    for (const c of order) {
      const code = this.codes[c], was = code.label;
      const unknown = (words: number[]) => {
        let no = 0, of = 0;
        for (const w of words) { const t = this.text(this.words[w].codes), is = this.isWord(t.text); if (is === null && !t.bad) continue; of++; if (!is || t.bad) no++; }
        return of ? no / of : 0;
      };
      const all = this.wordsOf[c].slice(0, 40), words = all.filter((w) => {
        const t = this.text(this.words[w].codes).text;
        return this.words[w].codes.length > 2 && /[\u0900-\u0963]{2}/.test(t) && !/[0-9०-९]{2}/.test(t);
      }).slice(0, 14);
      if (this.vote(c)) { changed++; continue; }
      if (words.length < 4 || words.length < 0.4 * Math.min(all.length, 35)) continue;
      const now = unknown(words);
      if (now < 0.6) continue;
      let best = "", least = now;
      const taken = new Set(this.codes.filter((o) => o !== code && o.font === code.font && o.count > 2).map((o) => o.label));
      const few = words.slice(0, 5);
      // a drawing the reader is sure of gives way only to a letter the reader was never taught
      const shapes = code.candidates.map((k) => k.shape).sort((a, b) => b - a), drawn = code.candidates.find((k) => k.label === was)?.shape ?? SHAPE_FLOOR;
      const sure = drawn > -1 && drawn === shapes[0] && shapes[0] - (shapes[1] ?? -99) > 6;
      for (const label of this.wide()) {
        if (taken.has(label) || (sure && this.taught.has(label))) continue;
        code.label = label;
        if (unknown(few) >= now - 0.3) continue;
        const u = unknown(words) + (code.candidates.some((k) => k.label === label) ? 0 : 0.02);
        if (u < least) { least = u; best = label; }
      }
      code.label = was;
      if (now - least >= 0.45 && least <= 0.42) { code.label = best; code.second = was; code.margin = 3; changed++; }
    }
    return changed;
  }

  /**
   * The vote of the whole book on one letter: many different words that are words with another reading and none with
   * this one, and next to none the other way round, settle it, however clear the drawing seemed.
   */
  private vote(c: number): boolean {
    const code = this.codes[c], was = code.label;
    if (!/[\u0900-\u0963\ue000-\ue002]/.test(was)) return false;
    const words = this.wordsOf[c].filter((w) => this.words[w].codes.length > 1).slice(0, 80);
    if (words.length < 12) return false;
    const strange = words.filter((w) => { const t = this.text(this.words[w].codes); return t.bad > 0 || this.isWord(t.text) === false; });
    if (strange.length < Math.max(5, 0.15 * words.length)) return false;
    const weigh = (label: string, of: number[]) => { code.label = label; const r = of.map((w) => { const t = this.text(this.words[w].codes); return this.lm.score(t.text) - BAD * t.bad; }); code.label = was; return r; };
    const now = new Map(weigh(was, words).map((v, i) => [words[i], v])), few = strange.slice(0, 10);
    let best = "", most = 0;
    for (const { label, shape } of code.candidates) {
      // a reading the drawing cannot bear at all would only turn a writer's way of spelling into today's
      if (shape <= SHAPE_FLOOR * SHAPE_WEIGHT || !/^[\u0900-\u0963\ue000-\ue002]/.test(label)) continue;
      if (label === was || bare(label) === bare(was) || TWINS.some((t) => t.includes(label) && t.includes(was))) continue;
      if (weigh(label, few).filter((v, i) => v > now.get(few[i])! + 2).length < 0.6 * few.length) continue;
      let won = 0, gone = 0, voices = 0;
      weigh(label, words).forEach((v, i) => { const d = Math.max(-5, Math.min(5, v - now.get(words[i])!)); if (d > 0) won += d; else gone -= d; if (d > 2) voices++; });
      if (voices >= 8 && won > 6 * gone && won - gone > most) { most = won - gone; best = label; }
    }
    if (!best) return false;
    code.label = best; code.second = was; code.margin = 5;
    return true;
  }
  private readonly taught: Set<string>;
  private wideList: string[] = [];
  /** Every label, and every pair of joined consonants besides. */
  private wide(): string[] {
    if (!this.wideList.length) {
      const all = new Set(this.reader.labels.filter((l) => /^[\u0900-\u0963\ue000\ue001]/.test(l)));
      for (const [l] of HANGING) all.add(l);
      const cons = "कखगघचछजझटठडढणतथदधनपफबभमयरलवशषसहळ";
      for (const a of cons) for (const b of cons) all.add(a + "\u094d" + b);
      this.wideList = [...all];
    }
    return this.wideList;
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
      const hint = this.hints.get(code);
      if (hint) for (const label of hint.keys()) if (!code.candidates.some((k) => k.label === label)) code.candidates.push({ label, shape: SHAPE_FLOOR * SHAPE_WEIGHT });
      const taken = new Set<string>(), held = new Set<string>();
      this.codes.forEach((o, i) => { if (i !== c && o.font === code.font) { taken.add(o.label); if (o.count > code.count && o.candidates[0]?.label === o.label && o.candidates[0].shape > -1) held.add(o.label); } });
      const top1 = code.candidates[0].shape;
      const gap = top1 - (code.candidates[1]?.shape ?? -99);
      const clear = top1 > -1.5 && gap > 9 && words.length <= FEW ? code.candidates[0].label : "";
      let live = code.candidates.map((k) => ({
        label: k.label, prior: k.shape - (taken.has(k.label) && (k.shape < top1 - 1.5 * SHAPE_WEIGHT || (k.shape < -2 && held.has(k.label))) ? TWICE : 0) + (hint?.get(k.label) ?? 0), words: 0, total: 0,
      }));
      if (!live.some((k) => k.label === was)) live.push({ label: was, prior: SHAPE_FLOOR * SHAPE_WEIGHT - TWICE, words: 0, total: 0 });
      let seen = 0;
      for (let from = 0; from < words.length; from += 12) {
        const part = words.slice(from, from + 12);
        for (const w of part) seen += Math.sqrt(this.words[w].count);
        const weight = Math.min(1, VOICES / seen);
        const each = new Map(live.map((k) => { code.label = k.label; return [k.label, part.map((w) => this.wordScore(w))] as const; }));
        // one strange word, a name or a line of Sanskrit, does not unsay a clear drawing: what it can cost is limited
        const drawn = clear ? each.get(clear) : undefined;
        if (drawn) for (let i = 0; i < part.length; i++) {
          let best = -Infinity, rival = "";
          for (const [label, v] of each) if (v[i] > best) { best = v[i]; rival = label; }
          const least = best - STRANGE * Math.sqrt(this.words[part[i]].count);
          if (drawn[i] >= least) continue;
          // unless the other reading makes it a known word
          code.label = rival;
          drawn[i] = Math.max(drawn[i], this.isWord(this.text(this.words[part[i]].codes).text) ? best - KNOWN * Math.sqrt(this.words[part[i]].count) : least);
        }
        // many words are written with a short u and with a long one: they say nothing about which is drawn
        for (const [a, b] of TWINS) {
          const x = each.get(a), y = each.get(b);
          if (!x || !y) continue;
          const fine = (label: string) => { code.label = label; return part.map((w) => this.isWord(this.text(this.words[w].codes).text)); };
          const p = fine(a), q = fine(b);
          for (let i = 0; i < part.length; i++) if (p[i] && q[i]) { const top = Math.max(x[i], y[i]); x[i] = top - 0.1 * (top - x[i]); y[i] = top - 0.1 * (top - y[i]); }
        }
        for (const k of live) for (const v of each.get(k.label)!) k.words += v;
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
