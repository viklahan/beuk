/**
 * The first pages of a rescued file for /old-fonts (src/routes/old-fonts-page.ts): each word with the letters the file
 * draws it with, what the file holds for it, and what was read. The page draws it from numbers and sets it as text;
 * nothing here is markup. Everything has a limit, so that no file can hand the page more than a phone can draw.
 */
import type { LegacyDocument } from "../legacy/types.js";
import type { Placed } from "./words.js";

export interface Show { /** At most so many pages of a PDF, or words of a Word file. */ pages: number; words: number }
/** [font, code, x, y, size] for each letter, one after another; a Word file has no places: x, y and size are 0. */
export interface ShownWord { t: string; raw: string; /** To check. */ q: boolean; old: boolean; page: number; g: number[] }
/** code, how far the pen moves, the outline as an SVG path in thousandths of the letter size (y up), its box. */
export type ShownShape = [number, number, string, number, number, number, number];
export interface Shown {
  words: ShownWord[];
  /** Paragraphs, as places in `words`. */
  paras: number[][];
  fonts: { shapes: ShownShape[] }[];
  /** PDF: the pages shown, each [number, left, foot, width, height]. */
  pages: [number, number, number, number, number][];
}
/** What the file is made of, for saying plainly why there is nothing to rescue. */
export interface Facts { letters: number; /** Letters that are Devanagari, of another script, or Latin, by what an ordinary font of the file says. */ deva: number; other: number; latin: number; /** Fonts whose letter shapes the file lacks and whose text was not read. */ bare: string[] }

const WORDS = 12000, LETTERS = 90000, OUTLINE = 24000, INK = 6_000_000;
const ORDINARY = /^(times|arial|calibri|cambria|candara|georgia|verdana|tahoma|helvetica|courier|garamond|liberation|dejavu|noto|segoe|trebuchet|book ?antiqua|century|palatino|mangal|nirmala|kokila|aparajita|utsaah|symbol|wingdings|webdings)/i;

export function factsOf(doc: LegacyDocument, words: Placed[]): Facts {
  const f: Facts = { letters: 0, deva: 0, other: 0, latin: 0, bare: [] }, bare = new Set<string>();
  for (const w of words) for (let i = w.from; i < w.to; i++) {
    const g = doc.paragraphs[w.paragraph][i], font = doc.fonts.get(g.font);
    f.letters++;
    if (w.kind === "unread" && font && !font.shapes.get(g.code)?.contours.length && !ORDINARY.test(font.name)) bare.add(font.name);
    if (w.kind !== "plain") continue;
    const said = font?.said.get(g.code) ?? "";
    if (/[\u0900-\u097f]/.test(said)) f.deva++;
    else if (/\p{Script=Latin}/u.test(said)) f.latin++;
    else if (/\p{L}|\p{M}/u.test(said)) f.other++;
  }
  f.bare = [...bare].slice(0, 4).map((n) => n.slice(0, 60));
  return f;
}

/** A page's box in the way its letters stand: a page of letters on their side is shown upright, as it was read. */
function boxOf(view: number[], at: [number, number][]): [number, number, number, number] {
  const [x0, y0, x1, y1] = view, boxes: [number, number, number, number][] = [[x0, y0, x1, y1], [y0, -x1, y1, -x0], [-x1, -y1, -x0, -y0], [-y1, x0, -y0, x1]];
  const inside = boxes.map((b) => at.filter(([x, y]) => x > b[0] - 2 && x < b[2] + 2 && y > b[1] - 2 && y < b[3] + 2).length);
  const b = boxes[inside.indexOf(Math.max(...inside))];
  return [b[0], b[1], b[2] - b[0], b[3] - b[1]];
}

/** `views`: each page's own box, by its number. `check`: is this word one to check. */
export function shownOf(doc: LegacyDocument, placed: Placed[], check: (i: number) => boolean, show: Show, views: Map<number, number[]>): Shown {
  const fontNo = new Map<string, number>(), used: Set<number>[] = [], names: string[] = [];
  const words: ShownWord[] = [], paras: number[][] = [], places = new Map<number, [number, number][]>();
  const pdf = doc.kind === "pdf", pageOf = (w: Placed) => doc.paragraphs[w.paragraph][w.from].page ?? 0;
  // a book whose first pages hold nothing old (an English foreword) is shown from where the old font begins
  const start = placed.find((w) => w.kind !== "plain"), begin = pdf && start && pageOf(start) > 5 ? pageOf(start) : 1;
  let letters = 0, last = -1;
  for (let i = 0; i < placed.length; i++) {
    const w = placed[i], page = pageOf(w);
    if (pdf ? page < begin || page >= begin + show.pages : words.length >= show.words) continue;
    if (!w.text || words.length >= WORDS || (letters += w.to - w.from) > LETTERS) continue;
    const g: number[] = [];
    let raw = "";
    for (let k = w.from; k < w.to; k++) {
      const q = doc.paragraphs[w.paragraph][k];
      if (q.code === -1) continue;
      let n = fontNo.get(q.font);
      if (n === undefined) { fontNo.set(q.font, (n = names.length)); names.push(q.font); used.push(new Set()); }
      used[n].add(q.code);
      raw += doc.fonts.get(q.font)?.said.get(q.code) ?? "";
      g.push(n, q.code, q.x ?? 0, q.y ?? 0, q.size ?? 0);
      if (pdf) { let l = places.get(page); if (!l) places.set(page, (l = [])); l.push([q.x ?? 0, q.y ?? 0]); }
    }
    if (w.paragraph !== last) { paras.push([]); last = w.paragraph; }
    paras[paras.length - 1].push(words.length);
    words.push({ t: w.text, raw: raw.slice(0, 200), q: w.kind !== "plain" && check(i), old: w.kind !== "plain", page, g });
  }
  let ink = 0;
  const fonts = names.map((id, n) => ({ shapes: [...used[n]].flatMap((code): ShownShape[] => {
    const s = doc.fonts.get(id)?.shapes.get(code);
    if (!s) return [];
    let d = "", x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (ink < INK && s.contours.reduce((a, c) => a + c.length, 0) < OUTLINE) for (const c of s.contours) {
      for (let i = 0; i < c.length; i += 2) {
        const x = Math.round(c[i] * 1000), y = Math.round(c[i + 1] * 1000);
        if (!Number.isFinite(x + y)) continue;
        d += (i ? "L" : "M") + x + " " + y;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (c.length) d += "Z";
    }
    ink += d.length;
    return [[code, Math.round(s.advance * 1000) || 0, d, ...(d ? [x0, y0, x1, y1] as const : [0, 0, 0, 0] as const)]];
  }) }));
  const pages: Shown["pages"] = [];
  if (pdf) for (let n = begin; n < begin + show.pages; n++) if (views.has(n)) pages.push([n, ...boxOf(views.get(n)!, places.get(n) ?? [])]);
  return { words, paras, fonts, pages };
}
