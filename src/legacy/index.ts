/** Legacy Indian fonts to Unicode: the whole way from a file's letters to text with its doubts marked. */
import { compose, STRAY } from "./compose.js";
import type { LanguageModel } from "./language.js";
import type { ShapeReader } from "./shape.js";
import { bowed, UNNAMED, looksLatin, LOST, Solver, type Solution } from "./solve.js";
import { boxOf } from "./shape.js";
import type { Glyph, LegacyDocument } from "./types.js";

/** A character that is no text must never leave the converter. */
const CONTROL = new RegExp(UNNAMED.source, "g");

/** Words so short that only their being words of every page tells them from the end of a longer one. */
const SMALL = /^(?:का|की|के|को|में|से|ने|पर|ही|भी|है|हैं|था|थी|थे|तो|कि|या|और|एक|यह|वह|जो|इस|उस|तक|बाद|लिए|पास|बहुत|नहीं)$/;
/** Letters that are spoken with a vowel: a joined letter counts once. */
const syllables = (s: string) => s.match(/[\u0904-\u0939](?!\u094d)/g)?.length ?? 0;

export interface Rescue {
  /** One paragraph per line; words it is unsure of stand in ⟦ ⟧. */
  text: string;
  solution: Solution;
  words: number;
  unsure: number;
  /** Word by word, in the order of the text: which letters of the document made it, `paragraphs[paragraph]` from `from`
   *  up to `to`. A word that a hyphen carries over a line end, or a stop set apart by a hair, spans the gap. */
  made?: { paragraph: number; from: number; to: number; text: string; unsure: boolean }[];
}

/** The colon and the visarga are one key in many old fonts, and one drawing in most: the word decides. */
function visarga(text: string, models: LanguageModel[], sanskrit = false): string {
  if (!/[:ः]/.test(text)) return text;
  return text.replace(/([\u0900-\u0902\u0904-\u0963]+)([:ः])(?=(.?))/gu, (m, stem: string, mark: string, next: string) => {
    // a colon stands neither inside a word nor before a danda
    if (/[\u0904-\u0965]/.test(next)) return stem + "ः";
    let yes = -Infinity, no = -Infinity;
    for (const l of models) { yes = Math.max(yes, l.word(stem + "ः") ?? -Infinity); no = Math.max(no, l.word(stem) ?? -Infinity); }
    if (sanskrit) return stem + "ः";
    // endings only Sanskrit has
    if (yes === -Infinity && no === -Infinity && /(भि|भ्य|[ैो])$/.test(stem)) return stem + "ः";
    if (yes === -Infinity && no === -Infinity) return m;
    return stem + (yes > no - 2.5 ? "ः" : ":");
  });
}

/**
 * Is this paragraph Sanskrit, as a verse quoted in a Hindi or Marathi book is? Most of its words are then not in the
 * list, and it shows what neither language writes: words that end in a virama, an avagraha, the danda drawn twice.
 */
function sanskritOf(words: string[], known: (w: string) => number): "yes" | "maybe" | "no" {
  const own = words.map((w) => w.match(/[\u0900-\u0963]{2,}/g)?.[0] ?? "").filter(Boolean);
  // a row of a declension: गुरुः गुरू गुरवः
  const marked = own.length > 1 ? words.filter((w) => /[\u0904-\u0963][:ः][,।]?$/.test(w)).length : 0;
  if (marked > 1 && marked > 0.5 * own.length) return "yes";
  if (own.length < 3) return own.some((w) => known(w) === -Infinity) ? "maybe" : "no";
  const strange = own.filter((w) => known(w) === -Infinity).length;
  const signs = own.filter((w) => /\u094d$|ऽ/.test(w)).length + (words.some((w) => /॥|।।/.test(w)) ? 1 : 0) + words.filter((w) => /[\u0904-\u0963][:ः]।?$/.test(w)).length / 2;
  if (signs >= 3 && signs >= 0.3 * own.length) return "yes";
  return signs >= Math.max(1, 0.08 * own.length) && strange >= (signs >= 2 ? 0.3 : 0.4) * own.length ? "yes" : signs > 0 && strange >= 0.2 * own.length ? "maybe" : "no";
}

const NARROW = 0.3; // of an em

/**
 * Small matters of setting, put right in the document itself: a hair of space before a stop is taken out, and a row of
 * strokes that touch becomes the one dash it draws. Says whether the book sets its hyphens close to both words.
 */
function settle(doc: LegacyDocument, solver: Solver): boolean {
  const labelOf = (g: Glyph) => solver.codes[solver.indexOf(g.font, g.code)]?.label ?? "";
  const letter = (g: Glyph) => g.code !== -1 && /[\u0900-\u0963]/.test(labelOf(g));
  let stops = 0, close = 0, joined = 0, apart = 0, typed = 0, spaces = 0;
  for (const p of doc.paragraphs) for (let i = 1; i < p.length; i++) {
    const next = p[i + 1];
    if (p[i].code === -1) { if (!p[i].turn && !(next && next.code !== -1 && /^[।॥]$/.test(labelOf(next)))) { spaces++; if (!p[i].gap) typed++; } continue; }
    const label = labelOf(p[i]);
    if (label === "।") { stops++; if (p[i - 1].code !== -1) close++; }
    else if (label === "-" && letter(p[i - 1]) && next && !next.turn) { if (next.code === -1) apart++; else if (letter(next)) joined++; }
  }
  // where the book sets its stops close, a hair of space before one is the setter's, not the writer's
  const hair = close > 0.7 * stops;
  // where the writer's spaces are in the file, a gap that is none of them is the setter's, however wide
  const written = typed > 0.9 * spaces;
  /** Nothing but stops and figures up to the end of the line. */
  const lastOf = (p: Glyph[], i: number) => {
    const y = p[i].y;
    for (let j = i; j < p.length && !p[j].turn && p[j].y === y; j++) if (p[j].code !== -1 && !/^[।॥0-9०-९]*$/.test(labelOf(p[j]))) return false;
    return true;
  };
  const wide = (g: Glyph) => { const b = boxOf(doc.fonts.get(g.font)?.shapes.get(g.code)?.contours ?? []); return b ? b.x1 - b.x0 : 0; };
  doc.paragraphs = doc.paragraphs.map((p) => {
    const out: Glyph[] = [];
    for (let i = 0; i < p.length; i++) {
      const g = p[i], next = p[i + 1];
      // but the number of a stanza, set far off between dandas, is no part of the line's own stop
      const stop = i > 0 && /^[।॥]$/.test(labelOf(p[i - 1]));
      if (g.gap && next && next.code !== -1 && /^[।॥]$/.test(labelOf(next)) && i > 0 && p[i - 1].code !== -1 && !(stop && next.x! - g.x! > NARROW * next.size!) && (written || (hair && (next.x! - g.x! < NARROW * next.size! || lastOf(p, i + 1))))) continue;
      let j = i;
      if (g.code !== -1 && g.x !== undefined && /^[-–]$/.test(labelOf(g))) while (p[j + 1]?.font === g.font && p[j + 1].code === g.code && p[j + 1].x! - p[j].x! < (wide(g) + 0.03) * g.size!) j++;
      const long = j > i ? (p[j].x! - g.x!) / g.size! + wide(g) : 0;
      // longer than two ems is a rule across the page, or a place to write on
      if (!long || long > 2) { out.push(g); continue; }
      out.push({ ...g, code: solver.dash(g.font, g.code, p.slice(i, j + 1).map((o) => (o.x! - g.x!) / g.size!), long < 0.78 ? "–" : "—") });
      i = j;
    }
    return out;
  });
  return joined >= 3 && joined > 0.7 * (joined + apart);
}

export function rescue(doc: LegacyDocument, reader: ShapeReader, models: LanguageModel[], progress?: (done: number) => void): Rescue {
  const solver = new Solver(doc, reader, models);
  const solution = solver.solve(progress);
  if (doc.arrange) {
    const before = doc.paragraphs;
    try {
      doc.arrange((font, code) => solution.codes[solver.indexOf(font, code)]?.label ?? "");
      // what was found to be a space is none of the letters
      for (const p of doc.paragraphs) for (const g of p) if (g.code !== -1 && solver.indexOf(g.font, g.code) < 0) g.code = -1;
    } catch { doc.paragraphs = before; }
  }
  const tight = settle(doc, solver);
  const known = (w: string) => { let best = -Infinity; for (const l of models) best = Math.max(best, l.word(w) ?? -Infinity); return best; };
  /** The bow and the dot drawn as two pieces: the chandrabindu in Hindi, and in Marathi where that makes a known word. */
  const bow = (t: string) => {
    if (!/[ॅॉ]ं/.test(t)) return t;
    const w = (x: string) => x.match(/[\u0900-\u0963]{2,}/g)?.every((p) => known(p) > -Infinity) ?? false, b = bowed(t);
    return solution.language === "hi" ? (w(t) && !w(b) ? t : b) : w(b) && !w(t) ? b : t;
  };
  // a word the book itself keeps using is a term of its subject, not a slip
  const often = new Map<string, number>();
  for (const w of solution.words) { const t = compose(w.codes.map((c) => solution.codes[c].label)).text.replace(/[^\u0900-\u0963]/g, ""); often.set(t, (often.get(t) ?? 0) + w.count); }
  // how far the drawing alone carries each code: sure, or in need of the words, or read against a clear drawing
  const weak = solution.codes.map((c) => {
    if (c.fixed || c.candidates.length < 2) return false;
    const [a, b] = c.candidates.map((k) => k.shape).sort((x, y) => y - x);
    const own = c.candidates.find((k) => k.label === c.label)?.shape ?? -99;
    return own < a || a < -1.5 || a - b < 6 || c.margin < 6;
  });
  const against = solution.codes.map((c) => {
    if (c.fixed || c.candidates.length < 2) return false;
    const [a, b] = c.candidates.map((k) => k.shape).sort((x, y) => y - x);
    return a > -0.5 && a - b > 9 && (c.candidates.find((k) => k.label === c.label)?.shape ?? -99) < a;
  });
  const doubts = new Map<string, boolean>();
  /** Words to look at again: read against the drawing, or no known word where a letter of it was not clear. */
  const doubtful = (codes: number[], text: string): boolean => {
    const key = codes.join();
    let is = doubts.get(key);
    if (is !== undefined) return is;
    const parts = text.match(/[\u0900-\u0963]{2,}/g) ?? [];
    const strange = parts.filter((p) => known(p) === -Infinity);
    const least = Math.min(...codes.map((c) => solution.codes[c].margin));
    const spelt = strange.length ? Math.min(...strange.map((p) => Math.max(...models.map((l) => l.spelling(p))))) : 0;
    const times = often.get(text.replace(/[^\u0900-\u0963]/g, "")) ?? 0;
    is = codes.some((c) => against[c]) || least < 1.5 || (least < 4 && (strange.length > 0 || !parts.length))
      || (strange.length > 0 && codes.some((c) => weak[c]) && (times < 4 || least < 8)) || spelt < -4.2;
    doubts.set(key, is);
    return is;
  };
  const verse = doc.paragraphs.map((p) => {
    const raws: string[] = [];
    for (let i = 0, w: number[] = []; i <= p.length; i++) {
      if (i < p.length && p[i].code !== -1) { w.push(solver.indexOf(p[i].font, p[i].code)); continue; }
      if (w.length) raws.push(compose(w.map((c) => solution.codes[c].label)).text);
      w = [];
    }
    return sanskritOf(raws, known);
  });
  // a book of Sanskrit, or of its grammar
  const all = verse.filter((v) => v === "yes").length > 0.3 * doc.paragraphs.filter((p) => p.filter((g) => g.code === -1).length > 1).length;
  // Sanskrit is often set with a thin space before the danda: that is spacing, and no space between words
  const roomy = (p: Glyph[], i: number): number | null => {
    const a = p[i - 1], g = p[i], b = p[i + 1];
    if (!a || !b || g.code !== -1 || g.turn || a.code === -1 || b.code === -1 || a.x === undefined || b.x === undefined || !b.size || a.y !== b.y) return null;
    return (b.x - a.x) / b.size - (doc.fonts.get(a.font)?.shapes.get(a.code)?.advance ?? 0);
  };
  const isDanda = (g?: Glyph) => !!g && g.code !== -1 && /^[।॥]$/.test(solution.codes[solver.indexOf(g.font, g.code)]?.label ?? "");
  const room: number[] = [];
  for (const p of doc.paragraphs) for (let i = 1; i < p.length; i++) { const r = isDanda(p[i + 1]) ? null : roomy(p, i); if (r !== null) room.push(r); }
  const usual = room.sort((a, b) => a - b)[room.length >> 1] ?? 0;
  /** The letters read so far and those from `at` on: two known words that make no word together, with a hair of space between them. */
  const twoWords = (w: number[], p: Glyph[], at: number): boolean => {
    const right: number[] = [];
    for (let i = at; i < p.length && p[i].code !== -1 && (i === at || !p[i].thin); i++) right.push(solver.indexOf(p[i].font, p[i].code));
    const say = (c: number[]) => compose(c.map((k) => solution.codes[k]?.label ?? "")), a = say(w), b = say(right), ab = say([...w, ...right]);
    if (a.bad || b.bad) return false;
    const last = a.text.match(/[\u0900-\u0963]+$/)?.[0] ?? "", first = b.text.match(/^[\u0900-\u0963]+/)?.[0] ?? "", whole = last + first;
    if (syllables(last) < 2 || known(last) === -Infinity) return false;
    if (/^\(/.test(b.text)) return true;
    if (/^[क-ह]्[क-ह][ा-ौं]*$/.test(first)) return false; // one joined letter: more likely the end of the word before
    return (/^[वन]$/.test(first) || SMALL.test(first) || (syllables(first) >= 3 && known(first) > -Infinity)) && known(ab.text.includes(whole) ? whole : ab.text) === -Infinity;
  };
  let words = 0, unsure = 0;
  const lines: string[] = [], made: NonNullable<Rescue["made"]> = [];
  for (const [paragraph, p] of doc.paragraphs.entries()) {
    // a rule drawn with dashes, as over a footnote, is no text
    const strokes = p.filter((g) => g.code !== -1);
    if (strokes.length >= 12 && strokes.every((g) => g.code === strokes[0].code && g.font === strokes[0].font) && /^[-–—]$/.test(solution.codes[solver.indexOf(strokes[0].font, strokes[0].code)]?.label ?? "")) continue;
    const out: string[] = [];
    const sanskrit = verse[paragraph] === "yes" || (all && verse[paragraph] === "maybe") || (verse[paragraph] === "maybe" && (verse[paragraph - 1] === "yes" || verse[paragraph + 1] === "yes"));
    let from = 0, at = 0;
    /** What the next word of the paragraph says. */
    const ahead = () => {
      const l: number[] = [];
      for (let i = at; i < p.length && (p[i].code !== -1 || !l.length); i++) if (p[i].code !== -1) l.push(solver.indexOf(p[i].font, p[i].code));
      return compose(l.map((c) => solution.codes[c]?.label ?? "")).text;
    };
    let stray = false;
    let w: number[] = [], unread = false, odd = false, glued = false;
    const end = () => {
      if (!w.length) return;
      const joint = compose(w.map((c) => solution.codes[c].label)), { bad } = joint, raw = bow(joint.text).replace(CONTROL, LOST);
      words++;
      // a bare figure or stop in a font that could not be read is still what it says
      const hurt = w.some((c) => solver.hurt.has(c)), lost = (unread && !raw) || (hurt && !raw.replaceAll(LOST, "").replaceAll(STRAY, ""));
      // half a letter that stands alone before a number is the drawing of a bullet: it is left out, and the number marked
      if (/^([\u0915-\u0939]\u094d)+$|^ि$/.test(raw) && /^\(?[0-9०-९]{1,3}[.)]?/.test(ahead())) { stray = true; w = []; return; }
      const doubt = stray || lost || hurt || raw.includes(LOST) || (unread && !/^[\d\s.,:;()\-–/]*$/.test(raw)) || (odd && looksLatin([raw]) < 1) || bad > 0 || doubtful(w, raw);
      if (doubt) unsure++;
      // a word nothing is known of leaves a mark, not a hole
      const text = lost ? STRAY : visarga(raw.replaceAll(STRAY, "").replaceAll(LOST, STRAY), models, sanskrit || (/[:ः]$/.test(raw) && /^[।॥]/.test(ahead()))).replace(/(?<=[०-९])[॰0]|[॰0](?=[०-९])/g, "०");
      const thin = from > 0 && out.length > 0 && isDanda(p[from]) ? roomy(p, from - 1) : null;
      if (text && thin !== null && thin < 0.6 * usual && thin < 0.17) {
        out[out.length - 1] += doubt ? `⟦${text}⟧` : text;
        made.push({ paragraph, from, to: at, text, unsure: doubt });
      } else if (text && glued) {
        const before = out.pop()!, sure = !doubt && !before.startsWith("⟦");
        out.push(sure ? before + text : `⟦${(before + text).replace(/[⟦⟧]/g, "")}⟧`);
        const last = made[made.length - 1];
        last.to = at; last.text += text; last.unsure ||= doubt;
      } else if (text) { out.push(doubt ? `⟦${text}⟧` : text); made.push({ paragraph, from, to: at, text, unsure: doubt }); }
      glued = false; stray = false;
      w = []; unread = false; odd = false;
    };
    for (; at < p.length; at++) {
      const g = p[at];
      if (g.code === -1) {
        end();
        // a line that ends in a hyphen goes on in the next, in a book that sets its hyphens close
        glued = tight && !!g.turn && /[\u0900-\u0963]-⟧?$/.test(out[out.length - 1] ?? "");
        continue;
      }
      if (g.thin && w.length && twoWords(w, p, at)) end();
      if (!w.length) from = at;
      w.push(solver.indexOf(g.font, g.code));
      if (solver.kinds.get(g.font) === "unread") unread = true;
      if (solver.odd.has(g.font)) odd = true;
    }
    end();
    if (out.length) lines.push(out.join(" "));
  }
  return { text: lines.join("\n") + "\n", solution, words, unsure, made };
}
